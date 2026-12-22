import fs from "node:fs";
import path from "node:path";
import bundledVectorStore from "../../../data/vector-store.json";
import {
  cosineSimilarity,
  extractDisplayTerms,
  KoreanHybridHashEmbeddings,
  tokenizeKorean,
} from "./embeddings";
import type {
  Document,
  DocumentChunk,
  RetrievedChunk,
  VectorRecord,
  VectorStoreData,
  VectorStoreMetadata,
} from "./types";

export const DEFAULT_VECTOR_STORE_PATH = path.join(
  process.cwd(),
  "data",
  "vector-store.json"
);

export interface SearchOptions {
  topK?: number;
  minScore?: number;
  category?: string;
}

function hangulPieces(term: string): string[] {
  if (term.length < 4) return [];
  return [term.slice(0, 2), term.slice(-2)].filter(
    (piece) => /^[가-힣]{2}$/.test(piece),
  );
}

export class JsonVectorStore {
  private data: VectorStoreData;
  private embeddings: KoreanHybridHashEmbeddings;

  constructor(data: VectorStoreData) {
    this.data = data;
    this.embeddings = new KoreanHybridHashEmbeddings(
      data.metadata.dimensions,
      data.idf
    );
  }

  static async fromDocuments(
    documents: Document[],
    chunks: DocumentChunk[],
    options: {
      sourceUrl: string;
      chunkSize: number;
      chunkOverlap: number;
      dimensions?: number;
    }
  ): Promise<JsonVectorStore> {
    const dimensions = options.dimensions ?? 256;
    const embeddings = new KoreanHybridHashEmbeddings(dimensions);
    const texts = chunks.map((c) => c.pageContent);
    const idf = embeddings.fitIdf(texts);
    const vectors = await embeddings.embedDocuments(texts);

    const records: VectorRecord[] = chunks.map((chunk, i) => ({
      id: chunk.id,
      chunk,
      embedding: vectors[i],
      tokens: Array.from(new Set(extractDisplayTerms(chunk.pageContent))),
    }));

    const categories: Record<string, number> = {};
    for (const doc of documents) {
      categories[doc.metadata.category] =
        (categories[doc.metadata.category] ?? 0) + 1;
    }

    const totalChars = chunks.reduce((acc, c) => acc + c.rawContent.length, 0);
    const metadata: VectorStoreMetadata = {
      builtAt: new Date().toISOString(),
      sourceUrl: options.sourceUrl,
      embeddingModel: embeddings.modelName,
      dimensions,
      chunkSize: options.chunkSize,
      chunkOverlap: options.chunkOverlap,
      documentCount: documents.length,
      chunkCount: chunks.length,
      avgChunkLength: chunks.length > 0 ? Math.round(totalChars / chunks.length) : 0,
      categories,
    };

    return new JsonVectorStore({
      version: 1,
      metadata,
      idf,
      documents,
      records,
    });
  }

  static loadFromFile(filePath = DEFAULT_VECTOR_STORE_PATH): JsonVectorStore {
    const raw = fs.readFileSync(/*turbopackIgnore: true*/ filePath, "utf-8");
    const parsed = JSON.parse(raw) as VectorStoreData;
    return new JsonVectorStore(parsed);
  }

  saveToFile(filePath = DEFAULT_VECTOR_STORE_PATH): void {
    fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(filePath), { recursive: true });
    fs.writeFileSync(/*turbopackIgnore: true*/ filePath, JSON.stringify(this.data, null, 2), "utf-8");
  }

  getData(): VectorStoreData {
    return this.data;
  }

  getMetadata(): VectorStoreMetadata {
    return this.data.metadata;
  }

  getDocuments(): Document[] {
    return this.data.documents;
  }

  getRecords(): VectorRecord[] {
    return this.data.records;
  }

  async similaritySearchWithScore(
    query: string,
    options: SearchOptions = {}
  ): Promise<{ results: RetrievedChunk[]; queryTerms: string[] }> {
    const topK = Math.min(Math.max(options.topK ?? 4, 1), 12);
    const minScore = options.minScore ?? 0.05;
    const category = options.category ?? "전체";

    const queryVector = await this.embeddings.embedQuery(query);
    const queryDisplayTerms = extractDisplayTerms(query);
    const queryAllTokens = new Set(tokenizeKorean(query));
    const lowerQuery = query.toLowerCase();

    const scored: RetrievedChunk[] = [];

    for (const record of this.data.records) {
      if (
        category !== "전체" &&
        record.chunk.metadata.category !== category
      ) {
        continue;
      }

      const rawCosine = Math.max(0, cosineSimilarity(queryVector, record.embedding));

      const matchedTerms: string[] = [];
      const contentLower = record.chunk.pageContent.toLowerCase();
      const titleLower = record.chunk.metadata.title.toLowerCase();

      let weightedHits = 0;
      for (const term of queryDisplayTerms) {
        const pieces = hangulPieces(term);
        if (titleLower.includes(term)) {
          matchedTerms.push(term);
          weightedHits += 1.6;
        } else if (contentLower.includes(term) || record.tokens.includes(term)) {
          matchedTerms.push(term);
          weightedHits += 1.0;
        } else if (pieces.some((piece) => titleLower.includes(piece))) {
          matchedTerms.push(term);
          weightedHits += 1.15;
        } else if (pieces.some((piece) => contentLower.includes(piece))) {
          matchedTerms.push(term);
          weightedHits += 0.7;
        }
      }

      if (queryDisplayTerms.length === 0 && lowerQuery.length >= 2) {
        if (contentLower.includes(lowerQuery)) {
          matchedTerms.push(query.trim());
          weightedHits += 1.2;
        }
      }

      const lexicalScore =
        queryDisplayTerms.length > 0
          ? Math.min(1, weightedHits / (queryDisplayTerms.length * 1.15))
          : 0;

      // Also check n-gram token overlap when exact word stems differ
      let ngramOverlap = 0;
      if (queryAllTokens.size > 0 && matchedTerms.length === 0) {
        const recTokens = new Set(tokenizeKorean(record.chunk.pageContent));
        let hits = 0;
        for (const t of queryAllTokens) {
          if (recTokens.has(t)) hits++;
        }
        ngramOverlap = hits / queryAllTokens.size;
      }

      let titleHits = 0;
      for (const term of queryDisplayTerms) {
        const head = hangulPieces(term)[0] ?? "";
        if (titleLower.includes(term) || (head.length > 0 && titleLower.includes(head))) {
          titleHits += 1;
        }
      }
      const titleBonus =
        titleHits >= 2 ? 0.22 : titleHits === 1 ? 0.05 : 0;

      const combinedScore = Math.min(
        1,
        rawCosine * 0.68 +
          Math.max(lexicalScore, ngramOverlap * 0.5) * 0.32 +
          titleBonus,
      );

      if (combinedScore >= minScore) {
        scored.push({
          id: record.id,
          chunk: record.chunk,
          score: Number(combinedScore.toFixed(4)),
          vectorScore: Number(rawCosine.toFixed(4)),
          lexicalScore: Number(lexicalScore.toFixed(4)),
          matchedTerms: Array.from(new Set(matchedTerms)),
          embeddingPreview: record.embedding.slice(0, 12),
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);

    // Diversity guard: avoid returning 4 chunks all from the exact same notice when other strong notices exist
    const selected: RetrievedChunk[] = [];
    const perDocCount = new Map<string, number>();

    for (const item of scored) {
      const docId = item.chunk.metadata.docId;
      const count = perDocCount.get(docId) ?? 0;
      if (count >= 2 && scored.length > topK) continue;
      selected.push(item);
      perDocCount.set(docId, count + 1);
      if (selected.length >= topK) break;
    }

    if (selected.length < topK) {
      for (const item of scored) {
        if (selected.some((s) => s.id === item.id)) continue;
        selected.push(item);
        if (selected.length >= topK) break;
      }
    }

    return {
      results: selected,
      queryTerms: queryDisplayTerms,
    };
  }
}

let cachedStore: JsonVectorStore | null = null;

export function getVectorStore(): JsonVectorStore {
  if (!cachedStore) {
    cachedStore = new JsonVectorStore(
      bundledVectorStore as unknown as VectorStoreData
    );
  }
  return cachedStore;
}

export function clearVectorStoreCache(): void {
  cachedStore = null;
}
