/**
 * site-header.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Fixed top bar: main menu trigger, SMARTBET logo, search, wallet balance
 * and the account menu trigger.
 *
 * The wallet balance now comes from the server-side wallet ledger so it is
 * authoritative. While loading it displays “—”.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { Link } from "@tanstack/react-router";
import { Wallet } from "lucide-react";
import { MainMenu } from "./main-menu";
import { AccountMenu } from "./account-menu";
import { SearchDialog } from "./search-dialog";
import { formatUgx } from "@/lib/betting-data";
import { useAuth } from "@/hooks/use-auth";
import { useWallet } from "@/hooks/use-wallet";

export function SiteHeader() {
  const { isAuthenticated } = useAuth();
  const { balance, loading } = useWallet();
  const display = loading ? "—" : formatUgx(balance ?? 0);

  return (
    <header className="fixed inset-x-0 top-0 z-50 bg-[linear-gradient(105deg,#2b5885_0%,#1c3d61_50%,#0b1d33_100%)] text-surface-foreground shadow-sm">
      {/** Tight header rail so the logo and controls sit close to the edges. */}
      <div className="mx-auto flex h-16 w-full max-w-[968px] items-center gap-1.5 px-2.5 sm:px-3">
        <MainMenu />
        <Link
          to="/"
          className="font-display text-lg font-bold leading-none text-surface-foreground"
        >
          SMARTBET
        </Link>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <SearchDialog />

          {isAuthenticated ? (
            <Link
              to="/deposit"
              className="ml-0.5 flex items-center gap-1.5 rounded-md bg-surface-foreground/10 px-2 py-1.5 transition-colors hover:bg-surface-foreground/20"
            >
              <Wallet className="h-4 w-4 text-[#60a5fa]" />
              <span className="text-xs font-semibold tabular-nums">{display}</span>
            </Link>
          ) : (
            <div className="ml-0.5 flex items-center gap-1.5">
              <Link
                to="/auth"
                search={{ tab: "login" }}
                className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md border border-surface-foreground/20 bg-surface-foreground/10 px-2.5 text-xs font-semibold text-surface-foreground transition-colors hover:bg-surface-foreground/20"
              >
                Login
              </Link>
              <Link
                to="/auth"
                search={{ tab: "register" }}
                className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md bg-green-700 px-2.5 text-xs font-bold text-white transition-colors hover:bg-green-800"
              >
                Sign up
              </Link>
            </div>
          )}
          <AccountMenu compact />
        </div>
      </div>
    </header>
  );
}
