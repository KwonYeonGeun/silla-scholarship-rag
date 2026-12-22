"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  Binary,
  BookOpen,
  Cpu,
  Database,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  Paperclip,
  Scissors,
  Search,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type {
  DocumentChunk,
  RetrievedChunk,
  VectorStoreMetadata,
} from "@/lib/rag/types";

export interface IndexedDocSummary {
  id: string;
  idx: string;
  title: string;
  category: string;
  writer: string;
  date: string;
  views?: number;
  url: string;
  isPinned: boolean;
  attachmentCount: number;
  attachments: Array<{ name: string; url: string }>;
  charLength: number;
  chunkCount: number;
  excerpt: string;
}

interface PipelineLabProps {
  storeMeta: VectorStoreMetadata | null;
  documents: IndexedDocSummary[];
  onAskQuestion: (question: string) => void;
}

interface SplitPreviewResponse {
  document: {
    id: string;
    title: string;
    category: string;
    date: string;
    writer: string;
    url: string;
    charLength: number;
    pageContent: string;
  };
  config: {
    chunkSize: number;
    chunkOverlap: number;
  };
  chunks: DocumentChunk[];
}

interface RetrievePreviewResponse {
  results: RetrievedChunk[];
  queryTerms: string[];
  retrievalMs: number;
}

export function PipelineLab({
  storeMeta,
  documents,
  onAskQuestion,
}: PipelineLabProps) {
  // Split simulator state
  const longestDoc = [...documents].sort((a, b) => b.charLength - a.charLength)[0];
  const [selectedDocId, setSelectedDocId] = useState<string>("");
  const effectiveDocId = selectedDocId || longestDoc?.id || "";
  const [chunkSize, setChunkSize] = useState<number>(450);
  const [chunkOverlap, setChunkOverlap] = useState<number>(90);
  const [splitPreview, setSplitPreview] = useState<SplitPreviewResponse | null>(
    null
  );
  const [splitLoading, setSplitLoading] = useState(false);

  // Retrieval test state
  const [searchQuery, setSearchQuery] = useState(
    "총동창회 성적장학생 평점 기준과 장학금액"
  );
  const [searchTopK, setSearchTopK] = useState(4);
  const [searchCategory, setSearchCategory] = useState("전체");
  const [retrieveResult, setRetrieveResult] =
    useState<RetrievePreviewResponse | null>(null);
  const [retrieveLoading, setRetrieveLoading] = useState(false);

  // Document filter state
  const [docKeyword, setDocKeyword] = useState("");
  const [docCategory, setDocCategory] = useState("전체");

  const runSplitPreview = useCallback(
    async (docId: string, size: number, overlap: number) => {
      if (!docId) return;
      setSplitLoading(true);
      try {
        const res = await fetch("/api/split-preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            docId,
            chunkSize: size,
            chunkOverlap: overlap,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as SplitPreviewResponse;
          setSplitPreview(data);
        }
      } finally {
        setSplitLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!effectiveDocId) return;
    const timer = setTimeout(() => {
      void runSplitPreview(effectiveDocId, chunkSize, chunkOverlap);
    }, 180);
    return () => clearTimeout(timer);
  }, [effectiveDocId, chunkSize, chunkOverlap, runSplitPreview]);

  const runRetrieveTest = useCallback(
    async (q: string, k: number, cat: string) => {
      const trimmed = q.trim();
      if (!trimmed) return;
      setRetrieveLoading(true);
      try {
        const res = await fetch("/api/retrieve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: trimmed,
            topK: k,
            category: cat,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as RetrievePreviewResponse;
          setRetrieveResult(data);
        }
      } finally {
        setRetrieveLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    let active = true;
    async function loadInitialRetrieve() {
      try {
        const res = await fetch("/api/retrieve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: "총동창회 성적장학생 평점 기준과 장학금액",
            topK: 4,
            category: "전체",
          }),
        });
        if (res.ok && active) {
          const data = (await res.json()) as RetrievePreviewResponse;
          setRetrieveResult(data);
        }
      } catch {
        // Ignore initial preview load error
      }
    }
    void loadInitialRetrieve();
    return () => {
      active = false;
    };
  }, []);

  const filteredDocs = documents.filter((d) => {
    if (docCategory !== "전체" && d.category !== docCategory) return false;
    if (
      docKeyword.trim() &&
      !d.title.toLowerCase().includes(docKeyword.trim().toLowerCase()) &&
      !d.excerpt.toLowerCase().includes(docKeyword.trim().toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const builtAtLabel = storeMeta?.builtAt
    ? new Date(storeMeta.builtAt).toLocaleString("ko-KR", {
        timeZone: "Asia/Seoul",
      })
    : "-";

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-5xl space-y-6 pb-10">
        {/* Header */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Badge className="mb-2 bg-teal-50 text-teal-800 hover:bg-teal-50 border border-teal-200">
              RAG 2단계 학습 과제 실습실
            </Badge>
            <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
              신라대학교 장학공지 RAG 파이프라인 탐색기
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              1단계 Offline Indexing(Load → Split → Embedding → Store)과 2단계
              Online Retrieval &amp; Generation의 각 단계를 직접 실험하고
              확인합니다.
            </p>
          </div>
          <div className="text-xs text-muted-foreground">
            최근 색인(KST):{" "}
            <span className="font-mono font-medium text-foreground">
              {builtAtLabel}
            </span>
          </div>
        </div>

        {/* Summary Metric Cards */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Card className="py-4">
            <CardContent className="px-4">
              <div className="text-xs text-muted-foreground">
                (1) Load 수집 공지
              </div>
              <div className="mt-1 text-2xl font-bold text-foreground">
                {storeMeta?.documentCount ?? 0}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  건
                </span>
              </div>
            </CardContent>
          </Card>

          <Card className="py-4">
            <CardContent className="px-4">
              <div className="text-xs text-muted-foreground">
                (2) Split 생성 청크
              </div>
              <div className="mt-1 text-2xl font-bold text-teal-700">
                {storeMeta?.chunkCount ?? 0}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  개 (평균 {storeMeta?.avgChunkLength ?? 0}자)
                </span>
              </div>
            </CardContent>
          </Card>

          <Card className="py-4">
            <CardContent className="px-4">
              <div className="text-xs text-muted-foreground">
                (3) Embedding 차원
              </div>
              <div className="mt-1 text-2xl font-bold text-foreground">
                {storeMeta?.dimensions ?? 256}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  dim
                </span>
              </div>
            </CardContent>
          </Card>

          <Card className="py-4">
            <CardContent className="px-4">
              <div className="text-xs text-muted-foreground">
                (4) Vector Store 설정
              </div>
              <div className="mt-1 font-mono text-sm font-semibold text-foreground">
                size={storeMeta?.chunkSize ?? 450} / ov=
                {storeMeta?.chunkOverlap ?? 90}
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">
                data/vector-store.json
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Main Lab Tabs */}
        <Tabs defaultValue="architecture" className="w-full">
          <TabsList className="grid h-auto w-full grid-cols-2 gap-1 p-1 sm:grid-cols-4">
            <TabsTrigger value="architecture" className="py-2 text-xs sm:text-sm">
              <Layers className="mr-1.5 size-3.5" />
              2단계 흐름도
            </TabsTrigger>
            <TabsTrigger value="splitter" className="py-2 text-xs sm:text-sm">
              <Scissors className="mr-1.5 size-3.5" />
              Split 시뮬레이터
            </TabsTrigger>
            <TabsTrigger value="retriever" className="py-2 text-xs sm:text-sm">
              <Search className="mr-1.5 size-3.5" />
              Vector DB 검색
            </TabsTrigger>
            <TabsTrigger value="documents" className="py-2 text-xs sm:text-sm">
              <BookOpen className="mr-1.5 size-3.5" />
              수집 공지 ({documents.length})
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: Architecture Diagram */}
          <TabsContent value="architecture" className="mt-4 space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <span className="rounded-md bg-teal-700 px-2 py-0.5 text-xs font-semibold text-white">
                    1단계
                  </span>
                  Indexing (Offline에서 미리 적용)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                  {[
                    {
                      step: "(1) Load",
                      title: "DocumentLoader",
                      icon: FileText,
                      file: "src/lib/rag/loader.ts",
                      desc: "신라대 장학공지 게시판(pCode=scnotice)에서 공지 제목·구분·날짜·본문·첨부파일을 수집합니다.",
                    },
                    {
                      step: "(2) Split",
                      title: "TextSplitter",
                      icon: Scissors,
                      file: "src/lib/rag/splitter.ts",
                      desc: "긴 장학공지를 Prompt 길이가 작은 LLM도 처리할 수 있도록 450자 단위(중첩 90자) 청크로 분할합니다.",
                    },
                    {
                      step: "(3) Embedding",
                      title: "Embedding 모델",
                      icon: Binary,
                      file: "src/lib/rag/embeddings.ts",
                      desc: "한국어 형태소·n-gram + IDF 가중치를 반영한 256차원 정규화 밀집 벡터로 변환합니다.",
                    },
                    {
                      step: "(4) Store",
                      title: "Vector Store",
                      icon: Database,
                      file: "data/vector-store.json",
                      desc: "온라인 실행 시 즉시 코사인 유사도 검색이 가능하도록 벡터와 메타데이터를 영구 저장합니다.",
                    },
                  ].map((item, idx) => (
                    <div
                      key={item.step}
                      className="relative flex flex-col justify-between rounded-xl border border-border bg-muted/25 p-3.5"
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-teal-800">
                            {item.step}
                          </span>
                          <item.icon className="size-4 text-teal-700" />
                        </div>
                        <div className="mt-1 text-sm font-semibold text-foreground">
                          {item.title}
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                          {item.desc}
                        </p>
                      </div>
                      <div className="mt-3 rounded bg-background px-2 py-1 font-mono text-[10px] text-muted-foreground ring-1 ring-border/70">
                        {item.file}
                      </div>
                      {idx < 3 && (
                        <ArrowRight className="hidden size-4 text-muted-foreground/60 md:block md:absolute md:-right-2.5 md:top-1/2 md:-translate-y-1/2 md:z-10 md:bg-background md:rounded-full" />
                      )}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <span className="rounded-md bg-slate-900 px-2 py-0.5 text-xs font-semibold text-white">
                    2단계
                  </span>
                  Retrieval and Generation (Online 실시간 실행)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-xl border border-border bg-muted/25 p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-teal-800">
                        (1) Retrieve — VectorStoreRetriever
                      </span>
                      <Search className="size-4 text-teal-700" />
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                      사용자 질문을 동일한 Embedding 모델로 벡터화한 뒤,
                      Vector Store에 저장된 모든 청크와 코사인 유사도 + 한국어
                      핵심어 가중치를 계산하여 상위 Top-K 청크를 추출합니다.
                    </p>
                    <div className="mt-3 rounded bg-background px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground ring-1 ring-border/70">
                      src/lib/rag/retriever.ts → POST /api/retrieve
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-muted/25 p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-teal-800">
                        (2) Generate — 학교 LLM / 오프라인 폴백
                      </span>
                      <Cpu className="size-4 text-teal-700" />
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                      <code className="rounded bg-muted px-1">
                        Question + Retrieved Data
                      </code>
                      를 조합한 프롬프트를 교내 또는 교외 LLM 서버로 전송해
                      ChatGPT 스타일 응답을 생성합니다. 서버 미응답 시 로컬 RAG
                      근거 합성기가 자동 동작합니다.
                    </p>
                    <div className="mt-3 rounded bg-background px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground ring-1 ring-border/70">
                      src/lib/rag/generator.ts → POST /api/chat
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* TAB 2: Interactive Text Splitter Simulator */}
          <TabsContent value="splitter" className="mt-4 space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  1단계 (2) Text Splitter 실시간 분할 실험
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">
                      테스트할 장학공지 선택
                    </label>
                    <Select
                      value={effectiveDocId}
                      onValueChange={(v) => {
                        if (v) setSelectedDocId(v);
                      }}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="공지를 선택하세요" />
                      </SelectTrigger>
                      <SelectContent>
                        {[...documents]
                          .sort((a, b) => b.charLength - a.charLength)
                          .slice(0, 20)
                          .map((doc) => (
                            <SelectItem key={doc.id} value={doc.id}>
                              [{doc.charLength}자] {doc.title.slice(0, 40)}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">Chunk Size (최대 길이)</span>
                      <span className="font-mono font-semibold text-teal-700">
                        {chunkSize}자
                      </span>
                    </div>
                    <Slider
                      value={[chunkSize]}
                      min={180}
                      max={1000}
                      step={20}
                      onValueChange={(vals) => {
                        const next = Array.isArray(vals) ? vals[0] : vals;
                        setChunkSize(next);
                        if (chunkOverlap > Math.floor(next / 2)) {
                          setChunkOverlap(Math.floor(next / 2));
                        }
                      }}
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">Chunk Overlap (중첩)</span>
                      <span className="font-mono font-semibold text-teal-700">
                        {chunkOverlap}자
                      </span>
                    </div>
                    <Slider
                      value={[chunkOverlap]}
                      min={0}
                      max={Math.min(250, Math.floor(chunkSize / 2))}
                      step={10}
                      onValueChange={(vals) => {
                        const next = Array.isArray(vals) ? vals[0] : vals;
                        setChunkOverlap(next);
                      }}
                    />
                  </div>
                </div>

                {splitLoading && !splitPreview ? (
                  <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    청크 분할 계산 중...
                  </div>
                ) : splitPreview ? (
                  <div className="space-y-3 pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3.5 py-2.5 text-xs">
                      <div>
                        <span className="font-semibold text-foreground">
                          {splitPreview.document.title}
                        </span>{" "}
                        <span className="text-muted-foreground">
                          (원문 {splitPreview.document.charLength}자)
                        </span>
                      </div>
                      <Badge className="bg-teal-700 text-white hover:bg-teal-700">
                        총 {splitPreview.chunks.length}개 청크로 분할됨
                      </Badge>
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {splitPreview.chunks.map((chunk) => (
                        <div
                          key={chunk.id}
                          className="rounded-xl border border-border bg-background p-3.5 text-xs"
                        >
                          <div className="mb-2 flex items-center justify-between">
                            <span className="rounded bg-teal-50 px-2 py-0.5 font-mono font-semibold text-teal-800">
                              Chunk {chunk.metadata.chunkIndex} /{" "}
                              {chunk.metadata.totalChunks}
                            </span>
                            <span className="font-mono text-[11px] text-muted-foreground">
                              {chunk.rawContent.length}자 (pos{" "}
                              {chunk.metadata.charStart}~{chunk.metadata.charEnd}
                              )
                            </span>
                          </div>
                          <p className="whitespace-pre-line leading-relaxed text-foreground/85">
                            {chunk.rawContent}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </TabsContent>

          {/* TAB 3: Live Vector DB Retriever Inspector */}
          <TabsContent value="retriever" className="mt-4 space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  2단계 (1) Vector DB 유사도 검색(Retrieve) 테스트
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runRetrieveTest(searchQuery, searchTopK, searchCategory);
                  }}
                  className="flex flex-col gap-2 sm:flex-row"
                >
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="검색할 질의를 입력하세요 (예: 국가근로 출근부, 학비감면 신청)"
                    className="flex-1"
                  />
                  <Select
                    value={searchCategory}
                    onValueChange={(v) => {
                      if (v) setSearchCategory(v);
                    }}
                  >
                    <SelectTrigger className="w-full sm:w-32">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[
                        "전체",
                        "학교소개",
                        "학사",
                        "장학",
                        "대학생활",
                        "캠퍼스",
                        "국가장학",
                        "교내장학",
                        "외부장학",
                        "기타",
                      ].map(
                        (cat) => (
                          <SelectItem key={cat} value={cat}>
                            {cat}
                          </SelectItem>
                        )
                      )}
                    </SelectContent>
                  </Select>
                  <Select
                    value={String(searchTopK)}
                    onValueChange={(v) => {
                      if (v) setSearchTopK(Number(v));
                    }}
                  >
                    <SelectTrigger className="w-full sm:w-28">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[2, 4, 6, 8].map((k) => (
                        <SelectItem key={k} value={String(k)}>
                          Top-{k}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    type="submit"
                    disabled={retrieveLoading}
                    className="bg-teal-700 text-white hover:bg-teal-800"
                  >
                    {retrieveLoading ? (
                      <Loader2 className="mr-1.5 size-4 animate-spin" />
                    ) : (
                      <Search className="mr-1.5 size-4" />
                    )}
                    검색
                  </Button>
                </form>

                {retrieveResult && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>추출된 질의 토큰:</span>
                        {retrieveResult.queryTerms.map((t) => (
                          <span
                            key={t}
                            className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                      <span className="font-mono">
                        검색 소요: {retrieveResult.retrievalMs}ms
                      </span>
                    </div>

                    {retrieveResult.results.length === 0 ? (
                      <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                        조건에 일치하는 청크가 없습니다.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {retrieveResult.results.map((item, idx) => (
                          <div
                            key={item.id}
                            className="rounded-xl border border-border bg-background p-4 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded bg-teal-700 px-2 py-0.5 font-semibold text-white">
                                  Rank #{idx + 1}
                                </span>
                                <Badge variant="outline">
                                  {item.chunk.metadata.category}
                                </Badge>
                                <span className="font-semibold text-foreground">
                                  {item.chunk.metadata.title}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 font-mono text-[11px]">
                                <span className="font-semibold text-teal-700">
                                  총점 {(item.score * 100).toFixed(1)}%
                                </span>
                                <span className="text-muted-foreground">
                                  (Cosine {(item.vectorScore * 100).toFixed(1)}%
                                  / Lexical{" "}
                                  {(item.lexicalScore * 100).toFixed(1)}%)
                                </span>
                              </div>
                            </div>

                            <p className="mt-2 whitespace-pre-line leading-relaxed text-foreground/85">
                              {item.chunk.rawContent}
                            </p>

                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-2.5 py-1.5 font-mono text-[10px] text-muted-foreground">
                              <span>
                                256-dim 벡터 미리보기: [
                                {item.embeddingPreview
                                  .slice(0, 6)
                                  .map((v) => v.toFixed(3))
                                  .join(", ")}
                                , ...]
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  onAskQuestion(
                                    `${item.chunk.metadata.title} 공지의 주요 신청 자격과 일정, 제출 방법을 알려줘`
                                  )
                                }
                                className="inline-flex items-center gap-1 font-sans font-medium text-teal-700 hover:underline"
                              >
                                <Sparkles className="size-3" />이 공지로 채팅 질문하기
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* TAB 4: Indexed Documents Explorer */}
          <TabsContent value="documents" className="mt-4 space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <CardTitle className="text-base">
                    최근 수집 자료 ({filteredDocs.length}건, 채팅은 색인 전체를 검색)
                  </CardTitle>
                  <div className="flex gap-2">
                    <Input
                      value={docKeyword}
                      onChange={(e) => setDocKeyword(e.target.value)}
                      placeholder="공지 제목/내용 필터..."
                      className="h-8 w-48 text-xs"
                    />
                    <Select
                      value={docCategory}
                      onValueChange={(v) => {
                        if (v) setDocCategory(v);
                      }}
                    >
                      <SelectTrigger className="h-8 w-28 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[
                        "전체",
                        "학교소개",
                        "학사",
                        "장학",
                        "대학생활",
                        "캠퍼스",
                        "국가장학",
                        "교내장학",
                        "외부장학",
                        "기타",
                      ].map(
                          (cat) => (
                            <SelectItem key={cat} value={cat}>
                              {cat}
                            </SelectItem>
                          )
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {filteredDocs.map((doc) => (
                  <div
                    key={doc.id}
                    className="rounded-xl border border-border/80 bg-background p-3.5 transition-colors hover:border-teal-300/80"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {doc.isPinned && (
                          <Badge className="h-5 bg-slate-900 text-[10px] text-white hover:bg-slate-900">
                            공지
                          </Badge>
                        )}
                        <Badge variant="outline" className="h-5 text-[10px]">
                          {doc.category}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {doc.date} · {doc.writer}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono">
                          {doc.charLength}자 · {doc.chunkCount}청크
                        </span>
                        {doc.attachmentCount > 0 && (
                          <span className="inline-flex items-center gap-0.5">
                            <Paperclip className="size-3" />
                            {doc.attachmentCount}
                          </span>
                        )}
                        <a
                          href={doc.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline"
                        >
                          원문
                          <ExternalLink className="size-3" />
                        </a>
                      </div>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-foreground">
                        {doc.title}
                      </h3>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs text-teal-700 hover:bg-teal-50 hover:text-teal-900"
                        onClick={() =>
                          onAskQuestion(
                            `"${doc.title}" 장학공지의 핵심 내용을 요약해줘`
                          )
                        }
                      >
                        <Sparkles className="mr-1 size-3" />
                        질문하기
                      </Button>
                    </div>

                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                      {doc.excerpt}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
