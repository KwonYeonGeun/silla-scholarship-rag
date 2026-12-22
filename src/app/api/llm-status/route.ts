import { NextRequest, NextResponse } from "next/server";
import { requireViewerAccess } from "@/lib/api-auth";
import { checkLlmServerStatus } from "@/lib/rag/generator";

export async function GET(req: NextRequest) {
  const access = await requireViewerAccess(req);
  if (access instanceof Response) return access;

  const presetParam = req.nextUrl.searchParams.get("preset");
  const preset = presetParam === "campus" ? "campus" : "external";
  const status = await checkLlmServerStatus(preset);
  return NextResponse.json(status);
}
