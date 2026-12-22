/**
 * Crawl public Silla University college/department pages into the corpus.
 * Skips login portals and personal boards. Does not touch SillaNet grades.
 */
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import * as cheerio from "cheerio";

const MAIN = "https://www.silla.ac.kr";
const OUT = "data/silla-decade.jsonl";
const READY = "data/silla-decade.ready.json";
const COLLECTED_ON = "2026-12-14";
const MAX_PAGES_PER_HOST = 28;
const MAX_HOSTS = 80;

const SKIP_PCODE = /login|qna|freeboard|lostfound|opinion|survey|sitemap|search|office365|counsel|arbeit|houseagent|praise|cpslifeqna|stufaq|stucouncil/i;

interface CorpusDoc {
  id: string;
  title: string;
  category: string;
  body: string;
  sourceUrl: string;
  writer: string;
  docDate: string;
}

interface DeptTarget {
  name: string;
  url: string;
}

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; SillaUniversityRAG/1.0; +https://www.silla.ac.kr)",
  Accept: "text/html,application/xhtml+xml",
};

let nextSlot = 0;
let writeQueue: Promise<void> = Promise.resolve();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function rateLimit(): Promise<void> {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + 120;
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

function slugHost(hostname: string): string {
  return hostname.replace(/\.silla\.ac\.kr$/i, "").replace(/[^a-z0-9_-]+/gi, "-").toLowerCase();
}

function isAllowedPublicUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.endsWith("silla.ac.kr")) return false;
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    if (/login|sillanet|portal|webmail|office365/i.test(parsed.href)) return false;
    return true;
  } catch {
    return false;
  }
}

async function fetchHtml(url: string): Promise<string> {
  if (!isAllowedPublicUrl(url)) throw new Error(`허용되지 않은 주소: ${url}`);
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await rateLimit();
    try {
      const response = await fetch(url, {
        headers: HEADERS,
        redirect: "follow",
        signal: AbortSignal.timeout(25000),
      });
      if (response.status === 429 || response.status >= 500) {
        lastError = new Error(`HTTP ${response.status}`);
        await sleep(700 * (attempt + 1));
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const finalUrl = response.url;
      if (!isAllowedPublicUrl(finalUrl)) throw new Error(`리다이렉트 거부: ${finalUrl}`);
      return await response.text();
    } catch (error) {
      lastError = error;
      await sleep(350 * (attempt + 1));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("요청 실패");
}

function writeDoc(doc: CorpusDoc): void {
  writeQueue = writeQueue.then(() => appendFile(OUT, `${JSON.stringify(doc)}\n`, "utf8"));
}

async function loadSeen(): Promise<Set<string>> {
  try {
    const raw = await readFile(OUT, "utf8");
    const seen = new Set<string>();
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      const doc = JSON.parse(line) as CorpusDoc;
      seen.add(doc.id);
      seen.add(doc.sourceUrl);
    }
    return seen;
  } catch {
    return new Set();
  }
}

function extractMainText(html: string): string {
  const $ = cheerio.load(html);
  const picks = ["#contents", "#boardContents", ".contents", "main", "#content", ".sub-content"];
  let container = $();
  for (const sel of picks) {
    const found = $(sel).first();
    if (found.length) {
      container = found;
      break;
    }
  }
  if (!container.length) container = $("body");
  container.find("script, style, noscript, form, nav, header, footer, .gnb, .lnb, .sitemap").remove();
  container.find("br").replaceWith("\n");
  container.find("p, div, li, tr, h1, h2, h3, h4, dt, dd").each((_, el) => {
    $(el).append("\n");
  });
  const lines = container
    .text()
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 1 && !/^화면(축소|확대|크기)/.test(line) && !/^copyright/i.test(line));
  const unique: string[] = [];
  for (const line of lines) {
    if (unique[unique.length - 1] === line) continue;
    unique.push(line);
  }
  return cleanText(unique.join("\n"));
}

function pageTitle(html: string, fallback: string): string {
  const $ = cheerio.load(html);
  const h =
    cleanText($("#contents h3, #contents h2, .page-title, .board-view-title h4").first().text()) ||
    cleanText($("title").first().text().split("|")[0] ?? "");
  return clip(h || fallback, 200);
}

function discoverDeptTargets(html: string): DeptTarget[] {
  const $ = cheerio.load(html);
  const map = new Map<string, DeptTarget>();
  $("a[href]").each((_, el) => {
    const name = cleanText($(el).text());
    let href = ($(el).attr("href") ?? "").trim();
    if (!name || name.length > 40) return;
    if (!/학과|학부|전공|대학|대학원/.test(name)) return;
    if (href.startsWith("//")) href = `https:${href}`;
    if (href.startsWith("/")) href = `${MAIN}${href}`;
    if (!/^https?:\/\//i.test(href)) return;
    try {
      const u = new URL(href);
      if (!u.hostname.endsWith("silla.ac.kr")) return;
      // Prefer department subdomains; also keep main-site college pages.
      const key = `${u.hostname}${u.pathname}?${u.searchParams.get("pCode") ?? ""}`;
      if (!map.has(key)) map.set(key, { name, url: u.origin + u.pathname + u.search });
    } catch {
      /* ignore */
    }
  });
  return [...map.values()];
}

function discoverInternalPages(baseUrl: string, html: string): string[] {
  const base = new URL(baseUrl);
  const found = new Set<string>();
  found.add(baseUrl.split("#")[0]);
  const $ = cheerio.load(html);
  $("a[href]").each((_, el) => {
    let href = ($(el).attr("href") ?? "").trim();
    if (!href || href.startsWith("mailto:") || href.startsWith("javascript:")) return;
    if (href.startsWith("//")) href = `${base.protocol}${href}`;
    let absolute: URL;
    try {
      absolute = new URL(href, base);
    } catch {
      return;
    }
    if (absolute.hostname !== base.hostname) return;
    if (SKIP_PCODE.test(absolute.href)) return;
    if (/\.(pdf|hwp|hwpx|docx?|xlsx?|pptx?|zip|jpg|jpeg|png|gif|css|js)$/i.test(absolute.pathname)) {
      return;
    }
    // Keep content pages: pCode, index paths, short paths
    const useful =
      absolute.searchParams.has("pCode") ||
      /index\.php/i.test(absolute.pathname) ||
      absolute.pathname.replace(/\/$/, "").split("/").filter(Boolean).length <= 2;
    if (!useful) return;
    found.add(absolute.origin + absolute.pathname + absolute.search);
  });
  return [...found].slice(0, MAX_PAGES_PER_HOST);
}

function docIdFor(url: string): string {
  const u = new URL(url);
  const host = slugHost(u.hostname);
  const fromPath = u.pathname.replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "");
  const code = u.searchParams.get("pCode") ?? (fromPath || "home");
  return `silla-dept-${host}-${code}`.slice(0, 180);
}

async function crawlOnePage(
  url: string,
  deptName: string,
  seen: Set<string>,
): Promise<CorpusDoc | null> {
  const id = docIdFor(url);
  if (seen.has(id) || seen.has(url)) return null;
  const html = await fetchHtml(url);
  // Skip board list shells without prose
  if (/mode=view/.test(html) && /board-li-wrap|f-date/.test(html) && !/#boardContents/.test(html)) {
    return null;
  }
  const body = extractMainText(html);
  if (body.length < 80) return null;
  const title = pageTitle(html, deptName);
  const doc: CorpusDoc = {
    id,
    title: title.includes(deptName) ? title : `${deptName} · ${title}`,
    category: "학교소개",
    body: clip(`${deptName}\n${body}`, 20000),
    sourceUrl: url,
    writer: "신라대학교",
    docDate: COLLECTED_ON,
  };
  seen.add(id);
  seen.add(url);
  writeDoc(doc);
  return doc;
}

async function crawlHost(target: DeptTarget, seen: Set<string>): Promise<number> {
  let saved = 0;
  if (SKIP_PCODE.test(target.url)) {
    console.log(`skip personal/board host ${target.url}`);
    return 0;
  }
  let seedHtml: string;
  try {
    seedHtml = await fetchHtml(target.url);
  } catch (error) {
    console.warn(`skip host ${target.url}`, error instanceof Error ? error.message : error);
    return 0;
  }
  const pages = discoverInternalPages(target.url, seedHtml);
  console.log(`host ${target.name} ${target.url} pages=${pages.length}`);
  for (const page of pages) {
    try {
      const doc = await crawlOnePage(page, target.name, seen);
      if (doc) {
        saved += 1;
        if (saved % 10 === 0) console.log(`  saved ${saved} @ ${target.name}`);
      }
    } catch (error) {
      console.warn(`  skip ${page}`, error instanceof Error ? error.message : error);
    }
  }
  return saved;
}

async function main(): Promise<void> {
  await mkdir("data", { recursive: true });
  const seen = await loadSeen();
  console.log(`resume with ${seen.size} seen keys`);

  const listingHtml = await fetchHtml(`${MAIN}/ko/index.php?pCode=univ2026`);
  const fromListing = discoverDeptTargets(listingHtml);
  const extras: DeptTarget[] = [
    { name: "대학 목록", url: `${MAIN}/ko/index.php?pCode=linkuniv` },
    { name: "대학원 목록", url: `${MAIN}/ko/index.php?pCode=linkgraduate` },
    { name: "항공대학", url: `${MAIN}/ko/index.php?pCode=uni01` },
    { name: "보건복지대학", url: `${MAIN}/ko/index.php?pCode=uni02` },
    { name: "사범대학", url: `${MAIN}/ko/index.php?pCode=uni03` },
    { name: "인문사회과학대학", url: `${MAIN}/ko/index.php?pCode=uni04` },
    { name: "디자인대학", url: `${MAIN}/ko/index.php?pCode=uni05` },
    { name: "산학협력학부", url: `${MAIN}/ko/index.php?pCode=uni09` },
    { name: "생활과학대학", url: `${MAIN}/ko/index.php?pCode=uni13` },
  ];

  const byHost = new Map<string, DeptTarget>();
  for (const item of [...fromListing, ...extras]) {
    try {
      const host = new URL(item.url).hostname;
      // One crawl root per host (prefer first named dept)
      if (!byHost.has(host) || host === "www.silla.ac.kr") {
        if (host === "www.silla.ac.kr") {
          byHost.set(`${host}|${item.url}`, item);
        } else {
          byHost.set(host, item);
        }
      }
    } catch {
      /* ignore */
    }
  }

  const targets = [...byHost.values()].slice(0, MAX_HOSTS);
  console.log(`targets ${targets.length}`);

  let saved = 0;
  for (const target of targets) {
    saved += await crawlHost(target, seen);
  }
  await writeQueue;

  const raw = await readFile(OUT, "utf8");
  const docs = raw
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as CorpusDoc);
  const dates = docs
    .map((doc) => doc.docDate)
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort();
  const deptCount = docs.filter((doc) => doc.id.startsWith("silla-dept-")).length;
  const ready = {
    version: `decade-${COLLECTED_ON}-${docs.length}`,
    collectedOn: COLLECTED_ON,
    cutoff: "2016-11-24",
    documentCount: docs.length,
    oldest: dates[0] ?? "",
    newest: dates[dates.length - 1] ?? "",
    departmentPages: deptCount,
    departmentSavedThisRun: saved,
    note: "신라대학교 공개 게시판·안내 + 공개 단과대학/학과 홈페이지입니다. 일반 공지는 대개 최근 약 3년만 남아 있고, 입찰 등은 2016년까지 포함합니다. 개인 게시판·신라넷 성적/학적 정보는 포함하지 않습니다.",
  };
  await writeFile(READY, `${JSON.stringify(ready, null, 2)}\n`);
  console.log(JSON.stringify(ready));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
