import type { Document, DocumentChunk } from "./types";

export interface TextSplitterOptions {
  chunkSize?: number;
  chunkOverlap?: number;
  separators?: string[];
  includeContextualHeader?: boolean;
}

const DEFAULT_SEPARATORS = ["\n\n", "\n", ". ", " ", ""];

export class RecursiveCharacterTextSplitter {
  readonly chunkSize: number;
  readonly chunkOverlap: number;
  readonly separators: string[];
  readonly includeContextualHeader: boolean;

  constructor(options: TextSplitterOptions = {}) {
    this.chunkSize = Math.max(options.chunkSize ?? 520, 120);
    this.chunkOverlap = Math.min(
      Math.max(options.chunkOverlap ?? 100, 0),
      Math.floor(this.chunkSize / 2)
    );
    this.separators = options.separators ?? DEFAULT_SEPARATORS;
    this.includeContextualHeader = options.includeContextualHeader ?? true;
  }

  splitText(text: string): string[] {
    const cleaned = text.trim();
    if (!cleaned) return [];
    if (cleaned.length <= this.chunkSize) return [cleaned];

    return this.recursiveSplit(cleaned, this.separators);
  }

  private recursiveSplit(text: string, separators: string[]): string[] {
    if (text.length <= this.chunkSize) {
      return [text.trim()].filter(Boolean);
    }

    let separator = separators[separators.length - 1] ?? "";
    let nextSeparators: string[] = [];

    for (let i = 0; i < separators.length; i++) {
      const candidate = separators[i];
      if (candidate === "") {
        separator = "";
        nextSeparators = [];
        break;
      }
      if (text.includes(candidate)) {
        separator = candidate;
        nextSeparators = separators.slice(i + 1);
        break;
      }
    }

    const rawSplits =
      separator === "" ? Array.from(text) : text.split(separator);

    const goodSplits: string[] = [];
    const finalChunks: string[] = [];

    for (const part of rawSplits) {
      if (part.length < this.chunkSize) {
        goodSplits.push(part);
      } else {
        if (goodSplits.length > 0) {
          finalChunks.push(...this.mergeSplits(goodSplits, separator));
          goodSplits.length = 0;
        }
        if (nextSeparators.length === 0) {
          for (
            let start = 0;
            start < part.length;
            start += Math.max(1, this.chunkSize - this.chunkOverlap)
          ) {
            finalChunks.push(part.slice(start, start + this.chunkSize).trim());
          }
        } else {
          finalChunks.push(...this.recursiveSplit(part, nextSeparators));
        }
      }
    }

    if (goodSplits.length > 0) {
      finalChunks.push(...this.mergeSplits(goodSplits, separator));
    }

    return finalChunks.filter((c) => c.length > 0);
  }

  private mergeSplits(splits: string[], separator: string): string[] {
    const docs: string[] = [];
    const current: string[] = [];
    let total = 0;
    const sepLen = separator.length;

    for (const split of splits) {
      const pieceLen = split.length;
      const projected =
        total + pieceLen + (current.length > 0 ? sepLen : 0);

      if (projected > this.chunkSize && current.length > 0) {
        const joined = current.join(separator).trim();
        if (joined) docs.push(joined);

        while (
          total > this.chunkOverlap ||
          (total + pieceLen + (current.length > 0 ? sepLen : 0) >
            this.chunkSize &&
            total > 0)
        ) {
          const removed = current.shift() ?? "";
          total -= removed.length + (current.length > 0 ? sepLen : 0);
        }
      }

      current.push(split);
      total += pieceLen + (current.length > 1 ? sepLen : 0);
    }

    const remaining = current.join(separator).trim();
    if (remaining) docs.push(remaining);

    return docs;
  }

  splitDocuments(documents: Document[]): DocumentChunk[] {
    const allChunks: DocumentChunk[] = [];

    for (const doc of documents) {
      const pieces = this.splitText(doc.pageContent);
      const totalChunks = Math.max(pieces.length, 1);
      let cursor = 0;

      pieces.forEach((rawContent, idx) => {
        const foundAt = doc.pageContent.indexOf(
          rawContent.slice(0, Math.min(30, rawContent.length)),
          Math.max(0, cursor - this.chunkOverlap)
        );
        const charStart = foundAt >= 0 ? foundAt : cursor;
        const charEnd = charStart + rawContent.length;
        cursor = charEnd;

        const header = `[${doc.metadata.category}] ${doc.metadata.title} (${doc.metadata.date} · ${doc.metadata.writer})\n`;
        const pageContent = this.includeContextualHeader
          ? `${header}${rawContent}`
          : rawContent;

        allChunks.push({
          id: `${doc.id}#chunk-${idx + 1}`,
          pageContent,
          rawContent,
          metadata: {
            ...doc.metadata,
            docId: doc.id,
            chunkIndex: idx + 1,
            totalChunks,
            charStart,
            charEnd,
            charLength: rawContent.length,
          },
        });
      });
    }

    return allChunks;
  }
}
