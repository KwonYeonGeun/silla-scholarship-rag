type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

/**
 * Fixed-window rate limiter. Keys must be server-derived (never raw client IP headers).
 * Returns true when the request is allowed.
 */
export function allowRequest(
  key: string,
  limit: number,
  windowMs: number,
): boolean {
  const now = Date.now();
  const row = buckets.get(key);
  if (!row || row.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (row.count >= limit) return false;
  row.count += 1;
  return true;
}

export function rateLimitResponse(message = "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.") {
  return Response.json({ error: message }, { status: 429 });
}
