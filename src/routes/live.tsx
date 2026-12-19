/**
 * routes/live.tsx — LIVE betting page.
 * Streams real-time in-play fixtures via the live event stream (https://live.smbet.net/events)
 * with automatic fallback to HTTP matches feed polling.
 */
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { MatchCard } from "@/components/match-card";
import { BetSlip } from "@/components/bet-slip";
import { useLiveMatches } from "@/hooks/use-live-matches";
import { getSportsbookMainClass, useKiosk } from "@/lib/kiosk-context";
import { RotateCw, Loader2, Check } from "lucide-react";

export const Route = createFileRoute("/live")({
  head: () => ({
    meta: [
      { title: "Live betting · SMARTBET" },
      {
        name: "description",
        content:
          "In-play odds updating real-time via live stream on football, basketball and tennis at SMARTBET.",
      },
      { property: "og:title", content: "Live betting · SMARTBET" },
      {
        property: "og:description",
        content: "In-play odds updating real-time across football, basketball and tennis.",
      },
    ],
  }),
  component: LivePage,
});

function LivePage() {
  const { isKioskLayout } = useKiosk();
  const { matches: live, status, loading, refresh } = useLiveMatches();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [justRefreshed, setJustRefreshed] = useState(false);

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    setJustRefreshed(false);
    await refresh();
    setTimeout(() => {
      setIsRefreshing(false);
      setJustRefreshed(true);
      setTimeout(() => {
        setJustRefreshed(false);
      }, 2500);
    }, 600);
  };

  return (
    <main className={getSportsbookMainClass(isKioskLayout, "py-3")}>
      <div
        className={
          isKioskLayout
            ? "min-w-0 pb-4"
            : "no-scrollbar min-w-0 flex-1 md:h-full md:overflow-y-auto md:py-3"
        }
      >
        <section className="overflow-hidden md:rounded-lg md:border md:border-border">
          <header className="flex items-center justify-between bg-secondary px-3 py-2 font-display text-sm font-bold uppercase tracking-wide text-secondary-foreground">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 animate-pulse rounded-full bg-live" />
              <span>LIVE</span>
            </div>

            <div className="flex items-center gap-2">
              {justRefreshed && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400 animate-in fade-in zoom-in duration-200">
                  <Check className="h-3 w-3" /> Updated
                </span>
              )}
              <span className="text-xs font-mono tabular-nums opacity-70">
                {live.length} MATCHES
              </span>
              <button
                type="button"
                onClick={handleRefresh}
                disabled={loading || isRefreshing}
                aria-label="Refresh live matches"
                title="Refresh live match stream"
                className={`relative rounded p-1 transition-all ${
                  isRefreshing
                    ? "text-accent bg-accent/10"
                    : justRefreshed
                      ? "text-emerald-400 bg-emerald-500/10"
                      : "text-muted-foreground hover:bg-background hover:text-foreground"
                }`}
              >
                {justRefreshed ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400 animate-in fade-in" />
                ) : (
                  <RotateCw
                    className={`h-3.5 w-3.5 ${isRefreshing || loading ? "animate-spin text-accent" : ""}`}
                  />
                )}
              </button>
            </div>
          </header>

          {loading || (live.length === 0 && status === "connecting") ? (
            <div className="flex flex-col items-center justify-center py-14 px-4 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-accent" />
            </div>
          ) : live.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No in-play matches active right now. Check back shortly!
            </div>
          ) : (
            live.map((m) => <MatchCard key={m.id} match={m} />)
          )}
        </section>
      </div>
      <BetSlip />
    </main>
  );
}
