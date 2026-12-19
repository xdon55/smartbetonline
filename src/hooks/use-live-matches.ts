/**
 * hooks/use-live-matches.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * React hook that streams real-time live matches from the live event stream (https://live.smbet.net/events).
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { useEffect, useState, useCallback } from "react";
import { liveMatchesFeed, type LiveFeedStatus } from "@/lib/live-matches";
import { matches as fallbackMatches, type Match } from "@/lib/betting-data";

let cachedLiveMatches: Match[] = [];

export function useLiveMatches() {
  const [feedMatches, setFeedMatches] = useState<Match[]>(() => {
    const existing = liveMatchesFeed.getMatches();
    return existing.length > 0 ? existing : cachedLiveMatches;
  });
  const [status, setStatus] = useState<LiveFeedStatus>(() =>
    typeof window !== "undefined" ? liveMatchesFeed.getStatus() : "connecting",
  );
  const [loading, setLoading] = useState<boolean>(
    () => feedMatches.length === 0 && cachedLiveMatches.length === 0,
  );

  useEffect(() => {
    // Subscribe to the live event stream
    const unsubscribeMatches = liveMatchesFeed.subscribe((liveList) => {
      if (liveList && liveList.length > 0) {
        cachedLiveMatches = liveList;
        setFeedMatches(liveList);
        setLoading(false);
      }
    });

    const unsubscribeStatus = liveMatchesFeed.subscribeStatus((newStatus) => {
      setStatus(newStatus);
      if (newStatus === "connected" || newStatus === "error") {
        setLoading(false);
      }
    });

    return () => {
      unsubscribeMatches();
      unsubscribeStatus();
    };
  }, []);

  const refresh = useCallback(async () => {
    await liveMatchesFeed.requestRefresh();
    // Re-check after reconnection snapshot arrives
    setTimeout(() => {
      const current = liveMatchesFeed.getMatches();
      if (current.length > 0) {
        cachedLiveMatches = current;
        setFeedMatches(current);
      }
      setLoading(false);
    }, 450);
  }, []);

  // Use real socket matches if available, else cached, else fallback
  const displayMatches =
    feedMatches.length > 0
      ? feedMatches
      : cachedLiveMatches.length > 0
        ? cachedLiveMatches
        : fallbackMatches.filter((m) => m.live);

  return {
    matches: displayMatches,
    endedMatches: liveMatchesFeed.getEndedMatches(),
    status,
    loading: loading && displayMatches.length === 0,
    refresh,
    isRealTime: status === "connected" && displayMatches.length > 0,
  };
}
