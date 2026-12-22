import { NextRequest, NextResponse } from "next/server";
import { requireSameOrigin } from "@/lib/api-auth";
import {
  gateCookieHeader,
  isGateConfigured,
  mintGateToken,
  passwordMatches,
  rateLimitUnlock,
} from "@/lib/app-gate";

export async function POST(request: NextRequest) {
  const cross = requireSameOrigin(request);
  if (cross) return cross;

  if (!isGateConfigured()) {
    return NextResponse.json(
      { error: "접속 비밀번호가 아직 설정되지 않았습니다." },
      { status: 503 },
    );
  }

  if (!rateLimitUnlock(request)) {
    return NextResponse.json(
      { error: "시도가 너무 많습니다. 잠시 후 다시 시도해 주세요." },
      { status: 429 },
    );
  }

  let body: { password?: unknown };
  try {
    body = (await request.json()) as { password?: unknown };
  } catch {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const password = typeof body.password === "string" ? body.password : "";
  if (!password || !passwordMatches(password)) {
    return NextResponse.json(
      { error: "비밀번호가 올바르지 않습니다." },
      { status: 401 },
    );
  }

  const token = mintGateToken();
  if (!token) {
    return NextResponse.json(
      { error: "접속 비밀번호가 아직 설정되지 않았습니다." },
      { status: 503 },
    );
  }

  const res = NextResponse.json({ ok: true });
  res.headers.set("set-cookie", gateCookieHeader(token));
  res.headers.set("cache-control", "private, no-store");
  return res;
}
