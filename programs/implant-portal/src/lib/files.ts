import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { getBlob, ref } from 'firebase/storage';
import { auth, db, storage } from '../firebase';
import type { CaseFile } from '../types';

export async function audit(action: 'view' | 'download' | 'delete' | 'export', caseId: string, fileId?: string) {
  const u = auth.currentUser;
  if (!u) return;
  await addDoc(collection(db, 'audit'), { uid: u.uid, action, caseId, fileId: fileId ?? null, at: serverTimestamp() }).catch(() => {});
}

/** Reads a file through the SDK, so security rules apply on every read (no public links). */
export async function fetchFileBlob(caseId: string, f: CaseFile): Promise<Blob> {
  const blob = await getBlob(ref(storage, f.path));
  audit('view', caseId, f.id);
  return blob;
}

export async function downloadFile(caseId: string, f: CaseFile) {
  const blob = await getBlob(ref(storage, f.path));
  audit('download', caseId, f.id);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = f.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const isImage = (f: { contentType: string; name: string }) =>
  f.contentType.startsWith('image/') || /\.(png|jpe?g|bmp|gif|webp)$/i.test(f.name);
export const isPdf = (f: { contentType: string; name: string }) => f.contentType === 'application/pdf' || /\.pdf$/i.test(f.name);
