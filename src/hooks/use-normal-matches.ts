/**
 * hooks/use-normal-matches.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * React hook that loads normal fixtures from the SmartBet gamesBaseUrl feed
 * (https://api-games.smbet.net/) and falls back to local fixtures if offline.
 *
 * Implements a shared module cache to prevent redundant re-fetching across routes.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { useEffect, useState, useCallback } from "react";
import { smartBetApi, type CountryWithLeagues } from "@/lib/api-smartbet";
import { adaptNormalMatch } from "@/lib/matches-adapter";
import { matches as fallbackMatches, type Match } from "@/lib/betting-data";

let cachedMatches: Match[] | null = null;
let cachedCountries: CountryWithLeagues[] | null = null;
let inFlightFetch: Promise<Match[]> | null = null;

export function getCachedMatchById(id: string): Match | undefined {
  if (cachedMatches) {
    const found = cachedMatches.find((m) => m.id === id);
    if (found) return found;
  }
  return fallbackMatches.find((m) => m.id === id);
}

export function useNormalMatches() {
  const [matches, setMatches] = useState<Match[]>(() => cachedMatches || fallbackMatches);
  const [countries, setCountries] = useState<CountryWithLeagues[]>(() => cachedCountries || []);
  const [loading, setLoading] = useState<boolean>(() => !cachedMatches);
  const [error, setError] = useState<string | null>(null);

  const fetchMatches = useCallback(async (force = false) => {
    if (!force && cachedMatches && cachedMatches.length > 0) {
      setMatches(cachedMatches);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      if (!inFlightFetch || force) {
        inFlightFetch = (async () => {
          const feed = await smartBetApi.getNormalMatches();
          if (Array.isArray(feed) && feed.length > 0) {
            const adapted = feed.map(adaptNormalMatch);
            cachedMatches = adapted;
            return adapted;
          }
          return fallbackMatches;
        })();
      }

      const [adaptedMatches, countriesData] = await Promise.allSettled([
        inFlightFetch,
        smartBetApi.getCountriesWithLeagues().catch(() => []),
      ]);

      if (adaptedMatches.status === "fulfilled" && adaptedMatches.value.length > 0) {
        setMatches(adaptedMatches.value);
      } else {
        setMatches(cachedMatches || fallbackMatches);
      }

      if (countriesData.status === "fulfilled" && Array.isArray(countriesData.value)) {
        cachedCountries = countriesData.value;
        setCountries(countriesData.value);
      }
    } catch (err) {
      console.warn("[useNormalMatches] Error fetching matches feed, using cache or fallback:", err);
      setError(err instanceof Error ? err.message : "Failed to load feed");
      setMatches(cachedMatches || fallbackMatches);
    } finally {
      inFlightFetch = null;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMatches();
    // Auto-refresh normal matches and odds every 60 seconds in the background
    const interval = setInterval(() => fetchMatches(true), 60 * 1000);
    return () => clearInterval(interval);
  }, [fetchMatches]);

  return {
    matches,
    countries,
    loading,
    error,
    refresh: () => fetchMatches(true),
  };
}
