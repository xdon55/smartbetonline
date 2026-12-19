/**
 * api-config.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Base configuration and endpoints for SmartBet Online.
 *
 * Configured URLs:
 * - gamesBaseUrl: https://api-games.smbet.net/
 *   Provides normal matches, odds, top matches, and country/league structures.
 * - backendUrl: Same-origin in browser ("") routing via server proxy, or
 *   https://online.smartbet.ug/ during direct server calls.
 * - liveGamesBaseUrl: https://live.smbet.net
 *   Provides real-time live match events (GET /events, Server-Sent Events), scores, and odds.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export const API_CONFIG = {
  gamesBaseUrl:
    (typeof import.meta !== "undefined" && import.meta.env?.VITE_GAMES_BASE_URL) ||
    "https://api-games.smbet.net",
  backendUrl:
    typeof window !== "undefined"
      ? ""
      : (typeof import.meta !== "undefined" && import.meta.env?.VITE_BACKEND_URL) ||
        "https://online.smartbet.ug",
  liveGamesBaseUrl:
    (typeof import.meta !== "undefined" && import.meta.env?.VITE_LIVE_GAMES_BASE_URL) ||
    "https://live.smbet.net",
  defaultTimeoutMs: 20000,
  paymentTimeoutMs: 35000,
} as const;
