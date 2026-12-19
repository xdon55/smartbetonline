/**
 * backend-forward.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Sends an /api request to the SmartBet backend and returns its answer as it is.
 * A backend that fails or stays silent is an error, never a made-up success.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Longer than the 35s the browser waits for a payment, so the browser gives up first. */
const FORWARD_TIMEOUT_MS = 40000;

/** The only backend that may take a deposit; local development never does. */
const PAYMENTS_HOST = "online.smartbet.ug";
const DEPOSIT_ROUTE = "/api/online/mobilemoneydepositrequest";

/** Sign-in routes as the new api names them; used only when an auth url is set. */
const AUTH_ROUTES: Record<string, string> = {
  "/api/account/changepassword": "/api/Auth/ChangePassword",
  "/api/account/checkemail": "/api/Users/CheckEmail",
  "/api/account/checklogin": "/api/Auth/CheckLogin",
  "/api/account/checkphone": "/api/Users/CheckPhone",
  "/api/account/checkusername": "/api/Users/CheckUsername",
  "/api/account/getotp": "/api/Auth/GetOtp",
  "/api/account/login": "/api/Auth/Login",
  "/api/account/logoff": "/api/Auth/LogOff",
  "/api/account/register": "/api/Users/Register",
  "/api/account/setnewpassword": "/api/Auth/SetNewPassword",
  "/api/account/validate-otp": "/api/Auth/ValidateOtp",
  "/api/account/verifyotpandsetpassword": "/api/Auth/VerifyOtpAndSetPassword",
};

function serverSetting(name: string): string {
  return (typeof process !== "undefined" ? process.env?.[name] : undefined)?.trim() ?? "";
}

/** The backend address for a route. Throws when no backend is configured. */
export function resolveBackendUrl(path: string, search: string): URL {
  const backend = serverSetting("SMARTBET_BACKEND_URL") || import.meta.env["VITE_BACKEND_URL"];
  const auth = serverSetting("SMARTBET_AUTH_URL") || import.meta.env["VITE_AUTH_URL"];
  const authRoute = AUTH_ROUTES[path.toLowerCase()];

  if (auth && authRoute) return new URL(authRoute + search, auth);
  if (!backend) throw new Error("SMARTBET_BACKEND_URL is not set");

  return new URL(path + search, backend);
}

function errorResponse(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

export async function forwardToBackend(
  request: Request,
  path: string,
  search: string,
  body: ArrayBuffer | null,
): Promise<Response> {
  const headers = new Headers({ Accept: "application/json" });
  for (const name of ["content-type", "cookie", "user-agent"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  let upstream: Response;
  try {
    const target = resolveBackendUrl(path, search);
    const route = target.pathname.toLowerCase().replace(/\/+$/, "");
    if (route === DEPOSIT_ROUTE && target.hostname !== PAYMENTS_HOST) {
      return errorResponse("Deposits are switched off on the test systems.", 403);
    }

    upstream = await fetch(target, {
      method: request.method,
      headers,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
    });
  } catch (error) {
    console.error(`[Backend] ${request.method} ${path} failed:`, error);
    return errorResponse(
      "SmartBet could not be reached. If you were paying or betting, check your balance before trying again.",
      502,
    );
  }

  const contentType = upstream.headers.get("content-type") ?? "";
  const hasBody = upstream.status !== 204 && upstream.status !== 304;
  const content = hasBody ? await upstream.arrayBuffer() : null;

  // an html page is the web server's own error or a redirect to a sign-in page, not an answer
  if (content?.byteLength && !contentType.includes("json")) {
    console.error(`[Backend] ${request.method} ${path} answered ${upstream.status} ${contentType}`);
    return errorResponse(
      "SmartBet gave an unexpected answer. Please try again.",
      upstream.status >= 400 ? upstream.status : 502,
    );
  }

  const answer = new Headers({ "Cache-Control": "no-store" });
  if (contentType) answer.set("Content-Type", contentType);
  for (const cookie of upstream.headers.getSetCookie()) answer.append("Set-Cookie", cookie);

  return new Response(content, { status: upstream.status, headers: answer });
}
