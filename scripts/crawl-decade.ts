import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import * as cheerio from "cheerio";

const ORIGIN = "https://www.silla.ac.kr";
const CUTOFF = "2016-11-24";
const OUT = "data/silla-decade.jsonl";
const READY = "data/silla-decade.ready.json";
const COLLECTED_ON = "2026-11-24";

const BOARDS: Array<{ code: string; category: string }> = [
  { code: "evtboard", category: "대학생활" },
  { code: "gnotice", category: "기타" },
  { code: "bid", category: "기타" },
  { code: "anotice", category: "학사" },
  { code: "scnotice", category: "장학" },
  { code: "jobnotice", category: "대학생활" },
  { code: "datafrm", category: "학사" },
  { code: "movements", category: "학교소개" },
  { code: "faq01", category: "학사" },
  { code: "saleinfo", category: "대학생활" },
  { code: "volnotice", category: "대학생활" },
  { code: "lawbd", category: "기타" },
  { code: "class0101", category: "학사" },
  { code: "councilagenda", category: "학교소개" },
  { code: "covid19", category: "대학생활" },
  { code: "othernotice", category: "캠퍼스" },
  { code: "evaluation", category: "학교소개" },
  { code: "stufaq", category: "대학생활" },
  { code: "corpNotice", category: "학교소개" },
];

const SKIP_PAGES = new Set([
  ...BOARDS.map((board) => board.code),
  "1634518550",
  "qna",
  "cpslifeqna",
  "freeboard",
  "lostfound",
  "opinion",
  "praise",
  "arbeit",
  "houseagent",
  "stucounsel",
  "survey",
  "login",
  "search",
  "sitemap",
  "office365",
  "com",
]);

interface CorpusDoc {
  id: string;
  title: string;
  category: string;
  body: string;
  sourceUrl: string;
  writer: string;
  docDate: string;
}

interface ListItem {
  idx: string;
  title: string;
  category: string;
  writer: string;
  date: string;
  url: string;
}

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; SillaUniversityRAG/1.0; +https://www.silla.ac.kr)",
  Accept: "text/html,application/xhtml+xml",
};

let nextSlot = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function rateLimit(): Promise<void> {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + 110;
  if (wait > 0) await sleep(wait);
}

function cleanText(raw: string): string {
  return raw
    .replace(/\u00a0/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function clip(value: string, max: number): string {
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : trimmed.slice(0, max).trim();
}

function noticeCategory(raw: string, fallback: string): string {
  const cleaned = raw.trim();
  if (cleaned.includes("국가")) return "국가장학";
  if (cleaned.includes("교내")) return "교내장학";
  if (cleaned.includes("외부")) return "외부장학";
  if (cleaned.includes("장학")) return "장학";
  return fallback;
}

function pageCategory(code: string): string {
  if (/scholarship|scnotice|janghak/i.test(code)) return "장학";
  if (/dorm|campus|direction|bus|facilit|map|wifi|shuttle/i.test(code)) return "캠퍼스";
  if (/class|regist|attend|regul|edu|grade|curric/i.test(code)) return "학사";
  if (/adm|univ20|enter|ipsi/i.test(code)) return "입학";
  if (/job|career|arbeit/i.test(code)) return "대학생활";
  return "학교소개";
}

async function fetchHtml(url: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`허용되지 않은 주소: ${url}`);
  }
  if (parsed.origin !== ORIGIN || parsed.pathname !== "/ko/index.php") {
    throw new Error(`허용되지 않은 주소: ${url}`);
  }
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await rateLimit();
    try {
      const response = await fetch(url, {
        headers: HEADERS,
        signal: AbortSignal.timeout(20000),
      });
      if (response.status === 429 || response.status >= 500) {
        lastError = new Error(`HTTP ${response.status}`);
        await sleep(800 * (attempt + 1));
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (error) {
      lastError = error;
      await sleep(400 * (attempt + 1));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("요청 실패");
}

function boardUrl(code: string, pg?: number): string {
  const page = pg && pg > 1 ? `&pg=${pg}` : "";
  return `${ORIGIN}/ko/index.php?pCode=${encodeURIComponent(code)}${page}`;
}

function parseTotalPages(html: string): number {
  const match = html.match(/<span>(\d+)<\/span>\s*Page/i);
  const pages = match ? Number(match[1]) : 1;
  return Number.isFinite(pages) && pages > 0 ? pages : 1;
}

function readItem(
  $: cheerio.CheerioAPI,
  wrap: ReturnType<cheerio.CheerioAPI>,
  code: string,
  fallbackCategory: string,
): ListItem | null {
  let href = "";
  let title = "";
  wrap.find("a[href*='mode=view']").each((_, el) => {
    const text = cleanText($(el).text());
    if (text.length > title.length) {
      title = text;
      href = $(el).attr("href") ?? href;
    }
  });
  if (!href) {
    href = wrap.find("a[href*='mode=view']").first().attr("href") ?? "";
  }
  if (!title) {
    title = cleanText(wrap.find("img[alt]").first().attr("alt") ?? "").split("첨부파일")[0] ?? "";
  }
  const idxMatch = href.match(/idx=(\d+)/);
  title = cleanText(title);
  if (!idxMatch || title.length < 2) return null;
  const date = cleanText(wrap.find(".date, .f-date").first().text()).slice(0, 10);
  const writer = cleanText(wrap.find(".writer, .f-nm").first().text()) || "신라대학교";
  const summary = cleanText(wrap.find(".pcont").first().text());
  const fullTitle = summary && !title.includes(summary.slice(0, 12)) ? title : title;
  return {
    idx: idxMatch[1],
    title: clip(fullTitle, 200),
    category: noticeCategory(wrap.find(".pcate, .f-cate").first().text(), fallbackCategory),
    writer,
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "",
    url: `${ORIGIN}/ko/index.php?pCode=${code}&mode=view&idx=${idxMatch[1]}`,
  };
}

function parseList(html: string, code: string, fallbackCategory: string): ListItem[] {
  const $ = cheerio.load(html);
  const items: ListItem[] = [];
  const seen = new Set<string>();
  const push = (item: ListItem | null) => {
    if (!item || seen.has(item.idx)) return;
    seen.add(item.idx);
    items.push(item);
  };
  $(".board-li-wrap").each((_, el) => {
    push(readItem($, $(el), code, fallbackCategory));
  });
  if (items.length === 0) {
    $("tr").each((_, el) => {
      push(readItem($, $(el), code, fallbackCategory));
    });
  }
  return items;
}

function extractArticle($: cheerio.CheerioAPI): { body: string; attachments: string[] } {
  const container = $("#boardContents");
  const attachments: string[] = [];
  $(".board-view-filelist li a").each((_, el) => {
    const name = cleanText($(el).text());
    if (name) attachments.push(name);
  });
  if (!container.length) return { body: "", attachments };
  container.find("script, style, noscript").remove();
  const alts = container
    .find("img[alt]")
    .map((_, el) => cleanText($(el).attr("alt") ?? ""))
    .get()
    .filter((alt) => alt.length > 1);
  container.find("br").replaceWith("\n");
  container.find("p, div, li, tr, h1, h2, h3, h4").each((_, el) => {
    $(el).append("\n");
  });
  const lines = container
    .text()
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const body = cleanText([...lines, ...alts].join("\n"));
  return { body, attachments };
}

function articleDocument(item: ListItem, html: string): CorpusDoc {
  const $ = cheerio.load(html);
  const titleNode = $(".board-view-title h4").first().clone();
  titleNode.find(".pcate, .split").remove();
  const title = clip(cleanText(titleNode.text()) || item.title, 200);
  const writer =
    clip(cleanText($(".board-vtopinfo .pwriter").first().text()) || item.writer, 40) ||
    "신라대학교";
  const dateText = cleanText($(".board-vtopinfo .pdate").first().text()).slice(0, 10);
  const docDate = /^\d{4}-\d{2}-\d{2}$/.test(dateText) ? dateText : item.date;
  const category = noticeCategory($(".board-view-title .pcate").first().text(), item.category);
  const extracted = extractArticle($);
  const attachmentBlock =
    extracted.attachments.length > 0
      ? `\n\n첨부파일\n${extracted.attachments.map((name) => `- ${name}`).join("\n")}`
      : "";
  const prose =
    extracted.body.length >= 20
      ? extracted.body
      : `${title}\n이 글의 상세 내용은 안내 이미지 또는 첨부파일로 제공됩니다.`;
  return {
    id: `silla-${item.url.match(/pCode=([^&]+)/)?.[1] ?? "board"}-${item.idx}`,
    title,
    category,
    body: clip(`${prose}${attachmentBlock}`, 20000),
    sourceUrl: item.url,
    writer,
    docDate: docDate || COLLECTED_ON,
  };
}

function extractPageText(html: string): string {
  const $ = cheerio.load(html);
  const container = $("#contents");
  if (!container.length) return "";
  container.find("script, style, noscript, form").remove();
  container.find("br").replaceWith("\n");
  container.find("p, div, li, tr, h1, h2, h3, h4, dt, dd").each((_, el) => {
    $(el).append("\n");
  });
  const lines = container
    .text()
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 1 && !/^화면(축소|확대|크기)/.test(line));
  const unique: string[] = [];
  for (const line of lines) {
    if (unique[unique.length - 1] === line) continue;
    unique.push(line);
  }
  return cleanText(unique.join("\n"));
}

function trimHistory(text: string): string {
  const markers = ["\n2015\n", "\n2015 ", "\n2014\n", "\n2011~2015", "\n2006~2010"];
  let cut = -1;
  for (const marker of markers) {
    const at = text.indexOf(marker, 800);
    if (at > 800 && (cut < 0 || at < cut)) cut = at;
  }
  return cut > 800 ? text.slice(0, cut).trim() : text;
}

function pageDocument(code: string, html: string): CorpusDoc | null {
  const $ = cheerio.load(html);
  const rawTitle = cleanText($("title").first().text()).replace(/&gt;/g, ">");
  const title = clip(
    rawTitle.split(/[|>]/)[0]?.trim() || `${code} 안내`,
    200,
  );
  let body = extractPageText(html);
  if (code === "history") body = trimHistory(body);
  if (body.length < 80) return null;
  if (/로그인 후 이용|권한이 없습니다/.test(body) && body.length < 200) return null;
  return {
    id: `silla-page-${code}`,
    title: title || "신라대학교 안내",
    category: pageCategory(code),
    body: clip(body, 20000),
    sourceUrl: boardUrl(code),
    writer: "신라대학교",
    docDate: COLLECTED_ON,
  };
}

async function loadSeen(): Promise<Set<string>> {
  try {
    const raw = await readFile(OUT, "utf8");
    const seen = new Set<string>();
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      const parsed = JSON.parse(line) as { id?: string };
      if (parsed.id) seen.add(parsed.id);
    }
    return seen;
  } catch {
    return new Set();
  }
}

let writeQueue: Promise<void> = Promise.resolve();

function writeDoc(doc: CorpusDoc): void {
  writeQueue = writeQueue.then(() => appendFile(OUT, `${JSON.stringify(doc)}\n`));
}

async function mapPool<T>(items: T[], worker: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  async function run(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      await worker(items[index]);
    }
  }
  await Promise.all(Array.from({ length: 4 }, () => run()));
}

async function crawlBoard(
  board: { code: string; category: string },
  seen: Set<string>,
): Promise<number> {
  const first = await fetchHtml(boardUrl(board.code));
  const pages = Math.min(parseTotalPages(first), 400);
  const pending: ListItem[] = [];
  const seenIdx = new Set<string>();

  const consume = (html: string) => {
    const items = parseList(html, board.code, board.category);
    const fresh = items.filter((item) => !seenIdx.has(item.idx));
    for (const item of fresh) seenIdx.add(item.idx);
    const dated = fresh.filter((item) => item.date);
    const keep = fresh.filter((item) => !item.date || item.date >= CUTOFF);
    pending.push(...keep.filter((item) => !seen.has(`silla-${board.code}-${item.idx}`)));
    return dated.length > 0 && dated.every((item) => item.date < CUTOFF);
  };

  let stop = consume(first);
  for (let pg = 2; pg <= pages && !stop; pg += 1) {
    const html = await fetchHtml(boardUrl(board.code, pg));
    stop = consume(html);
    if (pg % 10 === 0) {
      console.log(`${board.code} page ${pg}/${pages} queued ${pending.length}`);
    }
  }

  let saved = 0;
  await mapPool(pending, async (item) => {
    try {
      const html = await fetchHtml(item.url);
      const doc = articleDocument(item, html);
      if (doc.docDate < CUTOFF) return;
      if (seen.has(doc.id)) return;
      seen.add(doc.id);
      writeDoc(doc);
      saved += 1;
      if (saved % 50 === 0) console.log(`${board.code} saved ${saved}/${pending.length}`);
    } catch (error) {
      console.warn(`skip ${item.url}`, error instanceof Error ? error.message : error);
    }
  });
  console.log(`${board.code} done queued=${pending.length} saved=${saved}`);
  return saved;
}

async function homepageCodes(): Promise<string[]> {
  const html = await fetchHtml(`${ORIGIN}/ko/index.php`);
  return [...new Set(html.match(/pCode=([A-Za-z0-9_]+)/g)?.map((item) => item.slice(6)) ?? [])];
}

async function crawlPages(codes: string[], seen: Set<string>): Promise<number> {
  const queue = [...codes];
  const visited = new Set<string>();
  let saved = 0;
  while (queue.length > 0 && visited.size < 450) {
    const batch: string[] = [];
    while (queue.length > 0 && batch.length < 12 && visited.size + batch.length < 450) {
      const code = queue.shift();
      if (!code || visited.has(code) || SKIP_PAGES.has(code)) continue;
      visited.add(code);
      batch.push(code);
    }
    await mapPool(batch, async (code) => {
      const id = `silla-page-${code}`;
      try {
        const html = await fetchHtml(boardUrl(code));
        for (const match of html.matchAll(/pCode=([A-Za-z0-9_]+)/g)) {
          const next = match[1];
          if (!visited.has(next) && !SKIP_PAGES.has(next) && !queue.includes(next)) {
            queue.push(next);
          }
        }
        if (seen.has(id)) return;
        if (html.includes("mode=view") && (html.includes("board-li-wrap") || html.includes("f-date"))) {
          return;
        }
        const doc = pageDocument(code, html);
        if (!doc || seen.has(doc.id)) return;
        seen.add(doc.id);
        writeDoc(doc);
        saved += 1;
      } catch (error) {
        console.warn(`skip page ${code}`, error instanceof Error ? error.message : error);
      }
    });
    console.log(`pages visited ${visited.size} queued ${queue.length} saved ${saved}`);
  }
  return saved;
}

async function main(): Promise<void> {
  await mkdir("data", { recursive: true });
  const seen = await loadSeen();
  console.log(`resume with ${seen.size} docs, cutoff ${CUTOFF}`);
  let boardSaved = 0;
  for (const board of BOARDS) {
    boardSaved += await crawlBoard(board, seen);
  }
  const codes = await homepageCodes();
  const pageSaved = await crawlPages(codes, seen);
  await writeQueue;
  const raw = await readFile(OUT, "utf8");
  const docs = raw
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as CorpusDoc);
  const dates = docs.map((doc) => doc.docDate).filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)).sort();
  const ready = {
    version: `decade-${COLLECTED_ON}-${docs.length}`,
    collectedOn: COLLECTED_ON,
    cutoff: CUTOFF,
    documentCount: docs.length,
    oldest: dates[0] ?? "",
    newest: dates[dates.length - 1] ?? "",
    boardSaved,
    pageSaved,
    note: "신라대학교 공개 페이지 중 2016-11-24 이후 게시글과 본문이 있는 안내 페이지입니다. 일반·학사·장학·행사 공지 게시판에 남아 있는 가장 오래된 글은 대개 2023년 11월입니다.",
  };
  await writeFile(READY, `${JSON.stringify(ready, null, 2)}\n`);
  console.log(JSON.stringify(ready));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
