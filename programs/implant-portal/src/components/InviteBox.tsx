import { useEffect, useState } from 'react';
import { addDoc, collection, onSnapshot, orderBy, query, serverTimestamp, Timestamp, updateDoc, doc, where } from 'firebase/firestore';
import QRCode from 'qrcode';
import { db } from '../firebase';
import { useAuth } from '../auth/AuthProvider';
import type { Invite } from '../types';
import { formatDate } from '../lib/format';

/** Create and manage invite links (with QR code) for a clinic */
export default function InviteBox({ clinicId, clinicName, allowManager }: { clinicId: string; clinicName: string; allowManager: boolean }) {
  const { user } = useAuth();
  const [invites, setInvites] = useState<Invite[]>([]);
  const [role, setRole] = useState<'clinicManager' | 'clinicUser'>(allowManager ? 'clinicManager' : 'clinicUser');
  const [qr, setQr] = useState<{ id: string; data: string } | null>(null);

  useEffect(
    () =>
      onSnapshot(query(collection(db, 'invites'), where('clinicId', '==', clinicId), orderBy('createdAt', 'desc')), (s) =>
        setInvites(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Invite, 'id'>) })))
      ),
    [clinicId]
  );

  const link = (id: string) => `${window.location.origin}/join/${id}`;

  const create = async () => {
    if (!user) return;
    await addDoc(collection(db, 'invites'), {
      clinicId,
      clinicName,
      role,
      active: true,
      expiresAt: Timestamp.fromMillis(Date.now() + 14 * 24 * 3600 * 1000),
      createdBy: user.uid,
      createdAt: serverTimestamp()
    });
  };

  const showQr = async (id: string) => setQr({ id, data: await QRCode.toDataURL(link(id), { width: 280, margin: 1 }) });

  const share = async (inv: Invite) => {
    const text = `הוזמנתם להצטרף למערכת תכנון השתלים של ד"ר דודו יגודייב (${inv.clinicName}).\nלהצטרפות: ${link(inv.id)}`;
    if (navigator.share) await navigator.share({ text }).catch(() => {});
    else {
      await navigator.clipboard.writeText(text);
      alert('הקישור הועתק');
    }
  };

  const active = invites.filter((i) => i.active && i.expiresAt.toMillis() > Date.now());

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 items-center">
        {allowManager && (
          <select className="input !w-auto" value={role} onChange={(e) => setRole(e.target.value as any)}>
            <option value="clinicManager">מנהל/ת מרפאה</option>
            <option value="clinicUser">צוות מרפאה</option>
          </select>
        )}
        <button className="btn-primary" onClick={create}>+ קישור הזמנה חדש</button>
        <span className="text-xs text-slate-500">כל קישור תקף 14 יום ואפשר לשלוח אותו לכמה אנשים</span>
      </div>
      {active.length > 0 && (
        <ul className="divide-y border rounded-xl text-sm">
          {active.map((inv) => (
            <li key={inv.id} className="p-3 flex flex-wrap items-center gap-2">
              <span className="font-medium">{inv.role === 'clinicManager' ? 'מנהל/ת' : 'צוות'}</span>
              <span className="text-slate-400 text-xs">בתוקף עד {formatDate(inv.expiresAt, false)}</span>
              <div className="ms-auto flex gap-1">
                <button className="btn-secondary !py-1 !px-2 text-xs" onClick={() => share(inv)}>שיתוף / העתקה</button>
                <button className="btn-secondary !py-1 !px-2 text-xs" onClick={() => showQr(inv.id)}>QR</button>
                <button className="btn-secondary !py-1 !px-2 text-xs text-red-600" onClick={() => updateDoc(doc(db, 'invites', inv.id), { active: false })}>ביטול</button>
              </div>
              {qr?.id === inv.id && (
                <div className="w-full text-center pt-2">
                  <img src={qr.data} alt="QR" className="mx-auto" />
                  <p className="text-xs ltr break-all text-slate-500">{link(inv.id)}</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
