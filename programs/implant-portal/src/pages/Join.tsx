import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../auth/AuthProvider';
import type { Invite } from '../types';
import Login from './Login';

export default function Join() {
  const { inviteId = '' } = useParams();
  const { user, profile, isAdmin, loading } = useAuth();
  const navigate = useNavigate();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [problem, setProblem] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    getDoc(doc(db, 'invites', inviteId))
      .then((snap) => {
        if (!snap.exists()) return setProblem('ההזמנה לא נמצאה. בקשו קישור חדש.');
        const inv = { id: snap.id, ...(snap.data() as Omit<Invite, 'id'>) };
        if (!inv.active || inv.expiresAt.toMillis() < Date.now()) return setProblem('תוקף ההזמנה פג. בקשו קישור חדש.');
        setInvite(inv);
      })
      .catch(() => setProblem('לא ניתן לקרוא את ההזמנה.'));
  }, [user, inviteId]);

  useEffect(() => {
    if (user?.displayName) setName(user.displayName);
  }, [user]);

  if (loading) return <div className="p-8 text-center">טוען…</div>;
  if (!user) return <Login title="הוזמנתם להצטרף למערכת תכנון השתלים" />;
  if (profile || isAdmin) return <Navigate to="/" replace />;

  const join = async () => {
    if (!invite || name.trim().length < 2) return;
    setBusy(true);
    try {
      await setDoc(doc(db, 'users', user.uid), {
        role: invite.role,
        clinicId: invite.clinicId,
        displayName: name.trim(),
        email: user.email ?? null,
        phone: user.phoneNumber ?? null,
        inviteId: invite.id,
        createdAt: serverTimestamp()
      });
      navigate('/', { replace: true });
    } catch (e: any) {
      setProblem('ההצטרפות נכשלה: ' + (e?.code || e?.message));
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="card w-full max-w-sm space-y-4">
        {problem && <p className="text-red-600">{problem}</p>}
        {!problem && !invite && <p>טוען הזמנה…</p>}
        {invite && (
          <>
            <h1 className="text-lg font-bold">הצטרפות ל{invite.clinicName}</h1>
            <p className="text-sm text-slate-600">
              תפקיד: {invite.role === 'clinicManager' ? 'מנהל/ת מרפאה' : 'צוות מרפאה'}
            </p>
            <label className="label">שם מלא (יוצג לד"ר יגודייב)</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="לדוגמה: ד״ר רונית כהן" />
            <button className="btn-primary w-full" disabled={busy || name.trim().length < 2} onClick={join}>
              {busy ? 'מצטרף…' : 'הצטרפות'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
