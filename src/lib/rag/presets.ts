export const DOCUMENT_CATEGORIES = [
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
] as const;

export type TopKPresetId = "langchain" | "recommended";
export type ChunkPresetId = "langchain" | "recommended";
export type OrderPresetId = "score-desc" | "lost-in-middle";

export interface TopKPreset {
  id: TopKPresetId;
  kind: "company" | "recommended";
  name: string;
  company: string;
  topK: number;
  summary: string;
}

export interface ChunkPreset {
  id: ChunkPresetId;
  kind: "company" | "recommended";
  name: string;
  company: string;
  chunkSize: number;
  chunkOverlap: number;
  summary: string;
}

export interface OrderPreset {
  id: OrderPresetId;
  kind: "company" | "recommended";
  name: string;
  company: string;
  summary: string;
}

export const TOP_K_PRESETS: TopKPreset[] = [
  {
    id: "langchain",
    kind: "company",
    name: "GPT 예제/관례 Top-K 4",
    company: "OpenAI GPT",
    topK: 4,
    summary:
      "OpenAI GPT RAG 예제/관례에서 자주 쓰는 검색 개수 4입니다. 프롬프트를 짧게 유지합니다.",
  },
  {
    id: "recommended",
    kind: "recommended",
    name: "신라대 맞춤 Top-K 6",
    company: "신라대 맞춤",
    topK: 6,
    summary:
      "신라대 질문은 자격, 일정, 오시는 길이 서로 다른 문서에 나뉩니다. 4개보다 조금 넓은 6개가 근거를 놓치지 않으면서 학교 LLM 프롬프트 길이도 넘지 않습니다.",
  },
];

export const CHUNK_PRESETS: ChunkPreset[] = [
  {
    id: "langchain",
    kind: "company",
    name: "GPT 예제/관례 1000자 / 겹침 200자",
    company: "OpenAI GPT",
    chunkSize: 1000,
    chunkOverlap: 200,
    summary:
      "OpenAI GPT RAG 예제/관례에서 자주 쓰는 chunk_size=1000, chunk_overlap=200입니다.",
  },
  {
    id: "recommended",
    kind: "recommended",
    name: "신라대 맞춤 450자 / 겹침 90자",
    company: "신라대 맞춤",
    chunkSize: 450,
    chunkOverlap: 90,
    summary:
      "한국어 학사·장학 안내는 짧은 항목이 많습니다. 450자 청크는 한 항목이 한 청크에 모여 검색이 정확하고, 작은 LLM의 프롬프트에도 맞습니다.",
  },
];

export const ORDER_PRESETS: OrderPreset[] = [
  {
    id: "score-desc",
    kind: "company",
    name: "GPT 예제/관례 · 유사도 높은 순",
    company: "OpenAI GPT",
    summary:
      "OpenAI GPT RAG 예제/관례처럼 유사도가 높은 청크를 프롬프트 앞에 차례로 배치합니다.",
  },
  {
    id: "lost-in-middle",
    kind: "recommended",
    name: "신라대 맞춤 · 앞·뒤 우선",
    company: "신라대 맞춤",
    summary:
      "Lost in the Middle을 반영해 가장 관련 높은 청크를 맨 앞과 맨 뒤에 둡니다. 학교 LLM이 중간 근거를 놓치는 일을 줄입니다.",
  },
];

export function topKPreset(id: string): TopKPreset {
  return TOP_K_PRESETS.find((item) => item.id === id) ?? TOP_K_PRESETS[1];
}

export function chunkPreset(id: string): ChunkPreset {
  return CHUNK_PRESETS.find((item) => item.id === id) ?? CHUNK_PRESETS[1];
}

export function orderPreset(id: string): OrderPreset {
  return ORDER_PRESETS.find((item) => item.id === id) ?? ORDER_PRESETS[1];
}

export function arrangeChunks<T>(items: T[], presetId: string): T[] {
  if (orderPreset(presetId).id !== "lost-in-middle") return items;
  const documents = [...items].reverse();
  const reordered: T[] = [];
  documents.forEach((doc, index) => {
    if (index % 2 === 0) reordered.push(doc);
    else reordered.unshift(doc);
  });
  return reordered;
}
