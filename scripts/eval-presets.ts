import { writeFile } from "node:fs/promises";
import { searchCatalog } from "../src/lib/rag/catalog";

type Case = { q: string; must: string[]; name: string };

const cases: Case[] = [
  {
    name: "주소·전화",
    q: "신라대학교 주소와 대표 전화번호는?",
    must: ["백양대로", "051-999-5000", "괘법"],
  },
  {
    name: "건학이념",
    q: "신라대학교 건학이념과 교훈을 알려줘",
    must: ["건학", "교훈", "이념"],
  },
  {
    name: "컴퓨터공학과",
    q: "컴퓨터공학과 인사말과 소개",
    must: ["컴퓨터공학", "S/W", "엔지니어", "전자계산"],
  },
  {
    name: "국가장학",
    q: "국가장학금 신청 안내",
    must: ["국가장학", "장학"],
  },
  {
    name: "오시는 길",
    q: "부산역에서 신라대학교 오는 방법",
    must: ["버스", "부산역", "사상", "지하철", "오시는"],
  },
  {
    name: "생활관",
    q: "생활관 기숙사 안내",
    must: ["생활관", "기숙사"],
  },
  {
    name: "간호학과",
    q: "간호학과 소개",
    must: ["간호"],
  },
  {
    name: "경영학과",
    q: "경영학과 소개",
    must: ["경영"],
  },
];

function hit(text: string, must: string[]): boolean {
  const t = text.toLowerCase();
  return must.some((m) => t.includes(m.toLowerCase()));
}

async function evalTopK(topK: number) {
  let ok = 0;
  const details: Array<{
    name: string;
    success: boolean;
    topTitle?: string;
    topScore?: number;
  }> = [];
  for (const c of cases) {
    const { results } = await searchCatalog(c.q, { topK, minScore: 0.05 });
    const blob = results
      .map((r) => `${r.chunk.metadata.title}\n${r.chunk.pageContent}`)
      .join("\n");
    const success = hit(blob, c.must);
    if (success) ok += 1;
    details.push({
      name: c.name,
      success,
      topTitle: results[0]?.chunk.metadata.title,
      topScore: results[0]?.score,
    });
  }
  return {
    label: topK === 4 ? "OpenAI GPT 예제/관례 (Top-K 4)" : "신라대 맞춤 (Top-K 6)",
    topK,
    accuracy: ok / cases.length,
    ok,
    total: cases.length,
    details,
  };
}

async function main() {
  const gpt = await evalTopK(4);
  const silla = await evalTopK(6);
  const report = {
    collectedOn: new Date().toISOString().slice(0, 10),
    method:
      "질문 8개에 대해 Top-K 검색 결과(제목+본문)에 기대 키워드가 하나라도 포함되면 성공으로 집계한 검색 적중률(hit@K).",
    gpt,
    silla,
  };
  await writeFile("data/preset-eval.json", `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
