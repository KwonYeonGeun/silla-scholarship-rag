import type {
  ChatTurn,
  LlmPresetId,
  LlmPresetInfo,
  RagChatResponse,
  RetrievedChunk,
} from "./types";
import { getCatalogMetadata } from "./catalog";
import { buildFollowUps } from "./followups";
import { scholarshipRetriever } from "./retriever";

export const DEFAULT_LLM_MODEL = "local-rag-synthesizer";

export const LLM_PRESETS: Record<LlmPresetId, LlmPresetInfo> = {
  campus: {
    id: "campus",
    label: "교내 LLM 서버 (CLI 전용)",
    shortLabel: "교내 LLM",
    endpointDisplay: "교내 LLM",
    description: "학교 교내 LLM은 python_rag CLI에서만 사용합니다. 웹 데모는 로컬 RAG를 씁니다.",
  },
  external: {
    id: "external",
    label: "교외 LLM 서버 (CLI 전용)",
    shortLabel: "교외 LLM",
    endpointDisplay: "교외 LLM",
    description: "학교 교외 LLM은 python_rag CLI에서만 사용합니다. 웹 데모는 로컬 RAG를 씁니다.",
  },
  "local-rag": {
    id: "local-rag",
    label: "로컬 RAG 근거 합성",
    shortLabel: "로컬 RAG",
    endpointDisplay: "로컬 합성",
    description:
      "검색된 신라대학교 자료 청크를 바탕으로 즉시 답변을 생성합니다 (웹 앱 기본).",
  },
};

export interface ServerHealthResult {
  preset: "campus" | "external";
  endpointDisplay: string;
  reachable: boolean;
  protocol?: "openai-compatible" | "ollama" | "unknown";
  models: string[];
  latencyMs: number;
  message: string;
}

/** Web app never probes school LLM hosts or attaches remote credentials. */
export async function checkLlmServerStatus(
  preset: "campus" | "external"
): Promise<ServerHealthResult> {
  return {
    preset,
    endpointDisplay: LLM_PRESETS[preset].endpointDisplay,
    reachable: false,
    models: [],
    latencyMs: 0,
    message:
      "웹 앱은 학교 LLM을 호출하지 않습니다. 로컬 RAG 근거 합성으로 답변합니다.",
  };
}

export const RAG_SYSTEM_PROMPT = `당신은 신라대학교 안내 전문 AI 어시스턴트입니다.
반드시 아래 제공되는 [검색된 신라대학교 자료]만을 바탕으로 학교 소개, 학사, 장학, 캠퍼스, 대학생활에 대해 정확하고 친절하게 한국어로 답변하세요.

답변 규칙:
1. 근거에 명시된 신청 자격, 장학 금액, 신청 기간, 제출 서류, 신청 방법, 문의처를 항목별로 정리해 주세요.
2. 답변 중 참조한 공지는 [근거 1], [근거 2]처럼 번호를 명시해 주세요.
3. 검색된 근거에 없는 내용은 추측하거나 지어내지 말고, "수집된 신라대학교 자료에서 해당 내용을 확인할 수 없습니다. 신라대학교 대표전화(051-999-5000) 또는 원문 페이지를 확인해 주세요."라고 안내하세요.
4. 마크다운(제목, 글머리 기호, 강조)을 활용해 ChatGPT처럼 읽기 쉽게 작성하세요.`;

export function buildAugmentedUserPrompt(
  question: string,
  contextText: string
): string {
  return `[검색된 신라대학교 자료]
${contextText}

[사용자 질문]
${question}

위 검색 근거를 바탕으로 핵심 내용을 명확하게 답변해 주세요.`;
}

function extractKeyLines(text: string, queryTerms: string[]): string[] {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("[첨부파일]"));

  const priorityKeywords = [
    "신청기간",
    "접수기간",
    "신청 기간",
    "자격",
    "대상",
    "장학금",
    "지원금액",
    "장학금액",
    "선발인원",
    "신청방법",
    "제출서류",
    "문의",
    "평점",
    "학점",
    "지급",
    "시급",
    "근로",
    ...queryTerms,
  ];

  const scored = lines.map((line, index) => {
    const lower = line.toLowerCase();
    let score = index < 4 ? 1 : 0;
    for (const kw of priorityKeywords) {
      if (kw && lower.includes(kw.toLowerCase())) {
        score += 2;
      }
    }
    return { line, index, score };
  });

  const top = scored
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 7)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.line);

  return top;
}

function synthesizeGroundedAnswer(
  question: string,
  sources: RetrievedChunk[],
  queryTerms: string[],
  fallbackNotice?: string
): string {
  if (sources.length === 0) {
    return [
      `질문하신 **"${question}"**과 직접 일치하는 신라대학교 장학공지 청크를 찾지 못했습니다.`,
      "",
      "### 확인해 보실 수 있는 방법",
      "- 더 구체적인 장학금 명칭(예: `국가장학금`, `총동창회`, `국가근로`, `학비감면`, `주거안정`, `지급순서`, `부산지역인재`)으로 다시 질문해 보세요.",
      "- 좌측 사이드바의 **카테고리 필터**가 특정 구분으로 제한되어 있다면 `전체`로 변경해 주세요.",
      "- 신라대학교 학생팀(051-999-5000) 또는 [신라대학교 장학공지 게시판](https://www.silla.ac.kr/ko/index.php?pCode=scnotice)에서 최신 공지를 확인하실 수 있습니다.",
    ].join("\n");
  }

  // Group retrieved chunks by notice docId while preserving rank order
  const grouped: Array<{
    rankNumbers: number[];
    topScore: number;
    meta: RetrievedChunk["chunk"]["metadata"];
    combinedText: string;
  }> = [];

  sources.forEach((src, idx) => {
    const existing = grouped.find(
      (g) => g.meta.docId === src.chunk.metadata.docId
    );
    if (existing) {
      existing.rankNumbers.push(idx + 1);
      existing.combinedText += "\n" + src.chunk.rawContent;
    } else {
      grouped.push({
        rankNumbers: [idx + 1],
        topScore: src.score,
        meta: src.chunk.metadata,
        combinedText: src.chunk.rawContent,
      });
    }
  });

  const primary = grouped[0];
  const primaryLines = extractKeyLines(primary.combinedText, queryTerms);
  const refsLabel = primary.rankNumbers.map((n) => `[근거 ${n}]`).join(", ");

  const sections: string[] = [];

  if (fallbackNotice) {
    sections.push(`> ${fallbackNotice}`);
    sections.push("");
  }

  sections.push(
    `### 핵심 안내 — ${primary.meta.title} ${refsLabel}`
  );
  sections.push(
    `- **구분 / 등록일**: ${primary.meta.category} · ${primary.meta.date} (${primary.meta.writer})`
  );
  sections.push(
    `- **검색 유사도**: ${(primary.topScore * 100).toFixed(1)}%`
  );
  sections.push("");
  sections.push("**검색된 내용 요약:**");
  for (const line of primaryLines) {
    const cleaned = line.replace(/^[-•·]\s*/, "");
    sections.push(`- ${cleaned}`);
  }

  if (primary.meta.attachments.length > 0) {
    sections.push("");
    sections.push(
      `**첨부파일 (${primary.meta.attachments.length}건):** ${primary.meta.attachments
        .map((a) => `\`${a.name}\``)
        .join(", ")}`
    );
  }

  if (grouped.length > 1) {
    sections.push("");
    sections.push("### 함께 참고할 관련 자료");
    for (const item of grouped.slice(1)) {
      const refTag = item.rankNumbers.map((n) => `[근거 ${n}]`).join(", ");
      const snippetLines = extractKeyLines(item.combinedText, queryTerms).slice(
        0,
        2
      );
      sections.push(
        `- **${item.meta.title}** (${item.meta.category} · ${item.meta.date}) ${refTag}`
      );
      if (snippetLines.length > 0) {
        sections.push(`  - ${snippetLines.join(" / ").slice(0, 220)}`);
      }
    }
  }

  sections.push("");
  sections.push(
    `원문은 하단 **2단계 RAG 실행 근거**의 문서 링크에서 확인할 수 있습니다.`
  );

  return sections.join("\n");
}

export async function runRagChat(params: {
  question: string;
  history?: ChatTurn[];
  preset?: LlmPresetId;
  model?: string;
  topK?: number;
  minScore?: number;
  category?: string;
}): Promise<RagChatResponse> {
  const question = params.question.trim().slice(0, 1500);
  const topK =
    typeof params.topK === "number"
      ? Math.min(Math.max(params.topK, 1), 8)
      : undefined;
  const minScore = Math.min(Math.max(params.minScore ?? 0.05, 0), 0.9);
  const category = params.category ?? "전체";
  // Web app always uses local grounded synthesis — never school LLM tokens.
  const requestedPreset: LlmPresetId = "local-rag";
  const usedPreset: LlmPresetId = "local-rag";
  const resolvedModel = "silla-rag-grounded-synthesizer-v1";

  const storeMeta = await getCatalogMetadata();
  const retrieval = await scholarshipRetriever.retrieve(question, {
    ...(topK ? { topK } : {}),
    minScore,
    category,
  });
  const userPromptWithContext = buildAugmentedUserPrompt(
    question,
    retrieval.contextText
  );

  const genStart = performance.now();
  const answer = synthesizeGroundedAnswer(
    question,
    retrieval.results,
    retrieval.queryTerms
  );
  const generationMs = Math.round(performance.now() - genStart);

  return {
    answer,
    sources: retrieval.results,
    followUps: buildFollowUps(question, retrieval.results),
    trace: {
      stage1Stats: {
        documentCount: storeMeta.documentCount,
        chunkCount: storeMeta.chunkCount,
        dimensions: storeMeta.dimensions,
        embeddingModel: storeMeta.embeddingModel,
      },
      stage2Retrieval: {
        query: question,
        queryTerms: retrieval.queryTerms,
        topK: retrieval.settings.topK,
        minScore,
        categoryFilter: category,
        retrievedCount: retrieval.results.length,
        retrievalMs: retrieval.retrievalMs,
      },
      stage2Generation: {
        requestedPreset,
        usedPreset,
        endpointDisplay: LLM_PRESETS[usedPreset].endpointDisplay,
        model: resolvedModel,
        fallbackUsed: false,
        fallbackReason: undefined,
        generationMs,
        promptCharLength: userPromptWithContext.length,
        systemPrompt: RAG_SYSTEM_PROMPT,
        userPromptWithContext,
      },
    },
  };
}
