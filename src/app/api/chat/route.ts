import { NextRequest, NextResponse } from "next/server";
import { requireViewerAccess } from "@/lib/api-auth";
import { runRagChat } from "@/lib/rag/generator";
import type { ChatTurn } from "@/lib/rag/types";

export async function POST(req: NextRequest) {
  const access = await requireViewerAccess(req);
  if (access instanceof Response) return access;

  try {
    const body = (await req.json()) as {
      question?: unknown;
      history?: unknown;
      topK?: unknown;
      minScore?: unknown;
      category?: unknown;
    };

    const question =
      typeof body.question === "string" ? body.question.trim() : "";
    if (!question) {
      return NextResponse.json(
        { error: "질문 내용을 입력해 주세요." },
        { status: 400 }
      );
    }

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

    const history: ChatTurn[] = Array.isArray(body.history)
      ? body.history
          .filter(
            (item): item is ChatTurn =>
              typeof item === "object" &&
              item !== null &&
              ((item as ChatTurn).role === "user" ||
                (item as ChatTurn).role === "assistant") &&
              typeof (item as ChatTurn).content === "string"
          )
          .slice(-6)
      : [];

    const result = await runRagChat({
      question,
      history,
      preset: "local-rag",
      minScore,
      category,
    });

    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { error: "RAG 답변 생성 중 서버 오류가 발생했습니다." },
      { status: 500 }
    );
  }
}
