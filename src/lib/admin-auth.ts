import {
  getIdentity,
  requireIdentity,
  requireTeamRole,
  type PersonIdentity,
  type VerifiedIdentity,
} from "../../cursor/identity";
import { sql } from "./db";
import { requireSameOrigin } from "./api-auth";
import { allowRequest, rateLimitResponse } from "./rate-limit";

const OWNER_META_KEY = "private_admin_user_id";

function forbidden(): Response {
  return Response.json({ error: "관리자 권한이 없습니다." }, { status: 403 });
}

/**
 * Pin the first private-app person who reaches admin as the only operator.
 * Later private viewers with a different user id are refused.
 */
async function assertPrivateOwner(identity: PersonIdentity): Promise<boolean> {
  if (identity.simulated) return true;
  if (identity.userId <= 0) return false;

  const rows = await sql<{ value: string }>(
    "select value from rag_meta where key = $1",
    [OWNER_META_KEY],
  );
  const stored = rows[0]?.value?.trim() ?? "";
  if (!stored) {
    await sql(
      `insert into rag_meta (key, value) values ($1, $2)
       on conflict (key) do nothing`,
      [OWNER_META_KEY, String(identity.userId)],
    );
    const again = await sql<{ value: string }>(
      "select value from rag_meta where key = $1",
      [OWNER_META_KEY],
    );
    return again[0]?.value === String(identity.userId);
  }
  return stored === String(identity.userId);
}

/** True when this Cursor identity may operate admin APIs (UI hint only). */
export function isAdminIdentity(identity: VerifiedIdentity): boolean {
  if (identity.kind !== "person") return false;
  if (identity.appVisibility === "team") {
    return identity.teamRole === "admin";
  }
  if (identity.appVisibility === "private") {
    // Private: only a real person id (pinned owner enforced in requireAdmin).
    return identity.simulated || identity.userId > 0;
  }
  // Public apps never grant admin via Cursor identity alone.
  return false;
}

/**
 * Admin routes: Cursor person with operator rights only.
 * - team app → team admin only
 * - private app → the pinned owner user id only (first admin caller)
 * Access-password cookies never grant admin.
 */
export async function requireAdmin(request: Request): Promise<Response | null> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    const cross = requireSameOrigin(request);
    if (cross) return cross;
  }

  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  if (identity.kind !== "person") return forbidden();

  if (identity.appVisibility === "team") {
    const admin = requireTeamRole(identity, ["admin"]);
    if (admin instanceof Response) return admin;
  } else if (identity.appVisibility === "private") {
    if (!(await assertPrivateOwner(identity))) return forbidden();
  } else {
    return forbidden();
  }

  if (
    request.method !== "GET" &&
    request.method !== "HEAD" &&
    !allowRequest(`admin:${identity.sub}`, 20, 60_000)
  ) {
    return rateLimitResponse();
  }
  return null;
}

export async function canUseAdminUi(request: Request): Promise<boolean> {
  const identity = await getIdentity(request);
  if (!(identity.verified === true && isAdminIdentity(identity))) return false;
  if (identity.appVisibility === "private" && identity.kind === "person") {
    return assertPrivateOwner(identity);
  }
  return true;
}
