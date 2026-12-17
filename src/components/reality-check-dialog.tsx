/**
 * reality-check-dialog.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Periodic Reality Check modal triggered only after the player's configured
 * active session interval elapses. Displays session elapsed time, today's
 * deposit/stake totals, and offers Continue, Take 24h Break, or Manage Limits.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Clock, PauseCircle, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatUgx } from "@/lib/betting-data";
import { useResponsibleGaming } from "@/lib/responsible-gaming-context";

function formatDuration(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs.toString().padStart(2, "0")}s`;
  return `${secs}s`;
}

export function RealityCheckDialog() {
  const {
    realityCheckOpen,
    dismissRealityCheck,
    sessionSeconds,
    dailySessionMinutesUsed,
    usage,
    limits,
    activateSelfExclusion,
  } = useResponsibleGaming();
  const [pausing, setPausing] = useState(false);

  const handleQuickTimeout = async () => {
    setPausing(true);
    try {
      await activateSelfExclusion("24h", "Triggered from Reality Check");
      toast.success("24-hour cool-off activated. Betting and deposits are now paused.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not activate 24h cool-off");
    } finally {
      setPausing(false);
    }
  };

  return (
    <Dialog
      open={realityCheckOpen}
      onOpenChange={(open) => {
        if (!open) dismissRealityCheck();
      }}
    >
      <DialogContent className="max-w-md border-border bg-card text-card-foreground">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-[#60a5fa]" aria-hidden="true" />
            <DialogTitle className="font-display text-base font-bold uppercase tracking-wide">
              Reality Check
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-white/75">
            Scheduled {limits.realityCheckMinutes ?? 60}-minute play reminder to help you stay in
            control.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-background p-3 text-xs">
            <div>
              <p className="text-muted-foreground">Current Session</p>
              <p className="mt-0.5 font-mono text-base font-bold tabular-nums text-foreground">
                {formatDuration(sessionSeconds)}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Today&apos;s Play Time</p>
              <p className="mt-0.5 font-mono text-base font-bold tabular-nums text-foreground">
                {dailySessionMinutesUsed} min
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Deposited (24h)</p>
              <p className="mt-0.5 font-mono font-bold tabular-nums text-foreground">
                {formatUgx(usage.dailyDeposited)}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Staked (24h)</p>
              <p className="mt-0.5 font-mono font-bold tabular-nums text-foreground">
                {formatUgx(usage.dailyStaked)}
              </p>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-muted-foreground">
            Only bet what you can afford to lose. You can pause play for 24 hours immediately or
            adjust your deposit and stake limits anytime.
          </p>

          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              type="button"
              onClick={dismissRealityCheck}
              className="flex-1 bg-accent text-xs font-bold uppercase tracking-wide text-accent-foreground hover:bg-accent/90"
            >
              Continue Playing
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pausing}
              onClick={() => void handleQuickTimeout()}
              className="flex-1 gap-1.5 text-xs font-bold"
            >
              <PauseCircle className="h-4 w-4" aria-hidden="true" />
              {pausing ? "Pausing..." : "Take 24h Break"}
            </Button>
          </div>

          <div className="text-center">
            <Link
              to="/responsible-gaming"
              onClick={dismissRealityCheck}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Manage Limits &amp; Self-Exclusion
            </Link>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
