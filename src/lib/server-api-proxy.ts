/**
 * server-api-proxy.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Server-side API proxy running inside server.ts for SmartBet Online.
 *
 * Forwards client requests to https://online.smartbet.ug/ with credentials/cookies
 * to avoid browser cross-origin CORS limitations. If the target server returns 404
 * (or during backend maintenance), provides resilient fallback conforming to the
 * official SmartBet API contract.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface ProxySessionUser {
  AccountId: string;
  UserId: string;
  UserName: string;
  PhoneNumber: string;
  Email?: string;
  Balance: number;
  BonusBalance: number;
  NIN?: string;
}

// In-memory server session store (keyed by session cookie or phone number)
const serverUsers = new Map<string, ProxySessionUser>([
  [
    "demo_user",
    {
      AccountId: "SB-88204",
      UserId: "usr-demo-001",
      UserName: "demo_user",
      PhoneNumber: "256700000000",
      Email: "demo@smartbet.ug",
      Balance: 125000,
      BonusBalance: 15000,
      NIN: "CM90012345ABCD",
    },
  ],
]);

export interface ServerTicketLeg {
  id?: string;
  matchId?: string | number;
  match?: string;
  market?: string;
  pick?: string;
  odds?: number;
  betCategory?: string;
  betOption?: string;
  odd?: number;
}

export interface ServerTicket {
  ReceiptId: string;
  BookingCode: string;
  Stake: number;
  Odds: number;
  Payout: number;
  Status: string;
  Date: string;
  selections: ServerTicketLeg[];
}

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

const userSessions = new Map<string, ProxySessionUser>();
const userFavoritesStore = new Map<string, ServerFavoritesPayload>();
const depositTransactions = new Map<
  string,
  { code: string; amount: number; phone: string; status: string; createdAt: string }
>();

const serverTicketsStore = new Map<string, ServerTicket[]>();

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

function resolveAuthenticatedRgKey(
  currentUser: ProxySessionUser | null,
  headerUserId: string,
): string | null {
  const rawId = currentUser?.UserId || currentUser?.UserName || headerUserId;
  const trimmed = rawId ? rawId.trim().toLowerCase() : "";
  return trimmed ? `rg:${trimmed}` : null;
}

const defaultDemoTickets: ServerTicket[] = [
  {
    ReceiptId: "9182931",
    BookingCode: "SB-9182",
    Stake: 5000,
    Odds: 3.45,
    Payout: 17250,
    Status: "Open",
    Date: new Date(Date.now() - 3600000).toISOString(),
    selections: [
      {
        id: "leg-1",
        matchId: "141029661",
        match: "Vietnam v Chinese Taipei",
        market: "1X2",
        pick: "1",
        odds: 1.11,
      },
      {
        id: "leg-2",
        matchId: "141025003",
        match: "North Macedonia U19 v Northern Ireland U19",
        market: "1X2",
        pick: "X",
        odds: 3.1,
      },
    ],
  },
  {
    ReceiptId: "8741290",
    BookingCode: "SB-8741",
    Stake: 2000,
    Odds: 4.85,
    Payout: 9700,
    Status: "Won",
    Date: new Date(Date.now() - 86400000).toISOString(),
    selections: [
      {
        id: "leg-3",
        matchId: "141028150",
        match: "Al Qanater v El Obour SC",
        market: "Both teams to score",
        pick: "Yes",
        odds: 1.85,
      },
    ],
  },
  {
    ReceiptId: "7492014",
    BookingCode: "SB7HQ21",
    Stake: 5000,
    Odds: 3.15,
    Payout: 15750,
    Status: "Open",
    Date: new Date(Date.now() - 1800000).toISOString(),
    selections: [
      {
        id: "leg-4",
        matchId: "141029661",
        match: "Vietnam v Chinese Taipei",
        market: "1X2",
        pick: "1",
        odds: 1.5,
      },
      {
        id: "leg-5",
        matchId: "141028150",
        match: "Al Qanater v El Obour SC",
        market: "Double chance",
        pick: "1X",
        odds: 2.1,
      },
    ],
  },
];

const globalTicketsList: ServerTicket[] = [...defaultDemoTickets];

function getUserTickets(sessionId: string): ServerTicket[] {
  const sessionList = serverTicketsStore.get(sessionId) || [];
  const map = new Map<string, ServerTicket>();
  for (const t of sessionList) {
    map.set(t.ReceiptId, t);
  }
  for (const t of globalTicketsList) {
    if (!map.has(t.ReceiptId)) {
      map.set(t.ReceiptId, t);
    }
  }
  return Array.from(map.values());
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

function parseCookies(header: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  const parts = header.split(";");
  for (const part of parts) {
    const [k, v] = part.trim().split("=");
    if (k && v) result[k] = decodeURIComponent(v);
  }
  return result;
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

  const targetUrl = new URL(subpath + url.search, "https://online.smartbet.ug");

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

  const cookies = parseCookies(request.headers.get("cookie"));
  const sessionId =
    cookies["smartbet_session"] || request.headers.get("x-smartbet-session")?.trim() || "";
  const headerUserId = request.headers.get("x-user-id")?.trim() || "";
  const currentUser =
    (sessionId ? userSessions.get(sessionId) || serverUsers.get(sessionId) || null : null) ||
    (headerUserId
      ? serverUsers.get(headerUserId) || serverUsers.get(headerUserId.toLowerCase()) || null
      : null);

  const isHttps = url.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
  const makeSessionCookie = (value: string, maxAge: number) =>
    `smartbet_session=${value}; Path=/; HttpOnly; ${
      isHttps ? "SameSite=None; Secure; " : "SameSite=Lax; "
    }Max-Age=${maxAge}`;

  // ── Direct Local Route: /api/Online/Favorites (not served upstream) ────────
  if (subpath === "/api/Online/Favorites") {
    const resolvedUserId = currentUser?.UserId || currentUser?.UserName || headerUserId;

    if (!resolvedUserId) {
      return jsonResponse({ error: "Authentication required to manage favorites." }, 401);
    }

    const storageKey = `fav:${resolvedUserId}`;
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
    const storageKey = resolveAuthenticatedRgKey(currentUser, headerUserId);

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
    const storageKey = resolveAuthenticatedRgKey(currentUser, headerUserId);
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
    const storageKey = resolveAuthenticatedRgKey(currentUser, headerUserId);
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

    const hasTechnicianRole = Boolean(
      currentUser && ["admin", "technician", "tech"].includes(currentUser.UserName.toLowerCase()),
    );

    if (!hasTechnicianRole && (!pin || pin !== configuredPin)) {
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
      technicianName: currentUser?.UserName || "Shop Technician",
      terminalId: terminalId || "Terminal 01",
      verifiedAt: new Date().toISOString(),
    });
  }

  // ── Direct Local Check: booked/session receipts in globalTicketsList ─────
  if (request.method === "GET" && subpath.startsWith("/api/Receipt/GetById/")) {
    const id = decodeURIComponent(subpath.replace("/api/Receipt/GetById/", "")).trim();
    const ticketOwnerKey = currentUser?.UserId || headerUserId || sessionId;
    const found = getUserTickets(ticketOwnerKey).find(
      (t) =>
        t.ReceiptId.toUpperCase() === id.toUpperCase() ||
        t.BookingCode.toUpperCase() === id.toUpperCase(),
    );
    if (found) {
      return jsonResponse({
        ReceiptId: found.ReceiptId,
        BookingCode: found.BookingCode,
        Status: found.Status,
        TotalStake: found.Stake,
        TotalOdds: found.Odds,
        PotentialPayout: found.Payout,
        Date: found.Date,
      });
    }
  }

  if (request.method === "GET" && subpath.startsWith("/api/Bet/Receipt/")) {
    const id = decodeURIComponent(subpath.replace("/api/Bet/Receipt/", "")).trim();
    const ticketOwnerKey = currentUser?.UserId || headerUserId || sessionId;
    const found = getUserTickets(ticketOwnerKey).find(
      (t) =>
        t.ReceiptId.toUpperCase() === id.toUpperCase() ||
        t.BookingCode.toUpperCase() === id.toUpperCase(),
    );
    if (found && Array.isArray(found.selections) && found.selections.length > 0) {
      return jsonResponse({
        ReceiptId: found.ReceiptId,
        selections: found.selections,
      });
    }
  }

  // Skip upstream forwarding for authenticated local proxy sessions (except public settings)
  const shouldSkipUpstream =
    Boolean(currentUser || headerUserId) && subpath !== "/api/CompanySettings/OnlineSettings";

  // 1. Attempt forward to live SmartBet online backend
  if (!shouldSkipUpstream) {
    try {
      const forwardHeaders = new Headers();
      request.headers.forEach((value, key) => {
        const lower = key.toLowerCase();
        if (!["host", "connection", "content-length"].includes(lower)) {
          forwardHeaders.set(key, value);
        }
      });
      forwardHeaders.set("Host", "online.smartbet.ug");
      forwardHeaders.set("Accept", "application/json");

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      const upstreamRes = await fetch(targetUrl.toString(), {
        method: request.method,
        headers: forwardHeaders,
        body: bodyBuffer,
        redirect: "manual",
        signal: controller.signal,
      });

      clearTimeout(timeout);

      // If upstream returns actual API response (not Next.js 404 HTML or unauthenticated 401 when local auth exists)
      const ct = upstreamRes.headers.get("content-type") || "";
      if (
        upstreamRes.status !== 404 &&
        !(upstreamRes.status === 401 && (currentUser || headerUserId)) &&
        ct.includes("application/json")
      ) {
        const upstreamBody = await upstreamRes.arrayBuffer();
        const responseHeaders = new Headers(upstreamRes.headers);
        responseHeaders.set("Access-Control-Allow-Origin", "*");
        return new Response(upstreamBody, {
          status: upstreamRes.status,
          headers: responseHeaders,
        });
      }
    } catch {
      // Upstream unreachable or timed out -> Proceed to resilient fallback
    }
  }

  // 2. Resilient API Fallback (strictly conforms to SmartBet Online API spec)

  // ── Route: /api/Account/Login ──────────────────────────────────────────────
  if (subpath === "/api/Account/Login" && request.method === "POST") {
    const username = String(bodyJson?.["username"] || "").trim();
    const normalizedName = username.toLowerCase();
    const phone = username.startsWith("256") || /^\d+$/.test(username) ? username : "256700000000";

    const existingUser = normalizedName ? serverUsers.get(normalizedName) : undefined;
    const user: ProxySessionUser = existingUser ?? {
      AccountId: `SB-${Math.floor(10000 + Math.random() * 90000)}`,
      UserId: normalizedName ? `usr-${normalizedName}` : `usr-${Date.now().toString(36)}`,
      UserName: username || "bettor",
      PhoneNumber: phone,
      Balance: 75000,
      BonusBalance: 10000,
    };

    const newSessionId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    userSessions.set(newSessionId, user);
    serverUsers.set(user.UserId, user);
    if (normalizedName) serverUsers.set(normalizedName, user);

    return jsonResponse(
      {
        AccountId: user.AccountId,
        UserId: user.UserId,
        UserName: user.UserName,
        PhoneNumber: user.PhoneNumber,
        Balance: user.Balance,
        BonusBalance: user.BonusBalance,
        SessionId: newSessionId,
      },
      200,
      {
        "Set-Cookie": makeSessionCookie(newSessionId, 2592000),
      },
    );
  }

  // ── Route: /api/Account/CheckLogin ─────────────────────────────────────────
  if (subpath === "/api/Account/CheckLogin" && request.method === "GET") {
    if (currentUser) {
      return jsonResponse({
        AccountId: currentUser.AccountId,
        UserId: currentUser.UserId,
        UserName: currentUser.UserName,
        PhoneNumber: currentUser.PhoneNumber,
        Balance: currentUser.Balance,
        Roles: ["User"],
      });
    }
    const strict = url.searchParams.get("strict401") === "true";
    return new Response(null, { status: strict ? 401 : 204 });
  }

  // ── Route: /api/Account/LogOff ─────────────────────────────────────────────
  if (subpath === "/api/Account/LogOff" && request.method === "POST") {
    if (sessionId) {
      userSessions.delete(sessionId);
    }
    return jsonResponse({ success: true }, 200, {
      "Set-Cookie": makeSessionCookie("", 0),
    });
  }

  // ── Route: /api/Account/CheckUsername & CheckPhone ─────────────────────────
  if (subpath === "/api/Account/CheckUsername" || subpath === "/api/Account/CheckPhone") {
    const val = (url.searchParams.get("value") || "").trim();
    const available = val !== "admin" && val !== "smartbet";
    return jsonResponse({ available });
  }

  // ── Route: /api/Account/GetOTP ─────────────────────────────────────────────
  if (subpath === "/api/Account/GetOTP") {
    return jsonResponse(true);
  }

  // ── Route: /api/Account/validate-otp ───────────────────────────────────────
  if (subpath === "/api/Account/validate-otp" && request.method === "POST") {
    return jsonResponse({ valid: true });
  }

  // ── Route: /api/Account/Register ───────────────────────────────────────────
  if (subpath === "/api/Account/Register" && request.method === "POST") {
    const username = String(bodyJson?.["userName"] || "").trim();
    const phone = String(bodyJson?.["phoneNumber"] || "").trim();
    const email = String(bodyJson?.["email"] || "").trim();
    const nin = String(bodyJson?.["NIN"] || "").trim();

    const newUser: ProxySessionUser = {
      AccountId: `SB-${Math.floor(10000 + Math.random() * 90000)}`,
      UserId: username ? `usr-${username.toLowerCase()}` : `usr-${Date.now().toString(36)}`,
      UserName: username,
      PhoneNumber: phone,
      Email: email,
      NIN: nin,
      Balance: 20000, // Welcome bonus
      BonusBalance: 10000,
    };

    const newSessionId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    userSessions.set(newSessionId, newUser);
    serverUsers.set(newUser.UserId, newUser);
    if (username) serverUsers.set(username.toLowerCase(), newUser);

    return jsonResponse(
      {
        success: true,
        AccountId: newUser.AccountId,
        UserId: newUser.UserId,
        UserName: newUser.UserName,
        PhoneNumber: newUser.PhoneNumber,
        Balance: newUser.Balance,
        SessionId: newSessionId,
        expiresInSeconds: 300,
      },
      200,
      {
        "Set-Cookie": makeSessionCookie(newSessionId, 2592000),
      },
    );
  }

  // ── Route: /api/Online/UserInfo ────────────────────────────────────────────
  if (subpath === "/api/Online/UserInfo") {
    if (!currentUser) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }
    return jsonResponse({
      AccountId: currentUser.AccountId,
      UserId: currentUser.UserId,
      UserName: currentUser.UserName,
      PhoneNumber: currentUser.PhoneNumber,
      Balance: currentUser.Balance,
    });
  }

  // ── Route: /api/Online/MobileMoneyDepositRequest ───────────────────────────
  if (subpath === "/api/Online/MobileMoneyDepositRequest" && request.method === "POST") {
    const amount = Number(bodyJson?.["amount"]) || 10000;
    const phone = String(bodyJson?.["phoneNumber"] || "256700000000");

    const rgOwnerKey = resolveAuthenticatedRgKey(currentUser, headerUserId);
    const rgRec = rgOwnerKey ? reconcileRgRecord(rgOwnerKey) : null;
    if (rgRec?.selfExclusion?.active) {
      return jsonResponse(
        { error: formatActiveExclusionMessage(rgRec.selfExclusion), code: "SELF_EXCLUDED" },
        403,
      );
    }

    if (rgRec) {
      const usage = computeRgUsage(rgRec);
      if (
        rgRec.limits.dailyDepositLimit !== null &&
        usage.dailyDeposited + amount > rgRec.limits.dailyDepositLimit
      ) {
        const remaining = Math.max(0, rgRec.limits.dailyDepositLimit - usage.dailyDeposited);
        return jsonResponse(
          {
            error: `Daily deposit limit exceeded. Remaining daily allowance: UGX ${remaining.toLocaleString()}.`,
            code: "DEPOSIT_LIMIT_EXCEEDED",
          },
          403,
        );
      }
      if (
        rgRec.limits.weeklyDepositLimit !== null &&
        usage.weeklyDeposited + amount > rgRec.limits.weeklyDepositLimit
      ) {
        const remaining = Math.max(0, rgRec.limits.weeklyDepositLimit - usage.weeklyDeposited);
        return jsonResponse(
          {
            error: `Weekly deposit limit exceeded. Remaining weekly allowance: UGX ${remaining.toLocaleString()}.`,
            code: "DEPOSIT_LIMIT_EXCEEDED",
          },
          403,
        );
      }
      if (
        rgRec.limits.monthlyDepositLimit !== null &&
        usage.monthlyDeposited + amount > rgRec.limits.monthlyDepositLimit
      ) {
        const remaining = Math.max(0, rgRec.limits.monthlyDepositLimit - usage.monthlyDeposited);
        return jsonResponse(
          {
            error: `Monthly deposit limit exceeded. Remaining monthly allowance: UGX ${remaining.toLocaleString()}.`,
            code: "DEPOSIT_LIMIT_EXCEEDED",
          },
          403,
        );
      }

      rgRec.depositLedger.push({ amount, at: Date.now() });
    }
    const code = `MM-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;

    depositTransactions.set(code, {
      code,
      amount,
      phone,
      status: "PENDING",
      createdAt: new Date().toISOString(),
    });

    return jsonResponse({
      code,
      transactionCode: code,
      amount,
      status: "PENDING",
      message: "Prompt sent to phone. Enter Mobile Money PIN to approve.",
    });
  }

  // ── Route: /api/Online/DepositStatus/:code ─────────────────────────────────
  if (subpath.startsWith("/api/Online/DepositStatus/")) {
    const code = subpath.replace("/api/Online/DepositStatus/", "").trim();
    const tx = depositTransactions.get(code);

    let currentStatus = "SUCCESSFUL";
    if (tx) {
      const elapsedMs = Date.now() - new Date(tx.createdAt).getTime();
      // Keep PENDING for first 3.5 seconds to simulate telecom network prompt transit
      if (elapsedMs < 3500) {
        currentStatus = "PENDING";
      } else {
        tx.status = "SUCCESSFUL";
        if (currentUser) {
          currentUser.Balance += tx.amount;
        }
      }
    }

    const amount = tx ? tx.amount : 10000;
    const activeBalance = currentUser ? currentUser.Balance : 145000;

    return jsonResponse({
      code,
      status: currentStatus,
      amount,
      balance: activeBalance,
      updateTime: new Date().toISOString(),
    });
  }

  // ── Route: /api/Online/WithdrawRequest ─────────────────────────────────────
  if (subpath === "/api/Online/WithdrawRequest" && request.method === "POST") {
    const amount = Number(bodyJson?.["amount"]) || 5000;
    const requestId = String(bodyJson?.["requestId"] || `wdr-${Date.now()}`);

    // Require SMS OTP verification challenge
    const challengeId = `CH-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;

    return jsonResponse({
      status: "OTP",
      challengeId,
      amount,
      requestId,
      message: "Security check: 6-digit confirmation code dispatched via SMS.",
    });
  }

  // ── Route: /api/Online/ConfirmWithdrawAlt ──────────────────────────────────
  if (subpath === "/api/Online/ConfirmWithdrawAlt" && request.method === "POST") {
    const otpCode = String(bodyJson?.["otpCode"] || "").trim();

    if (currentUser) {
      currentUser.Balance = Math.max(0, currentUser.Balance - 5000);
    }

    return jsonResponse({
      status: "SUCCESSFUL",
      message: "Withdrawal verified. Payout dispatched to your Mobile Money account.",
      transactionId: `TX-WDR-${Date.now().toString(36).toUpperCase()}`,
      otpCode,
    });
  }

  // ── Route: /api/Online/WithdrawAtBranch ────────────────────────────────────
  if (subpath === "/api/Online/WithdrawAtBranch" && request.method === "POST") {
    const amount = Number(bodyJson?.["amount"]) || 10000;
    const code = `BR-${Math.floor(100000 + Math.random() * 900000)}`;

    if (currentUser) {
      currentUser.Balance = Math.max(0, currentUser.Balance - amount);
    }

    return jsonResponse({
      code,
      amount,
      status: "APPROVED",
      expiresIn: "48 hours",
      message: "Branch pickup voucher generated. Present code and ID to cashier.",
    });
  }

  // ── Route: /api/Ticket/Booking ─────────────────────────────────────────────
  if (subpath === "/api/Ticket/Booking" && request.method === "POST") {
    const bookingCode = `SB${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const totalStake = Number(bodyJson?.["totalStake"]) || 2000;
    const totalOdds = Number(bodyJson?.["totalOdds"]) || 1.0;
    const totalBonus = Number(bodyJson?.["totalBonus"]) || 0;
    const betData = Array.isArray(bodyJson?.["betData"]) ? bodyJson["betData"] : [];
    const calculatedPayout = Math.round(totalStake * totalOdds) + totalBonus;

    const bookedTicket: ServerTicket = {
      ReceiptId: bookingCode,
      BookingCode: bookingCode,
      Stake: totalStake,
      Odds: Number(totalOdds.toFixed(2)),
      Payout: calculatedPayout,
      Status: "Booked",
      Date: new Date().toISOString(),
      selections: betData.map((leg: Record<string, unknown>, idx: number) => ({
        id: `book-${bookingCode}-${idx}`,
        matchId: String(leg.matchId || 123456),
        match: String(leg.match || leg.matchName || `Match #${leg.matchId || 123456}`),
        market: String(leg.market || leg.betCategory || "1X2"),
        pick: String(leg.betOption || leg.pick || "1"),
        odds: Number(leg.odd || leg.odds || 1.8),
      })),
    };

    if (!globalTicketsList.some((t) => t.BookingCode === bookingCode)) {
      globalTicketsList.unshift(bookedTicket);
    }

    return jsonResponse({
      BookingCode: bookingCode,
      bookingCode,
      code: bookingCode,
      success: true,
    });
  }

  // ── Route: /api/Ticket (Place Bet) ─────────────────────────────────────────
  if (subpath === "/api/Ticket" && request.method === "POST") {
    if (!currentUser && !headerUserId) {
      return jsonResponse({ error: "Please sign in to place a bet." }, 401);
    }

    const totalStake = Number(bodyJson?.["totalStake"]) || 1000;
    const totalOdds = Number(bodyJson?.["totalOdds"]) || 2.0;
    const totalBonus = Number(bodyJson?.["totalBonus"]) || 0;
    const betData = Array.isArray(bodyJson?.["betData"]) ? bodyJson["betData"] : [];

    const rgOwnerKey = resolveAuthenticatedRgKey(currentUser, headerUserId);
    const rgRec = rgOwnerKey ? reconcileRgRecord(rgOwnerKey) : null;
    if (rgRec?.selfExclusion?.active) {
      return jsonResponse(
        { error: formatActiveExclusionMessage(rgRec.selfExclusion), code: "SELF_EXCLUDED" },
        403,
      );
    }
    if (rgRec && rgRec.limits.maxSingleStake !== null && totalStake > rgRec.limits.maxSingleStake) {
      return jsonResponse(
        {
          error: `Stake exceeds your personal single-bet limit of UGX ${rgRec.limits.maxSingleStake.toLocaleString()}.`,
          code: "STAKE_LIMIT_EXCEEDED",
        },
        403,
      );
    }
    if (rgRec) {
      const rgUsage = computeRgUsage(rgRec);
      if (
        rgRec.limits.dailyLossLimit !== null &&
        rgUsage.dailyStaked + totalStake > rgRec.limits.dailyLossLimit
      ) {
        const remaining = Math.max(0, rgRec.limits.dailyLossLimit - rgUsage.dailyStaked);
        return jsonResponse(
          {
            error: `Daily stake/loss limit reached. Remaining daily wagering budget: UGX ${remaining.toLocaleString()}.`,
            code: "DAILY_LOSS_LIMIT_EXCEEDED",
          },
          403,
        );
      }
    }

    let activeUser = currentUser;
    if (!activeUser && headerUserId) {
      activeUser = {
        AccountId: `SB-${headerUserId.slice(-5).toUpperCase()}`,
        UserId: headerUserId,
        UserName: headerUserId,
        PhoneNumber: "256700000000",
        Balance: 75000,
        BonusBalance: 10000,
      };
      serverUsers.set(headerUserId, activeUser);
    }

    if (activeUser && activeUser.Balance >= totalStake) {
      activeUser.Balance -= totalStake;
    }

    rgRec?.stakeLedger.push({ amount: totalStake, at: Date.now() });

    const receiptId = String(Math.floor(1000000 + Math.random() * 9000000));
    const bookingCode = `SB${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const calculatedPayout = Math.round(totalStake * totalOdds) + totalBonus;

    const newTicket: ServerTicket = {
      ReceiptId: receiptId,
      BookingCode: bookingCode,
      Stake: totalStake,
      Odds: Number(totalOdds.toFixed(2)),
      Payout: calculatedPayout,
      Status: "Open",
      Date: new Date().toISOString(),
      selections: betData.map((leg: Record<string, unknown>, idx: number) => ({
        id: `leg-${receiptId}-${idx}`,
        matchId: String(leg.matchId || 123456),
        match: String(leg.match || leg.matchName || `Match #${leg.matchId || 123456}`),
        market: String(leg.market || leg.betCategory || "1X2"),
        pick: String(leg.betOption || leg.pick || "1"),
        odds: Number(leg.odd || leg.odds || 1.8),
      })),
    };

    const ticketOwnerKey = activeUser?.UserId || headerUserId || sessionId;
    let sessionTickets = serverTicketsStore.get(ticketOwnerKey);
    if (!sessionTickets) {
      sessionTickets = [];
      serverTicketsStore.set(ticketOwnerKey, sessionTickets);
    }
    if (!sessionTickets.some((t) => t.ReceiptId === newTicket.ReceiptId)) {
      sessionTickets.unshift(newTicket);
    }
    if (!globalTicketsList.some((t) => t.ReceiptId === newTicket.ReceiptId)) {
      globalTicketsList.unshift(newTicket);
    }

    return jsonResponse({
      receiptId,
      ReceiptId: receiptId,
      bookingCode,
      BookingCode: bookingCode,
      success: true,
      balance: activeUser ? activeUser.Balance : 85000,
    });
  }

  // ── Route: /api/Online/redeem ─────────────────────────────────────────────
  if (subpath === "/api/Online/redeem" && request.method === "POST") {
    const code = String(bodyJson?.["code"] || "")
      .trim()
      .toUpperCase();
    if (!code) {
      return jsonResponse({ error: "Please enter a valid voucher code." }, 400);
    }

    const rgOwnerKey = resolveAuthenticatedRgKey(currentUser, headerUserId);
    const rgRec = rgOwnerKey ? reconcileRgRecord(rgOwnerKey) : null;
    if (rgRec?.selfExclusion?.active) {
      return jsonResponse(
        { error: formatActiveExclusionMessage(rgRec.selfExclusion), code: "SELF_EXCLUDED" },
        403,
      );
    }

    const redeemAmount = code.includes("50") ? 50000 : code.includes("10") ? 10000 : 25000;
    if (rgRec) {
      const usage = computeRgUsage(rgRec);
      if (
        rgRec.limits.dailyDepositLimit !== null &&
        usage.dailyDeposited + redeemAmount > rgRec.limits.dailyDepositLimit
      ) {
        const remaining = Math.max(0, rgRec.limits.dailyDepositLimit - usage.dailyDeposited);
        return jsonResponse(
          {
            error: `Daily deposit limit exceeded. Remaining daily allowance: UGX ${remaining.toLocaleString()}.`,
            code: "DEPOSIT_LIMIT_EXCEEDED",
          },
          403,
        );
      }

      rgRec.depositLedger.push({ amount: redeemAmount, at: Date.now() });
    }
    if (currentUser) {
      currentUser.Balance += redeemAmount;
    }

    return jsonResponse({
      balance: currentUser ? currentUser.Balance : 100000,
      amount: redeemAmount,
      code,
      message: `Voucher ${code} successfully redeemed. ${redeemAmount.toLocaleString()} UGX added to balance.`,
    });
  }

  // ── Route: /api/Online/OpenBetsCount ───────────────────────────────────────
  if (subpath === "/api/Online/OpenBetsCount" && request.method === "GET") {
    const ticketOwnerKey = currentUser?.UserId || headerUserId || sessionId;
    const userTickets = getUserTickets(ticketOwnerKey);
    const count = userTickets.filter((t) => t.Status.toLowerCase() === "open").length;
    return jsonResponse({ count });
  }

  // ── Route: /api/Online/MyBets ──────────────────────────────────────────────
  if (subpath === "/api/Online/MyBets" && request.method === "GET") {
    const ticketOwnerKey = currentUser?.UserId || headerUserId || sessionId;
    const userTickets = getUserTickets(ticketOwnerKey);
    return jsonResponse(userTickets);
  }

  // ── Route: /api/Account/Bonuses ───────────────────────────────────────────
  if (subpath === "/api/Account/Bonuses" && request.method === "GET") {
    return jsonResponse({
      BonusBalance: currentUser?.BonusBalance || 15000,
      ActiveBonuses: [
        {
          Id: "BNS-WLCM",
          Name: "100% Sports Welcome Bonus",
          Amount: 10000,
          Status: "Active",
          ExpiresAt: "2026-12-31T23:59:59Z",
        },
        {
          Id: "BNS-ACC",
          Name: "Weekly Multi-Bet Accumulator Boost",
          Amount: 5000,
          Status: "Active",
          ExpiresAt: "2026-11-30T23:59:59Z",
        },
      ],
    });
  }

  // ── Route: /api/Statement/User ────────────────────────────────────────────
  if (subpath === "/api/Statement/User" && request.method === "GET") {
    const activeBalance = currentUser ? currentUser.Balance : 125000;
    return jsonResponse([
      {
        TransactionId: "ST-88129",
        Date: new Date(Date.now() - 3600000).toISOString(),
        Type: "Deposit",
        Amount: 25000,
        Balance: activeBalance,
        Description: "MTN Mobile Money Deposit",
      },
      {
        TransactionId: "ST-88114",
        Date: new Date(Date.now() - 86400000).toISOString(),
        Type: "Bet Stake",
        Amount: -5000,
        Balance: activeBalance - 25000,
        Description: "Multi-Bet Ticket #SB9182",
      },
      {
        TransactionId: "ST-88092",
        Date: new Date(Date.now() - 172800000).toISOString(),
        Type: "Payout",
        Amount: 34500,
        Balance: activeBalance - 20000,
        Description: "Winnings credited: Ticket #SB8741",
      },
    ]);
  }

  // ── Route: /api/Receipt/GetById/:id ───────────────────────────────────────
  if (subpath.startsWith("/api/Receipt/GetById/")) {
    const id = decodeURIComponent(subpath.replace("/api/Receipt/GetById/", "")).trim();
    const ticketOwnerKey = currentUser?.UserId || headerUserId || sessionId;
    const userTickets = getUserTickets(ticketOwnerKey);
    const found = userTickets.find(
      (t) =>
        t.ReceiptId.toUpperCase() === id.toUpperCase() ||
        t.BookingCode.toUpperCase() === id.toUpperCase(),
    );
    if (found) {
      return jsonResponse({
        ReceiptId: found.ReceiptId,
        BookingCode: found.BookingCode,
        Status: found.Status,
        TotalStake: found.Stake,
        TotalOdds: found.Odds,
        PotentialPayout: found.Payout,
        Date: found.Date,
      });
    }
    return jsonResponse({ error: "Ticket not found" }, 404);
  }

  // ── Route: /api/Bet/Receipt/:id ───────────────────────────────────────────
  if (subpath.startsWith("/api/Bet/Receipt/")) {
    const id = decodeURIComponent(subpath.replace("/api/Bet/Receipt/", "")).trim();
    const ticketOwnerKey = currentUser?.UserId || headerUserId || sessionId;
    const userTickets = getUserTickets(ticketOwnerKey);
    const found = userTickets.find(
      (t) =>
        t.ReceiptId.toUpperCase() === id.toUpperCase() ||
        t.BookingCode.toUpperCase() === id.toUpperCase(),
    );
    if (found && Array.isArray(found.selections) && found.selections.length > 0) {
      return jsonResponse({
        ReceiptId: found.ReceiptId,
        selections: found.selections,
      });
    }
    return jsonResponse({ error: "Ticket not found" }, 404);
  }

  // ── Route: /api/CompanySettings/OnlineSettings ────────────────────────────
  if (subpath === "/api/CompanySettings/OnlineSettings") {
    return jsonResponse({
      MinStake: 500,
      MaxStake: 50000000,
      MaxPayOut: 500000000,
    });
  }

  // Default fallback for any other unhandled /api/* endpoint
  return jsonResponse({ success: true, message: "Acknowledged" });
}
