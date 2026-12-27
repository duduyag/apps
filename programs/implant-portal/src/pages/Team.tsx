import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../auth/AuthProvider';
import InviteBox from '../components/InviteBox';
import { Members } from './Clinics';

export default function Team() {
  const { profile } = useAuth();
  const [clinicName, setClinicName] = useState('');
  useEffect(() => {
    if (profile?.clinicId) getDoc(doc(db, 'clinics', profile.clinicId)).then((s) => setClinicName((s.data()?.name as string) || ''));
  }, [profile]);
  if (!profile?.clinicId) return null;
  return (
    <div className="space-y-4 max-w-3xl">
      <h1 className="text-xl font-bold">צוות {clinicName}</h1>
      <div className="card space-y-3">
        <h2 className="font-medium">הזמנת אנשי צוות</h2>
        <p className="text-sm text-slate-500">שלחו את הקישור לרופאים ולצוות. כל אחד נכנס עם הטלפון או הדוא"ל שלו.</p>
        <InviteBox clinicId={profile.clinicId} clinicName={clinicName} allowManager={false} />
      </div>
      <div className="card">
        <Members clinicId={profile.clinicId} canDisable />
      </div>
    </div>
  );
}
