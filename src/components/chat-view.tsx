"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Database,
  ExternalLink,
  FileSearch,
  GraduationCap,
  Layers,
  Loader2,
  Sparkles,
  Terminal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type {
  LlmPresetId,
  RagTrace,
  RetrievedChunk,
  SuggestedAction,
  VectorStoreMetadata,
} from "@/lib/rag/types";
import { MarkdownContent } from "./markdown-content";

export interface UiChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  sources?: RetrievedChunk[];
  followUps?: SuggestedAction[];
  trace?: RagTrace;
  isError?: boolean;
}

interface ChatViewProps {
  messages: UiChatMessage[];
  isLoading: boolean;
  onSend: (question: string) => Promise<void>;
  preset: LlmPresetId;
  topK: number;
  category: string;
  storeMeta: VectorStoreMetadata | null;
  onOpenLab: () => void;
}

const SAMPLE_PROMPTS = [
  {
    tag: "학교소개 · 위치",
    title: "주소, 전화번호, 오시는 길",
    prompt:
      "신라대학교 주소와 대표 전화번호, 부산역이나 김해공항에서 오는 방법을 알려줘",
  },
  {
    tag: "학사 · 학과",
    title: "단과대학과 건학이념",
    prompt: "신라대학교 단과대학 구성과 건학이념, 교훈을 알려줘",
  },
  {
    tag: "장학 · 국가장학",
    title: "국가장학금 신청 안내",
    prompt: "최근 국가장학금 신청 기간과 유의사항을 알려줘",
  },
  {
    tag: "대학생활 · 생활관",
    title: "생활관(기숙사) 안내",
    prompt: "신라대학교 생활관 종류와 신청 방법을 알려줘",
  },
];

const PRESET_SHORT_LABELS: Record<LlmPresetId, string> = {
  campus: "교내 LLM",
  external: "교외 LLM",
  "local-rag": "로컬 RAG 근거 합성",
};

function categoryBadgeClass(category: string): string {
  switch (category) {
    case "국가장학":
      return "bg-blue-50 text-blue-700 border-blue-200";
    case "교내장학":
      return "bg-teal-50 text-teal-700 border-teal-200";
    case "외부장학":
      return "bg-amber-50 text-amber-800 border-amber-200";
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

function RagEvidenceDrawer({
  sources,
  trace,
}: {
  sources: RetrievedChunk[];
  trace?: RagTrace;
}) {
  const [open, setOpen] = useState(true);

  return (
    <div className="mt-3 rounded-xl border border-border/80 bg-muted/30">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-teal-800">
            <FileSearch className="size-3.5" />
            2단계 RAG 실행 근거
          </span>
          <span className="rounded-md bg-background px-1.5 py-0.5 text-[11px] ring-1 ring-border">
            Retrieve {sources.length}청크
            {trace ? ` · ${trace.stage2Retrieval.retrievalMs}ms` : ""}
          </span>
          {trace && (
            <span className="rounded-md bg-background px-1.5 py-0.5 text-[11px] ring-1 ring-border">
              Generate {trace.stage2Generation.generationMs}ms ·{" "}
              {trace.stage2Generation.fallbackUsed
                ? "로컬 폴백"
                : PRESET_SHORT_LABELS[trace.stage2Generation.usedPreset]}
            </span>
          )}
        </div>
        {open ? (
          <ChevronUp className="size-4 shrink-0" />
        ) : (
          <ChevronDown className="size-4 shrink-0" />
        )}
      </button>

      {open && (
        <div className="border-t border-border/70 px-3.5 py-3">
          <Tabs defaultValue="chunks">
            <TabsList className="mb-3 h-8">
              <TabsTrigger value="chunks" className="text-xs">
                <Database className="mr-1 size-3" />
                (1) Retrieve — 검색된 청크 ({sources.length})
              </TabsTrigger>
              {trace && (
                <TabsTrigger value="prompt" className="text-xs">
                  <Terminal className="mr-1 size-3" />
                  (2) Generate — LLM 프롬프트
                </TabsTrigger>
              )}
            </TabsList>

            <TabsContent value="chunks" className="space-y-2.5">
              {sources.length === 0 ? (
                <p className="rounded-lg bg-background p-3 text-xs text-muted-foreground">
                  유사도 임계값 이상으로 검색된 청크가 없습니다.
                </p>
              ) : (
                sources.map((src, idx) => {
                  const pct = Math.min(100, Math.round(src.score * 100));
                  return (
                    <div
                      key={src.id}
                      className="rounded-lg border border-border/80 bg-background p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-teal-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            근거 {idx + 1}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${categoryBadgeClass(
                              src.chunk.metadata.category
                            )}`}
                          >
                            {src.chunk.metadata.category}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            {src.chunk.metadata.date} · 청크{" "}
                            {src.chunk.metadata.chunkIndex}/
                            {src.chunk.metadata.totalChunks}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-semibold text-teal-700">
                            유사도 {pct}%
                          </span>
                          <a
                            href={src.chunk.metadata.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-teal-700"
                          >
                            원문
                            <ExternalLink className="size-3" />
                          </a>
                        </div>
                      </div>

                      <p className="mt-1.5 font-medium text-foreground">
                        {src.chunk.metadata.title}
                      </p>

                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-teal-600 transition-all"
                          style={{ width: `${Math.max(pct, 6)}%` }}
                        />
                      </div>

                      <p className="mt-2 line-clamp-4 whitespace-pre-line leading-relaxed text-muted-foreground">
                        {src.chunk.rawContent}
                      </p>

                      {src.matchedTerms.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1">
                          <span className="text-[10px] text-muted-foreground">
                            일치 키워드:
                          </span>
                          {src.matchedTerms.slice(0, 6).map((term) => (
                            <span
                              key={term}
                              className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground/80"
                            >
                              {term}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </TabsContent>

            {trace && (
              <TabsContent value="prompt" className="space-y-2.5 text-xs">
                <div className="grid grid-cols-1 gap-2 rounded-lg border border-border/80 bg-background p-3 sm:grid-cols-3">
                  <div>
                    <div className="text-[11px] text-muted-foreground">
                      요청 엔드포인트
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] font-medium">
                      {trace.stage2Generation.endpointDisplay}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted-foreground">
                      사용 모델
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] font-medium">
                      {trace.stage2Generation.model}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted-foreground">
                      총 프롬프트 길이
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] font-medium">
                      {trace.stage2Generation.promptCharLength.toLocaleString()}자
                    </div>
                  </div>
                </div>

                {trace.stage2Generation.fallbackUsed &&
                  trace.stage2Generation.fallbackReason && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                      {trace.stage2Generation.fallbackReason}
                    </div>
                  )}

                <div className="rounded-lg border border-border/80 bg-background p-3">
                  <div className="mb-1.5 text-[11px] font-semibold text-foreground">
                    Augmented Prompt (Question + Retrieved Data)
                  </div>
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-muted/60 p-2.5 font-mono text-[11px] leading-relaxed text-foreground/85">
                    {trace.stage2Generation.userPromptWithContext}
                  </pre>
                </div>
              </TabsContent>
            )}
          </Tabs>
        </div>
      )}
    </div>
  );
}

export function ChatView({
  messages,
  isLoading,
  onSend,
  preset,
  topK,
  category,
  storeMeta,
  onOpenLab,
}: ChatViewProps) {
  const [input, setInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, isLoading]);

  async function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isLoading) return;
    setInput("");
    await onSend(trimmed);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSubmit();
    }
  }

  async function handleCopy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  const isEmpty = messages.length === 0;

  return (
    <div className="flex h-full flex-col">
      {/* Scrollable Message Area */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-3xl">
          {isEmpty ? (
            <div className="flex flex-col items-center py-6 text-center sm:py-10">
              <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-sm">
                <GraduationCap className="size-7" />
              </div>

              <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                신라대학교 RAG 어시스턴트
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
                신라대학교 공식 안내와 장학공지{" "}
                <strong className="font-semibold text-foreground">
                  {storeMeta?.documentCount ?? 0}건 (
                  {storeMeta?.chunkCount ?? 0}개 청크)
                </strong>
                을 검색해 답합니다. 학교 소개, 학과, 오시는 길, 장학금 조건을
                질문해 보세요.
              </p>

              {/* Compact 2-stage RAG Flow Banner */}
              <div className="mt-6 grid w-full grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
                <button
                  type="button"
                  onClick={onOpenLab}
                  className="group rounded-xl border border-border bg-muted/35 p-3.5 transition-colors hover:border-teal-300 hover:bg-teal-50/40"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-800">
                      <Layers className="size-3.5" />
                      1단계 · Indexing (Offline 완료)
                    </span>
                    <span className="text-[11px] text-teal-700 opacity-80 group-hover:underline">
                      학습실 열기 →
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-[11px] text-muted-foreground">
                    (1) Load → (2) Split → (3) Embedding → (4) Store
                  </p>
                </button>

                <div className="rounded-xl border border-border bg-muted/35 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <Cpu className="size-3.5 text-teal-700" />
                      2단계 · Retrieval &amp; Generation (Online)
                    </span>
                    <Badge
                      variant="secondary"
                      className="h-5 text-[10px] font-normal"
                    >
                      Top-{topK}
                    </Badge>
                  </div>
                  <p className="mt-1.5 font-mono text-[11px] text-muted-foreground">
                    (1) Retrieve (Vector DB) → (2) Generate (LLM)
                  </p>
                </div>
              </div>

              {/* 4 Suggested Questions grounded in actual indexed notices */}
              <div className="mt-6 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
                {SAMPLE_PROMPTS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    disabled={isLoading}
                    onClick={() => void onSend(item.prompt)}
                    className="flex flex-col items-start rounded-xl border border-border bg-background p-3.5 text-left transition-all hover:border-teal-300 hover:bg-muted/30 hover:shadow-xs disabled:opacity-50"
                  >
                    <span className="rounded-md bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800">
                      {item.tag}
                    </span>
                    <span className="mt-2 text-sm font-semibold text-foreground">
                      {item.title}
                    </span>
                    <span className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                      {item.prompt}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-6 pb-4">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={
                    msg.role === "user"
                      ? "flex justify-end"
                      : "flex items-start gap-3"
                  }
                >
                  {msg.role === "assistant" && (
                    <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-teal-700 text-white shadow-xs">
                      <Sparkles className="size-4" />
                    </div>
                  )}

                  {msg.role === "user" ? (
                    <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-muted px-4 py-2.5 text-[14.5px] leading-relaxed text-foreground sm:max-w-[75%]">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          신라대 장학 RAG
                        </span>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="h-6 w-6 text-muted-foreground hover:text-foreground"
                            onClick={() => void handleCopy(msg.id, msg.content)}
                            title="답변 복사"
                          >
                            {copiedId === msg.id ? (
                              <Check className="size-3.5 text-teal-600" />
                            ) : (
                              <Copy className="size-3.5" />
                            )}
                          </Button>
                        </div>
                      </div>

                      <div
                        className={
                          msg.isError
                            ? "rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
                            : "text-foreground"
                        }
                      >
                        <MarkdownContent content={msg.content} />
                      </div>

                      {msg.followUps && msg.followUps.length > 0 && !msg.isError && (
                        <div className="mt-3 space-y-2">
                          <div className="text-[11px] font-medium text-muted-foreground">
                            다음에 물어볼 질문 · 할 수 있는 행동
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {msg.followUps.map((item) =>
                              item.kind === "action" && item.href ? (
                                <a
                                  key={`${msg.id}-${item.label}`}
                                  href={item.href}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-medium text-teal-900 transition-colors hover:bg-teal-100"
                                >
                                  {item.label}
                                  <ExternalLink className="size-3" />
                                </a>
                              ) : (
                                <button
                                  key={`${msg.id}-${item.label}`}
                                  type="button"
                                  disabled={isLoading}
                                  onClick={() => {
                                    if (item.prompt) void onSend(item.prompt);
                                  }}
                                  className="rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-teal-300 hover:bg-teal-50/50 disabled:opacity-50"
                                >
                                  {item.label}
                                </button>
                              ),
                            )}
                          </div>
                        </div>
                      )}

                      {msg.sources && (
                        <RagEvidenceDrawer
                          sources={msg.sources}
                          trace={msg.trace}
                        />
                      )}
                    </div>
                  )}
                </div>
              ))}

              {isLoading && (
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-teal-700 text-white">
                    <Loader2 className="size-4 animate-spin" />
                  </div>
                  <div className="flex-1 space-y-2 pt-1">
                    <div className="flex items-center gap-2 text-xs font-medium text-teal-800">
                      <span>2단계 RAG 실행 중:</span>
                      <span className="rounded bg-teal-50 px-1.5 py-0.5">
                        (1) Vector DB 검색
                      </span>
                      <span>→</span>
                      <span className="rounded bg-teal-50 px-1.5 py-0.5">
                        (2) {PRESET_SHORT_LABELS[preset]} 생성
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      <div className="h-3 w-3/4 animate-pulse rounded bg-muted" />
                      <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
                    </div>
                  </div>
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </div>

      {/* ChatGPT-style Sticky Bottom Composer */}
      <div className="border-t border-border/70 bg-background/95 px-4 pt-3 pb-4 backdrop-blur sm:px-6">
        <form onSubmit={handleSubmit} className="mx-auto max-w-3xl">
          <div className="rounded-2xl border border-border bg-background shadow-sm transition-shadow focus-within:border-teal-500/60 focus-within:ring-2 focus-within:ring-teal-500/15">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="신라대학교에 대해 질문하세요... (예: 건학이념이 뭐야? 총동창회 성적장학생 평점은?)"
              rows={2}
              className="min-h-[56px] max-h-40 resize-none border-0 bg-transparent px-4 pt-3 pb-1 text-sm shadow-none focus-visible:ring-0"
            />
            <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 font-medium text-foreground/80">
                  <Cpu className="size-3 text-teal-700" />
                  {PRESET_SHORT_LABELS[preset]}
                </span>
                <span className="rounded-md bg-muted px-2 py-0.5">
                  Top-{topK}
                </span>
                {category !== "전체" && (
                  <span className="rounded-md bg-teal-50 px-2 py-0.5 font-medium text-teal-800">
                    필터: {category}
                  </span>
                )}
              </div>

              <Button
                type="submit"
                size="icon-sm"
                disabled={!input.trim() || isLoading}
                className="size-8 rounded-full bg-teal-700 text-white hover:bg-teal-800 disabled:bg-muted disabled:text-muted-foreground"
                title="전송 (Enter)"
              >
                {isLoading ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <ArrowUp className="size-4" />
                )}
              </Button>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
            <span>
              Enter로 전송 · Shift+Enter로 줄바꿈 · 실제 신라대 장학공지 색인 데이터 기반
            </span>
            <a
              href="https://www.silla.ac.kr/ko/index.php?pCode=scnotice"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-teal-700"
            >
              <BookOpen className="size-3" />
              신라대 장학공지 원문 게시판
            </a>
          </div>
        </form>
      </div>
    </div>
  );
}
