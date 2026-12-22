import { searchCatalog } from "./catalog";
import type { RagSettings } from "./catalog";
import type { RetrievedChunk } from "./types";
import type { SearchOptions } from "./vector-store";

export interface RetrievalOutput {
  results: RetrievedChunk[];
  queryTerms: string[];
  retrievalMs: number;
  contextText: string;
  settings: RagSettings;
}

export class VectorStoreRetriever {
  async retrieve(
    query: string,
    options: SearchOptions & { maxContextChars?: number } = {}
  ): Promise<RetrievalOutput> {
    const start = performance.now();
    const { results, queryTerms, settings } = await searchCatalog(query, options);
    const retrievalMs = Math.round(performance.now() - start);

    const maxContextChars = options.maxContextChars ?? 2800;
    const contextParts: string[] = [];
    let usedChars = 0;

    results.forEach((item, index) => {
      const meta = item.chunk.metadata;
      const block = [
        `[근거 ${index + 1}] (유사도 ${(item.score * 100).toFixed(1)}%)`,
        `- 문서 제목: ${meta.title}`,
        `- 구분/등록일: ${meta.category} / ${meta.date} (${meta.writer})`,
        `- 청크 위치: ${meta.chunkIndex}/${meta.totalChunks}`,
        `- 원문 URL: ${meta.url}`,
        `- 내용:\n${item.chunk.rawContent}`,
      ].join("\n");

      if (usedChars + block.length <= maxContextChars || index === 0) {
        contextParts.push(block);
        usedChars += block.length;
      }
    });

    const contextText =
      contextParts.length > 0
        ? contextParts.join("\n\n---\n\n")
        : "검색된 관련 신라대학교 자료가 없습니다.";

    return {
      results,
      queryTerms,
      retrievalMs,
      contextText,
      settings,
    };
  }
}

export const scholarshipRetriever = new VectorStoreRetriever();
