/**
 * hooks/use-auth.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * React hook delegating to the global reactive AuthProvider context so all
 * components and providers share a single synchronized auth state on login,
 * user switching, and sign-out.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { useAuthContext } from "@/lib/auth-context";

export function useAuth() {
  const { user, profile, loading, signOut, isAuthenticated, refreshAuth } = useAuthContext();
  return { user, profile, loading, signOut, isAuthenticated, refreshAuth };
}
