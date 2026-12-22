import { connection, NextResponse } from "next/server";
import { requireViewer } from "@/lib/api-auth";
import {
  describeActiveSettings,
  getCatalogMetadata,
  getRagSettings,
  listDocuments,
  readCorpusReady,
} from "@/lib/rag/catalog";
import { LLM_PRESETS } from "@/lib/rag/generator";

export async function GET(request: Request) {
  const denied = await requireViewer(request);
  if (denied) return denied;
  await connection();
  try {
    const [metadata, documents, settings] = await Promise.all([
      getCatalogMetadata(),
      listDocuments(),
      getRagSettings(),
    ]);
    return NextResponse.json({
      metadata,
      presets: Object.values(LLM_PRESETS),
      documents,
      corpus: readCorpusReady(),
      rag: describeActiveSettings(settings),
    });
  } catch {
    return NextResponse.json(
      { error: "RAG 데이터베이스를 불러오지 못했습니다." },
      { status: 500 },
    );
  }
}
