/**
 * routes/responsible-gaming.tsx — RESPONSIBLE GAMING & SELF-EXCLUSION CENTER.
 *
 * Allows players to configure:
 * - Deposit limits (daily / weekly / monthly)
 * - Stake & daily loss limits
 * - 24h cooling-off delay for limit increases (decreases apply immediately)
 * - Time-Outs (24h, 7d, 30d) & Self-Exclusion (6m, 1y, 5y, permanent)
 * - Reality Check intervals, Daily Session time caps, Marketing opt-out
 * - Confidential client-side self-assessment & helpline resources
 */
import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Lock,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatUgx } from "@/lib/betting-data";
import type { LimitFieldKey, SelfExclusionDuration } from "@/lib/api-smartbet";
import { useResponsibleGaming } from "@/lib/responsible-gaming-context";
import { getSinglePaneMainClass, useKiosk } from "@/lib/kiosk-context";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/responsible-gaming")({
  head: () => ({
    meta: [
      { title: "Responsible Gaming & Self-Exclusion · SMARTBET" },
      {
        name: "description",
        content:
          "Set deposit limits, stake limits, session reminders, cool-off breaks, or self-exclusion on your SMARTBET account.",
      },
      { property: "og:title", content: "Responsible Gaming · SMARTBET" },
      {
        property: "og:description",
        content: "Manage personal betting limits, reality checks, and self-exclusion controls.",
      },
    ],
  }),
  component: ResponsibleGamingPage,
});

const LIMIT_FIELD_LABELS: Record<LimitFieldKey, string> = {
  dailyDepositLimit: "Daily Deposit Limit",
  weeklyDepositLimit: "Weekly Deposit Limit",
  monthlyDepositLimit: "Monthly Deposit Limit",
  dailyLossLimit: "Daily Wagering / Loss Limit",
  maxSingleStake: "Max Single Bet Stake",
};

const TIMEOUT_OPTIONS: Array<{
  duration: SelfExclusionDuration;
  label: string;
  description: string;
}> = [
  {
    duration: "24h",
    label: "24 Hours",
    description: "Short cool-off break to step back for one day.",
  },
  {
    duration: "7d",
    label: "7 Days",
    description: "One-week pause from all sports bets, casino, and deposits.",
  },
  {
    duration: "30d",
    label: "30 Days",
    description: "Full month break before resuming play.",
  },
];

const EXCLUSION_OPTIONS: Array<{
  duration: SelfExclusionDuration;
  label: string;
  description: string;
}> = [
  {
    duration: "6m",
    label: "6 Months",
    description: "Minimum formal self-exclusion period. Cannot be lifted early.",
  },
  {
    duration: "1y",
    label: "1 Year",
    description: "Full-year lock across sportsbook, live betting, and instant games.",
  },
  {
    duration: "5y",
    label: "5 Years",
    description: "Extended multi-year account protection.",
  },
  {
    duration: "permanent",
    label: "Permanent",
    description: "Irreversible account self-exclusion. Cannot be reopened.",
  },
];

const SELF_CHECK_QUESTIONS = [
  "Do you often bet more money than you originally planned to spend?",
  "Have you tried to win back losses by placing larger or more frequent bets?",
  "Has betting caused you to miss work, study, or family commitments?",
  "Have you borrowed money or sold belongings to fund betting?",
  "Do you feel anxious, irritable, or stressed when trying to cut down on betting?",
];

function toInputStr(val: number | null): string {
  return val === null ? "" : String(val);
}

function parseInputLimit(raw: string): number | null {
  const cleaned = raw.replace(/[^\d]/g, "");
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : null;
}

function formatSecondsCompact(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const hrs = Math.floor(mins / 60);
  if (hrs > 0) return `${hrs}h ${mins % 60}m`;
  return `${mins}m ${totalSeconds % 60}s`;
}

function ResponsibleGamingPage() {
  const { isKioskLayout } = useKiosk();
  const { isAuthenticated, loading: authLoading } = useAuth();
  const {
    limits,
    pendingChanges,
    selfExclusion,
    usage,
    isExcluded,
    isTimeOut,
    exclusionEndsLabel,
    sessionSeconds,
    dailySessionMinutesUsed,
    updateLimits,
    activateSelfExclusion,
    cancelPendingChange,
  } = useResponsibleGaming();
  const controlsLocked = isExcluded || !isAuthenticated;

  // Limit form state
  const [dailyDep, setDailyDep] = useState(toInputStr(limits.dailyDepositLimit));
  const [weeklyDep, setWeeklyDep] = useState(toInputStr(limits.weeklyDepositLimit));
  const [monthlyDep, setMonthlyDep] = useState(toInputStr(limits.monthlyDepositLimit));
  const [dailyLoss, setDailyLoss] = useState(toInputStr(limits.dailyLossLimit));
  const [maxStake, setMaxStake] = useState(toInputStr(limits.maxSingleStake));
  const [realityMin, setRealityMin] = useState<string>(
    limits.realityCheckMinutes === null ? "off" : String(limits.realityCheckMinutes),
  );
  const [sessionCapMin, setSessionCapMin] = useState<string>(
    limits.dailySessionMinutes === null ? "off" : String(limits.dailySessionMinutes),
  );
  const [marketingOptOut, setMarketingOptOut] = useState(limits.marketingOptOut);
  const [savingLimits, setSavingLimits] = useState(false);

  // Sync local inputs when remote/persisted limits hydrate
  useEffect(() => {
    setDailyDep(toInputStr(limits.dailyDepositLimit));
    setWeeklyDep(toInputStr(limits.weeklyDepositLimit));
    setMonthlyDep(toInputStr(limits.monthlyDepositLimit));
    setDailyLoss(toInputStr(limits.dailyLossLimit));
    setMaxStake(toInputStr(limits.maxSingleStake));
    setRealityMin(limits.realityCheckMinutes === null ? "off" : String(limits.realityCheckMinutes));
    setSessionCapMin(
      limits.dailySessionMinutes === null ? "off" : String(limits.dailySessionMinutes),
    );
    setMarketingOptOut(limits.marketingOptOut);
  }, [limits]);

  // Self-exclusion confirmation dialog state
  const [selectedDuration, setSelectedDuration] = useState<SelfExclusionDuration>("6m");
  const [exclusionReason, setExclusionReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState("");
  const [confirmAck, setConfirmAck] = useState(false);
  const [submittingExcl, setSubmittingExcl] = useState(false);

  // Confidential client-only self-assessment state
  const [assessmentAnswers, setAssessmentAnswers] = useState<Record<number, boolean>>({});
  const yesCount = useMemo(
    () => Object.values(assessmentAnswers).filter(Boolean).length,
    [assessmentAnswers],
  );

  const handleSaveLimits = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isAuthenticated) {
      toast.error("Please sign in to configure personal account limits.");
      return;
    }
    if (isExcluded) {
      toast.error("Limits cannot be modified while self-exclusion is active.");
      return;
    }
    const parsedDailyDep = parseInputLimit(dailyDep);
    const parsedWeeklyDep = parseInputLimit(weeklyDep);
    const parsedMonthlyDep = parseInputLimit(monthlyDep);

    if (parsedDailyDep !== null && parsedWeeklyDep !== null && parsedDailyDep > parsedWeeklyDep) {
      toast.error("Daily deposit limit cannot exceed weekly deposit limit.");
      return;
    }
    if (
      parsedWeeklyDep !== null &&
      parsedMonthlyDep !== null &&
      parsedWeeklyDep > parsedMonthlyDep
    ) {
      toast.error("Weekly deposit limit cannot exceed monthly deposit limit.");
      return;
    }

    setSavingLimits(true);
    try {
      const updated = await updateLimits({
        dailyDepositLimit: parsedDailyDep,
        weeklyDepositLimit: parsedWeeklyDep,
        monthlyDepositLimit: parsedMonthlyDep,
        dailyLossLimit: parseInputLimit(dailyLoss),
        maxSingleStake: parseInputLimit(maxStake),
        realityCheckMinutes: realityMin === "off" ? null : Number(realityMin),
        dailySessionMinutes: sessionCapMin === "off" ? null : Number(sessionCapMin),
        marketingOptOut,
      });

      if (updated.pendingChanges.length > 0) {
        toast.success(
          "Tighter limits applied immediately. Limit increases are scheduled after the 24-hour cooling-off period.",
        );
      } else {
        toast.success("Responsible gaming preferences updated.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save limits");
    } finally {
      setSavingLimits(false);
    }
  };

  const handleCancelPending = async (field: LimitFieldKey) => {
    try {
      await cancelPendingChange(field);
      toast.success(`Cancelled pending increase for ${LIMIT_FIELD_LABELS[field]}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to cancel pending change");
    }
  };

  const openExclusionConfirmation = (duration: SelfExclusionDuration) => {
    if (!isAuthenticated) {
      toast.error("Please sign in to activate cool-off or self-exclusion.");
      return;
    }
    setSelectedDuration(duration);
    setConfirmPhrase("");
    setConfirmAck(false);
    setConfirmOpen(true);
  };

  const requiredKeyword =
    selectedDuration === "24h" || selectedDuration === "7d" || selectedDuration === "30d"
      ? "PAUSE"
      : "EXCLUDE";

  const handleConfirmSelfExclusion = async () => {
    if (!confirmAck || confirmPhrase.trim().toUpperCase() !== requiredKeyword) {
      return;
    }
    setSubmittingExcl(true);
    try {
      await activateSelfExclusion(selectedDuration, exclusionReason);
      setConfirmOpen(false);
      setExclusionReason("");
      toast.success(
        selectedDuration === "24h" || selectedDuration === "7d" || selectedDuration === "30d"
          ? "Cool-off break activated immediately."
          : "Self-exclusion activated. All betting and deposits are now blocked.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to activate self-exclusion");
    } finally {
      setSubmittingExcl(false);
    }
  };

  const dailyDepRemaining =
    limits.dailyDepositLimit !== null
      ? Math.max(0, limits.dailyDepositLimit - usage.dailyDeposited)
      : null;

  const dailyStakeRemaining =
    limits.dailyLossLimit !== null ? Math.max(0, limits.dailyLossLimit - usage.dailyStaked) : null;

  return (
    <main
      className={getSinglePaneMainClass(isKioskLayout, "mx-auto w-full max-w-[968px] px-3 py-5")}
    >
      {/* Header & Summary */}
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
            Responsible Gaming &amp; Self-Exclusion
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Control your deposits, stakes, session duration, or step away with a cool-off or
            self-exclusion. Players must be 25+.
          </p>
        </div>
        <Link
          to="/withdraw"
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
        >
          Withdraw Funds
        </Link>
      </header>

      {/* Sign-In Notice for Account Controls */}
      {!authLoading && !isAuthenticated && (
        <section
          aria-label="Sign in required for account controls"
          className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4"
        >
          <div className="space-y-0.5">
            <h2 className="font-display text-sm font-bold text-foreground">
              Sign in to manage personal account limits &amp; self-exclusion
            </h2>
            <p className="text-xs text-muted-foreground">
              Deposit limits, stake caps, and self-exclusion apply only to the signed-in player
              account. Self-check and support helplines below are available anytime.
            </p>
          </div>
          <Link
            to="/auth"
            search={{ tab: "login" }}
            className="inline-flex h-9 items-center justify-center rounded-md bg-accent px-4 text-xs font-bold uppercase tracking-wide text-accent-foreground transition-colors hover:bg-accent/90"
          >
            Sign in
          </Link>
        </section>
      )}

      {/* Active Self-Exclusion / Time-Out Notice */}
      {isExcluded && selfExclusion && (
        <section
          role="alert"
          className="mb-5 rounded-lg border border-destructive/50 bg-destructive/10 p-4"
        >
          <div className="flex items-start gap-3">
            <Ban className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="font-display text-base font-bold text-foreground">
                {isTimeOut ? "Cool-Off Break Active" : "Self-Exclusion Active"} ·{" "}
                {exclusionEndsLabel === "Permanent"
                  ? "Permanent Lock"
                  : `Ends ${exclusionEndsLabel}`}
              </h2>
              <p className="text-xs leading-relaxed text-foreground/85">
                Sports betting, casino/crash games, deposits, and promotional messages are locked.
                This restriction cannot be shortened or lifted early. You may still{" "}
                <Link to="/withdraw" className="font-semibold underline underline-offset-2">
                  withdraw available funds
                </Link>{" "}
                or review{" "}
                <Link to="/transactions" className="font-semibold underline underline-offset-2">
                  account history
                </Link>
                .
              </p>
              {selfExclusion.reason && (
                <p className="text-xs text-muted-foreground">
                  Recorded note: {selfExclusion.reason}
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 4-Metric Protection Snapshot */}
      <section
        aria-label="Current protection status"
        className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <div className="rounded-lg border border-border bg-card p-3.5">
          <p className="text-xs text-muted-foreground">Account Status</p>
          <p className="mt-1 flex items-center gap-1.5 text-sm font-bold text-foreground">
            {!isAuthenticated ? (
              <>
                <Lock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span>Sign in required</span>
              </>
            ) : isExcluded ? (
              <>
                <Lock className="h-4 w-4 text-destructive" aria-hidden="true" />
                <span>{isTimeOut ? "Time-Out" : "Self-Excluded"}</span>
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4 text-accent" aria-hidden="true" />
                <span>Active · Protected</span>
              </>
            )}
          </p>
        </div>

        <div className="rounded-lg border border-border bg-card p-3.5">
          <p className="text-xs text-muted-foreground">Current Session</p>
          <p className="mt-1 font-mono text-sm font-bold tabular-nums text-foreground">
            {formatSecondsCompact(sessionSeconds)} · {dailySessionMinutesUsed}m today
          </p>
        </div>

        <div className="rounded-lg border border-border bg-card p-3.5">
          <p className="text-xs text-muted-foreground">Daily Deposit Left</p>
          <p className="mt-1 font-mono text-sm font-bold tabular-nums text-foreground">
            {dailyDepRemaining === null ? "No cap set" : formatUgx(dailyDepRemaining)}
          </p>
        </div>

        <div className="rounded-lg border border-border bg-card p-3.5">
          <p className="text-xs text-muted-foreground">Daily Stake Left</p>
          <p className="mt-1 font-mono text-sm font-bold tabular-nums text-foreground">
            {dailyStakeRemaining === null ? "No cap set" : formatUgx(dailyStakeRemaining)}
          </p>
        </div>
      </section>

      <Tabs defaultValue="limits" className="space-y-4">
        <TabsList className="grid w-full grid-cols-2 gap-1 sm:grid-cols-4">
          <TabsTrigger value="limits" className="text-xs font-semibold">
            Spend Limits
          </TabsTrigger>
          <TabsTrigger value="exclusion" className="text-xs font-semibold">
            Self-Exclusion
          </TabsTrigger>
          <TabsTrigger value="session" className="text-xs font-semibold">
            Session &amp; Alerts
          </TabsTrigger>
          <TabsTrigger value="support" className="text-xs font-semibold">
            Self-Check &amp; Help
          </TabsTrigger>
        </TabsList>

        {/* ── TAB 1: DEPOSIT, STAKE & LOSS LIMITS ───────────────────────── */}
        <TabsContent value="limits" className="space-y-4">
          {pendingChanges.length > 0 && (
            <section
              aria-label="Pending limit increases"
              className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4"
            >
              <div className="flex items-start gap-2.5">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
                <div className="flex-1 space-y-2">
                  <h2 className="text-sm font-bold text-foreground">
                    24-Hour Cooling-Off Pending Changes
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    To protect against impulsive decisions, increasing or removing a limit takes
                    effect after 24 hours. You may cancel a pending increase at any time.
                  </p>
                  <div className="divide-y divide-border rounded-md border border-border bg-card">
                    {pendingChanges.map((ch) => (
                      <div
                        key={ch.field}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-foreground">
                            {LIMIT_FIELD_LABELS[ch.field]}
                          </span>
                          <span className="mx-1.5 text-muted-foreground">→</span>
                          <span className="font-mono font-bold tabular-nums text-foreground">
                            {ch.newValue === null ? "No limit" : formatUgx(ch.newValue)}
                          </span>
                          <p className="text-[11px] text-muted-foreground">
                            Effective{" "}
                            {new Date(ch.effectiveAt).toLocaleString([], {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleCancelPending(ch.field)}
                          className="h-8 text-xs"
                        >
                          Cancel Increase
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          )}

          <form
            onSubmit={handleSaveLimits}
            className="space-y-5 rounded-lg border border-border bg-card p-5"
          >
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 className="flex items-center gap-2 font-display text-base font-bold text-foreground">
                  <SlidersHorizontal className="h-4 w-4 text-accent" aria-hidden="true" />
                  Deposit &amp; Wagering Caps
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Lowering any limit takes effect immediately. Increasing or clearing an active
                  limit requires a 24-hour cooling-off delay.
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="rg-daily-dep" className="text-xs font-semibold">
                  Daily Deposit Limit (UGX)
                </Label>
                <Input
                  id="rg-daily-dep"
                  inputMode="numeric"
                  disabled={controlsLocked}
                  value={dailyDep}
                  onChange={(e) => setDailyDep(e.target.value.replace(/[^\d]/g, ""))}
                  placeholder="No limit"
                  className="font-mono tabular-nums"
                />
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  Used 24h: {formatUgx(usage.dailyDeposited)}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rg-weekly-dep" className="text-xs font-semibold">
                  Weekly Deposit Limit (UGX)
                </Label>
                <Input
                  id="rg-weekly-dep"
                  inputMode="numeric"
                  disabled={controlsLocked}
                  value={weeklyDep}
                  onChange={(e) => setWeeklyDep(e.target.value.replace(/[^\d]/g, ""))}
                  placeholder="No limit"
                  className="font-mono tabular-nums"
                />
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  Used 7d: {formatUgx(usage.weeklyDeposited)}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rg-monthly-dep" className="text-xs font-semibold">
                  Monthly Deposit Limit (UGX)
                </Label>
                <Input
                  id="rg-monthly-dep"
                  inputMode="numeric"
                  disabled={controlsLocked}
                  value={monthlyDep}
                  onChange={(e) => setMonthlyDep(e.target.value.replace(/[^\d]/g, ""))}
                  placeholder="No limit"
                  className="font-mono tabular-nums"
                />
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  Used 30d: {formatUgx(usage.monthlyDeposited)}
                </p>
              </div>
            </div>

            <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="rg-max-stake" className="text-xs font-semibold">
                  Max Single Bet Stake (UGX)
                </Label>
                <Input
                  id="rg-max-stake"
                  inputMode="numeric"
                  disabled={controlsLocked}
                  value={maxStake}
                  onChange={(e) => setMaxStake(e.target.value.replace(/[^\d]/g, ""))}
                  placeholder="No limit"
                  className="font-mono tabular-nums"
                />
                <p className="text-[11px] text-muted-foreground">
                  Caps the stake amount on any individual sportsbook ticket.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rg-daily-loss" className="text-xs font-semibold">
                  Daily Wagering / Loss Limit (UGX)
                </Label>
                <Input
                  id="rg-daily-loss"
                  inputMode="numeric"
                  disabled={controlsLocked}
                  value={dailyLoss}
                  onChange={(e) => setDailyLoss(e.target.value.replace(/[^\d]/g, ""))}
                  placeholder="No limit"
                  className="font-mono tabular-nums"
                />
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  Staked 24h: {formatUgx(usage.dailyStaked)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div className="flex flex-wrap gap-2">
                {[10000, 50000, 100000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={controlsLocked}
                    onClick={() => setDailyDep(String(preset))}
                    className="rounded-md border border-border bg-secondary px-2.5 py-1.5 font-mono text-xs font-semibold text-secondary-foreground transition-colors hover:bg-muted disabled:opacity-50"
                  >
                    Daily {formatUgx(preset)}
                  </button>
                ))}
              </div>

              <Button
                type="submit"
                disabled={savingLimits || controlsLocked}
                className="bg-accent px-5 text-xs font-bold uppercase tracking-wide text-accent-foreground hover:bg-accent/90"
              >
                {savingLimits ? "Saving..." : "Save Limits"}
              </Button>
            </div>
          </form>
        </TabsContent>

        {/* ── TAB 2: TIME-OUT & SELF-EXCLUSION ──────────────────────────── */}
        <TabsContent value="exclusion" className="space-y-5">
          <section className="space-y-4 rounded-lg border border-border bg-card p-5">
            <div>
              <h2 className="font-display text-base font-bold text-foreground">
                Short Cool-Off / Time-Out
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Take an immediate short break from betting and deposits. Automatically lifts when
                the selected period ends.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {TIMEOUT_OPTIONS.map((opt) => (
                <div
                  key={opt.duration}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-background p-4"
                >
                  <div>
                    <p className="font-display text-sm font-bold text-foreground">{opt.label}</p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {opt.description}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!isAuthenticated || selfExclusion?.duration === "permanent"}
                    onClick={() => openExclusionConfirmation(opt.duration)}
                    className="w-full text-xs font-bold"
                  >
                    Take {opt.label} Break
                  </Button>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-4 rounded-lg border border-destructive/35 bg-card p-5">
            <div className="flex items-start gap-2.5">
              <ShieldAlert
                className="mt-0.5 h-5 w-5 shrink-0 text-destructive"
                aria-hidden="true"
              />
              <div>
                <h2 className="font-display text-base font-bold text-foreground">
                  Formal Self-Exclusion
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Self-exclusion immediately blocks sports betting, casino/crash play, deposits, and
                  promotional alerts. Once active, it cannot be cancelled or shortened early.
                  Withdrawals remain enabled.
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rg-excl-reason" className="text-xs font-semibold">
                Optional Note (stored privately for your records)
              </Label>
              <Input
                id="rg-excl-reason"
                disabled={!isAuthenticated}
                value={exclusionReason}
                onChange={(e) => setExclusionReason(e.target.value)}
                maxLength={240}
                placeholder="e.g. Stepping back to focus on personal budget"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {EXCLUSION_OPTIONS.map((opt) => (
                <div
                  key={opt.duration}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-background p-4"
                >
                  <div>
                    <p className="font-display text-sm font-bold text-foreground">{opt.label}</p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {opt.description}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={!isAuthenticated || selfExclusion?.duration === "permanent"}
                    onClick={() => openExclusionConfirmation(opt.duration)}
                    className="w-full text-xs font-bold"
                  >
                    Exclude {opt.label}
                  </Button>
                </div>
              ))}
            </div>
          </section>
        </TabsContent>

        {/* ── TAB 3: REALITY CHECK, SESSION TIME & MARKETING OPT-OUT ──── */}
        <TabsContent value="session" className="space-y-4">
          <form
            onSubmit={handleSaveLimits}
            className="space-y-5 rounded-lg border border-border bg-card p-5"
          >
            <div>
              <h2 className="font-display text-base font-bold text-foreground">
                Session Controls &amp; Communication Preferences
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Configure periodic reality check reminders, daily play-time caps, and promotional
                communication preferences.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="rg-reality-check" className="text-xs font-semibold">
                  Reality Check Reminder Interval
                </Label>
                <select
                  id="rg-reality-check"
                  disabled={controlsLocked}
                  value={realityMin}
                  onChange={(e) => setRealityMin(e.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="off">Off</option>
                  <option value="15">Every 15 minutes</option>
                  <option value="30">Every 30 minutes</option>
                  <option value="60">Every 60 minutes (Recommended)</option>
                  <option value="120">Every 2 hours</option>
                </select>
                <p className="text-[11px] text-muted-foreground">
                  Displays a time &amp; spend summary after continuous activity.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rg-session-cap" className="text-xs font-semibold">
                  Daily Play Time Limit
                </Label>
                <select
                  id="rg-session-cap"
                  disabled={controlsLocked}
                  value={sessionCapMin}
                  onChange={(e) => setSessionCapMin(e.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="off">No daily time limit</option>
                  <option value="30">30 minutes per day</option>
                  <option value="60">1 hour per day</option>
                  <option value="120">2 hours per day</option>
                  <option value="240">4 hours per day</option>
                </select>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  Logged today: {dailySessionMinutesUsed} min
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-background p-4">
              <div>
                <Label htmlFor="rg-marketing-optout" className="text-sm font-semibold">
                  Opt out of promotional &amp; bonus alerts
                </Label>
                <p className="text-xs text-muted-foreground">
                  Stops promotional SMS, push alerts, and bonus notifications. Enabled automatically
                  during self-exclusion.
                </p>
              </div>
              <Switch
                id="rg-marketing-optout"
                checked={marketingOptOut || isExcluded}
                disabled={controlsLocked}
                onCheckedChange={setMarketingOptOut}
              />
            </div>

            <div className="flex justify-end border-t border-border pt-4">
              <Button
                type="submit"
                disabled={savingLimits || controlsLocked}
                className="bg-accent px-5 text-xs font-bold uppercase tracking-wide text-accent-foreground hover:bg-accent/90"
              >
                {savingLimits ? "Saving..." : "Save Session Settings"}
              </Button>
            </div>
          </form>
        </TabsContent>

        {/* ── TAB 4: CONFIDENTIAL SELF-ASSESSMENT & SUPPORT ────────────── */}
        <TabsContent value="support" className="space-y-4">
          <section className="space-y-4 rounded-lg border border-border bg-card p-5">
            <div>
              <h2 className="font-display text-base font-bold text-foreground">
                Confidential Self-Check
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Your responses stay strictly in your browser and are never stored or transmitted.
              </p>
            </div>

            <div className="divide-y divide-border rounded-lg border border-border">
              {SELF_CHECK_QUESTIONS.map((question, idx) => {
                const current = assessmentAnswers[idx];
                return (
                  <div
                    key={question}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <p className="min-w-0 flex-1 text-xs leading-relaxed text-foreground">
                      {idx + 1}. {question}
                    </p>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAssessmentAnswers((prev) => ({ ...prev, [idx]: true }))}
                        aria-pressed={current === true}
                        className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          current === true
                            ? "border-accent bg-accent text-accent-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        onClick={() => setAssessmentAnswers((prev) => ({ ...prev, [idx]: false }))}
                        aria-pressed={current === false}
                        className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          current === false
                            ? "border-accent bg-accent text-accent-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        No
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {Object.keys(assessmentAnswers).length > 0 && (
              <div
                className={`rounded-lg border p-4 text-xs ${
                  yesCount >= 2
                    ? "border-amber-500/40 bg-amber-500/10"
                    : "border-border bg-background"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {yesCount >= 2 ? (
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-amber-500"
                      aria-hidden="true"
                    />
                  ) : (
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                      aria-hidden="true"
                    />
                  )}
                  <div className="space-y-1">
                    <p className="font-bold text-foreground">
                      {yesCount >= 2
                        ? `You answered "Yes" to ${yesCount} of ${SELF_CHECK_QUESTIONS.length} questions.`
                        : `You answered "Yes" to ${yesCount} of ${SELF_CHECK_QUESTIONS.length} questions.`}
                    </p>
                    <p className="leading-relaxed text-muted-foreground">
                      {yesCount >= 2
                        ? "Consider setting stricter deposit limits, activating a 7-day or 6-month self-exclusion, or reaching out to a confidential support helpline below."
                        : "Keeping clear deposit and session limits helps ensure betting remains affordable entertainment."}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </section>

          <section className="space-y-3 rounded-lg border border-border bg-card p-5">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-foreground">
              <PhoneCall className="h-4 w-4 text-accent" aria-hidden="true" />
              Independent Support &amp; Helplines
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-background p-3.5 text-xs">
                <p className="font-bold text-foreground">SMARTBET Player Protection Desk</p>
                <p className="mt-1 text-muted-foreground">
                  Toll-free Uganda support:{" "}
                  <span className="font-mono font-semibold">0800 123 456</span>
                </p>
                <p className="mt-0.5 text-muted-foreground">Email: support@smartbet.example</p>
              </div>
              <div className="rounded-lg border border-border bg-background p-3.5 text-xs">
                <p className="font-bold text-foreground">
                  National Lotteries &amp; Gaming Regulatory Board
                </p>
                <p className="mt-1 text-muted-foreground">
                  Underage gambling (under 25) is strictly prohibited under Ugandan law.
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  International confidential peer support: Gambling Therapy · GamCare
                </p>
              </div>
            </div>
          </section>
        </TabsContent>
      </Tabs>

      {/* Self-Exclusion Confirmation Modal */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display uppercase tracking-wide">
              Confirm {requiredKeyword === "PAUSE" ? "Cool-Off Time-Out" : "Account Self-Exclusion"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {selectedDuration === "permanent"
                ? "Permanent self-exclusion is irreversible. Your account will be permanently locked from betting and deposits."
                : `Your account will be immediately locked from betting, instant games, and deposits for the selected duration (${selectedDuration}). It cannot be shortened once confirmed.`}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="rg-confirm-phrase" className="text-xs font-semibold">
                Type <span className="font-mono font-bold">{requiredKeyword}</span> to confirm
              </Label>
              <Input
                id="rg-confirm-phrase"
                value={confirmPhrase}
                onChange={(e) => setConfirmPhrase(e.target.value)}
                placeholder={requiredKeyword}
                className="font-mono uppercase"
                autoComplete="off"
              />
            </div>

            <div className="flex items-start gap-2.5">
              <Checkbox
                id="rg-confirm-ack"
                checked={confirmAck}
                onCheckedChange={(v) => setConfirmAck(v === true)}
              />
              <Label
                htmlFor="rg-confirm-ack"
                className="text-xs leading-relaxed text-muted-foreground"
              >
                I understand this restriction takes effect immediately and cannot be cancelled or
                shortened early. Withdrawals remain available.
              </Label>
            </div>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={submittingExcl}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={
                submittingExcl ||
                !confirmAck ||
                confirmPhrase.trim().toUpperCase() !== requiredKeyword
              }
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmSelfExclusion();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {submittingExcl ? "Activating..." : "Confirm Lock"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
