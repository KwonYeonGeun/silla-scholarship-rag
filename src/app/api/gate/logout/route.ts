import { NextRequest, NextResponse } from "next/server";
import { requireSameOrigin } from "@/lib/api-auth";
import { clearGateCookieHeader } from "@/lib/app-gate";

export async function POST(request: NextRequest) {
  const cross = requireSameOrigin(request);
  if (cross) return cross;
  const res = NextResponse.json({ ok: true });
  res.headers.set("set-cookie", clearGateCookieHeader());
  res.headers.set("cache-control", "private, no-store");
  return res;
}
