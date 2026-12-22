import * as cheerio from "cheerio";

const ORIGIN = "https://www.silla.ac.kr";

const BOARDS: Array<{ code: string; category: string }> = [
  { code: "evtboard", category: "대학생활" },
  { code: "gnotice", category: "기타" },
  { code: "bid", category: "기타" },
  { code: "anotice", category: "학사" },
  { code: "scnotice", category: "장학" },
  { code: "jobnotice", category: "대학생활" },
  { code: "datafrm", category: "학사" },
  { code: "movements", category: "학교소개" },
  { code: "saleinfo", category: "대학생활" },
  { code: "volnotice", category: "대학생활" },
  { code: "lawbd", category: "기타" },
  { code: "class0101", category: "학사" },
  { code: "councilagenda", category: "학교소개" },
  { code: "covid19", category: "대학생활" },
  { code: "othernotice", category: "캠퍼스" },
  { code: "evaluation", category: "학교소개" },
  { code: "corpNotice", category: "학교소개" },
];

export interface FreshNotice {
  id: string;
  title: string;
  category: string;
  body: string;
  sourceUrl: string;
  writer: string;
  docDate: string;
}

export interface NoticeListItem {
  id: string;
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanText(raw: string): string {
  return raw
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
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

function boardUrl(code: string, pg?: number): string {
  const page = pg && pg > 1 ? `&pg=${pg}` : "";
  return `${ORIGIN}/ko/index.php?pCode=${encodeURIComponent(code)}${page}`;
}

async function fetchHtml(url: string): Promise<string> {
  const parsed = new URL(url);
  if (parsed.origin !== ORIGIN || parsed.pathname !== "/ko/index.php") {
    throw new Error("학교 게시판 주소만 가져옵니다.");
  }
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: HEADERS,
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 429 || response.status >= 500) {
        lastError = new Error(`학교 사이트 응답 ${response.status}`);
        await sleep(400 * (attempt + 1));
        continue;
      }
      if (!response.ok) throw new Error(`학교 사이트 응답 ${response.status}`);
      return await response.text();
    } catch (error) {
      lastError = error;
      await sleep(300 * (attempt + 1));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("학교 사이트에 연결하지 못했습니다.");
}

function readItem(
  $: cheerio.CheerioAPI,
  wrap: ReturnType<cheerio.CheerioAPI>,
  code: string,
  fallbackCategory: string,
): NoticeListItem | null {
  let href = "";
  let title = "";
  wrap.find("a[href*='mode=view']").each((_, el) => {
    const text = cleanText($(el).text());
    if (text.length > title.length) {
      title = text;
      href = $(el).attr("href") ?? href;
    }
  });
  if (!href) href = wrap.find("a[href*='mode=view']").first().attr("href") ?? "";
  if (!title) {
    title = cleanText(wrap.find("img[alt]").first().attr("alt") ?? "").split("첨부파일")[0] ?? "";
  }
  const idxMatch = href.match(/idx=(\d+)/);
  title = cleanText(title);
  if (!idxMatch || title.length < 2) return null;
  const date = cleanText(wrap.find(".date, .f-date").first().text()).slice(0, 10);
  const writer = cleanText(wrap.find(".writer, .f-nm").first().text()) || "신라대학교";
  return {
    id: `silla-${code}-${idxMatch[1]}`,
    idx: idxMatch[1],
    title: clip(title, 200),
    category: noticeCategory(wrap.find(".pcate, .f-cate").first().text(), fallbackCategory),
    writer: clip(writer, 40),
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "",
    url: `${ORIGIN}/ko/index.php?pCode=${code}&mode=view&idx=${idxMatch[1]}`,
  };
}

function parseList(html: string, code: string, fallbackCategory: string): NoticeListItem[] {
  const $ = cheerio.load(html);
  const items: NoticeListItem[] = [];
  const seen = new Set<string>();
  const push = (item: NoticeListItem | null) => {
    if (!item || seen.has(item.id)) return;
    seen.add(item.id);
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

function inWindow(date: string, afterDate: string, untilDate: string): boolean {
  return date >= afterDate && date <= untilDate;
}

async function listBoard(
  board: { code: string; category: string },
  afterDate: string,
  untilDate: string,
  deadline: number,
): Promise<{ items: NoticeListItem[]; truncated: boolean }> {
  const found: NoticeListItem[] = [];
  const seen = new Set<string>();
  for (let pg = 1; pg <= 8; pg += 1) {
    if (Date.now() > deadline) return { items: found, truncated: true };
    await sleep(70);
    const html = await fetchHtml(boardUrl(board.code, pg));
    const items = parseList(html, board.code, board.category);
    if (items.length === 0) break;
    let freshDated = 0;
    let older = 0;
    for (const item of items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      if (!item.date) continue;
      freshDated += 1;
      if (item.date < afterDate) {
        older += 1;
        continue;
      }
      if (inWindow(item.date, afterDate, untilDate)) found.push(item);
    }
    if (freshDated === 0 || older === freshDated) break;
    if (pg === 8) return { items: found, truncated: true };
  }
  return { items: found, truncated: false };
}

function articleFromHtml(item: NoticeListItem, html: string): FreshNotice {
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
  const container = $("#boardContents");
  const attachments: string[] = [];
  $(".board-view-filelist li a").each((_, el) => {
    const name = cleanText($(el).text());
    if (name) attachments.push(name);
  });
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
  const bodyText = container
    .text()
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  const attachmentBlock =
    attachments.length > 0 ? `\n\n첨부파일\n${attachments.map((name) => `- ${name}`).join("\n")}` : "";
  const prose =
    bodyText.trim().length >= 20
      ? `${bodyText.trim()}${alts.length ? `\n${alts.join("\n")}` : ""}`
      : `${title}\n이 글의 상세 내용은 안내 이미지 또는 첨부파일로 제공됩니다.`;
  return {
    id: item.id,
    title,
    category,
    body: clip(`${prose}${attachmentBlock}`, 20000),
    sourceUrl: item.url,
    writer,
    docDate,
  };
}

async function mapPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  async function run(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      await worker(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
}

export async function listNoticesSince(
  afterDate: string,
  untilDate: string,
): Promise<{ items: NoticeListItem[]; truncated: boolean }> {
  const deadline = Date.now() + 35_000;
  const lists: Array<{ items: NoticeListItem[]; truncated: boolean }> = [];
  let failures = 0;
  await mapPool(BOARDS, 3, async (board) => {
    try {
      lists.push(await listBoard(board, afterDate, untilDate, deadline));
    } catch {
      failures += 1;
      lists.push({ items: [], truncated: true });
    }
  });
  if (failures === BOARDS.length) {
    throw new Error("학교 게시판에 연결하지 못했습니다.");
  }
  const byId = new Map<string, NoticeListItem>();
  let truncated = false;
  for (const list of lists) {
    if (list.truncated) truncated = true;
    for (const item of list.items) byId.set(item.id, item);
  }
  return { items: [...byId.values()], truncated };
}

export async function fetchFreshNotices(items: NoticeListItem[]): Promise<FreshNotice[]> {
  const docs: FreshNotice[] = [];
  await mapPool(items, 3, async (item) => {
    try {
      await sleep(40);
      const html = await fetchHtml(item.url);
      const doc = articleFromHtml(item, html);
      if (doc.docDate > "2000-01-01") docs.push(doc);
    } catch {
      // One missed notice should not drop the rest of the refresh.
    }
  });
  return docs;
}
