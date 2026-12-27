import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { UploadTray } from './ui';

export default function Layout({ children }: { children: ReactNode }) {
  const { profile, isAdmin, logout } = useAuth();
  const link = ({ isActive }: { isActive: boolean }) => `px-3 py-1.5 rounded-lg text-sm ${isActive ? 'bg-white/20 font-medium' : 'hover:bg-white/10'}`;
  return (
    <div className="min-h-screen pb-24">
      <header className="bg-brand-700 text-white sticky top-0 z-30 shadow" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="max-w-6xl mx-auto px-3 sm:px-4 h-14 flex items-center gap-2">
          <Link to="/" className="flex items-center gap-2 font-bold me-2">
            <img src="/icon-192.png" className="w-8 h-8 rounded-lg" alt="" />
            <span className="hidden sm:inline">תכנון שתלים</span>
          </Link>
          <nav className="flex gap-1 overflow-x-auto">
            <NavLink to="/" end className={link}>{isAdmin ? 'תיבת מקרים' : 'המקרים שלנו'}</NavLink>
            {isAdmin && <NavLink to="/clinics" className={link}>מרפאות</NavLink>}
            {profile?.role === 'clinicManager' && <NavLink to="/team" className={link}>צוות</NavLink>}
          </nav>
          <div className="ms-auto flex items-center gap-2 text-sm">
            <span className="hidden md:inline opacity-80">{profile?.displayName}</span>
            <button onClick={logout} className="px-2 py-1 rounded-lg hover:bg-white/10">יציאה</button>
          </div>
        </div>
      </header>
      <InstallBanner />
      <main className="max-w-6xl mx-auto p-3 sm:p-4">{children}</main>
      <UploadTray />
    </div>
  );
}

function InstallBanner() {
  const [deferred, setDeferred] = useState<any>(null);
  const [dismissed, setDismissed] = useState(() => localStorage.getItem('installDismissed') === '1');
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);

  useEffect(() => {
    const h = (e: Event) => {
      e.preventDefault();
      setDeferred(e);
    };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);

  if (standalone || dismissed || (!deferred && !isIos)) return null;
  const close = () => {
    localStorage.setItem('installDismissed', '1');
    setDismissed(true);
  };
  return (
    <div className="bg-amber-50 border-b border-amber-200 text-sm">
      <div className="max-w-6xl mx-auto px-4 py-2 flex items-center gap-3">
        {deferred ? (
          <>
            <span>התקינו את האפליקציה למסך הבית לגישה מהירה</span>
            <button className="btn-primary !py-1" onClick={async () => { deferred.prompt(); await deferred.userChoice; setDeferred(null); }}>התקנה</button>
          </>
        ) : (
          <span>
            להתקנה באייפון: לחצו על <b>שיתוף</b> <span aria-hidden>⬆️</span> בתחתית Safari ← <b>הוספה למסך הבית</b> ← <b>הוסף</b>
          </span>
        )}
        <button className="ms-auto text-slate-500" onClick={close} aria-label="סגירה">×</button>
      </div>
    </div>
  );
}
