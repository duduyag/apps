import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { addDoc, collection, doc, getDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../auth/AuthProvider';
import { useUploads } from '../lib/uploads';
import ToothChart from '../components/ToothChart';
import { DropZone } from '../components/ui';
import { formatBytes } from '../lib/format';
import type { Jaw } from '../types';

export default function NewCase({ initialFiles = [] }: { initialFiles?: File[] }) {
  const { user, profile } = useAuth();
  const { uploadFiles, uploadFolder } = useUploads();
  const navigate = useNavigate();
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [jaw, setJaw] = useState<Jaw>('upper');
  const [sites, setSites] = useState<number[]>([]);
  const [urgent, setUrgent] = useState(false);
  const [note, setNote] = useState('');
  const [link, setLink] = useState('');
  const [files, setFiles] = useState<File[]>(initialFiles);
  const [folders, setFolders] = useState<File[][]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [clinicName, setClinicName] = useState('');

  useEffect(() => {
    if (profile?.clinicId) getDoc(doc(db, 'clinics', profile.clinicId)).then((s) => setClinicName((s.data()?.name as string) || ''));
  }, [profile]);

  const valid = first.trim() && last.trim();

  const submit = async () => {
    if (!valid || !user || !profile?.clinicId) return;
    setBusy(true);
    setError('');
    try {
      const created = await addDoc(collection(db, 'cases'), {
        clinicId: profile.clinicId,
        clinicName,
        patientFirstName: first.trim(),
        patientLastName: last.trim(),
        jaw,
        sites: sites.filter((t) => (jaw === 'upper' ? t < 30 : jaw === 'lower' ? t > 30 : true)),
        urgent,
        note: note.trim(),
        imagingLink: link.trim(),
        status: 'new',
        createdBy: user.uid,
        createdByName: profile.displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        adminUnread: true,
        clinicUnread: false
      });
      // Uploads continue in the background while the user sees the case page
      if (files.length) uploadFiles(created.id, files);
      folders.forEach((f) => uploadFolder(created.id, f));
      navigate(`/cases/${created.id}`, { replace: true });
    } catch (e: any) {
      setError('שמירת המקרה נכשלה: ' + (e?.code || e?.message));
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <h1 className="text-xl font-bold">מקרה חדש</h1>

      <section className="card space-y-3">
        <h2 className="font-medium">מטופל</h2>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">שם פרטי</label>
            <input className="input" value={first} onChange={(e) => setFirst(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label className="label">שם משפחה</label>
            <input className="input" value={last} onChange={(e) => setLast(e.target.value)} autoComplete="off" />
          </div>
        </div>
      </section>

      <section className="card space-y-3">
        <h2 className="font-medium">מה לתכנן</h2>
        <div className="grid grid-cols-3 gap-1 bg-slate-100 rounded-xl p-1 text-sm">
          {(['upper', 'lower', 'both'] as Jaw[]).map((j) => (
            <button key={j} type="button" onClick={() => setJaw(j)} className={`py-2 rounded-lg ${jaw === j ? 'bg-white shadow font-medium' : ''}`}>
              {j === 'upper' ? 'עליונה' : j === 'lower' ? 'תחתונה' : 'שתיהן'}
            </button>
          ))}
        </div>
        <p className="text-sm text-slate-500">סמנו את אתרי השתלים המבוקשים (לא חובה):</p>
        <ToothChart value={sites} onChange={setSites} jaw={jaw} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> דחוף
        </label>
        <div>
          <label className="label">הערות ובקשות</label>
          <textarea className="input min-h-24" value={note} onChange={(e) => setNote(e.target.value)} placeholder="לדוגמה: מבקשים תכנון לשתל באזור 36, המטופל מעשן…" />
        </div>
      </section>

      <section className="card space-y-3">
        <h2 className="font-medium">קבצים</h2>
        <DropZone onFiles={(f) => setFiles((x) => [...x, ...f])} onFolder={(f) => setFolders((x) => [...x, f])} />
        {(files.length > 0 || folders.length > 0) && (
          <ul className="text-sm divide-y border rounded-xl">
            {files.map((f, i) => (
              <li key={i} className="flex justify-between px-3 py-2 gap-2">
                <span className="truncate ltr">{f.name}</span>
                <span className="text-slate-400 whitespace-nowrap">{formatBytes(f.size)} <button className="text-red-500 ms-2" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}>הסרה</button></span>
              </li>
            ))}
            {folders.map((f, i) => (
              <li key={'d' + i} className="flex justify-between px-3 py-2 gap-2">
                <span>📁 תיקייה · {f.length} קבצים (תיארז אוטומטית)</span>
                <span className="text-slate-400 whitespace-nowrap">{formatBytes(f.reduce((s, x) => s + x.size, 0))} <button className="text-red-500 ms-2" onClick={() => setFolders((x) => x.filter((_, j) => j !== i))}>הסרה</button></span>
              </li>
            ))}
          </ul>
        )}
        <div>
          <label className="label">קישור להורדה ממכון הדימות (אם יש)</label>
          <input className="input ltr" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" inputMode="url" />
        </div>
      </section>

      {error && <p className="text-red-600 text-sm">{error}</p>}
      <div className="sticky bottom-3">
        <button className="btn-primary w-full !py-3 text-base shadow-lg" disabled={!valid || busy} onClick={submit}>
          {busy ? 'שולח…' : 'שליחת המקרה'}
        </button>
        {!valid && <p className="text-center text-xs text-slate-500 mt-1">יש למלא שם פרטי ושם משפחה</p>}
      </div>
    </div>
  );
}
