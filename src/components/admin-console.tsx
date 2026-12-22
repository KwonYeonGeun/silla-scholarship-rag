"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Database,
  GraduationCap,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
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
import { Textarea } from "@/components/ui/textarea";
import { DOCUMENT_CATEGORIES } from "@/lib/rag/presets";

interface Choice {
  id: string;
  kind: "company" | "recommended";
  name: string;
  company: string;
  summary: string;
  topK?: number;
  chunkSize?: number;
  chunkOverlap?: number;
}

interface SettingsPayload {
  settings: {
    topKPreset: string;
    chunkPreset: string;
    orderPreset: string;
    topK: number;
    chunkSize: number;
    chunkOverlap: number;
  };
  topKChoices: Choice[];
  chunkChoices: Choice[];
  orderChoices: Choice[];
  metadata?: {
    documentCount: number;
    chunkCount: number;
    avgChunkLength: number;
  };
  corpus?: {
    note: string;
    oldest: string;
    newest: string;
    cutoff: string;
    documentCount: number;
  } | null;
  sourceSync?: {
    through: string;
    until: string;
    syncedAt: string | null;
    syncedAtLabel: string | null;
  };
}

interface DocSummary {
  id: string;
  title: string;
  category: string;
  writer: string;
  date: string;
  url: string;
  charLength: number;
  chunkCount: number;
  excerpt: string;
}

interface DocForm {
  title: string;
  category: string;
  body: string;
  sourceUrl: string;
  writer: string;
  docDate: string;
}

const EMPTY_FORM: DocForm = {
  title: "",
  category: "학교소개",
  body: "",
  sourceUrl: "https://www.silla.ac.kr",
  writer: "관리자",
  docDate: "",
};

function ChoiceCards({
  choices,
  value,
  onChange,
}: {
  choices: Choice[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {choices.map((choice) => {
        const selected = choice.id === value;
        return (
          <button
            key={choice.id}
            type="button"
            onClick={() => onChange(choice.id)}
            className={`rounded-xl border p-3 text-left transition-colors ${
              selected
                ? "border-teal-600 bg-teal-50/70"
                : "border-border bg-background hover:border-teal-300"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <Badge
                variant="outline"
                className={
                  choice.kind === "company"
                    ? "border-slate-300 text-slate-700"
                    : "border-teal-300 text-teal-800"
                }
              >
                {choice.company}
              </Badge>
              {selected && (
                <span className="text-[11px] font-semibold text-teal-700">선택됨</span>
              )}
            </div>
            <div className="mt-2 text-sm font-semibold text-foreground">{choice.name}</div>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {choice.summary}
            </p>
          </button>
        );
      })}
    </div>
  );
}

export function AdminConsole() {
  const [settings, setSettings] = useState<SettingsPayload | null>(null);
  const [documents, setDocuments] = useState<DocSummary[]>([]);
  const [form, setForm] = useState<DocForm>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [keyword, setKeyword] = useState("");
  const [docTotal, setDocTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingDoc, setSavingDoc] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState("");
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [unauthorized, setUnauthorized] = useState(false);

  async function fetchDocs(query: string, offset: number, append: boolean) {
    const params = new URLSearchParams({
      q: query,
      limit: "40",
      offset: String(offset),
    });
    const docsRes = await fetch(`/api/admin/documents?${params}`);
    if (docsRes.status === 401) {
      setUnauthorized(true);
      return;
    }
    if (!docsRes.ok) throw new Error("문서 목록을 불러오지 못했습니다.");
    const docs = (await docsRes.json()) as { documents: DocSummary[]; total: number };
    setDocTotal(docs.total);
    setDocuments((current) => (append ? [...current, ...docs.documents] : docs.documents));
  }

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const settingsRes = await fetch("/api/admin/settings");
      if (settingsRes.status === 401) {
        setUnauthorized(true);
        return;
      }
      if (!settingsRes.ok) throw new Error("관리자 정보를 불러오지 못했습니다.");
      setSettings((await settingsRes.json()) as SettingsPayload);
      await fetchDocs("", 0, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "불러오기에 실패했습니다.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!active) return;
      await loadAll();
    })();
    return () => {
      active = false;
    };
  }, []);

  function updateSetting(key: "topKPreset" | "chunkPreset" | "orderPreset", id: string) {
    setSettings((current) =>
      current
        ? { ...current, settings: { ...current.settings, [key]: id } }
        : current,
    );
  }

  async function saveSettings() {
    if (!settings) return;
    setSavingSettings(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topKPreset: settings.settings.topKPreset,
          chunkPreset: settings.settings.chunkPreset,
          orderPreset: settings.settings.orderPreset,
        }),
      });
      const data = (await res.json()) as SettingsPayload & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "설정 저장에 실패했습니다.");
      setSettings(data);
      await fetchDocs(keyword.trim(), 0, false);
      setNotice(
        `적용했습니다. 문서 ${data.metadata?.documentCount ?? 0}건, 청크 ${data.metadata?.chunkCount ?? 0}개.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "설정 저장에 실패했습니다.");
    } finally {
      setSavingSettings(false);
    }
  }

  async function refreshLatest() {
    setRefreshing(true);
    setError("");
    setNotice("");
    setRefreshNote("");
    setRefreshFailed(false);
    try {
      const res = await fetch("/api/admin/refresh", { method: "POST" });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? "최신 글을 가져오지 못했습니다.");
      const message = data.message ?? "최신 글을 확인했습니다.";
      setNotice(message);
      setRefreshNote(message);
      const settingsRes = await fetch("/api/admin/settings");
      if (settingsRes.ok) {
        setSettings((await settingsRes.json()) as SettingsPayload);
      }
      await fetchDocs(keyword.trim(), 0, false);
    } catch (err) {
      const message = err instanceof Error ? err.message : "최신 글을 가져오지 못했습니다.";
      setError(message);
      setRefreshNote(message);
      setRefreshFailed(true);
    } finally {
      setRefreshing(false);
    }
  }

  async function editDocument(id: string) {
    setError("");
    const res = await fetch(`/api/admin/documents/${id}`);
    const data = (await res.json()) as DocForm & { error?: string };
    if (!res.ok) {
      setError(data.error ?? "문서를 불러오지 못했습니다.");
      return;
    }
    setEditingId(id);
    setForm({
      title: data.title,
      category: data.category,
      body: data.body,
      sourceUrl: data.sourceUrl,
      writer: data.writer,
      docDate: data.docDate,
    });
  }

  async function saveDocument() {
    setSavingDoc(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(
        editingId ? `/api/admin/documents/${editingId}` : "/api/admin/documents",
        {
          method: editingId ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form),
        },
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "문서 저장에 실패했습니다.");
      setEditingId(null);
      setForm(EMPTY_FORM);
      setNotice(editingId ? "문서를 수정하고 다시 색인했습니다." : "문서를 추가하고 다시 색인했습니다.");
      await fetchDocs(keyword.trim(), 0, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "문서 저장에 실패했습니다.");
    } finally {
      setSavingDoc(false);
    }
  }

  async function removeDocument(id: string, title: string) {
    if (!window.confirm(`"${title}" 문서를 RAG DB에서 삭제할까요?`)) return;
    setError("");
    const res = await fetch(`/api/admin/documents/${id}`, { method: "DELETE" });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? "삭제에 실패했습니다.");
      return;
    }
    if (editingId === id) {
      setEditingId(null);
      setForm(EMPTY_FORM);
    }
    setNotice("문서를 삭제하고 다시 색인했습니다.");
    await fetchDocs(keyword.trim(), 0, false);
  }

  const visibleDocs = documents;

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" />
        관리자 데이터를 불러오는 중
      </div>
    );
  }

  if (unauthorized) {
    return (
      <div className="mx-auto max-w-lg px-6 py-16 text-center">
        <h1 className="text-xl font-bold">관리자 페이지</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          RAG 설정과 문서 변경은 로그인한 운영자만 할 수 있습니다.
        </p>
        <Link href="/" className="mt-6 inline-block text-sm font-medium text-teal-700">
          채팅으로 돌아가기
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-background/95 px-4 py-3 backdrop-blur sm:px-6">
        <div className="flex items-center gap-2">
          <div className="flex size-8 items-center justify-center rounded-lg bg-teal-700 text-white">
            <GraduationCap className="size-4" />
          </div>
          <div>
            <div className="text-sm font-bold">신라대 RAG 관리자</div>
            <div className="text-[11px] text-muted-foreground">
              검색 설정과 지식 문서를 관리합니다
            </div>
          </div>
        </div>
        <Button variant="outline" size="sm" render={<Link href="/" />}>
          채팅으로
        </Button>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        {error && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-900">
            {notice}
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">검색 설정 두 가지 중 선택</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {settings && (
              <>
                <section className="space-y-2">
                  <h2 className="text-sm font-semibold">1. Top-K 숫자</h2>
                  <ChoiceCards
                    choices={settings.topKChoices}
                    value={settings.settings.topKPreset}
                    onChange={(id) => updateSetting("topKPreset", id)}
                  />
                </section>
                <section className="space-y-2">
                  <h2 className="text-sm font-semibold">2. 청크 크기</h2>
                  <ChoiceCards
                    choices={settings.chunkChoices}
                    value={settings.settings.chunkPreset}
                    onChange={(id) => updateSetting("chunkPreset", id)}
                  />
                </section>
                <section className="space-y-2">
                  <h2 className="text-sm font-semibold">3. 청크 순서 배치</h2>
                  <ChoiceCards
                    choices={settings.orderChoices}
                    value={settings.settings.orderPreset}
                    onChange={(id) => updateSetting("orderPreset", id)}
                  />
                </section>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    현재 색인 {settings.metadata?.documentCount ?? documents.length}건 ·{" "}
                    {settings.metadata?.chunkCount ?? 0}청크 · 평균{" "}
                    {settings.metadata?.avgChunkLength ?? 0}자. 청크 크기를 바꾸면 전체 문서를 다시 나눕니다.
                  </p>
                  <Button
                    className="bg-teal-700 text-white hover:bg-teal-800"
                    disabled={savingSettings}
                    onClick={() => void saveSettings()}
                  >
                    {savingSettings && <Loader2 className="mr-1.5 size-4 animate-spin" />}
                    설정 적용
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Database className="size-4 text-teal-700" />
              4. RAG DB 추가 · 수정 · 삭제
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-3 rounded-xl border border-teal-200 bg-teal-50/50 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
                <div className="font-medium text-foreground">마지막 업데이트부터 지금</div>
                {settings?.sourceSync ? (
                  <p>
                    {settings.sourceSync.through}부터 {settings.sourceSync.until} (서울)까지 학교
                    게시판에 새로 올라온 글을 가져와 색인에 더합니다.
                    {settings.sourceSync.syncedAtLabel
                      ? ` 마지막 확인 ${settings.sourceSync.syncedAtLabel} (서울).`
                      : " 아직 이 버튼으로 확인한 적이 없습니다."}
                  </p>
                ) : (
                  <p>수집 범위를 확인하는 중입니다.</p>
                )}
                {refreshNote && (
                  <p className={refreshFailed ? "font-medium text-destructive" : "font-medium text-teal-900"}>
                    {refreshNote}
                  </p>
                )}
              </div>
              <Button
                className="shrink-0 bg-teal-700 text-white hover:bg-teal-800"
                disabled={refreshing}
                onClick={() => void refreshLatest()}
              >
                {refreshing ? (
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-1.5 size-4" />
                )}
                최신 글 가져오기
              </Button>
            </div>
            <div className="grid gap-3 rounded-xl border bg-muted/20 p-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs sm:col-span-2">
                <span className="font-medium">제목</span>
                <Input
                  value={form.title}
                  onChange={(event) => setForm({ ...form, title: event.target.value })}
                  placeholder="예: 2026학년도 입학 안내"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">구분</span>
                <Select
                  value={form.category}
                  onValueChange={(value) => {
                    if (value) setForm({ ...form, category: value });
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DOCUMENT_CATEGORIES.map((category) => (
                      <SelectItem key={category} value={category}>
                        {category}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">작성자 / 날짜</span>
                <div className="flex gap-2">
                  <Input
                    value={form.writer}
                    onChange={(event) => setForm({ ...form, writer: event.target.value })}
                  />
                  <Input
                    type="date"
                    value={form.docDate}
                    onChange={(event) => setForm({ ...form, docDate: event.target.value })}
                  />
                </div>
              </label>
              <label className="space-y-1 text-xs sm:col-span-2">
                <span className="font-medium">원문 URL</span>
                <Input
                  value={form.sourceUrl}
                  onChange={(event) => setForm({ ...form, sourceUrl: event.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs sm:col-span-2">
                <span className="font-medium">본문</span>
                <Textarea
                  value={form.body}
                  onChange={(event) => setForm({ ...form, body: event.target.value })}
                  rows={7}
                  placeholder="검색에 사용할 신라대학교 안내 본문을 입력합니다."
                />
              </label>
              <div className="flex gap-2 sm:col-span-2">
                <Button
                  className="bg-teal-700 text-white hover:bg-teal-800"
                  disabled={savingDoc}
                  onClick={() => void saveDocument()}
                >
                  {savingDoc ? (
                    <Loader2 className="mr-1.5 size-4 animate-spin" />
                  ) : editingId ? (
                    <Pencil className="mr-1.5 size-4" />
                  ) : (
                    <Plus className="mr-1.5 size-4" />
                  )}
                  {editingId ? "문서 수정" : "문서 추가"}
                </Button>
                {editingId && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setEditingId(null);
                      setForm(EMPTY_FORM);
                    }}
                  >
                    새 문서 작성
                  </Button>
                )}
              </div>
            </div>

            {settings?.corpus?.note && (
              <p className="text-xs leading-relaxed text-muted-foreground">
                {settings.corpus.note} 가장 이른 글 {settings.corpus.oldest || "확인 중"}, 가장
                최근 글 {settings.corpus.newest || "확인 중"}.
              </p>
            )}
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void fetchDocs(keyword.trim(), 0, false);
              }}
            >
              <Input
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="제목, 구분, 내용으로 찾기"
              />
              <Button type="submit" variant="outline">
                찾기
              </Button>
            </form>
            <p className="text-xs text-muted-foreground">
              {docTotal}건 중 {visibleDocs.length}건을 표시합니다.
            </p>

            <div className="space-y-2">
              {visibleDocs.map((doc) => (
                <div key={doc.id} className="rounded-xl border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline">{doc.category}</Badge>
                        <span className="text-[11px] text-muted-foreground">
                          {doc.date} · {doc.writer} · {doc.charLength}자 · {doc.chunkCount}청크
                        </span>
                      </div>
                      <h3 className="mt-1 text-sm font-semibold">{doc.title}</h3>
                    </div>
                    <div className="flex gap-1">
                      <Button variant="outline" size="sm" onClick={() => void editDocument(doc.id)}>
                        <Pencil className="size-3.5" />
                        수정
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void removeDocument(doc.id, doc.title)}
                      >
                        <Trash2 className="size-3.5" />
                        삭제
                      </Button>
                    </div>
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {doc.excerpt}
                  </p>
                </div>
              ))}
            </div>
            {visibleDocs.length < docTotal && (
              <Button
                variant="outline"
                onClick={() => void fetchDocs(keyword.trim(), visibleDocs.length, true)}
              >
                더 보기
              </Button>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
