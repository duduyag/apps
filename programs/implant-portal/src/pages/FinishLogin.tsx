import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { isSignInWithEmailLink, signInWithEmailLink } from 'firebase/auth';
import { auth } from '../firebase';
import { EMAIL_KEY, NEXT_KEY } from './Login';

export default function FinishLogin() {
  const navigate = useNavigate();
  const [needEmail, setNeedEmail] = useState(false);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');

  const finish = async (addr: string) => {
    try {
      await signInWithEmailLink(auth, addr, window.location.href);
      localStorage.removeItem(EMAIL_KEY);
      const next = localStorage.getItem(NEXT_KEY) || '/';
      localStorage.removeItem(NEXT_KEY);
      navigate(next, { replace: true });
    } catch (e: any) {
      setError('הקישור לא תקף או שפג תוקפו. נסו להיכנס מחדש. (' + (e?.code || '') + ')');
    }
  };

  useEffect(() => {
    if (!isSignInWithEmailLink(auth, window.location.href)) {
      navigate('/', { replace: true });
      return;
    }
    const stored = localStorage.getItem(EMAIL_KEY);
    if (stored) finish(stored);
    else setNeedEmail(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="card w-full max-w-sm space-y-4">
        {!needEmail && !error && <p className="text-center">מתחבר…</p>}
        {needEmail && (
          <>
            <p className="text-sm">הקישור נפתח במכשיר אחר. הקלידו שוב את כתובת הדוא"ל לאישור:</p>
            <input className="input ltr" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <button className="btn-primary w-full" onClick={() => finish(email.trim())}>אישור</button>
          </>
        )}
        {error && (
          <>
            <p className="text-sm text-red-600">{error}</p>
            <a className="btn-secondary w-full" href="/login">חזרה לכניסה</a>
          </>
        )}
      </div>
    </div>
  );
}
