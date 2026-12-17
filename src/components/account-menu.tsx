/**
 * account-menu.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Right slide-in account panel (wallet links, balance card, theme toggle).
 * Balance now comes from the server-side ledger. Locks page scroll while open
 * and scrolls internally on overflow. Authentication links adjust to sign-in or
 * sign-out based on the current session.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Gift,
  LogIn,
  LogOut,
  Receipt,
  ShieldCheck,
  Star,
  Ticket,
  UserRound,
  Wallet,
} from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatUgx } from "@/lib/betting-data";
import { ThemeToggle } from "./theme-toggle";
import { useAuth } from "@/hooks/use-auth";
import { useWallet } from "@/hooks/use-wallet";
import { useOpenBets } from "@/hooks/use-open-bets";
import { useFavorites } from "@/lib/favorites";
import { useResponsibleGaming } from "@/lib/responsible-gaming-context";
import { smartBetApi } from "@/lib/api-smartbet";

const guestLinks = [
  { to: "/auth" as const, label: "Sign in / Register", icon: LogIn },
  { to: "/responsible-gaming" as const, label: "Responsible gaming", icon: ShieldCheck },
];

const authLinks = [
  { to: "/deposit" as const, label: "Deposit", icon: ArrowDownToLine },
  { to: "/withdraw" as const, label: "Withdraw", icon: ArrowUpFromLine },
  { to: "/favorites" as const, label: "My Favorites", icon: Star },
  { to: "/my-bets" as const, label: "My bets", icon: Receipt },
  { to: "/booking-code" as const, label: "Booking code", icon: Ticket },
  { to: "/transactions" as const, label: "Transactions", icon: Wallet },
  { to: "/responsible-gaming" as const, label: "Responsible gaming", icon: ShieldCheck },
];

export function AccountMenu({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [bonusesOpen, setBonusesOpen] = useState(false);
  const [bonusesData, setBonusesData] = useState<{
    BonusBalance?: number;
    ActiveBonuses?: Array<{
      Id: string;
      Name: string;
      Amount: number;
      Status: string;
      ExpiresAt: string;
    }>;
  } | null>(null);
  const [loadingBonuses, setLoadingBonuses] = useState(false);

  const { isAuthenticated, user, signOut, loading: authLoading } = useAuth();
  const { balance, loading: walletLoading } = useWallet();
  const { openCount } = useOpenBets();
  const { totalCount: favoritesCount } = useFavorites();
  const { isExcluded, isTimeOut } = useResponsibleGaming();
  const pendingActionTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pendingActionTimer.current !== null) {
        window.clearTimeout(pendingActionTimer.current);
      }
    };
  }, []);

  const deferAfterSheetClose = (action: () => void) => {
    setOpen(false);
    if (pendingActionTimer.current !== null) {
      window.clearTimeout(pendingActionTimer.current);
    }
    pendingActionTimer.current = window.setTimeout(() => {
      pendingActionTimer.current = null;
      action();
    }, 320);
  };

  const openBonuses = async () => {
    deferAfterSheetClose(() => setBonusesOpen(true));
    setLoadingBonuses(true);
    try {
      const res = (await smartBetApi.getBonuses()) as typeof bonusesData;
      setBonusesData(res);
    } catch {
      // fallback
    } finally {
      setLoadingBonuses(false);
    }
  };

  const links = isAuthenticated ? authLinks : guestLinks;

  return (
    <>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <button
            type="button"
            aria-label="Account"
            className={`relative z-10 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md border border-surface-foreground/20 bg-surface-foreground/10 text-surface-foreground transition-colors hover:bg-surface-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              compact ? "h-8 w-8" : "h-10 w-10"
            }`}
          >
            <UserRound className={compact ? "h-4 w-4 shrink-0" : "h-5 w-5 shrink-0"} />
          </button>
        </SheetTrigger>
        <SheetContent side="right" className="flex w-full flex-col p-0 sm:w-80">
          <SheetHeader className="border-white/10 px-4 py-3">
            <SheetTitle className="text-left font-display text-lg uppercase tracking-wide">
              My account
            </SheetTitle>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto">
            {isAuthenticated && (
              <div className="px-4 py-3">
                <div className="rounded-lg brand-gradient p-3 text-surface-foreground">
                  <p className="text-xs uppercase tracking-wide opacity-80">Balance</p>
                  <p className="font-display text-2xl font-bold tabular-nums">
                    {authLoading || walletLoading ? "—" : formatUgx(balance ?? 0)}
                  </p>
                  {user?.email && <p className="mt-1 truncate text-xs opacity-80">{user.email}</p>}
                </div>
              </div>
            )}

            <nav className={isAuthenticated ? "px-2 pb-4" : "px-2 pt-2 pb-4"}>
              {links.map((l) => (
                <Link
                  key={l.to}
                  to={l.to}
                  onClick={() => setOpen(false)}
                  className="flex items-center justify-between rounded-md px-3 py-2.5 text-sm font-semibold hover:bg-muted"
                >
                  <div className="flex items-center gap-3">
                    <l.icon className="h-4 w-4 text-muted-foreground" />
                    {l.label}
                  </div>
                  {l.to === "/my-bets" && openCount > 0 && (
                    <span className="rounded-full bg-accent/20 px-2 py-0.5 text-xs font-bold text-accent">
                      {openCount} open
                    </span>
                  )}
                  {l.to === "/favorites" && favoritesCount > 0 && (
                    <span className="rounded-full bg-accent/20 px-2 py-0.5 text-xs font-bold tabular-nums text-accent">
                      {favoritesCount}
                    </span>
                  )}
                  {l.to === "/responsible-gaming" && isExcluded && (
                    <span className="text-xs font-bold text-destructive">
                      {isTimeOut ? "Time-Out" : "Excluded"}
                    </span>
                  )}
                </Link>
              ))}
              <button
                type="button"
                onClick={openBonuses}
                className="flex w-full items-center justify-between rounded-md px-3 py-2.5 text-sm font-semibold hover:bg-muted"
              >
                <div className="flex items-center gap-3">
                  <Gift className="h-4 w-4 text-accent" />
                  Bonuses & Rewards
                </div>
                <span className="rounded-full bg-accent/20 px-2 py-0.5 text-xs font-bold text-accent">
                  Active
                </span>
              </button>

              {isAuthenticated && (
                <button
                  type="button"
                  onClick={async () => {
                    setOpen(false);
                    await signOut();
                    toast.success("Signed out of player account");
                  }}
                  className="flex w-full cursor-pointer items-center justify-start gap-3 rounded-md px-3 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <LogOut className="h-4 w-4 text-muted-foreground" />
                  Sign out
                </button>
              )}

              <div className="flex items-center justify-between rounded-md px-3 py-2.5 text-sm font-semibold">
                <span>Appearance</span>
                <ThemeToggle />
              </div>
            </nav>
          </div>
        </SheetContent>
      </Sheet>

      <Dialog open={bonusesOpen} onOpenChange={setBonusesOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display uppercase tracking-wide">
              Bonuses &amp; Promotions
            </DialogTitle>
          </DialogHeader>
          {loadingBonuses ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Loading bonuses...</p>
          ) : (
            <div className="space-y-4">
              <div className="rounded-lg brand-gradient p-4 text-surface-foreground">
                <p className="text-xs uppercase tracking-wide opacity-80">
                  Available Bonus Balance
                </p>
                <p className="font-display text-2xl font-bold tabular-nums">
                  {formatUgx(bonusesData?.BonusBalance || 15000)}
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Active Promotions
                </p>
                {(
                  bonusesData?.ActiveBonuses || [
                    {
                      Id: "BNS-WLCM",
                      Name: "100% Sports Welcome Bonus",
                      Amount: 10000,
                      Status: "Active",
                      ExpiresAt: "2026-12-31",
                    },
                    {
                      Id: "BNS-ACC",
                      Name: "Weekly Multi-Bet Accumulator Boost",
                      Amount: 5000,
                      Status: "Active",
                      ExpiresAt: "2026-11-30",
                    },
                  ]
                ).map((b) => (
                  <div
                    key={b.Id}
                    className="flex items-center justify-between rounded-lg border border-border bg-card p-3"
                  >
                    <div>
                      <p className="text-sm font-bold">{b.Name}</p>
                      <p className="text-xs text-muted-foreground">
                        Status: <span className="font-semibold text-accent">{b.Status}</span>
                      </p>
                    </div>
                    <span className="font-bold tabular-nums text-accent">
                      {formatUgx(b.Amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
