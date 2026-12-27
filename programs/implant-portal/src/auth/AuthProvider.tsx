import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, firebaseConfigured } from '../firebase';
import type { UserProfile } from '../types';

interface AuthState {
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  loading: boolean;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState>({ user: null, profile: null, isAdmin: false, loading: true, logout: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!firebaseConfigured) {
      setLoading(false);
      return;
    }
    let unsubProfile: (() => void) | undefined;
    const unsubAuth = onAuthStateChanged(auth, async (u) => {
      unsubProfile?.();
      setUser(u);
      setProfile(null);
      setIsAdmin(false);
      if (!u) {
        setLoading(false);
        return;
      }
      setLoading(true);
      let admin = false;
      try {
        admin = (await getDoc(doc(db, 'admins', u.uid))).exists();
      } catch {
        admin = false;
      }
      setIsAdmin(admin);
      const ref = doc(db, 'users', u.uid);
      unsubProfile = onSnapshot(
        ref,
        async (snap) => {
          if (snap.exists()) {
            setProfile({ uid: u.uid, ...(snap.data() as Omit<UserProfile, 'uid'>) });
            setLoading(false);
          } else if (admin) {
            // First login of the admin: create the admin profile automatically
            await setDoc(ref, {
              role: 'admin',
              clinicId: null,
              displayName: u.displayName || 'ד"ר דודו יגודייב',
              email: u.email ?? null,
              phone: u.phoneNumber ?? null,
              createdAt: serverTimestamp()
            });
          } else {
            setProfile(null);
            setLoading(false);
          }
        },
        () => setLoading(false)
      );
    });
    return () => {
      unsubProfile?.();
      unsubAuth();
    };
  }, []);

  const logout = async () => {
    await signOut(auth);
  };

  return <Ctx.Provider value={{ user, profile, isAdmin, loading, logout }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
