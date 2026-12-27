import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth/AuthProvider';
import { firebaseConfigured } from './firebase';
import Layout from './components/Layout';
import Login from './pages/Login';
import FinishLogin from './pages/FinishLogin';
import Join from './pages/Join';
import CaseList from './pages/CaseList';
import NewCase from './pages/NewCase';
import CasePage from './pages/CasePage';
import Clinics from './pages/Clinics';
import Team from './pages/Team';
import Share from './pages/Share';
import Summary from './pages/Summary';

export default function App() {
  const { user, profile, isAdmin, loading, logout } = useAuth();
  const location = useLocation();

  if (!firebaseConfigured) {
    return (
      <div className="p-8 max-w-lg mx-auto card mt-10 space-y-2">
        <h1 className="font-bold text-lg">חסרות הגדרות Firebase</h1>
        <p className="text-sm">צרו קובץ <code>.env.local</code> לפי <code>.env.example</code> ובנו מחדש. פרטים ב-SETUP.md.</p>
      </div>
    );
  }

  if (location.pathname === '/finish-login') return <FinishLogin />;
  if (location.pathname.startsWith('/join/')) {
    return (
      <Routes>
        <Route path="/join/:inviteId" element={<Join />} />
      </Routes>
    );
  }
  if (loading) return <div className="min-h-screen flex items-center justify-center text-slate-500">טוען…</div>;
  if (!user) return <Login />;

  if (!profile && !isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="card max-w-sm text-center space-y-3">
          <h1 className="font-bold text-lg">אין לכם עדיין גישה</h1>
          <p className="text-sm text-slate-600">כדי להצטרף צריך קישור הזמנה מד"ר יגודייב או ממנהל/ת המרפאה שלכם.</p>
          <button className="btn-secondary" onClick={logout}>יציאה</button>
        </div>
      </div>
    );
  }
  if (!profile) return <div className="min-h-screen flex items-center justify-center text-slate-500">מכין את החשבון…</div>;
  if (profile.disabled) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="card max-w-sm text-center space-y-3">
          <h1 className="font-bold">הגישה שלכם הושהתה</h1>
          <button className="btn-secondary" onClick={logout}>יציאה</button>
        </div>
      </div>
    );
  }

  if (location.pathname.endsWith('/summary')) {
    return (
      <Routes>
        <Route path="/cases/:caseId/summary" element={isAdmin ? <Summary /> : <Navigate to="/" />} />
      </Routes>
    );
  }

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<CaseList />} />
        <Route path="/cases/new" element={isAdmin ? <Navigate to="/" /> : <NewCase />} />
        <Route path="/cases/:caseId" element={<CasePage />} />
        <Route path="/clinics" element={isAdmin ? <Clinics /> : <Navigate to="/" />} />
        <Route path="/team" element={profile.role === 'clinicManager' ? <Team /> : <Navigate to="/" />} />
        <Route path="/share" element={<Share />} />
        <Route path="/login" element={<Navigate to="/" />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </Layout>
  );
}
