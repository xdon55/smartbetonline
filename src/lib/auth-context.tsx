/**
 * src/lib/auth-context.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Global reactive Authentication Context.
 *
 * Uses GET /api/Account/CheckLogin as the authoritative session source so
 * expired or signed-out sessions never survive via stale localStorage.
 * Updates all consumers synchronously on login, registration, and sign-out.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { clearSmartBetSession, smartBetApi } from "@/lib/api-smartbet";

export type AuthUser = {
  id: string;
  email: string | undefined;
  username?: string;
  phoneNumber?: string;
};

export type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  isAuthenticated: boolean;
  signOut: () => Promise<void>;
  refreshAuth: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function clearClientAuthStorage() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem("smartbet_active_user");
    clearSmartBetSession();
  } catch {
    // Ignore storage errors
  }
}

function mapRemoteUser(raw: Record<string, unknown>): AuthUser | null {
  const userId = raw["UserId"] ?? raw["userId"] ?? raw["AccountId"] ?? raw["accountId"];
  const userName = (raw["UserName"] ?? raw["userName"]) as string | undefined;
  const phone = (raw["PhoneNumber"] ?? raw["phoneNumber"]) as string | undefined;
  const email = (raw["Email"] ?? raw["email"]) as string | undefined;

  if (!userId && !userName && !phone) return null;

  return {
    id: String(userId ?? userName ?? phone),
    email: email || (userName ? `${userName}@smartbet.ug` : `${phone}@smartbet.ug`),
    username: userName,
    phoneNumber: phone,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const authEpochRef = useRef(0);

  const refreshAuth = useCallback(async () => {
    const epoch = ++authEpochRef.current;
    let nextUser: AuthUser | null = null;
    let answered = false;

    // 1. Authoritative check with SmartBet Online API (GET /api/Account/CheckLogin)
    try {
      const remote = await smartBetApi.checkLogin();
      answered = true;
      if (authEpochRef.current !== epoch) return;
      if (remote && typeof remote === "object") {
        const mapped = mapRemoteUser(remote as unknown as Record<string, unknown>);
        if (mapped) {
          nextUser = mapped;
          try {
            localStorage.setItem("smartbet_active_user", JSON.stringify(remote));
          } catch {
            // Ignore storage error
          }
        }
      }
    } catch {
      // Network/timeout fallback only
    }

    // 2. Use the cached user only when the backend could not be asked
    if (!nextUser && !answered) {
      try {
        const stored = localStorage.getItem("smartbet_active_user");
        if (stored) {
          nextUser = mapRemoteUser(JSON.parse(stored) as Record<string, unknown>);
        }
      } catch {
        // Ignore
      }
    }

    if (authEpochRef.current !== epoch) return;
    if (answered && !nextUser) clearClientAuthStorage();
    setUser(nextUser);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshAuth();

    const handleSync = () => {
      void refreshAuth();
    };
    window.addEventListener("smartbet:auth-changed", handleSync);
    window.addEventListener("storage", handleSync);

    return () => {
      window.removeEventListener("smartbet:auth-changed", handleSync);
      window.removeEventListener("storage", handleSync);
    };
  }, [refreshAuth]);

  const signOut = useCallback(async () => {
    authEpochRef.current += 1;
    setUser(null);

    try {
      await smartBetApi.logOff();
    } catch {
      // Safe if offline
    }

    clearClientAuthStorage();
    setUser(null);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("smartbet:auth-changed"));
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAuthenticated: !!user,
        signOut,
        refreshAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuthContext(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
