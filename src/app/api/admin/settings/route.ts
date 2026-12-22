import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import {
  describeActiveSettings,
  getCatalogMetadata,
  getRagSettings,
  getSourceSync,
  readCorpusReady,
  updateRagSettings,
} from "@/lib/rag/catalog";

export async function GET(request: NextRequest) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const settings = await getRagSettings();
  const metadata = await getCatalogMetadata();
  const sourceSync = await getSourceSync();
  return NextResponse.json({
    ...describeActiveSettings(settings),
    metadata,
    corpus: readCorpusReady(),
    sourceSync,
  });
}

export async function PUT(request: NextRequest) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const body = (await request.json()) as {
      topKPreset?: unknown;
      chunkPreset?: unknown;
      orderPreset?: unknown;
    };
    const settings = await updateRagSettings({
      topKPreset: typeof body.topKPreset === "string" ? body.topKPreset : "",
      chunkPreset: typeof body.chunkPreset === "string" ? body.chunkPreset : "",
      orderPreset: typeof body.orderPreset === "string" ? body.orderPreset : "",
    });
    const metadata = await getCatalogMetadata();
    const sourceSync = await getSourceSync();
    return NextResponse.json({
      ...describeActiveSettings(settings),
      metadata,
      corpus: readCorpusReady(),
      sourceSync,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "설정을 저장하지 못했습니다.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
