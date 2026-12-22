import { NextRequest, NextResponse } from "next/server";
import { getViewerAccess } from "@/lib/api-auth";
import { isGateConfigured } from "@/lib/app-gate";

export async function GET(request: NextRequest) {
  const access = await getViewerAccess(request);
  return NextResponse.json(
    {
      unlocked: access.unlocked,
      configured: isGateConfigured(),
      via: access.via,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
