import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import {
  deleteDocument,
  getDocument,
  updateDocument,
  type RagDocumentInput,
} from "@/lib/rag/catalog";

function readInput(body: Record<string, unknown>): RagDocumentInput {
  return {
    title: typeof body.title === "string" ? body.title : "",
    category: typeof body.category === "string" ? body.category : "",
    body: typeof body.body === "string" ? body.body : "",
    sourceUrl: typeof body.sourceUrl === "string" ? body.sourceUrl : "",
    writer: typeof body.writer === "string" ? body.writer : "",
    docDate: typeof body.docDate === "string" ? body.docDate : "",
  };
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const { id } = await context.params;
  const document = await getDocument(id);
  if (!document) {
    return NextResponse.json({ error: "문서를 찾지 못했습니다." }, { status: 404 });
  }
  return NextResponse.json({
    id: document.id,
    title: document.title,
    category: document.category,
    body: document.body,
    sourceUrl: document.source_url,
    writer: document.writer,
    docDate: String(document.doc_date).slice(0, 10),
  });
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const body = (await request.json()) as Record<string, unknown>;
    await updateDocument(id, readInput(body));
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "문서를 수정하지 못했습니다.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    await deleteDocument(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "문서를 삭제하지 못했습니다.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
