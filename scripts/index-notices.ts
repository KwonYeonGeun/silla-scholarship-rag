import fs from "node:fs";
import path from "node:path";
import {
  SILLA_NOTICE_LIST_URL,
  SillaNoticeDocumentLoader,
} from "../src/lib/rag/loader";
import { RecursiveCharacterTextSplitter } from "../src/lib/rag/splitter";
import {
  DEFAULT_VECTOR_STORE_PATH,
  JsonVectorStore,
} from "../src/lib/rag/vector-store";

async function main() {
  const pages = Number(process.env.INDEX_PAGES ?? 2);
  const maxDocuments = Number(process.env.INDEX_MAX_DOCS ?? 26);
  const chunkSize = Number(process.env.CHUNK_SIZE ?? 520);
  const chunkOverlap = Number(process.env.CHUNK_OVERLAP ?? 100);

  console.log("=======================================================");
  console.log("  [1단계 Offline Indexing] 신라대학교 장학공지 RAG 색인");
  console.log("=======================================================\n");

  console.log(`(1) Load: ${SILLA_NOTICE_LIST_URL} (pages=${pages}, max=${maxDocuments})`);
  const loader = new SillaNoticeDocumentLoader({
    pages,
    maxDocuments,
    delayMs: 100,
  });
  const documents = await loader.load();
  console.log(`    -> 수집 완료: ${documents.length}건의 장학공지\n`);

  if (documents.length === 0) {
    throw new Error("수집된 장학공지가 없습니다. 네트워크 연결을 확인하세요.");
  }

  const rawPath = path.join(process.cwd(), "data", "raw-notices.json");
  fs.mkdirSync(path.dirname(rawPath), { recursive: true });
  fs.writeFileSync(rawPath, JSON.stringify(documents, null, 2), "utf-8");

  console.log(
    `(2) Split: RecursiveCharacterTextSplitter (chunkSize=${chunkSize}, chunkOverlap=${chunkOverlap})`
  );
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize,
    chunkOverlap,
    includeContextualHeader: true,
  });
  const chunks = splitter.splitDocuments(documents);
  const avgLen = Math.round(
    chunks.reduce((sum, c) => sum + c.rawContent.length, 0) / chunks.length
  );
  console.log(
    `    -> 분할 완료: ${chunks.length}개 청크 (평균 길이 ${avgLen}자)\n`
  );

  console.log("(3) Embedding: 256차원 한국어 하이브리드 밀집 벡터 생성 중...");
  const vectorStore = await JsonVectorStore.fromDocuments(documents, chunks, {
    sourceUrl: SILLA_NOTICE_LIST_URL,
    chunkSize,
    chunkOverlap,
    dimensions: 256,
  });
  const meta = vectorStore.getMetadata();
  console.log(
    `    -> 임베딩 완료: ${meta.chunkCount}개 벡터 (${meta.dimensions}차원, ${meta.embeddingModel})\n`
  );

  console.log(`(4) Store: Vector DB 저장 -> ${DEFAULT_VECTOR_STORE_PATH}`);
  vectorStore.saveToFile(DEFAULT_VECTOR_STORE_PATH);

  console.log("\n[인덱싱 요약]");
  console.log(`- 공지 수: ${meta.documentCount}건`);
  console.log(`- 청크 수: ${meta.chunkCount}개`);
  console.log(`- 카테고리별 분포:`, meta.categories);
  console.log("\n[상위 5개 수집 공지]");
  for (const doc of documents.slice(0, 5)) {
    console.log(
      `  • [${doc.metadata.category}] ${doc.metadata.title} (${doc.metadata.date}) - ${doc.pageContent.length}자`
    );
  }
}

main().catch((err) => {
  console.error("인덱싱 실패:", err);
  process.exit(1);
});
