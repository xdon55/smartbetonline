/**
 * routes/__root.tsx — ROOT LAYOUT.
 * Mounts global providers (React Query, BetSlipProvider), the fixed header,
 * product strip, footer, mobile bottom nav and the toast host. Also defines
 * the default SEO metadata, fonts, favicon, and a pre-paint theme script
 * that reads "smartbet-theme" from localStorage before hydration.
 * Child routes render through <Outlet /> — do not remove it.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { BetSlipProvider } from "../lib/betslip";
import { AuthProvider } from "../lib/auth-context";
import { FavoritesProvider } from "../lib/favorites";
import { WalletProvider } from "../lib/wallet-context";
import { KioskProvider, useKiosk } from "../lib/kiosk-context";
import { SiteHeader } from "../components/site-header";
import { ProductStrip } from "../components/product-strip";
import { BottomNav } from "../components/bottom-nav";
import { SiteFooter } from "../components/site-footer";
import { SidebarMenuContent } from "../components/main-menu";
import { BetSlip } from "../components/bet-slip";
import { SearchDialog } from "../components/search-dialog";
import { AccountMenu } from "../components/account-menu";
import { KioskAccessDialog } from "../components/kiosk-access-dialog";
import { RealityCheckDialog } from "../components/reality-check-dialog";
import { Toaster } from "../components/ui/sonner";
import { ResponsibleGamingProvider } from "../lib/responsible-gaming-context";
import { useAuth } from "../hooks/use-auth";
import { useWallet } from "../hooks/use-wallet";
import { formatUgx } from "../lib/betting-data";
import { toast } from "sonner";
import { LogOut, Wallet } from "lucide-react";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "SMARTBET · Sports betting in Uganda" },
      {
        name: "description",
        content:
          "Bet on football, basketball and more with SMARTBET. Fast odds, live betting and instant payouts in UGX.",
      },
      { property: "og:title", content: "SMARTBET · Sports betting in Uganda" },
      {
        property: "og:description",
        content: "Fast odds, live betting and instant payouts in UGX.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&family=Sora:wght@500;600;700&display=swap",
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var stored = localStorage.getItem('smartbet-theme');
                  var theme = stored === 'light' ? 'light' : 'dark';
                  if (theme === 'dark') {
                    document.documentElement.classList.add('dark');
                  } else {
                    document.documentElement.classList.remove('dark');
                  }
                } catch(e) {}
              })();
            `,
          }}
        />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function KioskWorkspaceShell() {
  const { terminalId } = useKiosk();
  const { isAuthenticated, user, signOut } = useAuth();
  const { balance, loading: walletLoading } = useWallet();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const hideKioskBetSlip =
    pathname === "/casino" ||
    pathname.startsWith("/casino/") ||
    pathname === "/slots" ||
    pathname.startsWith("/slots/") ||
    pathname === "/aviator" ||
    pathname.startsWith("/aviator/") ||
    pathname === "/crash" ||
    pathname.startsWith("/crash/");
  const showKioskBetSlip = !hideKioskBetSlip;
  const displayBalance = walletLoading ? "—" : formatUgx(balance ?? 0);

  const handlePlayerLogout = async () => {
    await signOut();
    toast.success("Signed out of player account");
  };

  return (
    <div className="kiosk-shell flex h-screen w-screen flex-col overflow-hidden bg-background">
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-surface-foreground/15 bg-[linear-gradient(105deg,#2b5885_0%,#1c3d61_50%,#0b1d33_100%)] px-4 text-surface-foreground">
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          <Link
            to="/"
            className="font-display text-lg font-bold leading-none text-surface-foreground"
          >
            SMARTBET
          </Link>
          <span aria-hidden="true" className="hidden text-xs opacity-50 lg:inline">
            ·
          </span>
          <span className="hidden select-none text-xs font-medium text-surface-foreground/80 lg:inline">
            {terminalId} · Self-Service Kiosk
          </span>
        </div>

        <nav className="flex items-center gap-4 text-xs font-semibold text-surface-foreground/80 lg:gap-5 xl:text-sm">
          <Link
            to="/"
            activeOptions={{ exact: true }}
            activeProps={{ className: "text-[#60a5fa] underline underline-offset-4" }}
            className="shrink-0 whitespace-nowrap transition-colors hover:text-surface-foreground"
          >
            Home
          </Link>
          <Link
            to="/sports"
            activeProps={{ className: "text-[#60a5fa] underline underline-offset-4" }}
            className="shrink-0 whitespace-nowrap transition-colors hover:text-surface-foreground"
          >
            Sports
          </Link>
          <Link
            to="/live"
            activeProps={{ className: "text-[#60a5fa] underline underline-offset-4" }}
            className="shrink-0 whitespace-nowrap transition-colors hover:text-surface-foreground"
          >
            Live
          </Link>
          <Link
            to="/booking-code"
            activeProps={{ className: "text-[#60a5fa] underline underline-offset-4" }}
            className="shrink-0 whitespace-nowrap transition-colors hover:text-surface-foreground"
          >
            Booking code
          </Link>
          {isAuthenticated && (
            <Link
              to="/my-bets"
              activeProps={{ className: "text-[#60a5fa] underline underline-offset-4" }}
              className="shrink-0 whitespace-nowrap transition-colors hover:text-surface-foreground"
            >
              My bets
            </Link>
          )}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5">
          <SearchDialog />

          {isAuthenticated ? (
            <>
              <Link
                to="/deposit"
                title={user?.email || user?.name || "Online Account"}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-md bg-surface-foreground/10 px-2.5 py-1.5 text-xs font-semibold transition-colors hover:bg-surface-foreground/20"
              >
                <Wallet className="h-4 w-4 text-[#60a5fa]" />
                <span className="tabular-nums">{displayBalance}</span>
              </Link>
              <AccountMenu compact />
              <button
                type="button"
                onClick={() => void handlePlayerLogout()}
                title="Sign out of player account"
                className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-md border border-surface-foreground/20 bg-surface-foreground/10 px-2.5 text-xs font-semibold text-surface-foreground transition-colors hover:bg-surface-foreground/20"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Logout</span>
              </button>
            </>
          ) : (
            <div className="flex items-center gap-1.5">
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
                className="hidden h-8 items-center justify-center whitespace-nowrap rounded-md bg-green-700 px-2.5 text-xs font-bold text-white transition-colors hover:bg-green-800 lg:inline-flex"
              >
                Sign up
              </Link>
            </div>
          )}
        </div>
      </header>

      <div
        className={
          showKioskBetSlip
            ? "grid min-h-0 flex-1 grid-cols-[235px_minmax(0,1fr)_285px] gap-3 overflow-hidden p-3 lg:grid-cols-[300px_minmax(0,1fr)_370px] xl:grid-cols-[345px_minmax(0,1fr)_415px] 2xl:grid-cols-[400px_minmax(0,1fr)_460px]"
            : "grid min-h-0 flex-1 grid-cols-[235px_minmax(0,1fr)] gap-3 overflow-hidden p-3 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[345px_minmax(0,1fr)] 2xl:grid-cols-[400px_minmax(0,1fr)]"
        }
      >
        <aside
          aria-label="Kiosk navigation sidebar"
          className="h-full min-h-0 overflow-hidden rounded-md border border-border bg-card shadow-[var(--shadow-card)]"
        >
          <SidebarMenuContent variant="kiosk" />
        </aside>

        <div className="min-w-0 h-full min-h-0 overflow-y-auto hover-scrollbar">
          <Outlet />
        </div>

        {showKioskBetSlip && <BetSlip slot="kiosk" />}
      </div>
    </div>
  );
}

function AppLayoutShell() {
  const { isKioskLayout } = useKiosk();

  if (isKioskLayout) {
    return (
      <>
        <KioskWorkspaceShell />
        <KioskAccessDialog />
        <RealityCheckDialog />
        <Toaster />
      </>
    );
  }

  return (
    <>
      <div className="min-h-screen bg-background pb-20 pt-30 md:pb-8">
        <SiteHeader />
        <ProductStrip />
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <Outlet />
        <SiteFooter />
        <BottomNav />
      </div>
      <KioskAccessDialog />
      <RealityCheckDialog />
      <Toaster />
    </>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <FavoritesProvider>
          <WalletProvider>
            <ResponsibleGamingProvider>
              <BetSlipProvider>
                <KioskProvider>
                  <AppLayoutShell />
                </KioskProvider>
              </BetSlipProvider>
            </ResponsibleGamingProvider>
          </WalletProvider>
        </FavoritesProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
