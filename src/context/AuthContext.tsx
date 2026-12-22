import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { getErrorMessage } from '../lib/format';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  isAdmin: boolean;
  loading: boolean;
  adminCheckError: string | null;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  recheckAdmin: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [adminCheckError, setAdminCheckError] = useState<string | null>(null);

  const verifyAdmin = useCallback(async (activeSession: Session | null) => {
    if (!supabase || !activeSession) {
      setIsAdmin(false);
      setAdminCheckError(null);
      return;
    }

    try {
      const { data, error } = await supabase.rpc('is_admin');
      if (error) {
        setIsAdmin(false);
        setAdminCheckError(error.message);
        return;
      }
      setIsAdmin(data === true);
      setAdminCheckError(null);
    } catch (err) {
      setIsAdmin(false);
      setAdminCheckError(getErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!isSupabaseConfigured || !client) {
      setLoading(false);
      return;
    }

    let mounted = true;

    const init = async () => {
      try {
        const { data, error } = await client.auth.getSession();
        if (error) throw error;
        if (!mounted) return;
        setSession(data.session);
        await verifyAdmin(data.session);
      } catch {
        if (!mounted) return;
        setSession(null);
        setIsAdmin(false);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    void init();

    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        setIsAdmin(false);
        setAdminCheckError(null);
        setLoading(false);
        return;
      }
      // Defer RPC check outside the auth callback lock to avoid deadlocks
      window.setTimeout(() => {
        if (!mounted) return;
        setLoading(true);
        void verifyAdmin(nextSession).finally(() => {
          if (mounted) setLoading(false);
        });
      }, 0);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [verifyAdmin]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<{ error: string | null }> => {
      if (!supabase) {
        return { error: 'Supabase is not configured.' };
      }
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        return { error: error.message };
      }
      setSession(data.session);
      await verifyAdmin(data.session);
      return { error: null };
    },
    [verifyAdmin],
  );

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
    setIsAdmin(false);
    setAdminCheckError(null);
  }, []);

  const recheckAdmin = useCallback(async () => {
    setLoading(true);
    await verifyAdmin(session);
    setLoading(false);
  }, [session, verifyAdmin]);

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        isAdmin,
        loading,
        adminCheckError,
        signIn,
        signOut,
        recheckAdmin,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
