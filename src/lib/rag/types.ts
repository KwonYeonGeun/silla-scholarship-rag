export type NoticeCategory =
  | "국가장학"
  | "교내장학"
  | "외부장학"
  | "기타"
  | "학교소개"
  | "학사"
  | "입학"
  | "장학"
  | "대학생활"
  | "캠퍼스";

export interface NoticeAttachment {
  name: string;
  url: string;
}

export interface DocumentMetadata {
  idx: string;
  title: string;
  category: NoticeCategory;
  writer: string;
  date: string;
  views?: number;
  url: string;
  attachments: NoticeAttachment[];
  isPinned?: boolean;
}

export interface Document {
  id: string;
  pageContent: string;
  metadata: DocumentMetadata;
}

export interface ChunkMetadata extends DocumentMetadata {
  docId: string;
  chunkIndex: number;
  totalChunks: number;
  charStart: number;
  charEnd: number;
  charLength: number;
}

export interface DocumentChunk {
  id: string;
  pageContent: string;
  rawContent: string;
  metadata: ChunkMetadata;
}

export interface VectorRecord {
  id: string;
  chunk: DocumentChunk;
  embedding: number[];
  tokens: string[];
}

export interface VectorStoreMetadata {
  builtAt: string;
  sourceUrl: string;
  embeddingModel: string;
  dimensions: number;
  chunkSize: number;
  chunkOverlap: number;
  documentCount: number;
  chunkCount: number;
  avgChunkLength: number;
  categories: Record<string, number>;
}

export interface VectorStoreData {
  version: number;
  metadata: VectorStoreMetadata;
  idf: Record<string, number>;
  documents: Document[];
  records: VectorRecord[];
}

export interface RetrievedChunk {
  id: string;
  chunk: DocumentChunk;
  score: number;
  vectorScore: number;
  lexicalScore: number;
  matchedTerms: string[];
  embeddingPreview: number[];
}

export type LlmPresetId = "campus" | "external" | "local-rag";

export interface LlmPresetInfo {
  id: LlmPresetId;
  label: string;
  shortLabel: string;
  endpointDisplay: string;
  description: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface RagTrace {
  stage1Stats: {
    documentCount: number;
    chunkCount: number;
    dimensions: number;
    embeddingModel: string;
  };
  stage2Retrieval: {
    query: string;
    queryTerms: string[];
    topK: number;
    minScore: number;
    categoryFilter: string;
    retrievedCount: number;
    retrievalMs: number;
  };
  stage2Generation: {
    requestedPreset: LlmPresetId;
    usedPreset: LlmPresetId;
    endpointDisplay: string;
    model: string;
    fallbackUsed: boolean;
    fallbackReason?: string;
    generationMs: number;
    promptCharLength: number;
    systemPrompt: string;
    userPromptWithContext: string;
  };
}

export interface SuggestedAction {
  kind: "question" | "action";
  label: string;
  prompt?: string;
  href?: string;
}

export interface RagChatResponse {
  answer: string;
  sources: RetrievedChunk[];
  followUps: SuggestedAction[];
  trace: RagTrace;
}
