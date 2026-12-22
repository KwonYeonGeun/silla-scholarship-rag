"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Database,
  FlaskConical,
  GraduationCap,
  Menu,
  MessageSquare,
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Server,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import type {
  LlmPresetId,
  RagChatResponse,
  VectorStoreMetadata,
} from "@/lib/rag/types";
import { ChatView, type UiChatMessage } from "./chat-view";
import { PipelineLab, type IndexedDocSummary } from "./pipeline-lab";

interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
  messages: UiChatMessage[];
}

const STORAGE_KEY = "silla-scholarship-rag-sessions-v1";

function createNewSession(): ChatSession {
  return {
    id: `session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: "새 장학 상담",
    createdAt: new Date().toISOString(),
    messages: [],
  };
}

export function RagWorkspace() {
  const [activeTab, setActiveTab] = useState<"chat" | "lab">("chat");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Chat sessions
  const [sessions, setSessions] = useState<ChatSession[]>(() => [
    {
      id: "session-default",
      title: "새 장학 상담",
      createdAt: "2026-01-01T00:00:00.000Z",
      messages: [],
    },
  ]);
  const [activeSessionId, setActiveSessionId] = useState<string>("session-default");
  const [hydrated, setHydrated] = useState(false);
  const [isSending, setIsSending] = useState(false);

  // RAG settings
  const preset: LlmPresetId = "local-rag";
  const [activeTopK, setActiveTopK] = useState<number>(6);
  const [activeTopKName, setActiveTopKName] = useState("신라대 맞춤 Top-K 6");
  const [category, setCategory] = useState<string>("전체");

  // Indexed Vector Store info
  const [storeMeta, setStoreMeta] = useState<VectorStoreMetadata | null>(null);
  const [documents, setDocuments] = useState<IndexedDocSummary[]>([]);
  const [corpusNote, setCorpusNote] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as ChatSession[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            setSessions(parsed);
            setActiveSessionId(parsed[0].id);
          }
        }
      } catch {
        // Ignore corrupted storage
      }
      setHydrated(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!hydrated || sessions.length === 0) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions.slice(0, 20)));
    } catch {
      // Ignore storage quota errors
    }
  }, [sessions, hydrated]);

  useEffect(() => {
    async function loadIndexInfo() {
      try {
        const res = await fetch("/api/index-info");
        if (res.ok) {
          const data = (await res.json()) as {
            metadata: VectorStoreMetadata;
            documents: IndexedDocSummary[];
            rag?: {
              settings: { topK: number; topKPreset: string };
              topKChoices: Array<{ id: string; name: string }>;
            };
            corpus?: { note: string } | null;
          };
          setStoreMeta(data.metadata);
          setDocuments(data.documents);
          setCorpusNote(data.corpus?.note ?? "");
          if (data.rag?.settings) {
            setActiveTopK(data.rag.settings.topK);
            const choice = data.rag.topKChoices.find(
              (item) => item.id === data.rag?.settings.topKPreset,
            );
            if (choice) setActiveTopKName(choice.name);
          }
        }
      } catch {
        // Keep null state
      }
    }
    void loadIndexInfo();
  }, []);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? sessions[0] ?? null;

  const handleNewChat = useCallback(() => {
    const next = createNewSession();
    setSessions((prev) => [next, ...prev]);
    setActiveSessionId(next.id);
    setActiveTab("chat");
    setMobileMenuOpen(false);
  }, []);

  const handleDeleteSession = useCallback(
    (id: string) => {
      setSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== id);
        if (remaining.length === 0) {
          const fresh = createNewSession();
          setActiveSessionId(fresh.id);
          return [fresh];
        }
        if (id === activeSessionId) {
          setActiveSessionId(remaining[0].id);
        }
        return remaining;
      });
    },
    [activeSessionId]
  );

  const handleSend = useCallback(
    async (question: string) => {
      if (!activeSession || isSending) return;
      const targetSessionId = activeSession.id;

      const userMsg: UiChatMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        content: question,
        createdAt: new Date().toISOString(),
      };

      const historyPayload = activeSession.messages.slice(-6).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId
            ? {
                ...s,
                title:
                  s.messages.length === 0
                    ? question.slice(0, 28) + (question.length > 28 ? "…" : "")
                    : s.title,
                messages: [...s.messages, userMsg],
              }
            : s
        )
      );

      setIsSending(true);
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question,
            history: historyPayload,
            preset: "local-rag",
            category,
          }),
        });

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(errData.error ?? `HTTP ${res.status}`);
        }

        const data = (await res.json()) as RagChatResponse;
        const assistantMsg: UiChatMessage = {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: data.answer,
          createdAt: new Date().toISOString(),
          sources: data.sources,
          followUps: data.followUps,
          trace: data.trace,
        };

        setSessions((prev) =>
          prev.map((s) =>
            s.id === targetSessionId
              ? { ...s, messages: [...s.messages, assistantMsg] }
              : s
          )
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "답변을 생성하는 중 오류가 발생했습니다.";
        const errorMsg: UiChatMessage = {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: `오류가 발생했습니다: ${msg}`,
          createdAt: new Date().toISOString(),
          isError: true,
        };
        setSessions((prev) =>
          prev.map((s) =>
            s.id === targetSessionId
              ? { ...s, messages: [...s.messages, errorMsg] }
              : s
          )
        );
      } finally {
        setIsSending(false);
      }
    },
    [activeSession, isSending, category]
  );

  const handleAskFromLab = useCallback(
    (question: string) => {
      setActiveTab("chat");
      setMobileMenuOpen(false);
      void handleSend(question);
    },
    [handleSend]
  );

  const sidebarContent = (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      {/* Brand + New Chat */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-3">
        <div className="flex items-center gap-2">
          <div className="flex size-8 items-center justify-center rounded-lg bg-teal-700 text-white">
            <GraduationCap className="size-4.5" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-bold tracking-tight">
              신라대 장학 RAG
            </div>
            <div className="text-[10px] text-muted-foreground">
              Silla Scholarship AI
            </div>
          </div>
        </div>
        <Button
          variant="outline"
          size="icon-sm"
          onClick={handleNewChat}
          title="새 대화 시작"
        >
          <MessageSquarePlus className="size-4" />
        </Button>
      </div>

      {/* Mode Navigation */}
      <div className="px-3 pb-2">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          <button
            type="button"
            onClick={() => {
              setActiveTab("chat");
              setMobileMenuOpen(false);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-all ${
              activeTab === "chat"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <MessageSquare className="size-3.5" />
            장학 채팅
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("lab");
              setMobileMenuOpen(false);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-all ${
              activeTab === "lab"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <FlaskConical className="size-3.5" />
            RAG 학습실
          </button>
        </div>
      </div>

      <Separator />

      {/* Chat Sessions List */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2.5">
        <div className="mb-1.5 px-1.5 text-[11px] font-semibold text-muted-foreground">
          대화 기록
        </div>
        <div className="space-y-1">
          {sessions.map((s) => {
            const isActive = s.id === activeSession?.id && activeTab === "chat";
            return (
              <div
                key={s.id}
                className={`group flex items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors ${
                  isActive
                    ? "bg-teal-50 font-medium text-teal-950"
                    : "text-foreground/80 hover:bg-muted"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveSessionId(s.id);
                    setActiveTab("chat");
                    setMobileMenuOpen(false);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <MessageSquare className="size-3.5 shrink-0 opacity-65" />
                  <span className="truncate">{s.title}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteSession(s.id)}
                  title="대화 삭제"
                  className="ml-1 rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-background hover:text-destructive group-hover:opacity-100"
                >
                  <Trash2 className="size-3" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <Separator />

      {/* LLM & RAG Controls */}
      <div className="space-y-3 p-3 text-xs">
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1 font-semibold text-foreground">
            <Server className="size-3.5 text-teal-700" />
            답변 엔진
          </span>
          <p className="rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1.5 text-[11px] leading-snug text-teal-900">
            웹 데모는 <strong>로컬 RAG 근거 합성</strong>만 사용합니다. 학교
            LLM 호출은 포함하지 않습니다.
          </p>
        </div>

        <div className="space-y-2 rounded-lg border border-border/80 bg-background p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">검색 설정</span>
            <Link href="/admin" className="font-medium text-teal-700 hover:underline">
              관리자
            </Link>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {activeTopKName}. Top-K, 청크 크기, 청크 순서는 관리자 페이지에서 바꿉니다.
          </p>

          <div className="flex items-center justify-between pt-1">
            <span className="font-medium text-foreground">카테고리 필터</span>
            <Select
              value={category}
              onValueChange={(v) => {
                if (v) setCategory(v);
              }}
            >
              <SelectTrigger className="h-7 w-28 text-[11px]">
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
                  (c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  )
                )}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Offline Vector Store Status Footer */}
        <div className="flex items-center justify-between rounded-lg bg-muted/60 px-2.5 py-2 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Database className="size-3.5 text-teal-700" />
            Vector DB 색인됨
          </span>
          <span className="font-mono font-medium text-foreground">
            {storeMeta?.documentCount ?? 45}건 / {storeMeta?.chunkCount ?? 76}청크
          </span>
        </div>
        {corpusNote && (
          <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">{corpusNote}</p>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background">
      {/* Desktop Sidebar */}
      {sidebarOpen && (
        <aside className="hidden w-72 shrink-0 border-r border-border md:block">
          {sidebarContent}
        </aside>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="flex h-13 shrink-0 items-center justify-between border-b border-border/80 bg-background/95 px-3 sm:px-4">
          <div className="flex items-center gap-2">
            {/* Mobile Drawer Trigger */}
            <div className="md:hidden">
              <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
                <SheetTrigger
                  render={
                    <Button variant="ghost" size="icon-sm" aria-label="메뉴 열기" />
                  }
                >
                  <Menu className="size-4.5" />
                </SheetTrigger>
                <SheetContent side="left" className="w-72 p-0" showCloseButton={false}>
                  <SheetHeader className="sr-only">
                    <SheetTitle>신라대 장학 RAG 메뉴</SheetTitle>
                  </SheetHeader>
                  {sidebarContent}
                </SheetContent>
              </Sheet>
            </div>

            {/* Desktop Sidebar Collapse Toggle */}
            <Button
              variant="ghost"
              size="icon-sm"
              className="hidden md:inline-flex"
              onClick={() => setSidebarOpen((prev) => !prev)}
              title={sidebarOpen ? "사이드바 숨기기" : "사이드바 열기"}
            >
              {sidebarOpen ? (
                <PanelLeftClose className="size-4" />
              ) : (
                <PanelLeftOpen className="size-4" />
              )}
            </Button>

            <span className="text-sm font-semibold text-foreground">
              {activeTab === "chat"
                ? "신라대학교 RAG"
                : "RAG 2단계 파이프라인 학습실"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Badge
              variant="outline"
              className="hidden text-[11px] font-mono sm:inline-flex"
            >
              로컬 RAG
            </Badge>

            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              render={<Link href="/admin" />}
            >
              <Settings className="mr-1.5 size-3.5 text-teal-700" />
              관리자
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() =>
                setActiveTab((prev) => (prev === "chat" ? "lab" : "chat"))
              }
            >
              {activeTab === "chat" ? (
                <>
                  <FlaskConical className="mr-1.5 size-3.5 text-teal-700" />
                  파이프라인 학습실
                </>
              ) : (
                <>
                  <MessageSquare className="mr-1.5 size-3.5 text-teal-700" />
                  채팅으로 돌아가기
                </>
              )}
            </Button>
          </div>
        </header>

        {/* Active Panel */}
        <main className="min-h-0 flex-1">
          {activeTab === "chat" ? (
            <ChatView
              messages={activeSession?.messages ?? []}
              isLoading={isSending}
              onSend={handleSend}
              preset={preset}
              topK={activeTopK}
              category={category}
              storeMeta={storeMeta}
              onOpenLab={() => setActiveTab("lab")}
            />
          ) : (
            <PipelineLab
              storeMeta={storeMeta}
              documents={documents}
              onAskQuestion={handleAskFromLab}
            />
          )}
        </main>
      </div>
    </div>
  );
}
