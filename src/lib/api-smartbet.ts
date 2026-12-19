/**
 * api-smartbet.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Complete type-safe API client for SmartBet Online.
 * Implements endpoints from the official SmartBet Online API Routes guide.
 *
 * Uses:
 * - gamesBaseUrl: https://api-games.smbet.net
 * - backendUrl: https://online.smartbet.ug
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { API_CONFIG } from "./api-config";

export interface NormalMatchOdd {
  BetCategory: string;
  BetOption: string;
  Line: number | null;
  Odd: number;
  BookMakerId: number;
  MatchOddId: number;
}

export interface NormalMatch {
  OriginalMatchId: number;
  MatchNo: number;
  HomeTeamName: string;
  AwayTeamName: string;
  League: string;
  Country?: string;
  Sport?: string;
  StartTime: string;
  MatchOdds: NormalMatchOdd[];
}

export interface CountryWithLeagues {
  CountryId?: number;
  CountryName: string;
  CountryCode?: string;
  Leagues: Array<{
    LeagueId: number;
    LeagueName: string;
    SportName?: string;
  }>;
}

export interface SmartBetUser {
  AccountId?: string | number;
  UserId: string;
  Balance?: number;
  BonusBalance?: number;
  PhoneNumber: string;
  UserName?: string;
  Email?: string;
  Roles?: string[];
  SessionId?: string;
}

export interface BonusItem {
  Id: string;
  Name: string;
  Amount: number;
  Status: string;
  ExpiresAt: string;
}

export interface BonusTransaction {
  Id: string;
  Date: string;
  Type: string;
  Amount: number;
  Description: string;
}

export interface BonusesResponse {
  BonusBalance: number;
  ActiveBonuses: BonusItem[];
  Transactions?: BonusTransaction[];
}

export interface StatementRow {
  TransactionId: string;
  Date: string;
  Type: string;
  Amount: number;
  Balance: number;
  Description: string;
}

export interface BetLegPayload {
  betCategory: string;
  betOption: string;
  bookMakerId: number;
  line: number | null;
  matchId: number;
  matchOddId: number;
  odd: number;
  IsLive: boolean;
}

export interface TicketPayload {
  betData: BetLegPayload[];
  totalBonus: number;
  totalOdds: number;
  totalStake: number;
  isLive: boolean;
}

export interface BookingResponse {
  bookingCode?: string;
  BookingCode?: string;
  code?: string;
  Code?: string;
  success?: boolean;
  message?: string;
}

export interface DepositRequestPayload {
  phoneNumber: string;
  amount: number;
  PromoCode?: string | null;
}

export interface DepositRequestResponse {
  code: string;
  transactionCode?: string;
  amount?: number;
  status: string;
  message?: string;
}

export interface DepositStatusResponse {
  code: string;
  status: "OTP" | "PENDING" | "UNKNOWN" | "SUCCESSFUL" | "FAILED" | "REJECTED" | string;
  Status?: string;
  amount: number;
  balance?: number;
  Balance?: number;
  updateTime?: string;
}

export interface RedeemDepositResponse {
  success?: boolean;
  code?: string;
  amount?: number;
  balance: number;
  Balance?: number;
  message?: string;
}

export interface WithdrawRequestPayload {
  requestId: string;
  amount: number;
  altPhone?: string;
}

export interface WithdrawResponse {
  status: "OTP" | "PENDING" | "UNKNOWN" | "SUCCESSFUL" | "FAILED" | "REJECTED" | string;
  Status?: string;
  challengeId?: string;
  transactionId?: string;
  amount?: number;
  balance?: number;
  Balance?: number;
  phoneNumber?: string;
  message?: string;
}

export interface WithdrawAtBranchResponse {
  code: string;
  Code?: string;
  amount?: number;
  balance?: number;
  Balance?: number;
  status?: string;
  expiresIn?: string;
  message?: string;
}

export interface OnlineSettings {
  MinStake: number;
  MaxStake: number;
  MaxPayOut: number;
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

export interface UserFavoritesPayload {
  matches: FavoriteMatchRecord[];
  leagues: FavoriteLeagueRecord[];
  updatedAt: string;
}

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
  endsAt: string | null;
  reason: string | null;
  irreversible: boolean;
}

export interface ResponsibleGamingUsage {
  dailyDeposited: number;
  weeklyDeposited: number;
  monthlyDeposited: number;
  dailyStaked: number;
}

export interface ResponsibleGamingPayload {
  limits: ResponsibleGamingLimits;
  pendingChanges: PendingLimitChange[];
  selfExclusion: SelfExclusionRecord | null;
  usage: ResponsibleGamingUsage;
  updatedAt: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
    public details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Formats a Ugandan phone number (e.g. "0772 000 000" or "+256772000000")
 * into the canonical "256772000000" format expected by SmartBet Online API.
 */
export function formatSmartBetPhone(input: string): string {
  const digits = (input ?? "").replace(/[^\d]/g, "");
  if (!digits) return "";
  if (digits.startsWith("256")) return digits;
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("0")) return `256${digits.slice(1)}`;
  return `256${digits}`;
}

/**
 * Clean URL builder ensuring no accidental double `/api` or trailing slashes.
 */
function buildUrl(base: string, path: string): string {
  const cleanBase = base.replace(/\/+$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${cleanBase}${cleanPath}`;
}

const SESSION_TOKEN_KEY = "smartbet_session_token";

export function clearSmartBetSession(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // Ignore
  }
}

function getSmartBetSession(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(SESSION_TOKEN_KEY);
  } catch {
    return null;
  }
}

function setSmartBetSession(token: string | undefined): void {
  if (typeof window === "undefined" || !token) return;
  try {
    localStorage.setItem(SESSION_TOKEN_KEY, token);
  } catch {
    // Ignore
  }
}

function getSmartBetActiveUserId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("smartbet_active_user");
    if (!raw) return null;
    const u = JSON.parse(raw) as Record<string, unknown>;
    const uid =
      u?.UserId ??
      u?.userId ??
      u?.AccountId ??
      u?.accountId ??
      u?.UserName ??
      u?.userName ??
      u?.PhoneNumber ??
      u?.phoneNumber;
    return uid ? String(uid) : null;
  } catch {
    return null;
  }
}

/**
 * Resilient JSON fetch with timeout, credential cookies, and error decoding.
 */
async function fetchJson<T>(
  url: string,
  options: RequestInit = {},
  timeoutMs = API_CONFIG.defaultTimeoutMs,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    // Public gamesBaseUrl returns Access-Control-Allow-Origin: * so browsers reject credentials: 'include'.
    // Use credentials: 'omit' for public matches feed, and 'include' for authenticated backend/proxy routes.
    const isPublicMatchesFeed = url.includes("api-games.smbet.net");
    const credentialsMode: RequestCredentials = isPublicMatchesFeed ? "omit" : "include";
    const sessionToken = !isPublicMatchesFeed ? getSmartBetSession() : null;
    const activeUserId = !isPublicMatchesFeed ? getSmartBetActiveUserId() : null;

    const response = await fetch(url, {
      ...options,
      credentials: credentialsMode,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(sessionToken ? { "X-SmartBet-Session": sessionToken } : {}),
        ...(activeUserId ? { "X-User-Id": activeUserId } : {}),
        ...options.headers,
      },
    });

    clearTimeout(timer);

    if (response.status === 204) {
      return null as T;
    }

    const contentType = response.headers.get("content-type") ?? "";
    const rawText = await response.text();
    const isJson = contentType.includes("application/json");
    let data: unknown = rawText;
    if (isJson && rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        data = rawText;
      }
    }

    if (!response.ok) {
      let errMsg = `Request failed (${response.status})`;
      if (typeof data === "string") {
        errMsg = data || errMsg;
      } else if (data && typeof data === "object") {
        const obj = data as Record<string, unknown>;
        const errors = Array.isArray(obj["errors"]) ? obj["errors"] : [];
        errMsg = (obj["message"] ||
          obj["error"] ||
          obj["Message"] ||
          errors[0] ||
          errMsg) as string;
      }
      throw new ApiError(errMsg, response.status, data);
    }

    return (rawText === "" ? null : data) as T;
  } catch (error) {
    clearTimeout(timer);
    if (error instanceof ApiError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new ApiError(`Request timeout after ${timeoutMs / 1000}s`);
    }
    throw new ApiError(error instanceof Error ? error.message : "Network error");
  }
}

export const smartBetApi = {
  // ── 1. Normal Matches & Odds ──────────────────────────────────────────────
  async getNormalMatches(): Promise<NormalMatch[]> {
    return fetchJson<NormalMatch[]>(buildUrl(API_CONFIG.gamesBaseUrl, "/"));
  },

  async getCountriesWithLeagues(): Promise<CountryWithLeagues[]> {
    return fetchJson<CountryWithLeagues[]>(
      buildUrl(API_CONFIG.gamesBaseUrl, "/api/Matches/GetCountriesWithLeagues"),
    );
  },

  async getTopMatches(page = 1, pageSize = 20, includeOdds = true): Promise<NormalMatch[]> {
    const params = new URLSearchParams({
      page: String(page),
      pagesize: String(pageSize),
      includeOdds: String(includeOdds),
    });
    return fetchJson<NormalMatch[]>(
      buildUrl(API_CONFIG.gamesBaseUrl, `/api/Matches/GetTopMatches?${params.toString()}`),
    );
  },

  async getSetCount(): Promise<{ count?: number; SetCount?: number } | number> {
    return fetchJson(buildUrl(API_CONFIG.gamesBaseUrl, "/api/Matches/GetSetCount"));
  },

  // ── 2. Authentication ─────────────────────────────────────────────────────
  async login(username: string, password: string, rememberMe = true): Promise<SmartBetUser> {
    await fetchJson(buildUrl(API_CONFIG.backendUrl, "/api/Account/Login"), {
      method: "POST",
      body: JSON.stringify({ username, password, rememberMe }),
    });

    // the sign-in answer has no phone number or role; the session check has both
    const user = await this.checkLogin();
    if (!user) throw new ApiError("This account is not enabled for online betting.", 403);
    return user;
  },

  async logOff(): Promise<void> {
    try {
      await fetchJson(buildUrl(API_CONFIG.backendUrl, "/api/Account/LogOff"), {
        method: "POST",
      });
    } finally {
      clearSmartBetSession();
      if (typeof window !== "undefined") {
        try {
          localStorage.removeItem("smartbet_active_user");
        } catch {
          // Ignore
        }
      }
    }
  },

  async checkLogin(strict401 = false): Promise<SmartBetUser | null> {
    try {
      const url = strict401
        ? buildUrl(API_CONFIG.backendUrl, "/api/Account/CheckLogin?strict401=true")
        : buildUrl(API_CONFIG.backendUrl, "/api/Account/CheckLogin");
      const session = await fetchJson<{
        authenticated: boolean;
        user: { id: string; username: string; email: string | null; phone: string | null } | null;
      } | null>(url);
      if (!session?.authenticated || !session.user) return null;

      const { id, username, email, phone } = session.user;
      return { UserId: id, UserName: username, Email: email ?? "", PhoneNumber: phone ?? "" };
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 204)) {
        return null;
      }
      throw err;
    }
  },

  // ── 3. Registration & Password ───────────────────────────────────────────
  async checkUsername(value: string): Promise<{ available: boolean }> {
    return fetchJson<{ available: boolean }>(
      buildUrl(
        API_CONFIG.backendUrl,
        `/api/Account/CheckUsername?value=${encodeURIComponent(value.trim())}`,
      ),
    );
  },

  async checkPhone(value: string): Promise<{ available: boolean }> {
    const normalized = formatSmartBetPhone(value) || value.trim();
    return fetchJson<{ available: boolean }>(
      buildUrl(
        API_CONFIG.backendUrl,
        `/api/Account/CheckPhone?value=${encodeURIComponent(normalized)}`,
      ),
    );
  },

  async checkEmail(value: string): Promise<{ available: boolean }> {
    return fetchJson<{ available: boolean }>(
      buildUrl(
        API_CONFIG.backendUrl,
        `/api/Account/CheckEmail?value=${encodeURIComponent(value.trim())}`,
      ),
    );
  },

  async checkUserExists(userName: string): Promise<boolean> {
    return fetchJson<boolean>(
      buildUrl(
        API_CONFIG.backendUrl,
        `/api/Online/UserExists?userName=${encodeURIComponent(userName.trim())}`,
      ),
    );
  },

  async register(payload: {
    email: string;
    phoneNumber: string;
    userName: string;
    NIN: string;
    dob: string;
    FirstName: string;
    SurName: string;
    PromoCode?: string | null;
  }): Promise<{
    success: boolean;
    message?: string;
    otpExpiry?: string;
    SessionId?: string;
  }> {
    const res = await fetchJson<{
      success: boolean;
      message?: string;
      otpExpiry?: string;
      SessionId?: string;
    }>(buildUrl(API_CONFIG.backendUrl, "/api/Account/Register"), {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        phoneNumber: formatSmartBetPhone(payload.phoneNumber) || payload.phoneNumber,
      }),
    });
    if (res?.SessionId) setSmartBetSession(res.SessionId);
    return res;
  },

  async getOtp(phoneNumber: string): Promise<boolean> {
    const normalized = formatSmartBetPhone(phoneNumber) || phoneNumber.trim();
    return fetchJson<boolean>(
      buildUrl(
        API_CONFIG.backendUrl,
        `/api/Account/GetOTP?phoneNumber=${encodeURIComponent(normalized)}`,
      ),
    );
  },

  async validateOtp(
    phoneNumber: string,
    otpCode: string,
  ): Promise<{ valid: boolean; message?: string }> {
    const normalized = formatSmartBetPhone(phoneNumber) || phoneNumber.trim();
    return fetchJson(buildUrl(API_CONFIG.backendUrl, "/api/Account/validate-otp"), {
      method: "POST",
      body: JSON.stringify({ phoneNumber: normalized, otpCode: otpCode.trim() }),
    });
  },

  async verifyOtpAndSetPassword(payload: {
    phoneNumber: string;
    otpCode: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<SmartBetUser & { success?: boolean; message?: string }> {
    const normalized = formatSmartBetPhone(payload.phoneNumber) || payload.phoneNumber.trim();
    const res = await fetchJson<SmartBetUser & { success?: boolean; message?: string }>(
      buildUrl(API_CONFIG.backendUrl, "/api/Account/VerifyOtpAndSetPassword"),
      {
        method: "POST",
        body: JSON.stringify({
          ...payload,
          phoneNumber: normalized,
          otpCode: payload.otpCode.trim(),
        }),
      },
    );
    if (res?.SessionId) setSmartBetSession(res.SessionId);
    return res;
  },

  async setNewPassword(payload: {
    NewPassword: string;
    ConfirmPassword: string;
    username: string;
    Code: string;
  }): Promise<{ success: boolean; message?: string }> {
    return fetchJson(buildUrl(API_CONFIG.backendUrl, "/api/Account/SetNewPassWord"), {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  // ── 4. Online Account & Balance ───────────────────────────────────────────
  async getUserInfo(): Promise<SmartBetUser> {
    return fetchJson<SmartBetUser>(buildUrl(API_CONFIG.backendUrl, "/api/Online/UserInfo"));
  },

  async getBonuses(): Promise<BonusesResponse> {
    return fetchJson<BonusesResponse>(buildUrl(API_CONFIG.backendUrl, "/api/Account/Bonuses"));
  },

  async getStatement(userId: string): Promise<StatementRow[]> {
    return fetchJson<StatementRow[]>(
      buildUrl(API_CONFIG.backendUrl, `/api/Statement/User?userid=${encodeURIComponent(userId)}`),
    );
  },

  // ── 5. Tickets & Bets ────────────────────────────────────────────────────
  async submitTicket(ticket: TicketPayload): Promise<{
    receiptId?: string | number;
    bookingCode?: string;
    balance?: number;
    success: boolean;
    message?: string;
  }> {
    return fetchJson(buildUrl(API_CONFIG.backendUrl, "/api/Ticket"), {
      method: "POST",
      body: JSON.stringify(ticket),
    });
  },

  async createBooking(ticket: TicketPayload): Promise<BookingResponse> {
    return fetchJson<BookingResponse>(buildUrl(API_CONFIG.backendUrl, "/api/Ticket/Booking"), {
      method: "POST",
      body: JSON.stringify(ticket),
    });
  },

  async getMyBets(): Promise<unknown[]> {
    return fetchJson<unknown[]>(buildUrl(API_CONFIG.backendUrl, "/api/Online/MyBets"));
  },

  async getOpenBetsCount(): Promise<{ count: number } | number> {
    return fetchJson(buildUrl(API_CONFIG.backendUrl, "/api/Online/OpenBetsCount"));
  },

  async getReceiptById(receiptId: string | number): Promise<unknown> {
    return fetchJson(
      buildUrl(API_CONFIG.backendUrl, `/api/Receipt/GetById/${encodeURIComponent(receiptId)}`),
    );
  },

  async getTicketSelections(receiptId: string | number): Promise<unknown> {
    return fetchJson(
      buildUrl(API_CONFIG.backendUrl, `/api/Bet/Receipt/${encodeURIComponent(receiptId)}`),
    );
  },

  // ── 6. Deposits & Withdrawals ─────────────────────────────────────────────
  async requestMobileMoneyDeposit(
    amount: number,
    phoneNumber: string,
    promoCode?: string | null,
  ): Promise<DepositRequestResponse> {
    return fetchJson<DepositRequestResponse>(
      buildUrl(API_CONFIG.backendUrl, "/api/Online/MobileMoneyDepositRequest"),
      {
        method: "POST",
        body: JSON.stringify({
          phoneNumber: formatSmartBetPhone(phoneNumber) || phoneNumber,
          amount,
          PromoCode: promoCode?.trim() ? promoCode.trim() : null,
        }),
      },
      API_CONFIG.paymentTimeoutMs,
    );
  },

  async getDepositStatus(code: string): Promise<DepositStatusResponse> {
    return fetchJson<DepositStatusResponse>(
      buildUrl(API_CONFIG.backendUrl, `/api/Online/DepositStatus/${encodeURIComponent(code)}`),
      {},
      API_CONFIG.paymentTimeoutMs,
    );
  },

  async redeemDeposit(code: string): Promise<RedeemDepositResponse> {
    return fetchJson<RedeemDepositResponse>(
      buildUrl(API_CONFIG.backendUrl, "/api/Online/redeem"),
      {
        method: "POST",
        body: JSON.stringify({ code: code.trim() }),
      },
      API_CONFIG.paymentTimeoutMs,
    );
  },

  async requestWithdrawal(
    requestId: string,
    amount: number,
    altPhone?: string,
  ): Promise<WithdrawResponse> {
    const formattedAlt = altPhone ? formatSmartBetPhone(altPhone) : undefined;
    return fetchJson<WithdrawResponse>(
      buildUrl(API_CONFIG.backendUrl, "/api/Online/WithdrawRequest"),
      {
        method: "POST",
        body: JSON.stringify({
          requestId,
          amount,
          ...(formattedAlt ? { altPhone: formattedAlt } : {}),
        }),
      },
      API_CONFIG.paymentTimeoutMs,
    );
  },

  async confirmWithdrawalAlt(challengeId: string, otpCode: string): Promise<WithdrawResponse> {
    return fetchJson<WithdrawResponse>(
      buildUrl(API_CONFIG.backendUrl, "/api/Online/ConfirmWithdrawAlt"),
      {
        method: "POST",
        body: JSON.stringify({ challengeId, otpCode }),
      },
      API_CONFIG.paymentTimeoutMs,
    );
  },

  async withdrawAtBranch(amount: number): Promise<WithdrawAtBranchResponse> {
    return fetchJson<WithdrawAtBranchResponse>(
      buildUrl(API_CONFIG.backendUrl, "/api/Online/WithdrawAtBranch"),
      {
        method: "POST",
        body: JSON.stringify({ amount }),
      },
      API_CONFIG.paymentTimeoutMs,
    );
  },

  // ── 7. Online Settings ────────────────────────────────────────────────────
  async getOnlineSettings(): Promise<OnlineSettings> {
    return fetchJson<OnlineSettings>(
      buildUrl(API_CONFIG.backendUrl, "/api/CompanySettings/OnlineSettings"),
    );
  },

  // ── 8. User Favorites (Pinned Matches & Leagues) ──────────────────────────
  async getFavorites(userId?: string): Promise<UserFavoritesPayload> {
    return fetchJson<UserFavoritesPayload>(
      buildUrl(API_CONFIG.backendUrl, "/api/Online/Favorites"),
      {
        method: "GET",
        headers: userId ? { "X-User-Id": userId } : undefined,
      },
    );
  },

  async saveFavorites(
    payload: UserFavoritesPayload,
    userId?: string,
  ): Promise<UserFavoritesPayload> {
    return fetchJson<UserFavoritesPayload>(
      buildUrl(API_CONFIG.backendUrl, "/api/Online/Favorites"),
      {
        method: "PUT",
        headers: userId ? { "X-User-Id": userId } : undefined,
        body: JSON.stringify(payload),
      },
    );
  },

  // ── 9. Kiosk Technician Authorization ─────────────────────────────────────
  async verifyKioskTechnician(
    pin: string,
    terminalId?: string,
  ): Promise<{
    authorized: boolean;
    technicianName?: string;
    terminalId?: string;
    verifiedAt?: string;
    error?: string;
  }> {
    return fetchJson(buildUrl(API_CONFIG.backendUrl, "/api/Kiosk/VerifyTechnician"), {
      method: "POST",
      body: JSON.stringify({ pin, terminalId }),
    });
  },

  // ── 10. Responsible Gaming & Self-Exclusion ───────────────────────────────
  async getResponsibleGaming(userId?: string): Promise<ResponsibleGamingPayload> {
    return fetchJson<ResponsibleGamingPayload>(
      buildUrl(API_CONFIG.backendUrl, "/api/Online/ResponsibleGaming"),
      {
        method: "GET",
        headers: userId ? { "X-User-Id": userId } : undefined,
      },
    );
  },

  async saveResponsibleGamingLimits(
    limits: Partial<ResponsibleGamingLimits>,
    userId?: string,
  ): Promise<ResponsibleGamingPayload> {
    return fetchJson<ResponsibleGamingPayload>(
      buildUrl(API_CONFIG.backendUrl, "/api/Online/ResponsibleGaming"),
      {
        method: "PUT",
        headers: userId ? { "X-User-Id": userId } : undefined,
        body: JSON.stringify({ limits }),
      },
    );
  },

  async activateSelfExclusion(
    payload: { duration: SelfExclusionDuration; reason?: string },
    userId?: string,
  ): Promise<ResponsibleGamingPayload> {
    return fetchJson<ResponsibleGamingPayload>(
      buildUrl(API_CONFIG.backendUrl, "/api/Online/ResponsibleGaming/SelfExclude"),
      {
        method: "POST",
        headers: userId ? { "X-User-Id": userId } : undefined,
        body: JSON.stringify(payload),
      },
    );
  },

  async cancelPendingLimitChange(
    field: LimitFieldKey,
    userId?: string,
  ): Promise<ResponsibleGamingPayload> {
    return fetchJson<ResponsibleGamingPayload>(
      buildUrl(API_CONFIG.backendUrl, "/api/Online/ResponsibleGaming/CancelPending"),
      {
        method: "POST",
        headers: userId ? { "X-User-Id": userId } : undefined,
        body: JSON.stringify({ field }),
      },
    );
  },
};
