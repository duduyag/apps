import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../auth/AuthProvider';
import { useUploads } from '../lib/uploads';
import type { Case } from '../types';
import NewCase from './NewCase';
import { StatusBadge } from '../components/ui';

/** Landing page for files shared into the app from WhatsApp / Gallery (Android) */
export default function Share() {
  const { profile, isAdmin } = useAuth();
  const { uploadFiles } = useUploads();
  const navigate = useNavigate();
  const [files, setFiles] = useState<File[] | null>(null);
  const [cases, setCases] = useState<Case[]>([]);
  const [mode, setMode] = useState<'pick' | 'new'>('pick');

  useEffect(() => {
    (async () => {
      const cache = await caches.open('shared-files');
      const out: File[] = [];
      for (const req of await cache.keys()) {
        const res = await cache.match(req);
        if (!res) continue;
        const name = decodeURIComponent(res.headers.get('x-file-name') || 'file');
        out.push(new File([await res.blob()], name, { type: res.headers.get('content-type') || '' }));
        await cache.delete(req);
      }
      setFiles(out);
    })().catch(() => setFiles([]));
  }, []);

  useEffect(() => {
    if (!profile?.clinicId && !isAdmin) return;
    const base = collection(db, 'cases');
    const q = isAdmin ? query(base, orderBy('updatedAt', 'desc'), limit(30)) : query(base, where('clinicId', '==', profile!.clinicId), orderBy('updatedAt', 'desc'), limit(30));
    getDocs(q).then((s) => setCases(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Case, 'id'>) })).filter((c) => c.status !== 'approved')));
  }, [profile, isAdmin]);

  if (!files) return <p className="p-6">טוען קבצים…</p>;
  if (!files.length) return <p className="p-6">לא התקבלו קבצים. נסו לשתף שוב.</p>;
  if (mode === 'new') return <NewCase initialFiles={files} />;

  return (
    <div className="max-w-xl mx-auto space-y-4">
      <h1 className="text-xl font-bold">התקבלו {files.length} קבצים</h1>
      {!isAdmin && <button className="btn-primary w-full !py-3" onClick={() => setMode('new')}>+ מקרה חדש עם הקבצים</button>}
      <p className="text-sm text-slate-500">או הוסיפו למקרה קיים:</p>
      <ul className="space-y-2">
        {cases.map((c) => (
          <li key={c.id}>
            <button
              className="card w-full !p-3 flex justify-between items-center hover:border-brand-500"
              onClick={() => { uploadFiles(c.id, files); navigate(`/cases/${c.id}`); }}
            >
              <span>{c.patientFirstName} {c.patientLastName}</span>
              <StatusBadge status={c.status} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
