import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { collection, doc, getDoc, getDocs, orderBy, query } from 'firebase/firestore';
import { getBlob, ref } from 'firebase/storage';
import { db, storage } from '../firebase';
import type { Case, CaseFile, Message } from '../types';
import { JAW_LABEL, STATUS_LABEL, formatDate } from '../lib/format';
import { audit, isImage } from '../lib/files';

/** Printable treatment summary – "Save as PDF" from the print dialog, for long-term records */
export default function Summary() {
  const { caseId = '' } = useParams();
  const [c, setCase] = useState<Case | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [images, setImages] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<CaseFile[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      const cs = await getDoc(doc(db, 'cases', caseId));
      if (!cs.exists()) return;
      setCase({ id: cs.id, ...(cs.data() as Omit<Case, 'id'>) });
      const ms = await getDocs(query(collection(db, 'cases', caseId, 'messages'), orderBy('createdAt')));
      const msgs = ms.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Message, 'id'>) }));
      setMessages(msgs);
      const fs = await getDocs(query(collection(db, 'cases', caseId, 'files'), orderBy('uploadedAt')));
      const fl = fs.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CaseFile, 'id'>) }));
      setFiles(fl);
      const attached = new Set(msgs.flatMap((m) => m.attachments || []));
      const urls: Record<string, string> = {};
      for (const f of fl.filter((f) => attached.has(f.id) && isImage(f) && f.status === 'done')) {
        try {
          urls[f.id] = URL.createObjectURL(await getBlob(ref(storage, f.path)));
        } catch {
          /* skip */
        }
      }
      setImages(urls);
      setReady(true);
      audit('export', caseId);
    })();
  }, [caseId]);

  if (!c) return <p className="p-6">טוען…</p>;
  const visible = messages.filter((m) => m.type !== 'status');

  return (
    <div className="bg-white max-w-3xl mx-auto p-6 print:p-0 text-[14px] leading-relaxed">
      <div className="print:hidden flex gap-2 mb-4">
        <Link to={`/cases/${caseId}`} className="btn-secondary">→ חזרה</Link>
        <button className="btn-primary" disabled={!ready} onClick={() => window.print()}>🖨️ הדפסה / שמירה כ-PDF</button>
        {!ready && <span className="text-sm text-slate-500">טוען תמונות…</span>}
      </div>

      <header className="border-b-2 border-brand-700 pb-3 mb-4 flex justify-between items-end">
        <div>
          <h1 className="text-2xl font-bold text-brand-700">סיכום תכנון שתלים</h1>
          <p>ד"ר דודו יגודייב · מרפאת שיניים דודו וגיל יגודייב · סוקולוב 57 חולון · 03-5030483</p>
        </div>
        <p className="text-sm text-slate-500">הופק: {new Date().toLocaleDateString('he-IL')}</p>
      </header>

      <table className="w-full mb-4 text-sm">
        <tbody>
          <Row k="מטופל/ת" v={`${c.patientFirstName} ${c.patientLastName}`} />
          <Row k="מרפאה מפנה" v={`${c.clinicName} (${c.createdByName})`} />
          <Row k="תאריך פתיחה" v={formatDate(c.createdAt)} />
          <Row k="לסת" v={JAW_LABEL[c.jaw]} />
          {c.sites.length > 0 && <Row k="אתרים מבוקשים" v={c.sites.join(', ')} />}
          <Row k="סטטוס" v={STATUS_LABEL[c.status]} />
          <Row k="קבצים שהתקבלו" v={files.filter((f) => f.kind === 'upload').map((f) => f.name).join(', ') || '—'} />
        </tbody>
      </table>

      {c.note && (
        <section className="mb-4">
          <h2 className="font-bold mb-1">בקשת המרפאה</h2>
          <p className="whitespace-pre-wrap">{c.note}</p>
        </section>
      )}

      <section>
        <h2 className="font-bold mb-2">התכתבות ותוכנית</h2>
        {visible.map((m) => (
          <div key={m.id} className="mb-4 break-inside-avoid">
            <p className="text-xs text-slate-500">{m.authorName} · {formatDate(m.createdAt)}</p>
            {m.text && <p className="whitespace-pre-wrap">{m.text}</p>}
            {(m.attachments || []).filter((id) => images[id]).map((id) => (
              <img key={id} src={images[id]} alt="" className="max-w-full my-2 border break-inside-avoid" />
            ))}
          </div>
        ))}
      </section>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <tr className="border-b">
      <td className="py-1 pe-4 text-slate-500 whitespace-nowrap align-top">{k}</td>
      <td className="py-1">{v}</td>
    </tr>
  );
}
