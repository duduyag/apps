/**
 * Notifications for the implant planning portal.
 * - New case / clinic activity  -> Telegram message (and optional email) to Dr. Dudu
 * - Plan ready / info request / admin message -> email to the clinic's users
 * Notifications never include patient names – only the clinic, the case status and a link.
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import { logger } from 'firebase-functions';

initializeApp();
const db = getFirestore();

// Must match the Firestore database location chosen in SETUP.md
setGlobalOptions({ region: 'me-west1', maxInstances: 5 });

const APP_URL = defineString('APP_URL', { description: 'Public app address, e.g. https://my-project.web.app' });
const ADMIN_EMAIL = defineString('ADMIN_EMAIL', { default: '' });
const MAIL_FROM = defineString('MAIL_FROM', { default: 'Implant Planning <onboarding@resend.dev>' });
const TELEGRAM_CHAT_ID = defineString('TELEGRAM_CHAT_ID', { default: '' });
const RESEND_API_KEY = defineSecret('RESEND_API_KEY');
const TELEGRAM_BOT_TOKEN = defineSecret('TELEGRAM_BOT_TOKEN');

const STATUS_HE: Record<string, string> = {
  new: 'חדש',
  received: 'התקבל',
  waiting_info: 'ממתין למידע',
  in_planning: 'בתכנון',
  plan_ready: 'תוכנית מוכנה',
  changes_requested: 'התבקשו שינויים',
  approved: 'אושר'
};

async function telegram(text: string) {
  const token = TELEGRAM_BOT_TOKEN.value();
  const chat = TELEGRAM_CHAT_ID.value();
  if (!token || token === 'none' || !chat) return;
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true })
  });
  if (!res.ok) logger.warn('telegram failed', res.status, await res.text());
}

async function email(to: string[], subject: string, lines: string[], link: string) {
  const key = RESEND_API_KEY.value();
  const recipients = to.filter(Boolean);
  if (!key || key === 'none' || !recipients.length) return;
  const html = `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6">
    ${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('')}
    <p><a href="${link}" style="display:inline-block;background:#0f4c81;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none">פתיחת המקרה</a></p>
    <p style="color:#888;font-size:12px">הודעה אוטומטית ממערכת תכנון השתלים של ד"ר דודו יגודייב</p></div>`;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: MAIL_FROM.value(), to: recipients, subject, html })
  });
  if (!res.ok) logger.warn('email failed', res.status, await res.text());
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

async function clinicEmails(clinicId: string): Promise<string[]> {
  const snap = await db.collection('users').where('clinicId', '==', clinicId).get();
  return snap.docs.filter((d) => d.get('disabled') !== true).map((d) => d.get('email') as string).filter(Boolean);
}

const shortId = (id: string) => id.slice(0, 6).toUpperCase();

export const onCaseCreated = onDocumentCreated(
  { document: 'cases/{caseId}', secrets: [RESEND_API_KEY, TELEGRAM_BOT_TOKEN] },
  async (event) => {
    const c = event.data?.data();
    if (!c) return;
    const link = `${APP_URL.value()}/cases/${event.params.caseId}`;
    const text = `🦷 מקרה חדש מ${c.clinicName}${c.urgent ? ' (דחוף)' : ''}\nמקרה #${shortId(event.params.caseId)} · נשלח ע"י ${c.createdByName}\n${link}`;
    await Promise.all([
      telegram(text),
      email([ADMIN_EMAIL.value()], `מקרה חדש מ${c.clinicName}`, [`התקבל מקרה חדש מ${c.clinicName}.`, `מקרה #${shortId(event.params.caseId)}`], link)
    ]);
  }
);

export const onMessageCreated = onDocumentCreated(
  { document: 'cases/{caseId}/messages/{messageId}', secrets: [RESEND_API_KEY, TELEGRAM_BOT_TOKEN] },
  async (event) => {
    const m = event.data?.data();
    if (!m || m.type === 'status') return;
    const caseSnap = await db.doc(`cases/${event.params.caseId}`).get();
    const c = caseSnap.data();
    if (!c) return;
    const link = `${APP_URL.value()}/cases/${event.params.caseId}`;
    const ref = `מקרה #${shortId(event.params.caseId)}`;

    if (m.authorIsAdmin) {
      const subjects: Record<string, string> = {
        plan: 'תוכנית הטיפול מוכנה',
        request_info: 'ד"ר יגודייב מבקש מידע נוסף',
        message: 'הודעה חדשה מד"ר יגודייב'
      };
      const subject = `${subjects[m.type] || 'עדכון במקרה'} – ${ref}`;
      await email(await clinicEmails(c.clinicId), subject, [subjects[m.type] || 'יש עדכון במקרה.', `${ref} · סטטוס: ${STATUS_HE[c.status] || c.status}`], link);
    } else {
      const what: Record<string, string> = {
        approved: '👍 התוכנית אושרה',
        changes_requested: '✏️ התבקשו שינויים בתוכנית',
        info_added: '✅ המרפאה הוסיפה מידע',
        message: '💬 הודעה חדשה מהמרפאה'
      };
      const text = `${what[m.type] || 'עדכון'} – ${c.clinicName}\n${ref} · ${m.authorName}\n${link}`;
      await Promise.all([telegram(text), email([ADMIN_EMAIL.value()], `${what[m.type] || 'עדכון'} – ${c.clinicName}`, [text], link)]);
    }
  }
);
