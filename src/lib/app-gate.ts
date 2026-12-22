import { createHmac, timingSafeEqual } from "node:crypto";

export const GATE_COOKIE = "silla_gate";
const GATE_TTL_MS = 1000 * 60 * 60 * 12; // 12h
const MAX_ATTEMPTS = 20;
const WINDOW_MS = 1000 * 60 * 15;

type Attempt = { count: number; resetAt: number };
const attempts = new Map<string, Attempt>();

/**
 * True only on a developer machine. Published hosts run with NODE_ENV=production
 * (and often CURSOR_APP_ID); never treat those as local.
 */
function isLocalDev(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  if (process.env.CURSOR_APP_ID) return false;
  if (process.env.VERCEL === "1") return false;
  return true;
}

/** Published apps require ADMIN_PASSWORD from the environment. */
export function getAdminPassword(): string {
  return process.env.ADMIN_PASSWORD?.trim() ?? "";
}

export function isGateConfigured(): boolean {
  if (getAdminPassword().length > 0) return true;
  // Local machines only — never on a published/production host.
  return isLocalDev();
}

function signingMaterial(): string | null {
  const password = getAdminPassword();
  if (password) return password;
  if (isLocalDev()) return `local-dev-hmac:${process.pid}`;
  return null;
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function mintGateToken(now = Date.now()): string | null {
  const secret = signingMaterial();
  if (!secret) return null;
  const exp = String(now + GATE_TTL_MS);
  const sig = sign(`v1|${exp}`, secret);
  return `v1.${exp}.${sig}`;
}

export function verifyGateToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const secret = signingMaterial();
  if (!secret) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const [, exp, sig] = parts;
  if (!/^\d+$/.test(exp)) return false;
  if (Number(exp) < Date.now()) return false;
  const expected = sign(`v1|${exp}`, secret);
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function passwordMatches(candidate: string): boolean {
  const secret = getAdminPassword();
  if (!secret) {
    // Local development only when ADMIN_PASSWORD is unset.
    return isLocalDev() && candidate.length > 0;
  }
  const a = Buffer.from(candidate);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function readGateCookie(request: Request): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === GATE_COOKIE) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

export function hasValidGate(request: Request): boolean {
  return verifyGateToken(readGateCookie(request));
}

export function gateCookieHeader(token: string): string {
  const secure =
    process.env.NODE_ENV === "production" || process.env.VERCEL === "1"
      ? "; Secure"
      : "";
  return `${GATE_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(GATE_TTL_MS / 1000)}${secure}`;
}

export function clearGateCookieHeader(): string {
  const secure =
    process.env.NODE_ENV === "production" || process.env.VERCEL === "1"
      ? "; Secure"
      : "";
  return `${GATE_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

/**
 * Unlock attempt limit. Do not key by X-Forwarded-For (spoofable).
 */
export function rateLimitUnlock(request?: Request): boolean {
  const ua = request?.headers.get("user-agent")?.slice(0, 80) ?? "ua";
  const al = request?.headers.get("accept-language")?.slice(0, 40) ?? "al";
  const softKey = `unlock:fp:${createHmac("sha256", "silla-gate").update(`${ua}|${al}`).digest("hex").slice(0, 16)}`;
  const now = Date.now();
  for (const key of [softKey, "unlock:global"]) {
    const limit = key === "unlock:global" ? MAX_ATTEMPTS * 3 : MAX_ATTEMPTS;
    const row = attempts.get(key);
    if (!row || row.resetAt < now) {
      attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
      continue;
    }
    if (row.count >= limit) return false;
    row.count += 1;
  }
  return true;
}
