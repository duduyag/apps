import type { CaseStatus, Jaw } from '../types';
import type { Timestamp } from 'firebase/firestore';

export const STATUS_LABEL: Record<CaseStatus, string> = {
  new: 'חדש',
  received: 'התקבל',
  waiting_info: 'ממתין למידע',
  in_planning: 'בתכנון',
  plan_ready: 'תוכנית מוכנה',
  changes_requested: 'התבקשו שינויים',
  approved: 'אושר – סגור'
};

export const STATUS_COLOR: Record<CaseStatus, string> = {
  new: 'bg-blue-100 text-blue-800',
  received: 'bg-sky-100 text-sky-800',
  waiting_info: 'bg-amber-100 text-amber-800',
  in_planning: 'bg-violet-100 text-violet-800',
  plan_ready: 'bg-emerald-100 text-emerald-800',
  changes_requested: 'bg-orange-100 text-orange-800',
  approved: 'bg-slate-200 text-slate-700'
};

export const JAW_LABEL: Record<Jaw, string> = { upper: 'לסת עליונה', lower: 'לסת תחתונה', both: 'שתי הלסתות' };

export function formatDate(ts?: Timestamp | null, withTime = true): string {
  if (!ts) return '';
  const d = ts.toDate();
  const date = d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' });
  if (!withTime) return date;
  return date + ' ' + d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
}

export function formatBytes(n: number): string {
  if (n < 1024) return n + ' B';
  if (n < 1024 ** 2) return (n / 1024).toFixed(0) + ' KB';
  if (n < 1024 ** 3) return (n / 1024 ** 2).toFixed(1) + ' MB';
  return (n / 1024 ** 3).toFixed(2) + ' GB';
}

/** 050-1234567 / 0501234567 / +972501234567 → +972501234567 */
export function normalizeIsraeliPhone(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return /^\+\d{10,14}$/.test(digits) ? digits : null;
  if (digits.startsWith('972')) return '+' + digits;
  if (digits.startsWith('0') && digits.length === 10) return '+972' + digits.slice(1);
  return null;
}

export function safeFileName(name: string): string {
  return name.replace(/[\\/#?%*:|"<>]/g, '_').slice(0, 150) || 'file';
}

export const MAX_FILE_BYTES = 2 * 1024 ** 3; // 2 GB per file
