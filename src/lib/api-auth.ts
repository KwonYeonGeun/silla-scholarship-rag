import { getIdentity, requireIdentity } from "../../cursor/identity";
import { hasValidGate, readGateCookie } from "./app-gate";
import { allowRequest, rateLimitResponse } from "./rate-limit";

export type ViewerAccess = {
  unlocked: true;
  via: "password" | "cursor";
  rateKey: string;
};

/** Block cross-site state-changing requests (browser sends Sec-Fetch-Site). */
export function requireSameOrigin(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  if (site) {
    if (site !== "same-origin" && site !== "none") {
      return Response.json(
        { error: "다른 사이트에서 온 요청은 거절합니다." },
        { status: 403 },
      );
    }
    return null;
  }
  // Missing Sec-Fetch-Site: refuse when Origin is missing or null.
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") {
    return Response.json(
      { error: "다른 사이트에서 온 요청은 거절합니다." },
      { status: 403 },
    );
  }
  return null;
}

/**
 * Resolve who may use chat/search APIs.
 * Accepts a valid access-password cookie or a verified Cursor identity.
 */
export async function getViewerAccess(
  request: Request,
): Promise<ViewerAccess | { unlocked: false; via: null; rateKey: "anon" }> {
  if (hasValidGate(request)) {
    const token = readGateCookie(request) ?? "gate";
    return {
      unlocked: true,
      via: "password",
      rateKey: `gate:${token.slice(0, 24)}`,
    };
  }
  const identity = await getIdentity(request);
  if (identity.verified) {
    return {
      unlocked: true,
      via: "cursor",
      rateKey: `cursor:${identity.sub}`,
    };
  }
  return { unlocked: false, via: null, rateKey: "anon" };
}

/**
 * Chat / search APIs: require a valid access-password cookie or Cursor sign-in.
 * Returns the authenticated access record, or an error Response.
 */
export async function requireViewerAccess(
  request: Request,
): Promise<ViewerAccess | Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    const cross = requireSameOrigin(request);
    if (cross) return cross;
  }
  const access = await getViewerAccess(request);
  if (!access.unlocked) {
    return Response.json(
      { error: "접속 비밀번호 또는 Cursor 로그인이 필요합니다." },
      { status: 401 },
    );
  }
  // Throttle authenticated calls (including status GETs that may probe LLM hosts).
  const limit =
    request.method === "GET" || request.method === "HEAD"
      ? 30
      : access.via === "password"
        ? 20
        : 40;
  if (
    !allowRequest(
      `viewer:${request.method}:${access.rateKey}`,
      limit,
      60_000,
    )
  ) {
    return rateLimitResponse();
  }
  return access;
}

/** Back-compat: null when allowed, Response when denied. */
export async function requireViewer(
  request: Request,
): Promise<Response | null> {
  const result = await requireViewerAccess(request);
  return result instanceof Response ? result : null;
}

/** Stricter helper when only Cursor identity is acceptable. */
export async function requireSignedInViewer(
  request: Request,
): Promise<Response | null> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    const cross = requireSameOrigin(request);
    if (cross) return cross;
  }
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  return null;
}
