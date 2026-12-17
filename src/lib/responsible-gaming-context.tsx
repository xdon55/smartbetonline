/**
 * responsible-gaming-context.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Global Responsible Gaming & Self-Exclusion state and enforcement layer.
 *
 * Implements:
 * - Self-exclusion & cool-off / time-out enforcement (24h, 7d, 30d, 6m, 1y, 5y, permanent)
 * - Deposit limits (daily, weekly, monthly) with rolling allowance tracking
 * - Single-stake & daily wagering/loss limits
 * - 24-hour cooling-off delay on limit increases / removals (decreases apply immediately)
 * - Live session timer, daily session cap, and Reality Check interval alerts
 * ─────────────────────────────────────────────────────────────────────────────
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  smartBetApi,
  type LimitFieldKey,
  type PendingLimitChange,
  type ResponsibleGamingLimits,
  type ResponsibleGamingPayload,
  type ResponsibleGamingUsage,
  type SelfExclusionDuration,
  type SelfExclusionRecord,
} from "@/lib/api-smartbet";
import { formatUgx } from "@/lib/betting-data";
import { useAuth } from "@/hooks/use-auth";

const RG_STORAGE_PREFIX = "smartbet_rg_v1:";
const SESSION_USAGE_KEY = "smartbet_rg_session_usage_v1";

const DEFAULT_LIMITS: ResponsibleGamingLimits = {
  dailyDepositLimit: null,
  weeklyDepositLimit: null,
  monthlyDepositLimit: null,
  dailyLossLimit: null,
  maxSingleStake: null,
  realityCheckMinutes: 60,
  dailySessionMinutes: null,
  marketingOptOut: false,
};

const DEFAULT_USAGE: ResponsibleGamingUsage = {
  dailyDeposited: 0,
  weeklyDeposited: 0,
  monthlyDeposited: 0,
  dailyStaked: 0,
};

const DEFAULT_PAYLOAD: ResponsibleGamingPayload = {
  limits: DEFAULT_LIMITS,
  pendingChanges: [],
  selfExclusion: null,
  usage: DEFAULT_USAGE,
  updatedAt: new Date(0).toISOString(),
};

type CachedRgState = {
  payload: ResponsibleGamingPayload;
  depositLedger: Array<{ amount: number; at: number }>;
  stakeLedger: Array<{ amount: number; at: number }>;
};

function createEmptyRgState(): CachedRgState {
  return {
    payload: DEFAULT_PAYLOAD,
    depositLedger: [],
    stakeLedger: [],
  };
}

export type GuardResult = {
  allowed: boolean;
  reason?: string;
  code?:
    | "SELF_EXCLUDED"
    | "SESSION_LIMIT"
    | "STAKE_LIMIT"
    | "DAILY_LOSS_LIMIT"
    | "DAILY_DEPOSIT_LIMIT"
    | "WEEKLY_DEPOSIT_LIMIT"
    | "MONTHLY_DEPOSIT_LIMIT";
};

export type ResponsibleGamingContextValue = {
  limits: ResponsibleGamingLimits;
  pendingChanges: PendingLimitChange[];
  selfExclusion: SelfExclusionRecord | null;
  usage: ResponsibleGamingUsage;
  loading: boolean;
  isExcluded: boolean;
  isTimeOut: boolean;
  exclusionEndsLabel: string;
  sessionSeconds: number;
  dailySessionMinutesUsed: number;
  isSessionLimitReached: boolean;
  realityCheckOpen: boolean;
  dismissRealityCheck: () => void;
  refresh: () => Promise<void>;
  updateLimits: (next: Partial<ResponsibleGamingLimits>) => Promise<ResponsibleGamingPayload>;
  activateSelfExclusion: (
    duration: SelfExclusionDuration,
    reason?: string,
  ) => Promise<ResponsibleGamingPayload>;
  cancelPendingChange: (field: LimitFieldKey) => Promise<ResponsibleGamingPayload>;
  checkBetAllowed: (stake: number) => GuardResult;
  checkDepositAllowed: (amount: number) => GuardResult;
  checkGamePlayAllowed: () => GuardResult;
  recordLocalDeposit: (amount: number) => void;
  recordLocalStake: (amount: number) => void;
};

const ResponsibleGamingContext = createContext<ResponsibleGamingContextValue | null>(null);

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const MONTH_MS = 30 * DAY_MS;
const COOL_OFF_MS = 24 * 60 * 60 * 1000;

function todayDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getDurationMs(duration: SelfExclusionDuration): number | null {
  switch (duration) {
    case "24h":
      return 24 * 60 * 60 * 1000;
    case "7d":
      return 7 * 24 * 60 * 60 * 1000;
    case "30d":
      return 30 * 24 * 60 * 60 * 1000;
    case "6m":
      return 180 * 24 * 60 * 60 * 1000;
    case "1y":
      return 365 * 24 * 60 * 60 * 1000;
    case "5y":
      return 5 * 365 * 24 * 60 * 60 * 1000;
    case "permanent":
      return null;
  }
}

function computeUsageFromLedgers(
  depositLedger: Array<{ amount: number; at: number }>,
  stakeLedger: Array<{ amount: number; at: number }>,
): ResponsibleGamingUsage {
  const now = Date.now();
  const sumSince = (arr: Array<{ amount: number; at: number }>, spanMs: number) =>
    arr.filter((e) => e.at >= now - spanMs).reduce((acc, e) => acc + e.amount, 0);

  return {
    dailyDeposited: sumSince(depositLedger, DAY_MS),
    weeklyDeposited: sumSince(depositLedger, WEEK_MS),
    monthlyDeposited: sumSince(depositLedger, MONTH_MS),
    dailyStaked: sumSince(stakeLedger, DAY_MS),
  };
}

function reconcileClientPayload(cache: CachedRgState): CachedRgState {
  const now = Date.now();
  const nextLimits = { ...DEFAULT_LIMITS, ...cache.payload.limits };
  let nextExclusion = cache.payload.selfExclusion;

  if (nextExclusion && nextExclusion.active && nextExclusion.endsAt) {
    const endMs = new Date(nextExclusion.endsAt).getTime();
    if (Number.isFinite(endMs) && endMs <= now) {
      nextExclusion = null;
    }
  }

  const stillPending: PendingLimitChange[] = [];
  for (const ch of cache.payload.pendingChanges ?? []) {
    if (new Date(ch.effectiveAt).getTime() <= now) {
      nextLimits[ch.field] = ch.newValue;
    } else {
      stillPending.push(ch);
    }
  }

  const cutoff = now - MONTH_MS;
  const depositLedger = (cache.depositLedger ?? []).filter((e) => e.at >= cutoff);
  const stakeLedger = (cache.stakeLedger ?? []).filter((e) => e.at >= cutoff);
  const computedUsage = computeUsageFromLedgers(depositLedger, stakeLedger);

  return {
    depositLedger,
    stakeLedger,
    payload: {
      limits: nextLimits,
      pendingChanges: stillPending,
      selfExclusion: nextExclusion,
      usage: {
        dailyDeposited: Math.max(
          cache.payload.usage?.dailyDeposited ?? 0,
          computedUsage.dailyDeposited,
        ),
        weeklyDeposited: Math.max(
          cache.payload.usage?.weeklyDeposited ?? 0,
          computedUsage.weeklyDeposited,
        ),
        monthlyDeposited: Math.max(
          cache.payload.usage?.monthlyDeposited ?? 0,
          computedUsage.monthlyDeposited,
        ),
        dailyStaked: Math.max(cache.payload.usage?.dailyStaked ?? 0, computedUsage.dailyStaked),
      },
      updatedAt: cache.payload.updatedAt,
    },
  };
}

function readCachedRg(ownerKey: string): CachedRgState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(`${RG_STORAGE_PREFIX}${ownerKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedRgState;
    if (!parsed?.payload?.limits) return null;
    return reconcileClientPayload(parsed);
  } catch {
    return null;
  }
}

function writeCachedRg(ownerKey: string, state: CachedRgState): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(`${RG_STORAGE_PREFIX}${ownerKey}`, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatExclusionEnd(excl: SelfExclusionRecord | null): string {
  if (!excl || !excl.active) return "";
  if (!excl.endsAt || excl.duration === "permanent") return "Permanent";
  return new Date(excl.endsAt).toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function ResponsibleGamingProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const ownerKey =
    isAuthenticated && user ? (user.id || user.username || "").trim().toLowerCase() || null : null;

  const [state, setState] = useState<CachedRgState>(() => createEmptyRgState());
  const [loading, setLoading] = useState(true);
  const [sessionSeconds, setSessionSeconds] = useState(0);
  const [dailySessionSeconds, setDailySessionSeconds] = useState(0);
  const [realityCheckOpen, setRealityCheckOpen] = useState(false);

  const lastRealityAckAtRef = useRef<number>(Date.now());
  const activeOwnerRef = useRef<string | null>(ownerKey);
  activeOwnerRef.current = ownerKey;

  // Purge any legacy shared guest Responsible Gaming keys from browser storage
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.removeItem(`${RG_STORAGE_PREFIX}guest`);
      localStorage.removeItem(`${SESSION_USAGE_KEY}:guest`);
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Immediately reset or hydrate per-account state whenever the signed-in user changes
  useEffect(() => {
    lastRealityAckAtRef.current = Date.now();
    setRealityCheckOpen(false);
    if (!ownerKey) {
      setState(createEmptyRgState());
      if (!authLoading) {
        setLoading(false);
      }
      return;
    }
    setLoading(true);
    setState(readCachedRg(ownerKey) ?? createEmptyRgState());
  }, [ownerKey, authLoading]);

  const refresh = useCallback(async () => {
    const targetOwner = ownerKey;
    const targetUserId = user?.id;

    if (!targetOwner) {
      setState(createEmptyRgState());
      setLoading(false);
      return;
    }

    const localCache = readCachedRg(targetOwner);
    setState(localCache ?? createEmptyRgState());

    try {
      const remote = await smartBetApi.getResponsibleGaming(targetUserId);
      if (activeOwnerRef.current !== targetOwner) return;

      const prevExcl = localCache?.payload.selfExclusion ?? null;
      // Preserve stricter local exclusion for the SAME user if server restarted
      let mergedExclusion = remote.selfExclusion;
      if (prevExcl?.active) {
        if (!mergedExclusion?.active) {
          mergedExclusion = prevExcl;
        } else if (prevExcl.endsAt === null) {
          mergedExclusion = prevExcl;
        } else if (
          mergedExclusion.endsAt &&
          new Date(prevExcl.endsAt).getTime() > new Date(mergedExclusion.endsAt).getTime()
        ) {
          mergedExclusion = prevExcl;
        }
      }

      const mergedLimits: ResponsibleGamingLimits = {
        ...DEFAULT_LIMITS,
        ...(localCache?.payload.limits ?? {}),
        ...remote.limits,
        marketingOptOut: Boolean(
          remote.limits?.marketingOptOut ||
          localCache?.payload.limits?.marketingOptOut ||
          mergedExclusion?.active,
        ),
      };

      const merged: CachedRgState = reconcileClientPayload({
        depositLedger: localCache?.depositLedger ?? [],
        stakeLedger: localCache?.stakeLedger ?? [],
        payload: {
          limits: mergedLimits,
          pendingChanges:
            remote.pendingChanges?.length > 0
              ? remote.pendingChanges
              : (localCache?.payload.pendingChanges ?? []),
          selfExclusion: mergedExclusion,
          usage: {
            dailyDeposited: Math.max(
              remote.usage?.dailyDeposited ?? 0,
              localCache?.payload.usage?.dailyDeposited ?? 0,
            ),
            weeklyDeposited: Math.max(
              remote.usage?.weeklyDeposited ?? 0,
              localCache?.payload.usage?.weeklyDeposited ?? 0,
            ),
            monthlyDeposited: Math.max(
              remote.usage?.monthlyDeposited ?? 0,
              localCache?.payload.usage?.monthlyDeposited ?? 0,
            ),
            dailyStaked: Math.max(
              remote.usage?.dailyStaked ?? 0,
              localCache?.payload.usage?.dailyStaked ?? 0,
            ),
          },
          updatedAt: remote.updatedAt || new Date().toISOString(),
        },
      });
      writeCachedRg(targetOwner, merged);
      setState(merged);
    } catch {
      // Keep this account's reconciled local state if offline
    } finally {
      if (activeOwnerRef.current === targetOwner) {
        setLoading(false);
      }
    }
  }, [ownerKey, user?.id]);

  useEffect(() => {
    if (authLoading) return;
    void refresh();
  }, [authLoading, refresh]);

  // Hydrate daily session usage and track active session seconds + reality check (signed-in users only)
  useEffect(() => {
    if (typeof window === "undefined") return;
    setSessionSeconds(0);
    if (!ownerKey) {
      setDailySessionSeconds(0);
      return;
    }

    let initialDaily = 0;
    try {
      const raw = localStorage.getItem(`${SESSION_USAGE_KEY}:${ownerKey}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { date?: string; seconds?: number };
        if (parsed?.date === todayDateKey() && typeof parsed.seconds === "number") {
          initialDaily = parsed.seconds;
        }
      }
    } catch {
      // Ignore
    }
    setDailySessionSeconds(initialDaily);

    const timer = window.setInterval(() => {
      setSessionSeconds((s) => s + 1);
      setDailySessionSeconds((d) => {
        const next = d + 1;
        if (next % 15 === 0) {
          try {
            localStorage.setItem(
              `${SESSION_USAGE_KEY}:${ownerKey}`,
              JSON.stringify({ date: todayDateKey(), seconds: next }),
            );
          } catch {
            // Ignore
          }
        }
        return next;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [ownerKey]);

  // Periodically reconcile expired time-outs / matured 24h pending increases
  useEffect(() => {
    if (!ownerKey) return;
    const interval = window.setInterval(() => {
      setState((prev) => {
        const next = reconcileClientPayload(prev);
        writeCachedRg(ownerKey, next);
        return next;
      });
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [ownerKey]);

  // Reality check monitor (active only for signed-in, non-excluded accounts)
  const realityCheckMinutes = ownerKey ? state.payload.limits.realityCheckMinutes : null;
  const isExcluded = Boolean(ownerKey && state.payload.selfExclusion?.active);

  useEffect(() => {
    if (!ownerKey || !realityCheckMinutes || isExcluded) return;
    const intervalMs = realityCheckMinutes * 60 * 1000;
    const checker = window.setInterval(() => {
      if (Date.now() - lastRealityAckAtRef.current >= intervalMs) {
        setRealityCheckOpen(true);
      }
    }, 15_000);
    return () => window.clearInterval(checker);
  }, [ownerKey, realityCheckMinutes, isExcluded]);

  const dismissRealityCheck = useCallback(() => {
    lastRealityAckAtRef.current = Date.now();
    setRealityCheckOpen(false);
  }, []);

  const updateLimits = useCallback(
    async (next: Partial<ResponsibleGamingLimits>): Promise<ResponsibleGamingPayload> => {
      const targetOwner = ownerKey;
      if (!targetOwner || !isAuthenticated) {
        throw new Error("Please sign in to manage responsible gaming limits or self-exclusion.");
      }
      if (state.payload.selfExclusion?.active) {
        throw new Error(
          "Responsible gaming limits cannot be modified while self-exclusion is active.",
        );
      }

      try {
        const remote = await smartBetApi.saveResponsibleGamingLimits(next, user?.id);
        if (activeOwnerRef.current !== targetOwner) {
          return remote;
        }
        const reconciled = reconcileClientPayload({
          depositLedger: state.depositLedger,
          stakeLedger: state.stakeLedger,
          payload: remote,
        });
        writeCachedRg(targetOwner, reconciled);
        setState(reconciled);
        return reconciled.payload;
      } catch (err) {
        // If server returned a validation/401/403 error, rethrow it directly
        if (err && typeof err === "object" && "status" in err) {
          const status = (err as { status?: number }).status;
          if (status && status >= 400 && status < 500) {
            throw err;
          }
        }

        // Local fallback matching exact server cooling-off policy
        const updatedLimits = { ...state.payload.limits };
        let updatedPending = [...state.payload.pendingChanges];
        const limitFields: LimitFieldKey[] = [
          "dailyDepositLimit",
          "weeklyDepositLimit",
          "monthlyDepositLimit",
          "dailyLossLimit",
          "maxSingleStake",
        ];

        for (const field of limitFields) {
          if (!(field in next)) continue;
          const val = next[field] ?? null;
          const curr = updatedLimits[field];
          if (val === curr) continue;
          const isTightening = val !== null && (curr === null || val < curr);
          if (isTightening) {
            updatedLimits[field] = val;
            updatedPending = updatedPending.filter((p) => p.field !== field);
          } else {
            const now = new Date();
            updatedPending = [
              ...updatedPending.filter((p) => p.field !== field),
              {
                field,
                newValue: val,
                requestedAt: now.toISOString(),
                effectiveAt: new Date(now.getTime() + COOL_OFF_MS).toISOString(),
              },
            ];
          }
        }
        if ("realityCheckMinutes" in next) {
          updatedLimits.realityCheckMinutes = next.realityCheckMinutes ?? null;
        }
        if ("dailySessionMinutes" in next) {
          updatedLimits.dailySessionMinutes = next.dailySessionMinutes ?? null;
        }
        if ("marketingOptOut" in next) {
          updatedLimits.marketingOptOut = Boolean(next.marketingOptOut);
        }

        const nextState = reconcileClientPayload({
          depositLedger: state.depositLedger,
          stakeLedger: state.stakeLedger,
          payload: {
            ...state.payload,
            limits: updatedLimits,
            pendingChanges: updatedPending,
            updatedAt: new Date().toISOString(),
          },
        });
        if (activeOwnerRef.current === targetOwner) {
          writeCachedRg(targetOwner, nextState);
          setState(nextState);
        }
        return nextState.payload;
      }
    },
    [isAuthenticated, ownerKey, state, user?.id],
  );

  const activateSelfExclusion = useCallback(
    async (duration: SelfExclusionDuration, reason?: string): Promise<ResponsibleGamingPayload> => {
      const targetOwner = ownerKey;
      if (!targetOwner || !isAuthenticated) {
        throw new Error("Please sign in to activate cool-off or self-exclusion for your account.");
      }
      try {
        const remote = await smartBetApi.activateSelfExclusion({ duration, reason }, user?.id);
        if (activeOwnerRef.current !== targetOwner) {
          return remote;
        }
        const reconciled = reconcileClientPayload({
          depositLedger: state.depositLedger,
          stakeLedger: state.stakeLedger,
          payload: remote,
        });
        writeCachedRg(targetOwner, reconciled);
        setState(reconciled);
        setRealityCheckOpen(false);
        return reconciled.payload;
      } catch (err) {
        if (err && typeof err === "object" && "status" in err) {
          const status = (err as { status?: number }).status;
          if (status && status >= 400 && status < 500) {
            throw err;
          }
        }

        const durationMs = getDurationMs(duration);
        const nowMs = Date.now();
        const isTimeOut = duration === "24h" || duration === "7d" || duration === "30d";
        const nextExcl: SelfExclusionRecord = {
          active: true,
          type: isTimeOut ? "timeout" : "self_exclusion",
          duration,
          startedAt: new Date(nowMs).toISOString(),
          endsAt: durationMs === null ? null : new Date(nowMs + durationMs).toISOString(),
          reason: reason?.trim() || null,
          irreversible: true,
        };
        const nextState = reconcileClientPayload({
          depositLedger: state.depositLedger,
          stakeLedger: state.stakeLedger,
          payload: {
            ...state.payload,
            limits: { ...state.payload.limits, marketingOptOut: true },
            selfExclusion: nextExcl,
            updatedAt: new Date(nowMs).toISOString(),
          },
        });
        if (activeOwnerRef.current === targetOwner) {
          writeCachedRg(targetOwner, nextState);
          setState(nextState);
          setRealityCheckOpen(false);
        }
        return nextState.payload;
      }
    },
    [isAuthenticated, ownerKey, state, user?.id],
  );

  const cancelPendingChange = useCallback(
    async (field: LimitFieldKey): Promise<ResponsibleGamingPayload> => {
      const targetOwner = ownerKey;
      if (!targetOwner || !isAuthenticated) {
        throw new Error("Please sign in to manage responsible gaming limits.");
      }
      try {
        const remote = await smartBetApi.cancelPendingLimitChange(field, user?.id);
        if (activeOwnerRef.current !== targetOwner) {
          return remote;
        }
        const reconciled = reconcileClientPayload({
          depositLedger: state.depositLedger,
          stakeLedger: state.stakeLedger,
          payload: remote,
        });
        writeCachedRg(targetOwner, reconciled);
        setState(reconciled);
        return reconciled.payload;
      } catch (err) {
        if (err && typeof err === "object" && "status" in err) {
          const status = (err as { status?: number }).status;
          if (status && status >= 400 && status < 500) {
            throw err;
          }
        }
        const nextState = reconcileClientPayload({
          depositLedger: state.depositLedger,
          stakeLedger: state.stakeLedger,
          payload: {
            ...state.payload,
            pendingChanges: state.payload.pendingChanges.filter((p) => p.field !== field),
            updatedAt: new Date().toISOString(),
          },
        });
        if (activeOwnerRef.current === targetOwner) {
          writeCachedRg(targetOwner, nextState);
          setState(nextState);
        }
        return nextState.payload;
      }
    },
    [isAuthenticated, ownerKey, state, user?.id],
  );

  const recordLocalDeposit = useCallback(
    (amount: number) => {
      if (!ownerKey || !Number.isFinite(amount) || amount <= 0) return;
      setState((prev) => {
        const depositLedger = [...prev.depositLedger, { amount, at: Date.now() }];
        const next = reconcileClientPayload({
          ...prev,
          depositLedger,
        });
        writeCachedRg(ownerKey, next);
        return next;
      });
    },
    [ownerKey],
  );

  const recordLocalStake = useCallback(
    (amount: number) => {
      if (!ownerKey || !Number.isFinite(amount) || amount <= 0) return;
      setState((prev) => {
        const stakeLedger = [...prev.stakeLedger, { amount, at: Date.now() }];
        const next = reconcileClientPayload({
          ...prev,
          stakeLedger,
        });
        writeCachedRg(ownerKey, next);
        return next;
      });
    },
    [ownerKey],
  );

  const dailySessionMinutesUsed = Math.floor(dailySessionSeconds / 60);
  const dailySessionLimit = state.payload.limits.dailySessionMinutes;
  const isSessionLimitReached =
    dailySessionLimit !== null && dailySessionMinutesUsed >= dailySessionLimit;

  const selfExclusion = state.payload.selfExclusion;
  const isTimeOut = Boolean(selfExclusion?.active && selfExclusion.type === "timeout");
  const exclusionEndsLabel = formatExclusionEnd(selfExclusion);

  const checkBetAllowed = useCallback(
    (stake: number): GuardResult => {
      if (selfExclusion?.active) {
        return {
          allowed: false,
          code: "SELF_EXCLUDED",
          reason:
            exclusionEndsLabel === "Permanent"
              ? "Your account is permanently self-excluded. Betting is disabled."
              : `Self-exclusion active until ${exclusionEndsLabel}. Betting is disabled.`,
        };
      }
      if (isSessionLimitReached && dailySessionLimit !== null) {
        return {
          allowed: false,
          code: "SESSION_LIMIT",
          reason: `Your daily session time limit (${dailySessionLimit} min) has been reached.`,
        };
      }
      const { maxSingleStake, dailyLossLimit } = state.payload.limits;
      if (maxSingleStake !== null && stake > maxSingleStake) {
        return {
          allowed: false,
          code: "STAKE_LIMIT",
          reason: `Stake exceeds your personal single-bet limit (${formatUgx(maxSingleStake)}).`,
        };
      }
      if (dailyLossLimit !== null && state.payload.usage.dailyStaked + stake > dailyLossLimit) {
        const remaining = Math.max(0, dailyLossLimit - state.payload.usage.dailyStaked);
        return {
          allowed: false,
          code: "DAILY_LOSS_LIMIT",
          reason: `Daily wagering/loss limit reached. Remaining today: ${formatUgx(remaining)}.`,
        };
      }
      return { allowed: true };
    },
    [selfExclusion, exclusionEndsLabel, isSessionLimitReached, dailySessionLimit, state.payload],
  );

  const checkDepositAllowed = useCallback(
    (amount: number): GuardResult => {
      if (selfExclusion?.active) {
        return {
          allowed: false,
          code: "SELF_EXCLUDED",
          reason:
            exclusionEndsLabel === "Permanent"
              ? "Your account is permanently self-excluded. Deposits are blocked (withdrawals remain available)."
              : `Self-exclusion active until ${exclusionEndsLabel}. Deposits are blocked.`,
        };
      }
      const { dailyDepositLimit, weeklyDepositLimit, monthlyDepositLimit } = state.payload.limits;
      const { dailyDeposited, weeklyDeposited, monthlyDeposited } = state.payload.usage;

      if (dailyDepositLimit !== null && dailyDeposited + amount > dailyDepositLimit) {
        const remaining = Math.max(0, dailyDepositLimit - dailyDeposited);
        return {
          allowed: false,
          code: "DAILY_DEPOSIT_LIMIT",
          reason: `Daily deposit limit reached. Remaining today: ${formatUgx(remaining)}.`,
        };
      }
      if (weeklyDepositLimit !== null && weeklyDeposited + amount > weeklyDepositLimit) {
        const remaining = Math.max(0, weeklyDepositLimit - weeklyDeposited);
        return {
          allowed: false,
          code: "WEEKLY_DEPOSIT_LIMIT",
          reason: `Weekly deposit limit reached. Remaining this week: ${formatUgx(remaining)}.`,
        };
      }
      if (monthlyDepositLimit !== null && monthlyDeposited + amount > monthlyDepositLimit) {
        const remaining = Math.max(0, monthlyDepositLimit - monthlyDeposited);
        return {
          allowed: false,
          code: "MONTHLY_DEPOSIT_LIMIT",
          reason: `Monthly deposit limit reached. Remaining this month: ${formatUgx(remaining)}.`,
        };
      }
      return { allowed: true };
    },
    [selfExclusion, exclusionEndsLabel, state.payload],
  );

  const checkGamePlayAllowed = useCallback((): GuardResult => {
    if (selfExclusion?.active) {
      return {
        allowed: false,
        code: "SELF_EXCLUDED",
        reason:
          exclusionEndsLabel === "Permanent"
            ? "Account is permanently self-excluded. Casino and crash games are blocked."
            : `Self-exclusion active until ${exclusionEndsLabel}. Games are disabled.`,
      };
    }
    if (isSessionLimitReached && dailySessionLimit !== null) {
      return {
        allowed: false,
        code: "SESSION_LIMIT",
        reason: `Daily session time limit (${dailySessionLimit} min) reached. Take a break until tomorrow.`,
      };
    }
    return { allowed: true };
  }, [selfExclusion, exclusionEndsLabel, isSessionLimitReached, dailySessionLimit]);

  const value = useMemo<ResponsibleGamingContextValue>(
    () => ({
      limits: state.payload.limits,
      pendingChanges: state.payload.pendingChanges,
      selfExclusion,
      usage: state.payload.usage,
      loading,
      isExcluded,
      isTimeOut,
      exclusionEndsLabel,
      sessionSeconds,
      dailySessionMinutesUsed,
      isSessionLimitReached,
      realityCheckOpen,
      dismissRealityCheck,
      refresh,
      updateLimits,
      activateSelfExclusion,
      cancelPendingChange,
      checkBetAllowed,
      checkDepositAllowed,
      checkGamePlayAllowed,
      recordLocalDeposit,
      recordLocalStake,
    }),
    [
      state.payload,
      selfExclusion,
      loading,
      isExcluded,
      isTimeOut,
      exclusionEndsLabel,
      sessionSeconds,
      dailySessionMinutesUsed,
      isSessionLimitReached,
      realityCheckOpen,
      dismissRealityCheck,
      refresh,
      updateLimits,
      activateSelfExclusion,
      cancelPendingChange,
      checkBetAllowed,
      checkDepositAllowed,
      checkGamePlayAllowed,
      recordLocalDeposit,
      recordLocalStake,
    ],
  );

  return (
    <ResponsibleGamingContext.Provider value={value}>{children}</ResponsibleGamingContext.Provider>
  );
}

export function useResponsibleGaming(): ResponsibleGamingContextValue {
  const ctx = useContext(ResponsibleGamingContext);
  if (!ctx) {
    throw new Error("useResponsibleGaming must be used inside ResponsibleGamingProvider");
  }
  return ctx;
}
