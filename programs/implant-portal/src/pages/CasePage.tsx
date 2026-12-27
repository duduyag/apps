import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch
} from 'firebase/firestore';
import { deleteObject, getBlob, ref } from 'firebase/storage';
import { db, storage } from '../firebase';
import { useAuth } from '../auth/AuthProvider';
import { useUploads } from '../lib/uploads';
import type { Case, CaseFile, CaseStatus, Message, MessageType } from '../types';
import { DropZone, Empty, Modal, StatusBadge } from '../components/ui';
import ToothChart from '../components/ToothChart';
import { JAW_LABEL, STATUS_LABEL, formatBytes, formatDate } from '../lib/format';
import { audit, downloadFile, fetchFileBlob, isImage, isPdf } from '../lib/files';
import Planner from '../components/Planner';

const DEFAULT_SNIPPETS = [
  'מומלץ הרמת סינוס לפני השתלה.',
  'גובה העצם מאפשר שתל באורך 10 מ"מ.',
  'יש לשמור מרחק בטחון מהעצב התחתון.',
  'מומלץ השתלה מיידית לאחר עקירה.',
  'נדרשת השתלת עצם (GBR) באזור.'
];

export default function CasePage() {
  const { caseId = '' } = useParams();
  const { user, profile, isAdmin } = useAuth();
  const { uploadFiles, uploadFolder } = useUploads();
  const [c, setCase] = useState<Case | null | undefined>(undefined);
  const [files, setFiles] = useState<CaseFile[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [plannerFile, setPlannerFile] = useState<CaseFile | null>(null);
  const [preview, setPreview] = useState<{ file: CaseFile; url: string } | null>(null);
  const markedRead = useRef(false);

  useEffect(() => {
    const u1 = onSnapshot(
      doc(db, 'cases', caseId),
      (s) => setCase(s.exists() ? ({ id: s.id, ...(s.data() as Omit<Case, 'id'>) }) : null),
      () => setCase(null)
    );
    const u2 = onSnapshot(query(collection(db, 'cases', caseId, 'files'), orderBy('uploadedAt', 'asc')), (s) =>
      setFiles(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CaseFile, 'id'>) })))
    );
    const u3 = onSnapshot(query(collection(db, 'cases', caseId, 'messages'), orderBy('createdAt', 'asc')), (s) =>
      setMessages(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Message, 'id'>) })))
    );
    return () => { u1(); u2(); u3(); };
  }, [caseId]);

  // Mark as read; the admin opening a new case moves it to "received"
  useEffect(() => {
    if (!c || markedRead.current) return;
    markedRead.current = true;
    if (isAdmin) {
      const p: Record<string, unknown> = { adminUnread: false };
      if (c.status === 'new') {
        p.status = 'received';
        p.clinicUnread = true;
        p.updatedAt = serverTimestamp();
      }
      updateDoc(doc(db, 'cases', caseId), p).catch(() => {});
    } else if (c.clinicUnread) {
      updateDoc(doc(db, 'cases', caseId), { clinicUnread: false }).catch(() => {});
    }
  }, [c, isAdmin, caseId]);

  const uploads = files.filter((f) => f.kind === 'upload');
  const plans = files.filter((f) => f.kind === 'plan');
  const sentPlanIds = useMemo(() => new Set(messages.flatMap((m) => m.attachments || [])), [messages]);
  const draftPlans = plans.filter((p) => !sentPlanIds.has(p.id) && p.status === 'done');
  const fileById = useMemo(() => new Map(files.map((f) => [f.id, f])), [files]);

  if (c === undefined) return <Empty>טוען…</Empty>;
  if (c === null) return <Empty>המקרה לא נמצא או שאין לכם הרשאה לצפות בו.</Empty>;

  const send = async (type: MessageType, text: string, attachments: string[], newStatus?: CaseStatus) => {
    if (!user) return;
    const batch = writeBatch(db);
    batch.set(doc(collection(db, 'cases', caseId, 'messages')), {
      type,
      text,
      attachments,
      authorUid: user.uid,
      authorName: profile?.displayName || '',
      authorIsAdmin: isAdmin,
      createdAt: serverTimestamp()
    });
    batch.update(doc(db, 'cases', caseId), {
      updatedAt: serverTimestamp(),
      ...(isAdmin ? { clinicUnread: true, adminUnread: false } : { adminUnread: true, clinicUnread: false }),
      ...(newStatus ? { status: newStatus } : {})
    });
    await batch.commit();
  };

  const setStatus = async (s: CaseStatus) => {
    await send('status', `הסטטוס שונה ל"${STATUS_LABEL[s]}"`, [], s);
  };

  const openPreview = async (f: CaseFile) => {
    try {
      const blob = await fetchFileBlob(caseId, f);
      setPreview({ file: f, url: URL.createObjectURL(blob) });
    } catch (e: any) {
      alert('לא ניתן לפתוח את הקובץ: ' + (e?.code || e?.message));
    }
  };

  const removeFile = async (f: CaseFile) => {
    if (!confirm(`למחוק לצמיתות את "${f.name}"? לא ניתן לשחזר.`)) return;
    if (f.path) await deleteObject(ref(storage, f.path)).catch(() => {});
    await deleteDoc(doc(db, 'cases', caseId, 'files', f.id));
    audit('delete', caseId, f.id);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-sm">
        <Link to="/" className="text-brand-600">→ חזרה לרשימה</Link>
      </div>

      {/* Header */}
      <section className="card space-y-3">
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex-1 min-w-0">
            <h1 className="text-xl font-bold">
              {c.patientFirstName} {c.patientLastName}
              {c.urgent && <span className="ms-2 text-sm text-red-600">דחוף</span>}
            </h1>
            <p className="text-sm text-slate-500">
              {c.clinicName} · נשלח ע"י {c.createdByName} · {formatDate(c.createdAt)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge status={c.status} />
            {isAdmin && (
              <select className="input !w-auto !py-1 text-sm" value={c.status} onChange={(e) => setStatus(e.target.value as CaseStatus)}>
                {(Object.keys(STATUS_LABEL) as CaseStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            )}
          </div>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-2 text-sm">
            <p><span className="text-slate-500">לסת: </span>{JAW_LABEL[c.jaw]}</p>
            {c.note && <p className="whitespace-pre-wrap bg-slate-50 rounded-xl p-3">{c.note}</p>}
            {c.imagingLink && (
              <p>
                <span className="text-slate-500">קישור ממכון הדימות: </span>
                <a href={c.imagingLink} target="_blank" rel="noopener noreferrer" className="text-brand-600 underline ltr break-all">{c.imagingLink}</a>
              </p>
            )}
            {isAdmin && (
              <Link to={`/cases/${caseId}/summary`} className="btn-secondary !py-1 text-sm">🖨️ סיכום טיפול (PDF)</Link>
            )}
          </div>
          {c.sites.length > 0 && <ToothChart value={c.sites} jaw={c.jaw} readOnly />}
        </div>
      </section>

      <div className="grid lg:grid-cols-5 gap-4">
        {/* Files */}
        <section className="lg:col-span-2 space-y-3">
          <div className="card space-y-3">
            <h2 className="font-medium">קבצים ({uploads.length})</h2>
            {!uploads.length && <p className="text-sm text-slate-500">עדיין לא הועלו קבצים.</p>}
            <ul className="divide-y">
              {uploads.map((f) => (
                <li key={f.id} className="py-2 flex items-center gap-2 text-sm">
                  <span className="text-lg" aria-hidden>{isImage(f) ? '🖼️' : isPdf(f) ? '📄' : /\.zip$/i.test(f.name) ? '🗜️' : '📦'}</span>
                  <div className="flex-1 min-w-0">
                    <button className="truncate ltr block max-w-full text-start hover:text-brand-600" disabled={f.status !== 'done'} onClick={() => (isImage(f) || isPdf(f) ? openPreview(f) : downloadFile(caseId, f))}>
                      {f.name}
                    </button>
                    <div className="text-[11px] text-slate-400">
                      {formatBytes(f.size)} · {f.uploadedByName} · {formatDate(f.uploadedAt)}
                      {f.status === 'uploading' && <span className="text-amber-600"> · בהעלאה…</span>}
                      {f.status === 'failed' && <span className="text-red-600"> · ההעלאה נכשלה</span>}
                    </div>
                  </div>
                  {f.status === 'done' && (
                    <div className="flex gap-1">
                      {isAdmin && (isImage(f) || isPdf(f)) && (
                        <button className="btn-secondary !px-2 !py-1 text-xs" onClick={() => setPlannerFile(f)} title="תכנון">✏️ תכנון</button>
                      )}
                      <button className="btn-secondary !px-2 !py-1 text-xs" onClick={() => downloadFile(caseId, f)} title="הורדה">⬇</button>
                      {isAdmin && <button className="btn-secondary !px-2 !py-1 text-xs text-red-600" onClick={() => removeFile(f)} title="מחיקה">🗑</button>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <DropZone compact onFiles={(fl) => uploadFiles(caseId, fl)} onFolder={(fl) => uploadFolder(caseId, fl)} />
          </div>
        </section>

        {/* Thread */}
        <section className="lg:col-span-3 card flex flex-col">
          <h2 className="font-medium mb-3">התכתבות ותוכנית</h2>
          <div className="space-y-3 flex-1">
            {!messages.length && <p className="text-sm text-slate-500">אין עדיין הודעות.</p>}
            {messages.map((m) => (
              <MessageBubble key={m.id} m={m} mine={m.authorUid === user?.uid} fileById={fileById} onOpen={openPreview} caseId={caseId} />
            ))}
          </div>
          <Composer
            isAdmin={isAdmin}
            status={c.status}
            draftPlans={draftPlans}
            onSend={send}
            onDropPlan={async (id) => {
              const f = fileById.get(id);
              if (f) await removeFile(f);
            }}
          />
        </section>
      </div>

      <Modal open={!!plannerFile} onClose={() => setPlannerFile(null)} title={`תכנון – ${plannerFile?.name || ''}`} wide>
        {plannerFile && (
          <Planner
            caseId={caseId}
            file={plannerFile}
            onExport={async (png) => {
              await uploadFiles(caseId, [png], 'plan');
            }}
            onClose={() => setPlannerFile(null)}
          />
        )}
      </Modal>

      <Modal open={!!preview} onClose={() => { if (preview) URL.revokeObjectURL(preview.url); setPreview(null); }} title={preview?.file.name || ''} wide>
        {preview && (isPdf(preview.file) ? (
          <iframe src={preview.url} className="w-full h-[75vh] rounded-xl border" title={preview.file.name} />
        ) : (
          <img src={preview.url} alt="" className="max-w-full mx-auto" />
        ))}
        {preview && (
          <div className="flex gap-2 mt-3">
            <button className="btn-secondary" onClick={() => downloadFile(caseId, preview.file)}>⬇ הורדה</button>
            {isAdmin && (
              <button className="btn-primary" onClick={() => { const f = preview.file; URL.revokeObjectURL(preview.url); setPreview(null); setPlannerFile(f); }}>✏️ פתיחה בכלי התכנון</button>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function MessageBubble({ m, mine, fileById, onOpen, caseId }: { m: Message; mine: boolean; fileById: Map<string, CaseFile>; onOpen: (f: CaseFile) => void; caseId: string }) {
  if (m.type === 'status') {
    return <div className="text-center text-xs text-slate-400">{m.text} · {formatDate(m.createdAt)}</div>;
  }
  const tag: Partial<Record<MessageType, string>> = {
    plan: '📋 תוכנית טיפול',
    request_info: '❓ בקשת מידע נוסף',
    info_added: '✅ המידע הושלם',
    approved: '👍 התוכנית אושרה',
    changes_requested: '✏️ התבקשו שינויים'
  };
  return (
    <div className={`flex ${mine ? 'justify-start' : 'justify-end'}`}>
      <div className={`max-w-[90%] rounded-2xl px-4 py-2.5 ${m.type === 'plan' ? 'bg-emerald-50 border border-emerald-200' : mine ? 'bg-brand-50' : 'bg-slate-100'}`}>
        <div className="text-[11px] text-slate-500 mb-1">{m.authorName} · {formatDate(m.createdAt)}</div>
        {tag[m.type] && <div className="text-sm font-medium mb-1">{tag[m.type]}</div>}
        {m.text && <p className="whitespace-pre-wrap text-sm leading-relaxed">{m.text}</p>}
        {m.attachments?.length > 0 && (
          <div className="grid grid-cols-2 gap-2 mt-2">
            {m.attachments.map((id) => {
              const f = fileById.get(id);
              return f ? <Thumb key={id} caseId={caseId} f={f} onOpen={onOpen} /> : <div key={id} className="text-xs text-slate-400">קובץ נמחק</div>;
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function Thumb({ caseId, f, onOpen }: { caseId: string; f: CaseFile; onOpen: (f: CaseFile) => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let u = '';
    if (f.status === 'done' && isImage(f) && f.size < 20 * 1024 * 1024) {
      getBlob(ref(storage, f.path)).then((b) => { u = URL.createObjectURL(b); setUrl(u); }).catch(() => {});
    }
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [caseId, f]);
  return (
    <button onClick={() => onOpen(f)} className="block rounded-xl overflow-hidden border bg-white aspect-video">
      {url ? <img src={url} alt={f.name} className="w-full h-full object-contain" /> : <span className="text-xs text-slate-400 p-2 block">{f.name}</span>}
    </button>
  );
}

function Composer({ isAdmin, status, draftPlans, onSend, onDropPlan }: {
  isAdmin: boolean;
  status: CaseStatus;
  draftPlans: CaseFile[];
  onSend: (type: MessageType, text: string, attachments: string[], s?: CaseStatus) => Promise<void>;
  onDropPlan: (id: string) => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [snippets, setSnippets] = useState<string[]>(DEFAULT_SNIPPETS);

  useEffect(() => {
    if (!isAdmin) return;
    getDoc(doc(db, 'adminSettings', 'snippets')).then((s) => { if (s.exists()) setSnippets((s.data().items as string[]) || DEFAULT_SNIPPETS); }).catch(() => {});
  }, [isAdmin]);

  const go = async (type: MessageType, s?: CaseStatus, attach: string[] = []) => {
    setBusy(true);
    try {
      await onSend(type, text.trim(), attach, s);
      setText('');
    } catch (e: any) {
      alert('השליחה נכשלה: ' + (e?.code || e?.message));
    } finally {
      setBusy(false);
    }
  };

  const saveSnippet = async () => {
    const t = text.trim();
    if (!t || snippets.includes(t)) return;
    const items = [...snippets, t];
    setSnippets(items);
    await setDoc(doc(db, 'adminSettings', 'snippets'), { items });
  };

  return (
    <div className="border-t mt-4 pt-3 space-y-2">
      {isAdmin && draftPlans.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {draftPlans.map((p) => (
            <span key={p.id} className="text-xs bg-emerald-50 border border-emerald-200 rounded-full px-2 py-1">
              🖼️ {p.name}
              <button className="ms-1 text-red-500" onClick={() => onDropPlan(p.id)} aria-label="הסרה">×</button>
            </span>
          ))}
        </div>
      )}
      {isAdmin && (
        <div className="flex gap-2 items-center">
          <select className="input !py-1 text-sm flex-1" value="" onChange={(e) => e.target.value && setText((t) => (t ? t + '\n' : '') + e.target.value)}>
            <option value="">הוספת משפט שמור…</option>
            {snippets.map((s, i) => <option key={i} value={s}>{s}</option>)}
          </select>
          <button className="text-xs text-brand-600 whitespace-nowrap" onClick={saveSnippet} title="שמירת הטקסט הנוכחי כמשפט קבוע">+ שמירת משפט</button>
        </div>
      )}
      <textarea className="input min-h-24" value={text} onChange={(e) => setText(e.target.value)} placeholder={isAdmin ? 'הסבר התוכנית בעברית…' : 'כתבו הודעה…'} />
      <div className="flex flex-wrap gap-2">
        {isAdmin ? (
          <>
            <button className="btn-primary" disabled={busy || (!text.trim() && !draftPlans.length)} onClick={() => go('plan', 'plan_ready', draftPlans.map((p) => p.id))}>
              📋 שליחת תוכנית{draftPlans.length ? ` (${draftPlans.length} תמונות)` : ''}
            </button>
            <button className="btn-secondary" disabled={busy || !text.trim()} onClick={() => go('request_info', 'waiting_info')}>❓ בקשת מידע</button>
            <button className="btn-secondary" disabled={busy || !text.trim()} onClick={() => go('message')}>הודעה</button>
          </>
        ) : (
          <>
            {status === 'plan_ready' && (
              <>
                <button className="btn-primary" disabled={busy} onClick={() => go('approved', 'approved')}>👍 אישור התוכנית</button>
                <button className="btn-secondary" disabled={busy || !text.trim()} onClick={() => go('changes_requested', 'changes_requested')}>✏️ בקשת שינוי</button>
              </>
            )}
            {status === 'waiting_info' && (
              <button className="btn-primary" disabled={busy} onClick={() => go('info_added', 'received')}>✅ הוספתי את המידע</button>
            )}
            <button className="btn-secondary" disabled={busy || !text.trim()} onClick={() => go('message')}>שליחת הודעה</button>
          </>
        )}
      </div>
      {!isAdmin && status === 'plan_ready' && <p className="text-xs text-slate-500">לבקשת שינוי – כתבו מה לשנות ולחצו "בקשת שינוי".</p>}
    </div>
  );
}
