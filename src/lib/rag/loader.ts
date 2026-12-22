import * as cheerio from "cheerio";
import type { Document, NoticeAttachment, NoticeCategory } from "./types";

export const SILLA_ORIGIN = "https://www.silla.ac.kr";
export const SILLA_NOTICE_LIST_URL = `${SILLA_ORIGIN}/ko/index.php?pCode=scnotice`;

export interface LoaderOptions {
  pages?: number;
  maxDocuments?: number;
  delayMs?: number;
}

interface NoticeListItem {
  idx: string;
  title: string;
  category: NoticeCategory;
  writer: string;
  date: string;
  views?: number;
  isPinned: boolean;
}

function normalizeCategory(raw: string): NoticeCategory {
  const cleaned = raw.trim();
  if (cleaned.includes("국가")) return "국가장학";
  if (cleaned.includes("교내")) return "교내장학";
  if (cleaned.includes("외부")) return "외부장학";
  return "기타";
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractBoardText($: cheerio.CheerioAPI): string {
  const container = $("#boardContents");
  if (!container.length) return "";

  container.find("script, style, noscript").remove();
  container.find("br").replaceWith("\n");
  container.find("p, div, li, tr, h1, h2, h3, h4, h5, h6").each((_, el) => {
    $(el).append("\n");
  });
  container.find("td, th").each((_, el) => {
    $(el).append(" | ");
  });

  const rawText = container.text();
  const lines = rawText
    .split("\n")
    .map((line) =>
      line
        .replace(/\u00a0/g, " ")
        .replace(/\s*\|\s*$/g, "")
        .replace(/^\s*\|\s*/g, "")
        .replace(/[ \t]{2,}/g, " ")
        .trim()
    )
    .filter((line) => line.length > 0);

  return cleanText(lines.join("\n"));
}

export class SillaNoticeDocumentLoader {
  private readonly pages: number;
  private readonly maxDocuments: number;
  private readonly delayMs: number;

  constructor(options: LoaderOptions = {}) {
    this.pages = Math.min(Math.max(options.pages ?? 2, 1), 5);
    this.maxDocuments = Math.min(Math.max(options.maxDocuments ?? 28, 1), 50);
    this.delayMs = options.delayMs ?? 120;
  }

  private async fetchHtml(url: string): Promise<string> {
    if (!url.startsWith(`${SILLA_ORIGIN}/ko/index.php?`)) {
      throw new Error("Disallowed target URL for SillaNoticeDocumentLoader");
    }
    const response = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; SillaScholarshipRAG/1.0; +https://www.silla.ac.kr)",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} while fetching ${url}`);
    }
    return await response.text();
  }

  private parseListPage(html: string): NoticeListItem[] {
    const $ = cheerio.load(html);
    const items: NoticeListItem[] = [];

    $(".board-li-wrap").each((_, el) => {
      const wrap = $(el);
      const anchor = wrap.find(".ptitle a[href*='mode=view']").first();
      const href = anchor.attr("href") ?? "";
      const idxMatch = href.match(/idx=(\d+)/);
      if (!idxMatch) return;

      const idx = idxMatch[1];
      const title = cleanText(anchor.text());
      const category = normalizeCategory(wrap.find(".pcate").first().text());
      const writer = cleanText(wrap.find(".writer").first().text()) || "학생팀";
      const date = cleanText(wrap.find(".date").first().text()) || "";
      const viewsRaw = wrap.find(".read .num").first().text().replace(/,/g, "");
      const views = /^\d+$/.test(viewsRaw.trim())
        ? Number(viewsRaw.trim())
        : undefined;
      const pnum = cleanText(wrap.find(".pnum").first().text());
      const isPinned = pnum === "" || !/^\d+$/.test(pnum);

      if (title) {
        items.push({ idx, title, category, writer, date, views, isPinned });
      }
    });

    return items;
  }

  private async loadSingleNotice(item: NoticeListItem): Promise<Document | null> {
    if (!/^\d+$/.test(item.idx)) return null;
    const url = `${SILLA_ORIGIN}/ko/index.php?pCode=scnotice&mode=view&idx=${item.idx}`;
    const html = await this.fetchHtml(url);
    const $ = cheerio.load(html);

    const titleNode = $(".board-view-title h4").first().clone();
    titleNode.find(".pcate, .split").remove();
    const detailTitle = cleanText(titleNode.text()) || item.title;
    const detailCategory =
      normalizeCategory($(".board-view-title .pcate").first().text()) ||
      item.category;
    const detailWriter =
      cleanText($(".board-vtopinfo .pwriter").first().text()) || item.writer;
    const detailDate =
      cleanText($(".board-vtopinfo .pdate").first().text()).slice(0, 10) ||
      item.date;
    const viewsRaw = $(".board-vhit .ptxt").first().text().replace(/,/g, "");
    const views = /^\d+$/.test(viewsRaw.trim())
      ? Number(viewsRaw.trim())
      : item.views;

    const attachments: NoticeAttachment[] = [];
    $(".board-view-filelist li a").each((_, el) => {
      const href = $(el).attr("href") ?? "";
      const name = cleanText($(el).text());
      if (name && href.startsWith("/ko/index.php?")) {
        attachments.push({
          name,
          url: `${SILLA_ORIGIN}${href}`,
        });
      }
    });

    const bodyText = extractBoardText($);
    const attachmentSummary =
      attachments.length > 0
        ? `\n\n[첨부파일]\n${attachments.map((a) => `- ${a.name}`).join("\n")}`
        : "";

    const contentBody =
      bodyText.length >= 20
        ? bodyText
        : `본 공지는 첨부파일 또는 안내 이미지를 통해 상세 내용을 제공하고 있습니다. 제목: ${detailTitle}`;

    const pageContent = `${contentBody}${attachmentSummary}`.trim();

    return {
      id: `silla-scnotice-${item.idx}`,
      pageContent,
      metadata: {
        idx: item.idx,
        title: detailTitle,
        category: detailCategory,
        writer: detailWriter,
        date: detailDate,
        views,
        url,
        attachments,
        isPinned: item.isPinned,
      },
    };
  }

  async load(): Promise<Document[]> {
    const seen = new Map<string, NoticeListItem>();

    for (let pg = 1; pg <= this.pages; pg++) {
      const listUrl = `${SILLA_NOTICE_LIST_URL}&pg=${pg}`;
      const html = await this.fetchHtml(listUrl);
      const parsed = this.parseListPage(html);
      for (const item of parsed) {
        if (!seen.has(item.idx)) {
          seen.set(item.idx, item);
        }
      }
      if (seen.size >= this.maxDocuments) break;
      if (this.delayMs > 0) await sleep(this.delayMs);
    }

    const targets = Array.from(seen.values()).slice(0, this.maxDocuments);
    const documents: Document[] = [];

    for (const item of targets) {
      try {
        const doc = await this.loadSingleNotice(item);
        if (doc) documents.push(doc);
      } catch {
        // Skip individual notice fetch failures so batch indexing remains resilient
      }
      if (this.delayMs > 0) await sleep(this.delayMs);
    }

    return documents;
  }
}
