import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import {
  createDocument,
  listDocumentPage,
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

export async function GET(request: NextRequest) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const q = request.nextUrl.searchParams.get("q") ?? "";
  const category = request.nextUrl.searchParams.get("category") ?? "";
  const limit = Number(request.nextUrl.searchParams.get("limit") ?? "40");
  const offset = Number(request.nextUrl.searchParams.get("offset") ?? "0");
  const page = await listDocumentPage({
    q,
    category,
    limit: Number.isFinite(limit) ? limit : 40,
    offset: Number.isFinite(offset) ? offset : 0,
  });
  return NextResponse.json(page);
}

export async function POST(request: NextRequest) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const id = await createDocument(readInput(body));
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "문서를 추가하지 못했습니다.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
