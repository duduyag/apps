import { useEffect, useState } from 'react';
import { addDoc, collection, doc, onSnapshot, orderBy, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import type { Clinic, UserProfile } from '../types';
import InviteBox from '../components/InviteBox';
import { Empty } from '../components/ui';

export default function Clinics() {
  const [clinics, setClinics] = useState<Clinic[] | null>(null);
  const [name, setName] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(
    () => onSnapshot(query(collection(db, 'clinics'), orderBy('name')), (s) => setClinics(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Clinic, 'id'>) })))),
    []
  );

  const create = async () => {
    if (name.trim().length < 2) return;
    const r = await addDoc(collection(db, 'clinics'), { name: name.trim(), createdAt: serverTimestamp() });
    setName('');
    setOpen(r.id);
  };

  return (
    <div className="space-y-4 max-w-3xl">
      <h1 className="text-xl font-bold">מרפאות</h1>
      <div className="card flex gap-2">
        <input className="input" placeholder="שם המרפאה החדשה" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} />
        <button className="btn-primary whitespace-nowrap" onClick={create}>+ הוספה</button>
      </div>
      {!clinics && <Empty>טוען…</Empty>}
      {clinics && !clinics.length && <Empty>עדיין אין מרפאות. הוסיפו את מרפאת הפיילוט.</Empty>}
      {clinics?.map((c) => (
        <div key={c.id} className="card space-y-3">
          <button className="w-full flex justify-between items-center" onClick={() => setOpen(open === c.id ? null : c.id)}>
            <span className="font-medium text-lg">{c.name}</span>
            <span>{open === c.id ? '▾' : '◂'}</span>
          </button>
          {open === c.id && (
            <>
              <InviteBox clinicId={c.id} clinicName={c.name} allowManager />
              <Members clinicId={c.id} canDisable />
            </>
          )}
        </div>
      ))}
    </div>
  );
}

export function Members({ clinicId, canDisable }: { clinicId: string; canDisable: boolean }) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  useEffect(
    () =>
      onSnapshot(query(collection(db, 'users'), where('clinicId', '==', clinicId), orderBy('createdAt')), (s) =>
        setUsers(s.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<UserProfile, 'uid'>) })))
      ),
    [clinicId]
  );
  if (!users.length) return <p className="text-sm text-slate-500">עדיין אין משתמשים במרפאה.</p>;
  return (
    <div>
      <h3 className="text-sm font-medium mb-2">משתמשים ({users.length})</h3>
      <ul className="divide-y border rounded-xl text-sm">
        {users.map((u) => (
          <li key={u.uid} className={`p-3 flex flex-wrap items-center gap-2 ${u.disabled ? 'opacity-50' : ''}`}>
            <span className="font-medium">{u.displayName}</span>
            <span className="text-xs text-slate-500">{u.role === 'clinicManager' ? 'מנהל/ת' : 'צוות'}</span>
            <span className="text-xs text-slate-400 ltr">{u.email || u.phone}</span>
            {canDisable && (
              <button className="ms-auto text-xs text-red-600" onClick={() => updateDoc(doc(db, 'users', u.uid), { disabled: !u.disabled })}>
                {u.disabled ? 'הפעלה מחדש' : 'חסימת גישה'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
