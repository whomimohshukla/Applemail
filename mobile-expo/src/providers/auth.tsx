import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { authApi } from "@/api/endpoints";
import { setUnauthorizedHandler } from "@/api/client";
import { clearSessionCookie, getSessionCookie, setSessionCookie } from "@/api/session";
import type { User } from "@/api/types";

type AuthContextValue = {
  user: User | null;
  initializing: boolean;
  signIn: (input: { email: string; code: string }) => Promise<User>;
  signOut: () => Promise<void>;
  updateUser: (user: User) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [initializing, setInitializing] = useState(true);
  const queryClient = useQueryClient();
  const signedOut = useRef(false);

  const clear = useCallback(async () => {
    signedOut.current = true;
    setUser(null);
    await clearSessionCookie();
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    let alive = true;

    (async () => {
      const cookie = await getSessionCookie();
      if (!cookie) {
        if (alive) setInitializing(false);
        return;
      }
      try {
        const result = await authApi.me();
        if (alive) setUser(result.user);
      } catch {
        await clearSessionCookie();
      } finally {
        if (alive) setInitializing(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (signedOut.current) return;
      signedOut.current = true;
      setUser(null);
      void clearSessionCookie();
      queryClient.clear();
      // Allow a future successful sign-in to clear the guard.
      setTimeout(() => {
        signedOut.current = false;
      }, 1500);
    });
    return () => setUnauthorizedHandler(null);
  }, [queryClient]);

  const signIn = useCallback(async ({ email, code }: { email: string; code: string }) => {
    const result = await authApi.verifyCode({ email, code });
    if (result.sessionCookie) await setSessionCookie(result.sessionCookie);
    signedOut.current = false;
    setUser(result.user);
    return result.user;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Even if the network call fails, drop the local session.
    }
    await clear();
  }, [clear]);

  const updateUser = useCallback((next: User) => setUser(next), []);

  const value = useMemo(
    () => ({ user, initializing, signIn, signOut, updateUser }),
    [user, initializing, signIn, signOut, updateUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
