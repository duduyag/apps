import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../auth/AuthProvider';
import type { Case, CaseStatus } from '../types';
import { Empty, StatusBadge } from '../components/ui';
import { JAW_LABEL, formatDate } from '../lib/format';

type Tab = 'mine' | 'theirs' | 'active' | 'closed' | 'all';
const MY_TURN: CaseStatus[] = ['new', 'received', 'in_planning', 'changes_requested'];
const THEIR_TURN: CaseStatus[] = ['waiting_info', 'plan_ready'];

export default function CaseList() {
  const { profile, isAdmin } = useAuth();
  const [cases, setCases] = useState<Case[] | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>(isAdmin ? 'mine' : 'active');
  const [search, setSearch] = useState('');
  const [clinic, setClinic] = useState('');

  useEffect(() => {
    if (!profile && !isAdmin) return;
    const base = collection(db, 'cases');
    const q = isAdmin
      ? query(base, orderBy('updatedAt', 'desc'), limit(500))
      : query(base, where('clinicId', '==', profile!.clinicId), orderBy('updatedAt', 'desc'), limit(500));
    return onSnapshot(
      q,
      (snap) => setCases(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Case, 'id'>) }))),
      (e) => setError(e.code)
    );
  }, [profile, isAdmin]);

  const clinics = useMemo(() => Array.from(new Map((cases || []).map((c) => [c.clinicId, c.clinicName])).entries()), [cases]);

  const shown = useMemo(() => {
    let list = cases || [];
    if (tab === 'mine') list = list.filter((c) => (isAdmin ? MY_TURN : THEIR_TURN).includes(c.status));
    if (tab === 'theirs') list = list.filter((c) => (isAdmin ? THEIR_TURN : MY_TURN).includes(c.status));
    if (tab === 'active') list = list.filter((c) => c.status !== 'approved');
    if (tab === 'closed') list = list.filter((c) => c.status === 'approved');
    if (clinic) list = list.filter((c) => c.clinicId === clinic);
    const s = search.trim();
    if (s) list = list.filter((c) => `${c.patientFirstName} ${c.patientLastName} ${c.clinicName} ${c.sites.join(' ')}`.includes(s));
    return list;
  }, [cases, tab, clinic, search, isAdmin]);

  const count = (t: Tab) => {
    const l = cases || [];
    if (t === 'mine') return l.filter((c) => (isAdmin ? MY_TURN : THEIR_TURN).includes(c.status)).length;
    if (t === 'theirs') return l.filter((c) => (isAdmin ? THEIR_TURN : MY_TURN).includes(c.status)).length;
    return null;
  };

  const tabs: [Tab, string][] = isAdmin
    ? [['mine', 'ממתינים לי'], ['theirs', 'ממתינים למרפאה'], ['active', 'כל הפעילים'], ['closed', 'סגורים'], ['all', 'הכול']]
    : [['active', 'פעילים'], ['mine', 'דורשים תגובה'], ['closed', 'סגורים'], ['all', 'הכול']];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold">{isAdmin ? 'תיבת מקרים' : 'המקרים של המרפאה'}</h1>
        {!isAdmin && (
          <Link to="/cases/new" className="btn-primary ms-auto">+ מקרה חדש</Link>
        )}
      </div>

      <div className="flex gap-1 overflow-x-auto pb-1">
        {tabs.map(([t, label]) => (
          <button key={t} onClick={() => setTab(t)} className={`px-3 py-1.5 rounded-full text-sm whitespace-nowrap border ${tab === t ? 'bg-brand-700 text-white border-brand-700' : 'bg-white border-slate-200'}`}>
            {label}
            {count(t) ? <span className="ms-1 inline-block min-w-5 rounded-full bg-red-500 text-white text-[11px] px-1">{count(t)}</span> : null}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <input className="input flex-1 min-w-48" placeholder="חיפוש לפי שם מטופל, מרפאה או שן…" value={search} onChange={(e) => setSearch(e.target.value)} />
        {isAdmin && clinics.length > 1 && (
          <select className="input w-auto" value={clinic} onChange={(e) => setClinic(e.target.value)}>
            <option value="">כל המרפאות</option>
            {clinics.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        )}
      </div>

      {error && <p className="text-red-600 text-sm">שגיאה בטעינה: {error}</p>}
      {!cases && !error && <Empty>טוען…</Empty>}
      {cases && !shown.length && <Empty>{isAdmin ? 'אין מקרים כאן כרגע' : 'אין מקרים. לחצו על "מקרה חדש" כדי לשלוח מקרה ראשון.'}</Empty>}

      <ul className="space-y-2">
        {shown.map((c) => {
          const unread = isAdmin ? c.adminUnread : c.clinicUnread;
          return (
            <li key={c.id}>
              <Link to={`/cases/${c.id}`} className={`card !p-3 sm:!p-4 flex items-center gap-3 hover:border-brand-500 ${unread ? 'border-brand-500 border-s-4' : ''}`}>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`font-medium ${unread ? 'font-bold' : ''}`}>{c.patientFirstName} {c.patientLastName}</span>
                    {c.urgent && <span className="text-xs text-red-600 font-medium">דחוף</span>}
                    {unread && <span className="w-2 h-2 rounded-full bg-brand-500" aria-label="עדכון חדש" />}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 truncate">
                    {isAdmin && <>{c.clinicName} · </>}
                    {JAW_LABEL[c.jaw]}
                    {c.sites.length > 0 && <> · שיניים {c.sites.join(', ')}</>}
                  </div>
                </div>
                <div className="text-end space-y-1">
                  <StatusBadge status={c.status} />
                  <div className="text-[11px] text-slate-400">{formatDate(c.updatedAt)}</div>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
