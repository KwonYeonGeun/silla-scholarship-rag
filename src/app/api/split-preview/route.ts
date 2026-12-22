import { NextRequest, NextResponse } from "next/server";
import { requireViewer } from "@/lib/api-auth";
import { getDocument, getLargestDocumentId } from "@/lib/rag/catalog";
import { RecursiveCharacterTextSplitter } from "@/lib/rag/splitter";
import type { Document } from "@/lib/rag/types";

export async function POST(req: NextRequest) {
  const denied = await requireViewer(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as {
      docId?: unknown;
      chunkSize?: unknown;
      chunkOverlap?: unknown;
    };

    const docId = typeof body.docId === "string" ? body.docId.trim() : "";
    const chosenId = docId || (await getLargestDocumentId()) || "";
    const chosen = chosenId ? { id: chosenId } : null;
    if (!chosen) {
      return NextResponse.json(
        { error: "선택한 문서를 찾을 수 없습니다." },
        { status: 404 },
      );
    }
    const row = await getDocument(chosen.id);
    if (!row) {
      return NextResponse.json(
        { error: "선택한 문서를 찾을 수 없습니다." },
        { status: 404 },
      );
    }

    const chunkSize =
      typeof body.chunkSize === "number" && Number.isFinite(body.chunkSize)
        ? Math.min(Math.max(Math.round(body.chunkSize), 150), 1500)
        : 450;
    const chunkOverlap =
      typeof body.chunkOverlap === "number" && Number.isFinite(body.chunkOverlap)
        ? Math.min(Math.max(Math.round(body.chunkOverlap), 0), Math.floor(chunkSize / 2))
        : 90;

    const document: Document = {
      id: row.id,
      pageContent: row.body,
      metadata: {
        idx: row.id,
        title: row.title,
        category: row.category as Document["metadata"]["category"],
        writer: row.writer,
        date: String(row.doc_date).slice(0, 10),
        url: row.source_url,
        attachments: [],
      },
    };
    const splitter = new RecursiveCharacterTextSplitter({
      chunkSize,
      chunkOverlap,
      includeContextualHeader: true,
    });

    return NextResponse.json({
      document: {
        id: document.id,
        title: document.metadata.title,
        category: document.metadata.category,
        date: document.metadata.date,
        writer: document.metadata.writer,
        url: document.metadata.url,
        charLength: document.pageContent.length,
        pageContent: document.pageContent,
      },
      config: { chunkSize, chunkOverlap },
      chunks: splitter.splitDocuments([document]),
    });
  } catch {
    return NextResponse.json(
      { error: "청크 분할 미리보기 생성 중 오류가 발생했습니다." },
      { status: 500 },
    );
  }
}
