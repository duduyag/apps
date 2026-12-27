import { useRef, useState, type ReactNode } from 'react';
import type { CaseStatus } from '../types';
import { STATUS_COLOR, STATUS_LABEL, formatBytes } from '../lib/format';
import { useUploads } from '../lib/uploads';

export function StatusBadge({ status }: { status: CaseStatus }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_COLOR[status]}`}>{STATUS_LABEL[status]}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="text-center text-slate-500 py-12">{children}</div>;
}

/** Drag-and-drop area + buttons for files, folders and the camera */
export function DropZone({ onFiles, onFolder, compact }: { onFiles: (f: File[]) => void; onFolder?: (f: File[]) => void; compact?: boolean }) {
  const [over, setOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);

  const readDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    const items = Array.from(e.dataTransfer.items || []);
    const entries = items.map((it) => (it as any).webkitGetAsEntry?.()).filter(Boolean);
    const dirs = entries.filter((en: any) => en.isDirectory);
    if (dirs.length && onFolder) {
      for (const dir of dirs) onFolder(await readDirectory(dir, dir.name));
      const loose = Array.from(e.dataTransfer.files).filter((f) => !dirs.some((d: any) => d.name === f.name));
      if (loose.length) onFiles(loose);
    } else {
      onFiles(Array.from(e.dataTransfer.files));
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={readDrop}
      className={`rounded-2xl border-2 border-dashed ${compact ? 'p-4' : 'p-6'} text-center transition ${over ? 'border-brand-500 bg-brand-50' : 'border-slate-300 bg-white'}`}
    >
      <p className="text-slate-600 mb-3 hidden sm:block">גררו לכאן קבצים או תיקיית CT שלמה</p>
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" className="btn-primary" onClick={() => fileInput.current?.click()}>
          📎 הוספת קבצים
        </button>
        {onFolder && (
          <button type="button" className="btn-secondary hidden sm:inline-flex" onClick={() => folderInput.current?.click()}>
            📁 בחירת תיקייה (DICOM)
          </button>
        )}
        <button type="button" className="btn-secondary sm:hidden" onClick={() => cameraInput.current?.click()}>
          📷 צילום
        </button>
      </div>
      <p className="text-xs text-slate-400 mt-3">תמונות, PDF, ZIP, DICOM · עד 2GB לקובץ · ללא דחיסה</p>
      <input ref={fileInput} type="file" multiple hidden onChange={(e) => { onFiles(Array.from(e.target.files || [])); e.target.value = ''; }} />
      <input
        ref={folderInput}
        type="file"
        hidden
        // @ts-expect-error non-standard but supported by all desktop browsers
        webkitdirectory=""
        onChange={(e) => { onFolder?.(Array.from(e.target.files || [])); e.target.value = ''; }}
      />
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onFiles(Array.from(e.target.files || [])); e.target.value = ''; }} />
    </div>
  );
}

async function readDirectory(dirEntry: any, prefix: string): Promise<File[]> {
  const out: File[] = [];
  const reader = dirEntry.createReader();
  const readBatch = (): Promise<any[]> => new Promise((res, rej) => reader.readEntries(res, rej));
  let batch: any[];
  do {
    batch = await readBatch();
    for (const entry of batch) {
      if (entry.isFile) {
        const file: File = await new Promise((res, rej) => entry.file(res, rej));
        Object.defineProperty(file, 'webkitRelativePath', { value: `${prefix}/${file.name}` });
        out.push(file);
      } else if (entry.isDirectory) {
        out.push(...(await readDirectory(entry, `${prefix}/${entry.name}`)));
      }
    }
  } while (batch.length);
  return out;
}

/** Floating upload progress – stays visible while the user moves around the app */
export function UploadTray() {
  const { items, retry, clearDone } = useUploads();
  const [open, setOpen] = useState(true);
  if (!items.length) return null;
  const active = items.filter((i) => i.state !== 'done').length;
  const totalPct = Math.round((items.reduce((s, i) => s + i.transferred, 0) / Math.max(1, items.reduce((s, i) => s + i.size, 0))) * 100);
  return (
    <div className="fixed bottom-3 start-3 end-3 sm:start-auto sm:w-96 z-40 card !p-0 overflow-hidden shadow-xl">
      <button className="w-full flex justify-between items-center px-4 py-3 bg-brand-700 text-white text-sm" onClick={() => setOpen(!open)}>
        <span>{active ? `מעלה ${active} קבצים… ${totalPct}%` : '✓ כל הקבצים הועלו'}</span>
        <span>{open ? '▾' : '▴'}</span>
      </button>
      {open && (
        <div className="max-h-64 overflow-auto divide-y">
          {items.map((it) => (
            <div key={it.key} className="px-4 py-2 text-sm">
              <div className="flex justify-between gap-2">
                <span className="truncate ltr">{it.name}</span>
                <span className="text-slate-500 whitespace-nowrap">
                  {it.state === 'zipping' && 'אורז…'}
                  {it.state === 'uploading' && `${Math.round((it.transferred / Math.max(1, it.size)) * 100)}%`}
                  {it.state === 'paused' && 'ממתין לרשת…'}
                  {it.state === 'done' && '✓'}
                  {it.state === 'error' && (
                    <button className="text-red-600 underline" onClick={() => retry(it.key)}>נכשל – נסו שוב</button>
                  )}
                </span>
              </div>
              <div className="h-1.5 bg-slate-100 rounded mt-1">
                <div className={`h-full rounded ${it.state === 'error' ? 'bg-red-500' : it.state === 'done' ? 'bg-emerald-500' : 'bg-brand-500'}`} style={{ width: `${(it.transferred / Math.max(1, it.size)) * 100}%` }} />
              </div>
              <div className="text-[11px] text-slate-400">{formatBytes(it.size)}{it.error && it.state === 'error' ? ' · ' + it.error : ''}</div>
            </div>
          ))}
          {!active && (
            <button className="w-full py-2 text-sm text-brand-600" onClick={clearDone}>סגירה</button>
          )}
        </div>
      )}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className={`bg-white w-full ${wide ? 'sm:max-w-5xl' : 'sm:max-w-lg'} rounded-t-2xl sm:rounded-2xl max-h-[92vh] overflow-auto`} onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-center px-5 py-3 border-b sticky top-0 bg-white z-10">
          <h2 className="font-bold">{title}</h2>
          <button className="text-2xl leading-none text-slate-400" onClick={onClose} aria-label="סגירה">×</button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
