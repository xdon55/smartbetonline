/**
 * sports-filters.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Filter bar for the sports page: sport / multi-league / market controls plus
 * kickoff-time chips. `filterMatches()` applies a SportsFilterState to a
 * fixture list — keep it in sync with the Match type in lib/betting-data.ts.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { useMemo, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  filterLiveMarkets,
  kickoffOptions,
  marketOptions,
  matches,
  sports,
} from "@/lib/betting-data";

export const SELECTED_LEAGUES_STORAGE_KEY = "smartbet_sports_selected_leagues";

export function loadPersistedLeagues(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(SELECTED_LEAGUES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0),
      ),
    );
  } catch {
    return [];
  }
}

export function savePersistedLeagues(leagues: string[]): void {
  if (typeof window === "undefined") return;
  try {
    if (leagues.length === 0) {
      localStorage.removeItem(SELECTED_LEAGUES_STORAGE_KEY);
    } else {
      localStorage.setItem(SELECTED_LEAGUES_STORAGE_KEY, JSON.stringify(leagues));
    }
  } catch {
    // Ignore storage errors
  }
}

export type SportsFilterState = {
  sport: string;
  leagues: string[];
  market: string;
  kickoff: string;
};

export const defaultFilters: SportsFilterState = {
  sport: "all",
  leagues: [],
  market: "1x2",
  kickoff: "all",
};

export function SportsFilters({
  value,
  onChange,
  showKickoff = true,
  matchesList,
}: {
  value: SportsFilterState;
  onChange: (v: SportsFilterState) => void;
  showKickoff?: boolean;
  matchesList?: typeof matches;
}) {
  const [leagueMenuOpen, setLeagueMenuOpen] = useState(false);
  const [leagueSearch, setLeagueSearch] = useState("");

  const activeMatches = useMemo(
    () =>
      Array.isArray(matchesList) && matchesList.length > 0
        ? matchesList
        : Array.isArray(matches)
          ? matches
          : [],
    [matchesList],
  );

  const { leagueOptions, leagueCounts } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of activeMatches) {
      if (!m) continue;
      if (value.sport !== "all" && (m.sport || "").toLowerCase() !== value.sport.toLowerCase()) {
        continue;
      }
      const name = m.league || "Unknown";
      counts.set(name, (counts.get(name) || 0) + 1);
    }

    const allNames = new Set<string>(counts.keys());
    for (const selected of value.leagues) {
      if (selected.trim()) allNames.add(selected);
    }

    return {
      leagueOptions: Array.from(allNames).sort((a, b) => a.localeCompare(b)),
      leagueCounts: counts,
    };
  }, [activeMatches, value.sport, value.leagues]);

  const filteredLeagueOptions = useMemo(() => {
    const q = leagueSearch.trim().toLowerCase();
    if (!q) return leagueOptions;
    return leagueOptions.filter((l) => l.toLowerCase().includes(q));
  }, [leagueOptions, leagueSearch]);

  const selectedSet = useMemo(
    () => new Set(value.leagues.map((l) => l.toLowerCase())),
    [value.leagues],
  );

  const toggleLeague = (leagueName: string) => {
    const targetLower = leagueName.toLowerCase();
    const exists = value.leagues.some((l) => l.toLowerCase() === targetLower);
    const nextLeagues = exists
      ? value.leagues.filter((l) => l.toLowerCase() !== targetLower)
      : [...value.leagues, leagueName];
    onChange({ ...value, leagues: nextLeagues });
  };

  const clearLeagues = () => {
    onChange({ ...value, leagues: [] });
  };

  const leagueTriggerLabel =
    value.leagues.length === 0
      ? "All leagues"
      : value.leagues.length === 1
        ? value.leagues[0]
        : `${value.leagues.length} leagues`;

  return (
    <div className="space-y-3 border-b border-border bg-card px-3 py-3">
      <div className="grid grid-cols-3 gap-2.5">
        <Select
          value={value.sport}
          onValueChange={(v) => onChange({ ...value, sport: v, leagues: [] })}
        >
          <SelectTrigger className="h-10 rounded-md bg-background text-xs font-medium">
            <SelectValue placeholder="Sport" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All sports</SelectItem>
            {sports.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Popover
          open={leagueMenuOpen}
          onOpenChange={(nextOpen) => {
            setLeagueMenuOpen(nextOpen);
            if (!nextOpen) setLeagueSearch("");
          }}
        >
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={
                value.leagues.length > 0
                  ? `Filter by leagues (${value.leagues.join(", ")})`
                  : "Filter by leagues (All leagues)"
              }
              aria-expanded={leagueMenuOpen}
              aria-haspopup="listbox"
              className={`flex h-10 w-full items-center justify-between gap-1.5 whitespace-nowrap rounded-md border px-3 py-2 text-xs font-medium shadow-sm ring-offset-background cursor-pointer transition-colors focus:outline-none focus:ring-1 focus:ring-ring ${
                value.leagues.length > 0
                  ? "border-accent/70 bg-background text-foreground"
                  : "border-input bg-background text-foreground"
              }`}
            >
              <span className="truncate text-left">{leagueTriggerLabel}</span>
              <ChevronDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="w-64 overflow-hidden border-border bg-popover p-0 text-popover-foreground"
          >
            <div className="flex items-center justify-between border-b border-border px-3 py-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                {value.leagues.length > 0 ? `${value.leagues.length} selected` : "Select leagues"}
              </span>
              {value.leagues.length > 0 && (
                <button
                  type="button"
                  onClick={clearLeagues}
                  className="text-[11px] font-semibold text-accent hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded px-1"
                >
                  Clear all
                </button>
              )}
            </div>

            {leagueOptions.length > 6 && (
              <div className="border-b border-border p-2">
                <div className="flex items-center gap-1.5 rounded-md border border-input bg-background px-2 py-1">
                  <Search
                    className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={leagueSearch}
                    onChange={(e) => setLeagueSearch(e.target.value)}
                    placeholder="Find league..."
                    aria-label="Search leagues"
                    className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
                  />
                  {leagueSearch && (
                    <button
                      type="button"
                      onClick={() => setLeagueSearch("")}
                      aria-label="Clear league search"
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div
              role="listbox"
              aria-multiselectable="true"
              aria-label="Leagues"
              className="max-h-64 overflow-y-auto p-1"
            >
              <button
                type="button"
                role="option"
                aria-selected={value.leagues.length === 0}
                onClick={clearLeagues}
                className={`flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent/15 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
                  value.leagues.length === 0
                    ? "font-semibold text-foreground"
                    : "text-foreground/90"
                }`}
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border transition-colors ${
                    value.leagues.length === 0
                      ? "border-accent bg-accent text-accent-foreground"
                      : "border-muted-foreground/40 bg-background"
                  }`}
                >
                  {value.leagues.length === 0 && <Check className="h-3 w-3 stroke-[2.5]" />}
                </span>
                <span className="flex-1 truncate">All leagues</span>
              </button>

              {filteredLeagueOptions.length === 0 ? (
                <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                  No matching leagues
                </p>
              ) : (
                filteredLeagueOptions.map((l) => {
                  const checked = selectedSet.has(l.toLowerCase());
                  const count = leagueCounts.get(l);
                  return (
                    <button
                      key={l}
                      type="button"
                      role="option"
                      aria-selected={checked}
                      onClick={() => toggleLeague(l)}
                      className={`flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent/15 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
                        checked ? "font-semibold text-foreground" : "text-foreground/90"
                      }`}
                    >
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border transition-colors ${
                          checked
                            ? "border-accent bg-accent text-accent-foreground"
                            : "border-muted-foreground/40 bg-background"
                        }`}
                      >
                        {checked && <Check className="h-3 w-3 stroke-[2.5]" />}
                      </span>
                      <span className="flex-1 truncate">{l}</span>
                      {typeof count === "number" && (
                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </PopoverContent>
        </Popover>

        <Select value={value.market} onValueChange={(v) => onChange({ ...value, market: v })}>
          <SelectTrigger className="h-10 rounded-md bg-background text-xs font-medium">
            <SelectValue placeholder="Market" />
          </SelectTrigger>
          <SelectContent>
            {marketOptions.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {value.leagues.length > 0 && (
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
          {value.leagues.map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => toggleLeague(l)}
              aria-label={`Remove ${l} filter`}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-accent/40 bg-accent/15 px-2 py-1 text-[11px] font-semibold text-foreground transition-colors hover:bg-accent/25"
            >
              <span className="max-w-[160px] truncate">{l}</span>
              <X className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
            </button>
          ))}
          {value.leagues.length > 1 && (
            <button
              type="button"
              onClick={clearLeagues}
              className="shrink-0 px-1.5 py-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {showKickoff && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          {kickoffOptions.map((k) => (
            <button
              key={k.id}
              type="button"
              onClick={() => onChange({ ...value, kickoff: k.id })}
              className={`shrink-0 rounded-md border px-3 py-1.5 text-[10px] font-semibold transition-colors ${
                value.kickoff === k.id
                  ? "border-odds-active bg-odds-active text-odds-active-foreground"
                  : "border-border bg-secondary text-secondary-foreground hover:border-accent/50"
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function filterMatches(all: typeof matches, f: SportsFilterState) {
  if (!Array.isArray(all)) return [];
  const selectedLeaguesLower = new Set(f.leagues.map((l) => l.toLowerCase()));

  return all.filter((m) => {
    if (!m) return false;
    if (f.sport !== "all" && (m.sport || "").toLowerCase() !== f.sport.toLowerCase()) {
      return false;
    }
    if (
      selectedLeaguesLower.size > 0 &&
      !selectedLeaguesLower.has((m.league || "").toLowerCase())
    ) {
      return false;
    }
    if (f.kickoff !== "all" && m.day !== f.kickoff) {
      return false;
    }
    if (f.market !== "all") {
      const availableMarkets = filterLiveMarkets(m);
      if (!availableMarkets.some((mk) => mk.id === f.market)) {
        return false;
      }
    }
    return true;
  });
}
