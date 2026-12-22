import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import profileDocs from "../../../data/silla-profile.json";
import rawNotices from "../../../data/raw-notices.json";
import { sql } from "../db";
import {
  extractDisplayTerms,
  KoreanHybridHashEmbeddings,
} from "./embeddings";
import {
  chunkPreset,
  orderPreset,
  CHUNK_PRESETS,
  DOCUMENT_CATEGORIES,
  ORDER_PRESETS,
  arrangeChunks,
  topKPreset,
  TOP_K_PRESETS,
  type ChunkPresetId,
  type OrderPresetId,
  type TopKPresetId,
} from "./presets";
import { RecursiveCharacterTextSplitter } from "./splitter";
import type { Document, VectorStoreMetadata } from "./types";
import {
  JsonVectorStore,
  type SearchOptions,
} from "./vector-store";

export type RagCategory = (typeof DOCUMENT_CATEGORIES)[number];

export interface RagSettings {
  topKPreset: TopKPresetId;
  chunkPreset: ChunkPresetId;
  orderPreset: OrderPresetId;
  topK: number;
  chunkSize: number;
  chunkOverlap: number;
  updatedAt: string;
}

export interface RagDocumentInput {
  title: string;
  category: string;
  body: string;
  sourceUrl?: string;
  writer?: string;
  docDate?: string;
}

export interface RagDocumentSummary {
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
  attachments: [];
  charLength: number;
  chunkCount: number;
  excerpt: string;
}

interface DocRow {
  id: string;
  title: string;
  category: string;
  body: string;
  source_url: string;
  writer: string;
  doc_date: string;
}

interface ChunkRow {
  id: string;
  doc_id: string;
  chunk_index: number;
  total_chunks: number;
  content: string;
  embedded_text: string;
  embedding: number[] | string;
  title: string;
  category: string;
  source_url: string;
  writer: string;
  doc_date: string;
}

interface ChunkCache {
  stamp: string;
  idf: Record<string, number>;
  records: ConstructorParameters<typeof JsonVectorStore>[0]["records"];
  documents: Document[];
}

let queue: Promise<unknown> = Promise.resolve();
let chunkCache: ChunkCache | null = null;

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function asVector(value: number[] | string): number[] {
  if (Array.isArray(value)) return value;
  const parsed = JSON.parse(value) as number[];
  return parsed;
}

function cleanUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("원문 주소는 http 또는 https URL이어야 합니다.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("원문 주소는 http 또는 https URL이어야 합니다.");
  }
  return parsed.toString();
}

export function parseDocumentInput(input: RagDocumentInput): {
  title: string;
  category: RagCategory;
  body: string;
  sourceUrl: string;
  writer: string;
  docDate: string;
} {
  const title = input.title.trim();
  const body = input.body.trim();
  const category = input.category.trim();
  if (title.length < 2 || title.length > 200) {
    throw new Error("제목은 2자 이상 200자 이하로 입력해 주세요.");
  }
  if (body.length < 10 || body.length > 20000) {
    throw new Error("본문은 10자 이상 20000자 이하로 입력해 주세요.");
  }
  if (!DOCUMENT_CATEGORIES.includes(category as RagCategory)) {
    throw new Error("구분을 다시 선택해 주세요.");
  }
  const docDate = (input.docDate ?? "").trim();
  if (docDate && !/^\d{4}-\d{2}-\d{2}$/.test(docDate)) {
    throw new Error("날짜는 YYYY-MM-DD 형식이어야 합니다.");
  }
  return {
    title,
    category: category as RagCategory,
    body,
    sourceUrl: cleanUrl(input.sourceUrl ?? ""),
    writer: (input.writer ?? "관리자").trim().slice(0, 40) || "관리자",
    docDate: docDate || new Date().toISOString().slice(0, 10),
  };
}

async function readSettings(): Promise<RagSettings> {
  const rows = await sql<{
    top_k_preset: string;
    chunk_preset: string;
    order_preset: string;
    updated_at: string | Date;
  }>("select top_k_preset, chunk_preset, order_preset, updated_at from rag_settings where id = 1");
  const row = rows[0];
  const top = topKPreset(row?.top_k_preset ?? "recommended");
  const chunk = chunkPreset(row?.chunk_preset ?? "recommended");
  const order = orderPreset(row?.order_preset ?? "lost-in-middle");
  const updated = row?.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString();
  return {
    topKPreset: top.id,
    chunkPreset: chunk.id,
    orderPreset: order.id,
    topK: top.topK,
    chunkSize: chunk.chunkSize,
    chunkOverlap: chunk.chunkOverlap,
    updatedAt: updated,
  };
}

interface StoredDoc {
  id: string;
  title: string;
  category: string;
  body: string;
  sourceUrl: string;
  writer: string;
  docDate: string;
}

export interface CorpusReady {
  version: string;
  collectedOn: string;
  cutoff: string;
  documentCount: number;
  oldest: string;
  newest: string;
  note: string;
}

function corpusReadyPath(): string {
  return path.join(process.cwd(), "data/silla-decade.ready.json");
}

function readDecadeCorpusText(): string | null {
  const plain = path.join(process.cwd(), "data/silla-decade.jsonl");
  if (existsSync(plain)) return readFileSync(plain, "utf8");
  const parts = ["data/silla-decade.part1.jsonl", "data/silla-decade.part2.jsonl"].map((rel) =>
    path.join(process.cwd(), rel),
  );
  if (!parts.every((file) => existsSync(file))) return null;
  return parts.map((file) => readFileSync(file, "utf8")).join("");
}

export function readCorpusReady(): CorpusReady | null {
  const file = corpusReadyPath();
  if (!existsSync(file)) return null;
  const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<CorpusReady>;
  if (!parsed.version || !parsed.note) return null;
  return {
    version: parsed.version,
    collectedOn: parsed.collectedOn ?? "",
    cutoff: parsed.cutoff ?? "2016-11-24",
    documentCount: parsed.documentCount ?? 0,
    oldest: parsed.oldest ?? "",
    newest: parsed.newest ?? "",
    note: parsed.note,
  };
}

function normalizeStored(doc: StoredDoc): StoredDoc | null {
  const id = doc.id.trim();
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return null;
  const title = doc.title.trim().slice(0, 200);
  const body = doc.body.trim().slice(0, 20000);
  if (title.length < 2 || body.length < 10) return null;
  const category = DOCUMENT_CATEGORIES.includes(doc.category as RagCategory)
    ? doc.category
    : "기타";
  const docDate = /^\d{4}-\d{2}-\d{2}$/.test(doc.docDate) ? doc.docDate : "2026-11-24";
  return {
    id,
    title,
    category,
    body,
    sourceUrl: doc.sourceUrl.trim().slice(0, 500),
    writer: doc.writer.trim().slice(0, 40) || "신라대학교",
    docDate,
  };
}

function loadBundledDocs(): StoredDoc[] {
  const docs: StoredDoc[] = [];
  for (const notice of rawNotices as Array<{
    id: string;
    pageContent: string;
    metadata: {
      title: string;
      category: string;
      writer: string;
      date: string;
      url: string;
    };
  }>) {
    const normalized = normalizeStored({
      id: notice.id,
      title: notice.metadata.title,
      category: notice.metadata.category,
      body: notice.pageContent,
      sourceUrl: notice.metadata.url,
      writer: notice.metadata.writer,
      docDate: notice.metadata.date.slice(0, 10),
    });
    if (normalized) docs.push(normalized);
  }
  for (const doc of profileDocs as Array<{
    id: string;
    title: string;
    category: string;
    writer: string;
    date: string;
    url: string;
    body: string;
  }>) {
    const normalized = normalizeStored({
      id: doc.id,
      title: doc.title,
      category: doc.category,
      body: doc.body,
      sourceUrl: doc.url,
      writer: doc.writer,
      docDate: doc.date,
    });
    if (normalized) docs.push(normalized);
  }
  const decadeText = readDecadeCorpusText();
  if (!decadeText) return docs;
  for (const line of decadeText.split("\n")) {
    if (!line.trim()) continue;
    const parsed = JSON.parse(line) as StoredDoc;
    const normalized = normalizeStored(parsed);
    if (normalized) docs.push(normalized);
  }
  const byId = new Map<string, StoredDoc>();
  for (const doc of docs) byId.set(doc.id, doc);
  return [...byId.values()];
}

async function upsertDocs(docs: StoredDoc[]): Promise<void> {
  const size = 25;
  for (let offset = 0; offset < docs.length; offset += size) {
    const batch = docs.slice(offset, offset + size);
    const values: string[] = [];
    const params: unknown[] = [];
    batch.forEach((doc, index) => {
      const base = index * 7;
      values.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7})`,
      );
      params.push(doc.id, doc.title, doc.category, doc.body, doc.sourceUrl, doc.writer, doc.docDate);
    });
    await sql(
      `insert into rag_documents (id, title, category, body, source_url, writer, doc_date)
       values ${values.join(", ")}
       on conflict (id) do update set
         title = excluded.title,
         category = excluded.category,
         body = excluded.body,
         source_url = excluded.source_url,
         writer = excluded.writer,
         doc_date = excluded.doc_date,
         updated_at = now()`,
      params,
    );
  }
}

async function seedIfNeeded(): Promise<void> {
  const ready = readCorpusReady();
  if (!ready) {
    const seeded = await sql<{ value: string }>(
      "select value from rag_meta where key = 'seeded'",
    );
    if (seeded.length > 0) return;
    await upsertDocs(loadBundledDocs());
    await sql(
      "insert into rag_meta (key, value) values ('seeded', '1') on conflict (key) do nothing",
    );
    await rebuildChunks();
    return;
  }

  const current = await sql<{ value: string }>(
    "select value from rag_meta where key = 'corpus_version'",
  );
  if (current[0]?.value === ready.version) return;
  await upsertDocs(loadBundledDocs());
  await rebuildChunks();
  await sql(
    `insert into rag_meta (key, value) values ('corpus_version', $1)
     on conflict (key) do update set value = excluded.value`,
    [ready.version],
  );
  await sql(
    "insert into rag_meta (key, value) values ('seeded', '1') on conflict (key) do nothing",
  );
}

export async function rebuildChunks(): Promise<void> {
  const settings = await readSettings();
  const docs = await sql<DocRow>(
    "select id, title, category, body, source_url, writer, doc_date from rag_documents order by doc_date desc, title asc",
  );
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: settings.chunkSize,
    chunkOverlap: settings.chunkOverlap,
    includeContextualHeader: true,
  });
  const documents: Document[] = docs.map((doc) => ({
    id: doc.id,
    pageContent: doc.body,
    metadata: {
      idx: doc.id,
      title: doc.title,
      category: doc.category as Document["metadata"]["category"],
      writer: doc.writer,
      date: doc.doc_date,
      url: doc.source_url,
      attachments: [],
    },
  }));
  const chunks = splitter.splitDocuments(documents);
  const embedder = new KoreanHybridHashEmbeddings(256);
  const embeddedTexts = chunks.map((chunk) => chunk.pageContent);
  const idf = embedder.fitIdf(embeddedTexts.length > 0 ? embeddedTexts : ["신라대학교"]);
  const vectors = await embedder.embedDocuments(embeddedTexts);

  await sql("delete from rag_chunks");
  const size = 20;
  for (let offset = 0; offset < chunks.length; offset += size) {
    const values: string[] = [];
    const params: unknown[] = [];
    for (let index = offset; index < Math.min(offset + size, chunks.length); index += 1) {
      const chunk = chunks[index];
      const base = (index - offset) * 7;
      values.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}::jsonb)`,
      );
      params.push(
        chunk.id,
        chunk.metadata.docId,
        chunk.metadata.chunkIndex,
        chunk.metadata.totalChunks,
        chunk.rawContent,
        chunk.pageContent,
        JSON.stringify(vectors[index]),
      );
    }
    await sql(
      `insert into rag_chunks
        (id, doc_id, chunk_index, total_chunks, content, embedded_text, embedding)
       values ${values.join(", ")}`,
      params,
    );
  }

  const stamp = new Date().toISOString();
  await sql(
    `insert into rag_meta (key, value) values ('index_stamp', $1)
     on conflict (key) do update set value = excluded.value`,
    [stamp],
  );
  await sql(
    `insert into rag_meta (key, value) values ('idf', $1)
     on conflict (key) do update set value = excluded.value`,
    [JSON.stringify(idf)],
  );
  chunkCache = null;
}

async function ready(): Promise<void> {
  await enqueue(async () => {
    await seedIfNeeded();
    const chunks = await sql<{ count: string }>("select count(*)::text as count from rag_chunks");
    if (Number(chunks[0]?.count ?? 0) === 0) {
      await rebuildChunks();
    }
  });
}

async function loadChunkCache(): Promise<ChunkCache> {
  await ready();
  const stampRows = await sql<{ value: string }>(
    "select value from rag_meta where key = 'index_stamp'",
  );
  const stamp = stampRows[0]?.value ?? "none";
  if (chunkCache && chunkCache.stamp === stamp) return chunkCache;

  const idfRows = await sql<{ value: string }>(
    "select value from rag_meta where key = 'idf'",
  );
  const idf = idfRows[0]?.value
    ? (JSON.parse(idfRows[0].value) as Record<string, number>)
    : {};
  const docs = await sql<DocRow>(
    "select id, title, category, body, source_url, writer, doc_date from rag_documents",
  );
  const chunkRows = await sql<ChunkRow>(
    `select c.id, c.doc_id, c.chunk_index, c.total_chunks, c.content, c.embedded_text, c.embedding,
            d.title, d.category, d.source_url, d.writer, d.doc_date
     from rag_chunks c
     join rag_documents d on d.id = c.doc_id`,
  );

  const documents: Document[] = docs.map((doc) => ({
    id: doc.id,
    pageContent: doc.body,
    metadata: {
      idx: doc.id,
      title: doc.title,
      category: doc.category as Document["metadata"]["category"],
      writer: doc.writer,
      date: String(doc.doc_date).slice(0, 10),
      url: doc.source_url,
      attachments: [],
    },
  }));

  const records = chunkRows.map((row) => {
    const embedding = asVector(row.embedding);
    const pageContent = row.embedded_text;
    return {
      id: row.id,
      embedding,
      tokens: Array.from(new Set(extractDisplayTerms(pageContent))),
      chunk: {
        id: row.id,
        pageContent,
        rawContent: row.content,
        metadata: {
          idx: row.doc_id,
          title: row.title,
          category: row.category as Document["metadata"]["category"],
          writer: row.writer,
          date: String(row.doc_date).slice(0, 10),
          url: row.source_url,
          attachments: [],
          docId: row.doc_id,
          chunkIndex: Number(row.chunk_index),
          totalChunks: Number(row.total_chunks),
          charStart: 0,
          charEnd: row.content.length,
          charLength: row.content.length,
        },
      },
    };
  });

  chunkCache = { stamp, idf, records, documents };
  return chunkCache;
}

export async function getRagSettings(): Promise<RagSettings> {
  await ready();
  return readSettings();
}

export async function updateRagSettings(input: {
  topKPreset: string;
  chunkPreset: string;
  orderPreset: string;
}): Promise<RagSettings> {
  const nextTop = topKPreset(input.topKPreset);
  const nextChunk = chunkPreset(input.chunkPreset);
  const nextOrder = orderPreset(input.orderPreset);
  if (
    !TOP_K_PRESETS.some((item) => item.id === input.topKPreset) ||
    !CHUNK_PRESETS.some((item) => item.id === input.chunkPreset) ||
    !ORDER_PRESETS.some((item) => item.id === input.orderPreset)
  ) {
    throw new Error("설정 값을 다시 선택해 주세요.");
  }

  return enqueue(async () => {
    const current = await readSettings();
    await sql(
      `update rag_settings
       set top_k_preset = $1, chunk_preset = $2, order_preset = $3, updated_at = now()
       where id = 1`,
      [nextTop.id, nextChunk.id, nextOrder.id],
    );
    if (
      current.chunkSize !== nextChunk.chunkSize ||
      current.chunkOverlap !== nextChunk.chunkOverlap
    ) {
      await rebuildChunks();
    }
    return readSettings();
  });
}

export async function listDocumentPage(options?: {
  q?: string;
  category?: string;
  limit?: number;
  offset?: number;
}): Promise<{ documents: RagDocumentSummary[]; total: number }> {
  await ready();
  const term = (options?.q ?? "").trim().replace(/[\\%_]/g, "").slice(0, 80);
  const category =
    options?.category &&
    options.category !== "전체" &&
    DOCUMENT_CATEGORIES.includes(options.category as RagCategory)
      ? options.category
      : "";
  const limit = Math.min(Math.max(options?.limit ?? 40, 1), 80);
  const offset = Math.max(options?.offset ?? 0, 0);
  const where = `
    where ($1 = '' or title ilike '%' || $1 || '%' or body ilike '%' || $1 || '%' or category ilike '%' || $1 || '%')
      and ($2 = '' or category = $2)
  `;
  const totalRows = await sql<{ count: string }>(
    `select count(*)::text as count from rag_documents ${where}`,
    [term, category],
  );
  const rows = await sql<{
    id: string;
    title: string;
    category: string;
    writer: string;
    doc_date: string;
    source_url: string;
    char_length: number | string;
    excerpt: string;
    chunk_count: string;
  }>(
    `select id, title, category, writer, doc_date, source_url,
            char_length(body) as char_length,
            left(body, 220) as excerpt,
            (select count(*)::text from rag_chunks c where c.doc_id = rag_documents.id) as chunk_count
     from rag_documents
     ${where}
     order by doc_date desc, title asc
     limit $3 offset $4`,
    [term, category, limit, offset],
  );
  return {
    total: Number(totalRows[0]?.count ?? 0),
    documents: rows.map((row) => ({
      id: row.id,
      idx: row.id,
      title: row.title,
      category: row.category as RagDocumentSummary["category"],
      writer: row.writer,
      date: String(row.doc_date).slice(0, 10),
      url: row.source_url,
      isPinned: false,
      attachmentCount: 0,
      attachments: [] as [],
      charLength: Number(row.char_length),
      chunkCount: Number(row.chunk_count),
      excerpt: row.excerpt,
    })),
  };
}

export async function listDocuments(): Promise<RagDocumentSummary[]> {
  const page = await listDocumentPage({ limit: 40 });
  return page.documents;
}

export async function getLargestDocumentId(): Promise<string | null> {
  await ready();
  const rows = await sql<{ id: string }>(
    "select id from rag_documents order by char_length(body) desc limit 1",
  );
  return rows[0]?.id ?? null;
}

export async function getDocument(id: string): Promise<DocRow | null> {
  await ready();
  const rows = await sql<DocRow>(
    "select id, title, category, body, source_url, writer, doc_date from rag_documents where id = $1",
    [id],
  );
  return rows[0] ?? null;
}

export async function createDocument(input: RagDocumentInput): Promise<string> {
  const parsed = parseDocumentInput(input);
  const id = `custom-${crypto.randomUUID()}`;
  await enqueue(async () => {
    const count = await sql<{ count: string }>(
      "select count(*)::text as count from rag_documents",
    );
    if (Number(count[0]?.count ?? 0) >= 20000) {
      throw new Error("문서는 20000건까지 저장할 수 있습니다.");
    }
    await sql(
      `insert into rag_documents (id, title, category, body, source_url, writer, doc_date)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [id, parsed.title, parsed.category, parsed.body, parsed.sourceUrl, parsed.writer, parsed.docDate],
    );
    await indexStoredDocuments([
      {
        id,
        title: parsed.title,
        category: parsed.category,
        body: parsed.body,
        sourceUrl: parsed.sourceUrl,
        writer: parsed.writer,
        docDate: parsed.docDate,
      },
    ]);
  });
  return id;
}

export async function updateDocument(id: string, input: RagDocumentInput): Promise<void> {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
    throw new Error("문서 ID가 올바르지 않습니다.");
  }
  const parsed = parseDocumentInput(input);
  await enqueue(async () => {
    const updated = await sql<{ id: string }>(
      `update rag_documents
       set title = $2, category = $3, body = $4, source_url = $5, writer = $6,
           doc_date = $7, updated_at = now()
       where id = $1
       returning id`,
      [id, parsed.title, parsed.category, parsed.body, parsed.sourceUrl, parsed.writer, parsed.docDate],
    );
    if (updated.length === 0) throw new Error("문서를 찾지 못했습니다.");
    await indexStoredDocuments([
      {
        id,
        title: parsed.title,
        category: parsed.category,
        body: parsed.body,
        sourceUrl: parsed.sourceUrl,
        writer: parsed.writer,
        docDate: parsed.docDate,
      },
    ]);
  });
}

export async function deleteDocument(id: string): Promise<void> {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
    throw new Error("문서 ID가 올바르지 않습니다.");
  }
  await enqueue(async () => {
    const removed = await sql<{ id: string }>(
      "delete from rag_documents where id = $1 returning id",
      [id],
    );
    if (removed.length === 0) throw new Error("문서를 찾지 못했습니다.");
    await sql("delete from rag_chunks where doc_id = $1", [id]);
    await sql(
      `insert into rag_meta (key, value) values ('index_stamp', $1)
       on conflict (key) do update set value = excluded.value`,
      [new Date().toISOString()],
    );
    chunkCache = null;
  });
}

function seoulToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function seoulLabel(iso: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

export interface SourceSyncStatus {
  through: string;
  until: string;
  syncedAt: string | null;
  syncedAtLabel: string | null;
}

async function readSyncMeta(): Promise<{ through: string; syncedAt: string | null }> {
  const rows = await sql<{ key: string; value: string }>(
    "select key, value from rag_meta where key in ('source_synced_through', 'source_synced_at')",
  );
  const values = new Map(rows.map((row) => [row.key, row.value]));
  const corpus = readCorpusReady();
  const through =
    values.get("source_synced_through") || corpus?.collectedOn || corpus?.newest || "2026-11-24";
  return { through, syncedAt: values.get("source_synced_at") ?? null };
}

export async function getSourceSync(): Promise<SourceSyncStatus> {
  await ready();
  const meta = await readSyncMeta();
  return {
    through: meta.through,
    until: seoulToday(),
    syncedAt: meta.syncedAt,
    syncedAtLabel: meta.syncedAt ? seoulLabel(meta.syncedAt) : null,
  };
}

export async function findExistingDocumentIds(ids: string[]): Promise<Set<string>> {
  await ready();
  const found = new Set<string>();
  const valid = ids.filter((id) => /^[a-zA-Z0-9_-]{1,80}$/.test(id));
  for (let offset = 0; offset < valid.length; offset += 80) {
    const slice = valid.slice(offset, offset + 80);
    const placeholders = slice.map((_, index) => `$${index + 1}`).join(", ");
    const rows = await sql<{ id: string }>(
      `select id from rag_documents where id in (${placeholders})`,
      slice,
    );
    for (const row of rows) found.add(row.id);
  }
  return found;
}

async function insertChunkRows(
  chunks: ReturnType<RecursiveCharacterTextSplitter["splitDocuments"]>,
  vectors: number[][],
): Promise<void> {
  const size = 20;
  for (let offset = 0; offset < chunks.length; offset += size) {
    const values: string[] = [];
    const params: unknown[] = [];
    for (let index = offset; index < Math.min(offset + size, chunks.length); index += 1) {
      const chunk = chunks[index];
      const base = (index - offset) * 7;
      values.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}::jsonb)`,
      );
      params.push(
        chunk.id,
        chunk.metadata.docId,
        chunk.metadata.chunkIndex,
        chunk.metadata.totalChunks,
        chunk.rawContent,
        chunk.pageContent,
        JSON.stringify(vectors[index]),
      );
    }
    await sql(
      `insert into rag_chunks
        (id, doc_id, chunk_index, total_chunks, content, embedded_text, embedding)
       values ${values.join(", ")}`,
      params,
    );
  }
}

async function indexStoredDocuments(docs: StoredDoc[]): Promise<void> {
  const idfRows = await sql<{ value: string }>("select value from rag_meta where key = 'idf'");
  const idf = idfRows[0]?.value
    ? (JSON.parse(idfRows[0].value) as Record<string, number>)
    : {};
  if (Object.keys(idf).length === 0) {
    await rebuildChunks();
    return;
  }

  const settings = await readSettings();
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: settings.chunkSize,
    chunkOverlap: settings.chunkOverlap,
    includeContextualHeader: true,
  });
  const documents: Document[] = docs.map((doc) => ({
    id: doc.id,
    pageContent: doc.body,
    metadata: {
      idx: doc.id,
      title: doc.title,
      category: doc.category as Document["metadata"]["category"],
      writer: doc.writer,
      date: doc.docDate,
      url: doc.sourceUrl,
      attachments: [],
    },
  }));
  const chunks = splitter.splitDocuments(documents);
  const embedder = new KoreanHybridHashEmbeddings(256, idf);
  const vectors = await embedder.embedDocuments(chunks.map((chunk) => chunk.pageContent));
  const placeholders = docs.map((_, index) => `$${index + 1}`).join(", ");
  await sql(`delete from rag_chunks where doc_id in (${placeholders})`, docs.map((doc) => doc.id));
  if (chunks.length > 0) await insertChunkRows(chunks, vectors);
  await sql(
    `insert into rag_meta (key, value) values ('index_stamp', $1)
     on conflict (key) do update set value = excluded.value`,
    [new Date().toISOString()],
  );
  chunkCache = null;
}

export async function ingestFreshDocuments(
  docs: StoredDoc[],
  options: { complete: boolean; through: string },
): Promise<{ inserted: number; through: string; syncedAt: string | null }> {
  return enqueue(async () => {
    await seedIfNeeded();
    const stored = docs
      .map((doc) => normalizeStored(doc))
      .filter((doc): doc is StoredDoc => doc !== null);
    if (stored.length > 0) {
      const known = new Set<string>();
      const placeholders = stored.map((_, index) => `$${index + 1}`).join(", ");
      const existing = await sql<{ id: string }>(
        `select id from rag_documents where id in (${placeholders})`,
        stored.map((doc) => doc.id),
      );
      for (const row of existing) known.add(row.id);
      const added = stored.filter((doc) => !known.has(doc.id)).length;
      const count = await sql<{ count: string }>("select count(*)::text as count from rag_documents");
      if (Number(count[0]?.count ?? 0) + added > 20000) {
        throw new Error("문서는 20000건까지 저장할 수 있습니다.");
      }
      await upsertDocs(stored);
      await indexStoredDocuments(stored);
    }

    const current = await readSyncMeta();
    if (!options.complete) {
      return { inserted: stored.length, through: current.through, syncedAt: current.syncedAt };
    }
    const syncedAt = new Date().toISOString();
    await sql(
      `insert into rag_meta (key, value) values ('source_synced_through', $1)
       on conflict (key) do update set value = excluded.value`,
      [options.through],
    );
    await sql(
      `insert into rag_meta (key, value) values ('source_synced_at', $1)
       on conflict (key) do update set value = excluded.value`,
      [syncedAt],
    );
    return { inserted: stored.length, through: options.through, syncedAt };
  });
}

export async function getCatalogMetadata(): Promise<VectorStoreMetadata> {
  const settings = await getRagSettings();
  const cache = await loadChunkCache();
  const categories: Record<string, number> = {};
  for (const doc of cache.documents) {
    categories[doc.metadata.category] = (categories[doc.metadata.category] ?? 0) + 1;
  }
  const totalChars = cache.records.reduce((sum, record) => sum + record.chunk.rawContent.length, 0);
  return {
    builtAt: settings.updatedAt,
    sourceUrl: "https://www.silla.ac.kr",
    embeddingModel: "ko-hybrid-tfidf-256d (Local Deterministic Embedder)",
    dimensions: 256,
    chunkSize: settings.chunkSize,
    chunkOverlap: settings.chunkOverlap,
    documentCount: cache.documents.length,
    chunkCount: cache.records.length,
    avgChunkLength:
      cache.records.length > 0 ? Math.round(totalChars / cache.records.length) : 0,
    categories,
  };
}

export async function searchCatalog(
  query: string,
  options: SearchOptions = {},
) {
  const settings = await getRagSettings();
  const cache = await loadChunkCache();
  const store = new JsonVectorStore({
    version: 1,
    metadata: await getCatalogMetadata(),
    idf: cache.idf,
    documents: cache.documents,
    records: cache.records,
  });
  const topK = options.topK ?? settings.topK;
  const searched = await store.similaritySearchWithScore(query, {
    ...options,
    topK,
  });
  return {
    ...searched,
    results: arrangeChunks(searched.results, settings.orderPreset),
    settings,
  };
}

export function describeActiveSettings(settings: RagSettings) {
  return {
    settings,
    topKChoices: TOP_K_PRESETS,
    chunkChoices: CHUNK_PRESETS,
    orderChoices: ORDER_PRESETS,
  };
}

