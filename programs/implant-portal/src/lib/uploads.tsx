import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { ref, uploadBytesResumable, type UploadTask } from 'firebase/storage';
import { zip } from 'fflate';
import { db, storage } from '../firebase';
import { useAuth } from '../auth/AuthProvider';
import { MAX_FILE_BYTES } from './format';

export interface UploadItem {
  key: string;
  caseId: string;
  name: string;
  size: number;
  transferred: number;
  state: 'zipping' | 'uploading' | 'paused' | 'done' | 'error';
  error?: string;
}

interface UploadApi {
  items: UploadItem[];
  /** Upload loose files (images, PDFs, ZIPs…) to a case */
  uploadFiles: (caseId: string, files: File[], kind?: 'upload' | 'plan') => Promise<string[]>;
  /** Pack a whole folder (e.g. a DICOM export) into one ZIP in the browser, then upload it */
  uploadFolder: (caseId: string, files: File[]) => Promise<void>;
  retry: (key: string) => void;
  clearDone: () => void;
}

const Ctx = createContext<UploadApi>(null as unknown as UploadApi);

function extOf(name: string) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name);
  return m ? '.' + m[1].toLowerCase() : '';
}

export function UploadProvider({ children }: { children: ReactNode }) {
  const { user, profile } = useAuth();
  const [items, setItems] = useState<UploadItem[]>([]);
  const pending = useRef(new Map<string, { caseId: string; file: File; kind: 'upload' | 'plan'; fileId?: string }>());
  const tasks = useRef(new Map<string, UploadTask>());

  const patch = (key: string, p: Partial<UploadItem>) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...p } : it)));

  const start = useCallback(
    (key: string): Promise<string> =>
      new Promise((resolve, reject) => {
        const job = pending.current.get(key);
        if (!job || !user) return reject(new Error('no job'));
        const { caseId, file, kind } = job;
        (async () => {
          try {
            // 1. File record in Firestore (shows "uploading" to everybody)
            let fileId = job.fileId;
            if (!fileId) {
              const created = await addDoc(collection(db, 'cases', caseId, 'files'), {
                name: file.name,
                path: '',
                size: file.size,
                contentType: file.type || 'application/octet-stream',
                kind,
                status: 'uploading',
                uploadedBy: user.uid,
                uploadedByName: profile?.displayName || '',
                uploadedAt: serverTimestamp()
              });
              fileId = created.id;
              job.fileId = fileId;
            }
            // 2. The object name never contains the patient's or the file's name
            const path = `cases/${caseId}/${fileId}/${fileId}${extOf(file.name)}`;
            await updateDoc(doc(db, 'cases', caseId, 'files', fileId), { path, status: 'uploading' }).catch(() => {});
            // 3. Chunked, auto-retrying upload
            const task = uploadBytesResumable(ref(storage, path), file, {
              contentType: file.type || 'application/octet-stream',
              customMetadata: { caseId, fileId }
            });
            tasks.current.set(key, task);
            patch(key, { state: 'uploading', error: undefined });
            task.on(
              'state_changed',
              (s) => patch(key, { transferred: s.bytesTransferred, state: s.state === 'paused' ? 'paused' : 'uploading' }),
              async (err) => {
                patch(key, { state: 'error', error: err.code });
                await updateDoc(doc(db, 'cases', caseId, 'files', fileId!), { status: 'failed' }).catch(() => {});
                reject(err);
              },
              async () => {
                await updateDoc(doc(db, 'cases', caseId, 'files', fileId!), { status: 'done' });
                if (kind === 'upload') {
                  await updateDoc(doc(db, 'cases', caseId), { updatedAt: serverTimestamp(), adminUnread: true }).catch(() => {});
                }
                patch(key, { state: 'done', transferred: file.size });
                resolve(fileId!);
              }
            );
          } catch (e: any) {
            patch(key, { state: 'error', error: e?.code || e?.message });
            reject(e);
          }
        })();
      }),
    [user, profile]
  );

  const enqueue = (caseId: string, file: File, kind: 'upload' | 'plan') => {
    const key = crypto.randomUUID();
    pending.current.set(key, { caseId, file, kind });
    setItems((list) => [...list, { key, caseId, name: file.name, size: file.size, transferred: 0, state: 'uploading' }]);
    return key;
  };

  const uploadFiles: UploadApi['uploadFiles'] = async (caseId, files, kind = 'upload') => {
    const tooBig = files.filter((f) => f.size > MAX_FILE_BYTES);
    if (tooBig.length) alert('קבצים גדולים מ-2GB לא יועלו: ' + tooBig.map((f) => f.name).join(', '));
    const keys = files.filter((f) => f.size <= MAX_FILE_BYTES).map((f) => enqueue(caseId, f, kind));
    // Up to 3 files in parallel
    const results: string[] = [];
    let i = 0;
    const worker = async () => {
      while (i < keys.length) {
        const k = keys[i++];
        try {
          results.push(await start(k));
        } catch {
          /* shown in the list, user can retry */
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    return results;
  };

  const uploadFolder: UploadApi['uploadFolder'] = async (caseId, files) => {
    if (!files.length) return;
    const first = (files[0] as any).webkitRelativePath as string | undefined;
    const folderName = (first && first.split('/')[0]) || 'folder';
    const key = crypto.randomUUID();
    const total = files.reduce((s, f) => s + f.size, 0);
    setItems((list) => [...list, { key, caseId, name: folderName + '.zip', size: total, transferred: 0, state: 'zipping' }]);
    try {
      const entries: Record<string, Uint8Array> = {};
      let read = 0;
      for (const f of files) {
        const rel = ((f as any).webkitRelativePath as string) || f.name;
        entries[rel] = new Uint8Array(await f.arrayBuffer());
        read += f.size;
        patch(key, { transferred: read });
      }
      // DICOM barely compresses; level 1 keeps it fast
      const zipped: Uint8Array = await new Promise((res, rej) => zip(entries, { level: 1 }, (err, data) => (err ? rej(err) : res(data))));
      const zipFile = new File([zipped as BlobPart], folderName + '.zip', { type: 'application/zip' });
      setItems((list) => list.filter((it) => it.key !== key));
      await uploadFiles(caseId, [zipFile]);
    } catch (e: any) {
      patch(key, { state: 'error', error: 'אריזת התיקייה נכשלה – נסו לדחוס ל-ZIP ידנית (' + (e?.message || '') + ')' });
    }
  };

  const retry = (key: string) => {
    start(key).catch(() => {});
  };
  const clearDone = () => setItems((list) => list.filter((it) => it.state !== 'done'));

  return <Ctx.Provider value={{ items, uploadFiles, uploadFolder, retry, clearDone }}>{children}</Ctx.Provider>;
}

export const useUploads = () => useContext(Ctx);
