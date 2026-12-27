import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  RecaptchaVerifier,
  sendSignInLinkToEmail,
  signInWithPhoneNumber,
  type ConfirmationResult
} from 'firebase/auth';
import { auth } from '../firebase';
import { normalizeIsraeliPhone } from '../lib/format';

export const EMAIL_KEY = 'emailForSignIn';
export const NEXT_KEY = 'nextAfterSignIn';

export default function Login({ title }: { title?: string }) {
  const location = useLocation();
  const next = location.pathname === '/login' ? new URLSearchParams(location.search).get('next') || '/' : location.pathname + location.search;
  const [method, setMethod] = useState<'phone' | 'email'>('phone');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirmation = useRef<ConfirmationResult | null>(null);
  const verifier = useRef<RecaptchaVerifier | null>(null);

  useEffect(() => () => verifier.current?.clear(), []);

  const sendEmail = async () => {
    setError('');
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError('כתובת דוא"ל לא תקינה');
    setBusy(true);
    try {
      await sendSignInLinkToEmail(auth, email.trim(), {
        url: window.location.origin + '/finish-login',
        handleCodeInApp: true
      });
      localStorage.setItem(EMAIL_KEY, email.trim());
      localStorage.setItem(NEXT_KEY, next);
      setSent(true);
    } catch (e: any) {
      setError('שליחת הקישור נכשלה: ' + (e?.code || e?.message));
    } finally {
      setBusy(false);
    }
  };

  const sendSms = async () => {
    setError('');
    const normalized = normalizeIsraeliPhone(phone);
    if (!normalized) return setError('מספר טלפון לא תקין. לדוגמה: 050-1234567');
    setBusy(true);
    try {
      if (!verifier.current) verifier.current = new RecaptchaVerifier(auth, 'recaptcha-box', { size: 'invisible' });
      confirmation.current = await signInWithPhoneNumber(auth, normalized, verifier.current);
      setSent(true);
    } catch (e: any) {
      verifier.current?.clear();
      verifier.current = null;
      setError('שליחת הקוד נכשלה: ' + (e?.code || e?.message));
    } finally {
      setBusy(false);
    }
  };

  const confirmSms = async () => {
    setError('');
    setBusy(true);
    try {
      await confirmation.current?.confirm(code.trim());
      // AuthProvider takes over after sign-in; the current route re-renders
    } catch {
      setError('הקוד שגוי או שפג תוקפו');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="card w-full max-w-sm space-y-5">
        <div className="text-center space-y-1">
          <img src="/icon-192.png" alt="" className="w-16 h-16 mx-auto rounded-2xl" />
          <h1 className="text-xl font-bold text-brand-700">{title || 'כניסה למערכת תכנון השתלים'}</h1>
          <p className="text-sm text-slate-500">ללא סיסמה – קוד חד-פעמי לטלפון או קישור לדוא"ל</p>
        </div>

        {!sent && (
          <div className="grid grid-cols-2 gap-1 bg-slate-100 rounded-xl p-1 text-sm">
            <button className={`py-2 rounded-lg ${method === 'phone' ? 'bg-white shadow font-medium' : ''}`} onClick={() => setMethod('phone')}>
              טלפון (SMS)
            </button>
            <button className={`py-2 rounded-lg ${method === 'email' ? 'bg-white shadow font-medium' : ''}`} onClick={() => setMethod('email')}>
              דוא"ל
            </button>
          </div>
        )}

        {method === 'phone' && !sent && (
          <div className="space-y-3">
            <label className="label">מספר טלפון נייד</label>
            <input className="input ltr" inputMode="tel" placeholder="050-1234567" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <button className="btn-primary w-full" disabled={busy} onClick={sendSms}>
              {busy ? 'שולח…' : 'שלחו לי קוד'}
            </button>
          </div>
        )}
        {method === 'phone' && sent && (
          <div className="space-y-3">
            <label className="label">הקוד שקיבלתם ב-SMS</label>
            <input className="input ltr text-center tracking-widest text-lg" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
            <button className="btn-primary w-full" disabled={busy || code.length < 6} onClick={confirmSms}>
              {busy ? 'בודק…' : 'כניסה'}
            </button>
            <button className="text-sm text-brand-600 w-full" onClick={() => { setSent(false); setCode(''); }}>
              שינוי מספר / שליחה מחדש
            </button>
          </div>
        )}

        {method === 'email' && !sent && (
          <div className="space-y-3">
            <label className="label">כתובת דוא"ל</label>
            <input className="input ltr" type="email" inputMode="email" placeholder="name@clinic.co.il" value={email} onChange={(e) => setEmail(e.target.value)} />
            <button className="btn-primary w-full" disabled={busy} onClick={sendEmail}>
              {busy ? 'שולח…' : 'שלחו לי קישור כניסה'}
            </button>
          </div>
        )}
        {method === 'email' && sent && (
          <div className="rounded-xl bg-emerald-50 text-emerald-800 p-4 text-sm space-y-2">
            <p className="font-medium">נשלח קישור כניסה אל {email}</p>
            <p>פתחו את הדוא"ל באותו מכשיר ולחצו על הקישור. כדאי לבדוק גם בתיקיית הספאם.</p>
            <button className="text-brand-600" onClick={() => setSent(false)}>שליחה מחדש</button>
          </div>
        )}

        {error && <p className="text-sm text-red-600">{error}</p>}
        <div id="recaptcha-box" />
      </div>
    </div>
  );
}
