/**
 * main-menu.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Left slide-in navigation (hamburger in the header). Contains the product
 * grid plus an expandable Countries & Leagues tree sourced from
 * lib/betting-data.ts. Locks page scroll while open (fullscreen on mobile).
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ChevronDown,
  Dice5,
  Gamepad2,
  Menu,
  Plane,
  Radio,
  Rocket,
  Search,
  ShieldCheck,
  Spade,
  Star,
  Trophy,
} from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useNormalMatches } from "@/hooks/use-normal-matches";
import { useLiveMatches } from "@/hooks/use-live-matches";
import { matches as fallbackMatches, flagFor } from "@/lib/betting-data";
import { useFavorites } from "@/lib/favorites";
import { loadPersistedLeagues } from "@/components/sports-filters";

const products = [
  { id: "sports", name: "Sports", icon: Trophy, to: "/sports" as const },
  { id: "live", name: "Live", icon: Radio, to: "/live" as const },
  { id: "favorites", name: "Favorites", icon: Star, to: "/favorites" as const },
  { id: "casino", name: "Casino", icon: Spade, to: "/casino" as const },
  { id: "aviator", name: "Aviator", icon: Plane, to: "/aviator" as const },
  { id: "crash", name: "Crash", icon: Rocket, to: "/crash" as const },
  { id: "slots", name: "Slots", icon: Dice5, to: null },
  { id: "virtuals", name: "Virtuals", icon: Gamepad2, to: null },
];

export function SidebarMenuContent({
  onNavigate,
  variant = "drawer",
}: {
  onNavigate?: () => void;
  variant?: "drawer" | "kiosk";
}) {
  const [expanded, setExpanded] = useState<string | null | undefined>(undefined);
  const [ticketSerial, setTicketSerial] = useState("");
  const ticketInputId = useId();
  const navigate = useNavigate();

  const { matches: normalMatches } = useNormalMatches();
  const { matches: liveMatches } = useLiveMatches();
  const { isLeagueFavorited, toggleFavoriteLeague } = useFavorites();

  // Combine feeds for full sports coverage
  const allMatches = [...(normalMatches.length ? normalMatches : fallbackMatches), ...liveMatches];

  // De-duplicate matches by id
  const uniqueMatchesMap = new Map<string, (typeof allMatches)[0]>();
  for (const m of allMatches) {
    if (m && m.id && !uniqueMatchesMap.has(m.id)) {
      uniqueMatchesMap.set(m.id, m);
    }
  }
  const matchPool = Array.from(uniqueMatchesMap.values());

  // Aggregate real countries and leagues with counts
  type CountryItem = {
    country: string;
    totalMatches: number;
    leagues: Array<{ name: string; count: number }>;
  };

  const countriesMap = new Map<string, { totalMatches: number; leagues: Map<string, number> }>();

  for (const m of matchPool) {
    const cName = m.country || "International";
    const lName = m.league || "Featured League";

    let cObj = countriesMap.get(cName);
    if (!cObj) {
      cObj = { totalMatches: 0, leagues: new Map<string, number>() };
      countriesMap.set(cName, cObj);
    }
    cObj.totalMatches++;
    cObj.leagues.set(lName, (cObj.leagues.get(lName) || 0) + 1);
  }

  const realCountriesWithLeagues: CountryItem[] = Array.from(countriesMap.entries())
    .map(([country, data]) => ({
      country,
      totalMatches: data.totalMatches,
      leagues: Array.from(data.leagues.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
    }))
    .sort((a, b) => b.totalMatches - a.totalMatches);

  const { pathname, search } = useRouterState({
    select: (s) => ({
      pathname: s.location.pathname,
      search: (s.location.search ?? {}) as { league?: unknown; leagues?: unknown },
    }),
  });

  const selectedLeagues = useMemo(() => {
    if (pathname !== "/sports") return [];
    const fromLeagues = Array.isArray(search.leagues)
      ? search.leagues.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : typeof search.leagues === "string" && search.leagues.trim()
        ? search.leagues
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
    if (fromLeagues.length > 0) return fromLeagues;
    if (typeof search.league === "string" && search.league.trim()) {
      return [search.league.trim()];
    }
    return loadPersistedLeagues();
  }, [pathname, search]);

  const selectedLeagueKeys = useMemo(
    () => new Set(selectedLeagues.map((l) => l.trim().toLowerCase())),
    [selectedLeagues],
  );
  const selectionKey = useMemo(
    () => (pathname === "/sports" ? selectedLeagues.join("|") : ""),
    [pathname, selectedLeagues],
  );
  const lastSelectionKeyRef = useRef<string>("");

  // Set default expanded country once on initial data load, and expand matching country when a new league is selected
  useEffect(() => {
    if (realCountriesWithLeagues.length === 0) return;

    const matchingCountry =
      selectedLeagueKeys.size > 0
        ? realCountriesWithLeagues.find((c) =>
            c.leagues.some((l) => selectedLeagueKeys.has(l.name.trim().toLowerCase())),
          )
        : undefined;

    if (expanded === undefined) {
      setExpanded(matchingCountry ? matchingCountry.country : realCountriesWithLeagues[0].country);
      lastSelectionKeyRef.current = selectionKey;
      return;
    }

    if (selectionKey && selectionKey !== lastSelectionKeyRef.current) {
      lastSelectionKeyRef.current = selectionKey;
      if (matchingCountry) {
        setExpanded(matchingCountry.country);
      }
    } else if (!selectionKey) {
      lastSelectionKeyRef.current = "";
    }
  }, [expanded, realCountriesWithLeagues, selectedLeagueKeys, selectionKey]);

  const isKiosk = variant === "kiosk";

  const handleTicketSearch = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const serial = ticketSerial.trim();
    if (!serial) {
      toast.error("Please enter a ticket serial number");
      return;
    }
    setTicketSerial("");
    onNavigate?.();
    void navigate({
      to: "/my-bets/$betId",
      params: { betId: serial },
    });
  };

  return (
    <div className={isKiosk ? "flex h-full flex-col overflow-y-auto hover-scrollbar" : ""}>
      <div className={isKiosk ? "px-3.5 py-3.5" : "px-4 py-3"}>
        <p
          className={`mb-2 font-bold uppercase tracking-wide text-muted-foreground ${
            isKiosk ? "text-xs" : "text-[11px]"
          }`}
        >
          Products
        </p>
        <div className="grid grid-cols-2 gap-2">
          {products.map((p) =>
            p.to ? (
              <Link
                key={p.id}
                to={p.to}
                onClick={onNavigate}
                className={`flex items-center gap-2 rounded-md border border-white/15 bg-[linear-gradient(105deg,#2b5885_0%,#1c3d61_50%,#0b1d33_100%)] px-2.5 font-bold uppercase text-white transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  isKiosk ? "py-2.5 text-xs" : "py-2 text-xs"
                }`}
              >
                <p.icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{p.name}</span>
              </Link>
            ) : (
              <span
                key={p.id}
                className={`flex items-center gap-2 rounded-md border border-white/15 bg-[linear-gradient(105deg,#2b5885_0%,#1c3d61_50%,#0b1d33_100%)] px-2.5 font-bold uppercase text-white/65 opacity-80 ${
                  isKiosk ? "py-2.5 text-xs" : "py-2 text-xs"
                }`}
              >
                <p.icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{p.name}</span>
              </span>
            ),
          )}
        </div>
      </div>

      <div className={`border-t border-border ${isKiosk ? "px-3.5 py-3.5" : "px-4 py-3"}`}>
        <p
          className={`mb-2 font-bold uppercase tracking-wide text-muted-foreground ${
            isKiosk ? "text-xs" : "text-[11px]"
          }`}
        >
          Check ticket
        </p>
        <form
          onSubmit={handleTicketSearch}
          role="search"
          aria-label="Search ticket by serial number"
          className="flex items-center gap-1.5"
        >
          <label htmlFor={ticketInputId} className="sr-only">
            Ticket serial number
          </label>
          <input
            id={ticketInputId}
            type="text"
            value={ticketSerial}
            onChange={(e) => setTicketSerial(e.target.value)}
            placeholder="Serial number (e.g. 9182931)"
            autoComplete="off"
            spellCheck={false}
            className={`min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 font-mono text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              isKiosk ? "h-9 text-xs" : "h-8 text-xs"
            }`}
          />
          <button
            type="submit"
            aria-label="Search ticket"
            className={`inline-flex shrink-0 cursor-pointer items-center justify-center gap-1 rounded-md bg-accent px-2.5 font-bold text-accent-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              isKiosk ? "h-9 text-xs" : "h-8 text-xs"
            }`}
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Find</span>
          </button>
        </form>
      </div>

      <div className={`border-t border-border ${isKiosk ? "px-3.5 py-3.5" : "px-4 py-3"}`}>
        <div className="mb-2 flex items-center justify-between">
          <p
            className={`font-bold uppercase tracking-wide text-muted-foreground ${
              isKiosk ? "text-xs" : "text-[11px]"
            }`}
          >
            Countries &amp; leagues
          </p>
          <span className="font-mono text-[11px] text-muted-foreground">
            {matchPool.length} matches
          </span>
        </div>

        <ul className="space-y-1">
          {realCountriesWithLeagues.map((c) => {
            const isExpanded = expanded === c.country;
            const hasSelectedLeague =
              selectedLeagueKeys.size > 0 &&
              c.leagues.some((l) => selectedLeagueKeys.has(l.name.trim().toLowerCase()));
            return (
              <li key={c.country}>
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => setExpanded(isExpanded ? null : c.country)}
                  className={`flex w-full items-center justify-between rounded-md px-2 font-semibold transition-colors hover:bg-muted ${
                    isKiosk ? "py-2.5 text-sm" : "py-2 text-xs"
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <span className="text-base leading-none">{flagFor(c.country)}</span>
                    <span className="truncate">{c.country}</span>
                    {hasSelectedLeague && !isExpanded && (
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                      />
                    )}
                  </span>

                  <div className="ml-2 flex shrink-0 items-center gap-1.5">
                    <span className="font-mono text-xs font-bold text-muted-foreground">
                      ({c.totalMatches})
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform duration-300 ${isExpanded ? "rotate-180" : ""}`}
                    />
                  </div>
                </button>

                <div
                  className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${
                    isExpanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                  }`}
                >
                  <div className="overflow-hidden">
                    <ul className="ml-2 space-y-0.5 border-l border-border py-1 pl-3">
                      {c.leagues.map((l) => {
                        const pinned = isLeagueFavorited(l.name, c.country);
                        const isSelected = selectedLeagueKeys.has(l.name.trim().toLowerCase());
                        return (
                          <li key={l.name} className="flex items-center gap-1">
                            <Link
                              to="/sports"
                              search={{ league: l.name }}
                              onClick={onNavigate}
                              aria-current={isSelected ? "page" : undefined}
                              className={`flex min-w-0 flex-1 items-center justify-between rounded px-2 transition-colors ${
                                isKiosk ? "py-2 text-xs" : "py-1.5 text-xs"
                              } ${
                                isSelected
                                  ? "bg-accent font-bold text-accent-foreground shadow-xs hover:bg-accent/90"
                                  : `text-muted-foreground hover:bg-muted hover:text-foreground ${
                                      isKiosk ? "font-medium" : ""
                                    }`
                              }`}
                            >
                              <span className="truncate">{l.name}</span>
                              <span
                                className={`ml-2 shrink-0 font-mono text-[11px] font-semibold ${
                                  isSelected ? "opacity-90" : "opacity-70"
                                }`}
                              >
                                ({l.count})
                              </span>
                            </Link>
                            <button
                              type="button"
                              onClick={() =>
                                toggleFavoriteLeague({
                                  league: l.name,
                                  country: c.country,
                                  sport: "Football",
                                })
                              }
                              aria-label={
                                pinned
                                  ? `Unpin ${c.country} ${l.name}`
                                  : `Pin ${c.country} ${l.name} to favorites`
                              }
                              aria-pressed={pinned}
                              className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded transition-colors ${
                                pinned
                                  ? "text-accent"
                                  : "text-muted-foreground/60 hover:bg-muted hover:text-foreground"
                              }`}
                            >
                              <Star className={`h-3.5 w-3.5 ${pinned ? "fill-current" : ""}`} />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div className={`border-t border-border ${isKiosk ? "px-3.5 py-3" : "px-4 py-3"}`}>
        <Link
          to="/responsible-gaming"
          onClick={onNavigate}
          className="flex items-center gap-2 rounded-md border border-border bg-secondary/50 px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
        >
          <ShieldCheck className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <span>Responsible gaming &amp; limits</span>
        </Link>
      </div>
    </div>
  );
}

export function MainMenu() {
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          aria-label="Menu"
          className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-md text-surface-foreground transition-colors hover:bg-surface-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Menu className="h-5 w-5" />
        </button>
      </SheetTrigger>
      <SheetContent side="left" className="w-80 overflow-y-auto p-0">
        <SheetHeader className="border-white/10 px-4 py-3 flex flex-row items-center justify-start">
          <SheetTitle className="font-display text-lg font-bold uppercase tracking-wide">
            <Link to="/" onClick={() => setOpen(false)} className="hover:opacity-90">
              SMARTBET
            </Link>
          </SheetTitle>
        </SheetHeader>

        <SidebarMenuContent onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
