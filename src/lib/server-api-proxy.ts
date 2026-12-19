/**
 * server-api-proxy.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Server-side API routes running inside server.ts for SmartBet Online.
 *
 * Favorites, responsible gaming and the kiosk PIN are answered here. Everything
 * else goes to the SmartBet backend (see backend-forward.ts), after the player's
 * own limits have been checked.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { forwardToBackend } from "./backend-forward";

export interface FavoriteMatchRecord {
  matchId: string;
  home: string;
  away: string;
  league: string;
  country: string;
  sport: string;
  startsAt: string;
  pinnedAt: string;
}

export interface FavoriteLeagueRecord {
  key: string;
  league: string;
  country: string;
  sport: string;
  pinnedAt: string;
}

export interface ServerFavoritesPayload {
  matches: FavoriteMatchRecord[];
  leagues: FavoriteLeagueRecord[];
  updatedAt: string;
}

const userFavoritesStore = new Map<string, ServerFavoritesPayload>();
export type SelfExclusionDuration = "24h" | "7d" | "30d" | "6m" | "1y" | "5y" | "permanent";

export type LimitFieldKey =
  | "dailyDepositLimit"
  | "weeklyDepositLimit"
  | "monthlyDepositLimit"
  | "dailyLossLimit"
  | "maxSingleStake";

export interface ResponsibleGamingLimits {
  dailyDepositLimit: number | null;
  weeklyDepositLimit: number | null;
  monthlyDepositLimit: number | null;
  dailyLossLimit: number | null;
  maxSingleStake: number | null;
  realityCheckMinutes: number | null;
  dailySessionMinutes: number | null;
  marketingOptOut: boolean;
}

export interface PendingLimitChange {
  field: LimitFieldKey;
  newValue: number | null;
  requestedAt: string;
  effectiveAt: string;
}

export interface SelfExclusionRecord {
  active: boolean;
  type: "timeout" | "self_exclusion";
  duration: SelfExclusionDuration;
  startedAt: string;
  endsAt: string | null; // null when permanent
  reason: string | null;
  irreversible: boolean;
}

interface SpendLedgerEntry {
  amount: number;
  at: number;
}

interface ServerResponsibleGamingRecord {
  limits: ResponsibleGamingLimits;
  pendingChanges: PendingLimitChange[];
  selfExclusion: SelfExclusionRecord | null;
  depositLedger: SpendLedgerEntry[];
  stakeLedger: SpendLedgerEntry[];
  updatedAt: string;
}

const responsibleGamingStore = new Map<string, ServerResponsibleGamingRecord>();

const COOL_OFF_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const MONTH_MS = 30 * DAY_MS;

function createDefaultRgRecord(): ServerResponsibleGamingRecord {
  return {
    limits: {
      dailyDepositLimit: null,
      weeklyDepositLimit: null,
      monthlyDepositLimit: null,
      dailyLossLimit: null,
      maxSingleStake: null,
      realityCheckMinutes: 60,
      dailySessionMinutes: null,
      marketingOptOut: false,
    },
    pendingChanges: [],
    selfExclusion: null,
    depositLedger: [],
    stakeLedger: [],
    updatedAt: new Date().toISOString(),
  };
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

function reconcileRgRecord(ownerKey: string): ServerResponsibleGamingRecord {
  let rec = responsibleGamingStore.get(ownerKey);
  if (!rec) {
    rec = createDefaultRgRecord();
    responsibleGamingStore.set(ownerKey, rec);
  }

  const now = Date.now();

  // Expire temporary time-outs/exclusions automatically once endsAt passes
  if (rec.selfExclusion && rec.selfExclusion.active && rec.selfExclusion.endsAt) {
    const endsAtMs = new Date(rec.selfExclusion.endsAt).getTime();
    if (Number.isFinite(endsAtMs) && endsAtMs <= now) {
      rec.selfExclusion = null;
      rec.updatedAt = new Date().toISOString();
    }
  }

  // Promote any pending limit increases whose 24h cooling-off window has elapsed
  if (rec.pendingChanges.length > 0) {
    const stillPending: PendingLimitChange[] = [];
    for (const change of rec.pendingChanges) {
      if (new Date(change.effectiveAt).getTime() <= now) {
        rec.limits[change.field] = change.newValue;
        rec.updatedAt = new Date().toISOString();
      } else {
        stillPending.push(change);
      }
    }
    rec.pendingChanges = stillPending;
  }

  // Prune ledger entries older than 30 days
  const cutoff = now - MONTH_MS;
  rec.depositLedger = rec.depositLedger.filter((entry) => entry.at >= cutoff);
  rec.stakeLedger = rec.stakeLedger.filter((entry) => entry.at >= cutoff);

  return rec;
}

function computeRgUsage(rec: ServerResponsibleGamingRecord) {
  const now = Date.now();
  const sumSince = (list: SpendLedgerEntry[], spanMs: number) =>
    list.filter((e) => e.at >= now - spanMs).reduce((acc, e) => acc + e.amount, 0);

  return {
    dailyDeposited: sumSince(rec.depositLedger, DAY_MS),
    weeklyDeposited: sumSince(rec.depositLedger, WEEK_MS),
    monthlyDeposited: sumSince(rec.depositLedger, MONTH_MS),
    dailyStaked: sumSince(rec.stakeLedger, DAY_MS),
  };
}

function serializeRgRecord(rec: ServerResponsibleGamingRecord) {
  return {
    limits: rec.limits,
    pendingChanges: rec.pendingChanges,
    selfExclusion: rec.selfExclusion,
    usage: computeRgUsage(rec),
    updatedAt: rec.updatedAt,
  };
}

function formatActiveExclusionMessage(excl: SelfExclusionRecord): string {
  if (!excl.endsAt || excl.duration === "permanent") {
    return "Your account is permanently self-excluded. Deposits and betting are disabled.";
  }
  const formattedEnd = new Date(excl.endsAt).toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return `Self-exclusion is active until ${formattedEnd}. Betting and deposits are disabled.`;
}

function parsePositiveLimit(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

function resolveAuthenticatedRgKey(userId: string): string | null {
  return userId ? `rg:${userId.toLowerCase()}` : null;
}

type LimitRefusal = { error: string; code: string };

function checkDepositLimits(
  rec: ServerResponsibleGamingRecord,
  amount: number,
): LimitRefusal | null {
  if (rec.selfExclusion?.active) {
    return { error: formatActiveExclusionMessage(rec.selfExclusion), code: "SELF_EXCLUDED" };
  }

  const usage = computeRgUsage(rec);
  const periods = [
    {
      name: "Daily",
      period: "daily",
      limit: rec.limits.dailyDepositLimit,
      used: usage.dailyDeposited,
    },
    {
      name: "Weekly",
      period: "weekly",
      limit: rec.limits.weeklyDepositLimit,
      used: usage.weeklyDeposited,
    },
    {
      name: "Monthly",
      period: "monthly",
      limit: rec.limits.monthlyDepositLimit,
      used: usage.monthlyDeposited,
    },
  ];

  for (const { name, period, limit, used } of periods) {
    if (limit === null || used + amount <= limit) continue;
    const remaining = Math.max(0, limit - used);
    return {
      error: `${name} deposit limit exceeded. Remaining ${period} allowance: UGX ${remaining.toLocaleString()}.`,
      code: "DEPOSIT_LIMIT_EXCEEDED",
    };
  }

  return null;
}

function checkStakeLimits(rec: ServerResponsibleGamingRecord, stake: number): LimitRefusal | null {
  if (rec.selfExclusion?.active) {
    return { error: formatActiveExclusionMessage(rec.selfExclusion), code: "SELF_EXCLUDED" };
  }

  const { maxSingleStake, dailyLossLimit } = rec.limits;
  if (maxSingleStake !== null && stake > maxSingleStake) {
    return {
      error: `Stake exceeds your personal single-bet limit of UGX ${maxSingleStake.toLocaleString()}.`,
      code: "STAKE_LIMIT_EXCEEDED",
    };
  }

  const staked = computeRgUsage(rec).dailyStaked;
  if (dailyLossLimit !== null && staked + stake > dailyLossLimit) {
    const remaining = Math.max(0, dailyLossLimit - staked);
    return {
      error: `Daily stake/loss limit reached. Remaining daily wagering budget: UGX ${remaining.toLocaleString()}.`,
      code: "DAILY_LOSS_LIMIT_EXCEEDED",
    };
  }

  return null;
}

function jsonResponse(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS, PUT, DELETE",
      "Access-Control-Allow-Headers":
        "Content-Type, Authorization, X-Requested-With, Cookie, X-SmartBet-Session, X-User-Id",
      ...headers,
    },
  });
}

function sanitizeFavoritesPayload(input: Record<string, unknown> | null): ServerFavoritesPayload {
  const rawMatches = Array.isArray(input?.["matches"]) ? input["matches"] : [];
  const rawLeagues = Array.isArray(input?.["leagues"]) ? input["leagues"] : [];

  const matches: FavoriteMatchRecord[] = [];
  const seenMatches = new Set<string>();
  for (const item of rawMatches.slice(0, 100)) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const matchId = String(obj["matchId"] ?? "").trim();
    if (!matchId || seenMatches.has(matchId)) continue;
    seenMatches.add(matchId);
    matches.push({
      matchId: matchId.slice(0, 64),
      home: String(obj["home"] ?? "").slice(0, 120),
      away: String(obj["away"] ?? "").slice(0, 120),
      league: String(obj["league"] ?? "").slice(0, 120),
      country: String(obj["country"] ?? "").slice(0, 80),
      sport: String(obj["sport"] ?? "Football").slice(0, 40),
      startsAt: String(obj["startsAt"] ?? "").slice(0, 60),
      pinnedAt: String(obj["pinnedAt"] ?? new Date().toISOString()).slice(0, 40),
    });
  }

  const leagues: FavoriteLeagueRecord[] = [];
  const seenLeagues = new Set<string>();
  for (const item of rawLeagues.slice(0, 100)) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const league = String(obj["league"] ?? "").trim();
    const country = String(obj["country"] ?? "International").trim();
    const rawKey = String(obj["key"] ?? "").trim();
    const key = rawKey || `${country.toLowerCase()}:::${league.toLowerCase()}`;
    if (!league || seenLeagues.has(key)) continue;
    seenLeagues.add(key);
    leagues.push({
      key: key.slice(0, 180),
      league: league.slice(0, 120),
      country: country.slice(0, 80),
      sport: String(obj["sport"] ?? "Football").slice(0, 40),
      pinnedAt: String(obj["pinnedAt"] ?? new Date().toISOString()).slice(0, 40),
    });
  }

  return {
    matches,
    leagues,
    updatedAt: String(input?.["updatedAt"] || new Date().toISOString()).slice(0, 40),
  };
}

export async function handleApiProxy(request: Request): Promise<Response> {
  const url = new URL(request.url);

  // Handle preflight OPTIONS
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS, PUT, DELETE",
        "Access-Control-Allow-Headers":
          "Content-Type, Authorization, X-Requested-With, Cookie, X-SmartBet-Session, X-User-Id",
        "Access-Control-Max-Age": "86400",
      },
    });
  }

  // Extract clean path e.g. /api/proxy/api/Account/Login -> /api/Account/Login
  // or /api/proxy/Account/Login -> /api/Account/Login
  let subpath = url.pathname.replace(/^\/api\/proxy/, "");
  if (!subpath.startsWith("/api/")) {
    subpath = `/api${subpath.startsWith("/") ? "" : "/"}${subpath}`;
  }

  // Read request body if present
  let bodyBuffer: ArrayBuffer | null = null;
  let bodyJson: Record<string, unknown> | null = null;
  if (["POST", "PUT", "PATCH"].includes(request.method)) {
    try {
      bodyBuffer = await request.clone().arrayBuffer();
      const text = new TextDecoder().decode(bodyBuffer);
      if (text) {
        bodyJson = JSON.parse(text);
      }
    } catch {
      // Body may be empty or not JSON
    }
  }

  const userId = request.headers.get("x-user-id")?.trim() || "";

  // ── Direct Local Route: /api/Online/Favorites (not served upstream) ────────
  if (subpath === "/api/Online/Favorites") {
    if (!userId) {
      return jsonResponse({ error: "Authentication required to manage favorites." }, 401);
    }

    const storageKey = `fav:${userId}`;
    if (request.method === "GET") {
      const existing = userFavoritesStore.get(storageKey) ?? {
        matches: [],
        leagues: [],
        updatedAt: new Date(0).toISOString(),
      };
      return jsonResponse(existing);
    }

    if (request.method === "PUT" || request.method === "POST") {
      const sanitized = sanitizeFavoritesPayload(bodyJson);
      userFavoritesStore.set(storageKey, sanitized);
      return jsonResponse(sanitized);
    }

    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  // ── Direct Local Route: /api/Online/ResponsibleGaming ─────────────────────
  if (subpath === "/api/Online/ResponsibleGaming") {
    const storageKey = resolveAuthenticatedRgKey(userId);

    if (request.method === "GET") {
      if (!storageKey) {
        return jsonResponse(serializeRgRecord(createDefaultRgRecord()));
      }
      const rec = reconcileRgRecord(storageKey);
      return jsonResponse(serializeRgRecord(rec));
    }

    if (!storageKey) {
      return jsonResponse(
        { error: "Please sign in to manage responsible gaming limits or self-exclusion." },
        401,
      );
    }

    const rec = reconcileRgRecord(storageKey);

    if (request.method === "PUT" || request.method === "POST") {
      if (rec.selfExclusion?.active) {
        return jsonResponse(
          {
            error: formatActiveExclusionMessage(rec.selfExclusion),
            code: "SELF_EXCLUDED",
          },
          403,
        );
      }

      const incoming = (bodyJson?.["limits"] ?? bodyJson ?? {}) as Record<string, unknown>;
      const limitFields: LimitFieldKey[] = [
        "dailyDepositLimit",
        "weeklyDepositLimit",
        "monthlyDepositLimit",
        "dailyLossLimit",
        "maxSingleStake",
      ];

      for (const field of limitFields) {
        if (!(field in incoming)) continue;
        const nextVal = parsePositiveLimit(incoming[field]);
        const currentVal = rec.limits[field];

        if (nextVal === currentVal) continue;

        // Decreasing an existing limit or setting a new limit applies immediately
        const isTightening = nextVal !== null && (currentVal === null || nextVal < currentVal);

        if (isTightening) {
          rec.limits[field] = nextVal;
          rec.pendingChanges = rec.pendingChanges.filter((p) => p.field !== field);
        } else {
          // Increasing or removing an existing limit requires a 24h cooling-off window
          const requestedAt = new Date();
          const effectiveAt = new Date(requestedAt.getTime() + COOL_OFF_MS);
          rec.pendingChanges = [
            ...rec.pendingChanges.filter((p) => p.field !== field),
            {
              field,
              newValue: nextVal,
              requestedAt: requestedAt.toISOString(),
              effectiveAt: effectiveAt.toISOString(),
            },
          ];
        }
      }

      if ("realityCheckMinutes" in incoming) {
        const rc = incoming["realityCheckMinutes"];
        rec.limits.realityCheckMinutes =
          rc === null || rc === "" ? null : Math.max(15, Math.min(180, Number(rc) || 60));
      }
      if ("dailySessionMinutes" in incoming) {
        const ds = incoming["dailySessionMinutes"];
        rec.limits.dailySessionMinutes =
          ds === null || ds === "" ? null : Math.max(15, Math.min(720, Number(ds) || 120));
      }
      if ("marketingOptOut" in incoming) {
        rec.limits.marketingOptOut = Boolean(incoming["marketingOptOut"]);
      }

      rec.updatedAt = new Date().toISOString();
      responsibleGamingStore.set(storageKey, rec);
      return jsonResponse(serializeRgRecord(rec));
    }

    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  // ── Direct Local Route: /api/Online/ResponsibleGaming/SelfExclude ─────────
  if (subpath === "/api/Online/ResponsibleGaming/SelfExclude" && request.method === "POST") {
    const storageKey = resolveAuthenticatedRgKey(userId);
    if (!storageKey) {
      return jsonResponse({ error: "Please sign in to activate self-exclusion." }, 401);
    }
    const rec = reconcileRgRecord(storageKey);

    const rawDuration = String(bodyJson?.["duration"] || "").trim() as SelfExclusionDuration;
    const validDurations: SelfExclusionDuration[] = [
      "24h",
      "7d",
      "30d",
      "6m",
      "1y",
      "5y",
      "permanent",
    ];
    if (!validDurations.includes(rawDuration)) {
      return jsonResponse({ error: "Please select a valid exclusion period." }, 400);
    }

    const durationMs = getDurationMs(rawDuration);
    const nowMs = Date.now();
    const nextEndsAt = durationMs === null ? null : new Date(nowMs + durationMs).toISOString();

    // Prevent shortening or lifting an already active self-exclusion
    if (rec.selfExclusion?.active) {
      if (rec.selfExclusion.endsAt === null) {
        return jsonResponse(
          { error: "Permanent self-exclusion is active and cannot be shortened or lifted." },
          403,
        );
      }
      const existingEndMs = new Date(rec.selfExclusion.endsAt).getTime();
      const nextEndMs = nextEndsAt ? new Date(nextEndsAt).getTime() : Number.POSITIVE_INFINITY;
      if (nextEndMs < existingEndMs) {
        return jsonResponse(
          {
            error:
              "An active self-exclusion cannot be shortened. You may only extend its duration.",
          },
          403,
        );
      }
    }

    const isTimeOut = rawDuration === "24h" || rawDuration === "7d" || rawDuration === "30d";
    const reasonText =
      String(bodyJson?.["reason"] || "")
        .trim()
        .slice(0, 240) || null;

    rec.selfExclusion = {
      active: true,
      type: isTimeOut ? "timeout" : "self_exclusion",
      duration: rawDuration,
      startedAt: new Date(nowMs).toISOString(),
      endsAt: nextEndsAt,
      reason: reasonText,
      irreversible: true,
    };
    rec.limits.marketingOptOut = true;
    rec.updatedAt = new Date(nowMs).toISOString();
    responsibleGamingStore.set(storageKey, rec);

    return jsonResponse(serializeRgRecord(rec));
  }

  // ── Direct Local Route: /api/Online/ResponsibleGaming/CancelPending ───────
  if (subpath === "/api/Online/ResponsibleGaming/CancelPending" && request.method === "POST") {
    const storageKey = resolveAuthenticatedRgKey(userId);
    if (!storageKey) {
      return jsonResponse({ error: "Please sign in to update pending limits." }, 401);
    }
    const rec = reconcileRgRecord(storageKey);
    const field = String(bodyJson?.["field"] || "") as LimitFieldKey;

    rec.pendingChanges = rec.pendingChanges.filter((p) => p.field !== field);
    rec.updatedAt = new Date().toISOString();
    responsibleGamingStore.set(storageKey, rec);
    return jsonResponse(serializeRgRecord(rec));
  }

  // ── Direct Local Route: /api/Kiosk/VerifyTechnician ───────────────────────
  if (subpath === "/api/Kiosk/VerifyTechnician" && request.method === "POST") {
    const pin = String(bodyJson?.["pin"] || "").trim();
    const terminalId = String(bodyJson?.["terminalId"] || "Terminal 01")
      .trim()
      .slice(0, 40);
    const configuredPin =
      (typeof process !== "undefined"
        ? process.env?.["KIOSK_TECHNICIAN_PIN"]
        : undefined
      )?.trim() || "4829";

    if (!pin || pin !== configuredPin) {
      return jsonResponse(
        {
          authorized: false,
          error: "Invalid technician PIN. Access denied.",
        },
        401,
      );
    }

    return jsonResponse({
      authorized: true,
      technicianName: "Shop Technician",
      terminalId: terminalId || "Terminal 01",
      verifiedAt: new Date().toISOString(),
    });
  }

  const isPost = request.method === "POST";
  const isStake = isPost && subpath === "/api/Ticket";
  const isDeposit = isPost && subpath === "/api/Online/MobileMoneyDepositRequest";
  const isVoucher = isPost && subpath === "/api/Online/redeem";
  const limitsKey = isStake || isDeposit || isVoucher ? resolveAuthenticatedRgKey(userId) : null;
  const limits = limitsKey ? reconcileRgRecord(limitsKey) : null;

  if (limits) {
    // a voucher's value is only known once it has been redeemed
    const amount = isVoucher ? 0 : Number(bodyJson?.[isStake ? "totalStake" : "amount"]) || 0;
    const refusal = isStake ? checkStakeLimits(limits, amount) : checkDepositLimits(limits, amount);
    if (refusal) return jsonResponse(refusal, 403);
  }

  const response = await forwardToBackend(request, subpath, url.search, bodyBuffer);

  if (limits && response.ok) {
    if (isStake) {
      limits.stakeLedger.push({ amount: Number(bodyJson?.["totalStake"]) || 0, at: Date.now() });
    } else {
      const answer = (await response
        .clone()
        .json()
        .catch(() => null)) as Record<string, unknown> | null;
      const amount = Number(isVoucher ? answer?.["amount"] : bodyJson?.["amount"]) || 0;
      limits.depositLedger.push({ amount, at: Date.now() });
    }
  }

  return response;
}
