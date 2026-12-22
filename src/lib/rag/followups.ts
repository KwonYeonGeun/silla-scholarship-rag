import type { RetrievedChunk, SuggestedAction } from "./types";

export type { SuggestedAction };

function unique(items: SuggestedAction[]): SuggestedAction[] {
  const seen = new Set<string>();
  const out: SuggestedAction[] = [];
  for (const item of items) {
    const key = `${item.kind}:${item.label}:${item.prompt ?? item.href ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out.slice(0, 4);
}

function hasAny(text: string, words: string[]): boolean {
  return words.some((word) => text.includes(word));
}

/**
 * Predict likely next questions/actions from the current question and retrieved evidence.
 * Kept deterministic so the UI stays stable for demos.
 */
export function buildFollowUps(
  question: string,
  sources: RetrievedChunk[],
): SuggestedAction[] {
  const q = question.trim();
  const blob = `${q}\n${sources
    .slice(0, 6)
    .map((s) => `${s.chunk.metadata.title}\n${s.chunk.metadata.category}\n${s.chunk.rawContent.slice(0, 180)}`)
    .join("\n")}`;

  const suggestions: SuggestedAction[] = [];
  const top = sources[0]?.chunk.metadata;

  if (hasAny(blob, ["주소", "전화", "위치", "오시는", "찾아오"])) {
    suggestions.push(
      {
        kind: "question",
        label: "부산역에서 오는 버스는?",
        prompt: "부산역에서 신라대학교까지 오는 버스와 소요 시간을 알려줘",
      },
      {
        kind: "question",
        label: "김해공항에서 오는 방법은?",
        prompt: "김해공항에서 신라대학교 오는 방법을 알려줘",
      },
    );
  }

  if (hasAny(blob, ["장학", "국가장학", "학비감면", "근로"])) {
    suggestions.push(
      {
        kind: "question",
        label: "이번 학기 국가장학 일정은?",
        prompt: "이번 학기 국가장학금 신청 기간과 유의사항을 알려줘",
      },
      {
        kind: "question",
        label: "교내 학비감면 신청은?",
        prompt: "교내 학비감면 장학금 신청 자격과 방법을 알려줘",
      },
    );
  }

  if (hasAny(blob, ["단과대학", "학과", "전공", "학부"])) {
    suggestions.push(
      {
        kind: "question",
        label: "단과대학 구성을 알려줘",
        prompt: "신라대학교 단과대학과 주요 학과 구성을 알려줘",
      },
      {
        kind: "question",
        label: "건학이념은?",
        prompt: "신라대학교 건학이념과 교훈을 알려줘",
      },
    );
  }

  if (hasAny(blob, ["휴학", "복학", "등록", "수강", "졸업", "학적"])) {
    suggestions.push(
      {
        kind: "question",
        label: "휴·복학 신청 방법은?",
        prompt: "휴학·복학 신청 기간과 방법을 알려줘",
      },
      {
        kind: "question",
        label: "등록금 납부 안내는?",
        prompt: "이번 학기 등록금 납부 기간과 방법을 알려줘",
      },
    );
  }

  if (hasAny(blob, ["생활관", "기숙사", "입사"])) {
    suggestions.push({
      kind: "question",
      label: "생활관 종류는?",
      prompt: "신라대학교 생활관(기숙사) 종류와 신청 방법을 알려줘",
    });
  }

  if (hasAny(blob, ["입찰", "공고", "용역", "공사"])) {
    suggestions.push({
      kind: "question",
      label: "최근 입찰 공고는?",
      prompt: "최근 신라대학교 입찰 공고를 알려줘",
    });
  }

  if (top?.url) {
    suggestions.push({
      kind: "action",
      label: "근거 원문 열기",
      href: top.url,
    });
  }

  if (suggestions.filter((s) => s.kind === "question").length < 2) {
    suggestions.push(
      {
        kind: "question",
        label: "학교 주소와 전화는?",
        prompt: "신라대학교 주소와 대표 전화번호를 알려줘",
      },
      {
        kind: "question",
        label: "장학 공지를 찾아줘",
        prompt: "최근 장학 관련 공지를 정리해줘",
      },
      {
        kind: "question",
        label: "학사 일정을 알려줘",
        prompt: "최근 학사 안내 중 중요한 내용을 알려줘",
      },
    );
  }

  // Avoid suggesting the same question the user just asked.
  return unique(
    suggestions.filter((item) => {
      if (item.kind !== "question" || !item.prompt) return true;
      return item.prompt.replace(/\s+/g, "") !== q.replace(/\s+/g, "");
    }),
  );
}
