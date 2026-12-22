import { NextRequest, NextResponse } from "next/server";
import { requireViewer } from "@/lib/api-auth";
import { scholarshipRetriever } from "@/lib/rag/retriever";

export async function POST(req: NextRequest) {
  const denied = await requireViewer(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as {
      query?: unknown;
      topK?: unknown;
      minScore?: unknown;
      category?: unknown;
    };

    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (!query) {
      return NextResponse.json(
        { error: "검색 질의를 입력해 주세요." },
        { status: 400 }
      );
    }

    const topK =
      typeof body.topK === "number" && Number.isFinite(body.topK)
        ? Math.min(Math.max(Math.round(body.topK), 1), 10)
        : 4;

    const minScore =
      typeof body.minScore === "number" && Number.isFinite(body.minScore)
        ? Math.min(Math.max(body.minScore, 0), 0.9)
        : 0.05;

    const allowedCategories = new Set([
      "전체",
      "학교소개",
      "학사",
      "입학",
      "장학",
      "대학생활",
      "캠퍼스",
      "국가장학",
      "교내장학",
      "외부장학",
      "기타",
    ]);
    const category =
      typeof body.category === "string" && allowedCategories.has(body.category)
        ? body.category
        : "전체";

    const output = await scholarshipRetriever.retrieve(query.slice(0, 500), {
      topK,
      minScore,
      category,
    });

    return NextResponse.json(output);
  } catch {
    return NextResponse.json(
      { error: "Vector DB 검색 처리 중 오류가 발생했습니다." },
      { status: 500 }
    );
  }
}
