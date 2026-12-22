export interface EmbeddingsProvider {
  readonly modelName: string;
  readonly dimensions: number;
  embedDocuments(texts: string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}

const KOREAN_STOPWORDS = new Set([
  "안내",
  "공고",
  "공지",
  "알림",
  "관련",
  "대한",
  "대해",
  "및",
  "등",
  "위한",
  "위해",
  "통해",
  "경우",
  "합니다",
  "바랍니다",
  "있는",
  "하는",
  "되는",
  "있습니다",
  "입니다",
  "알려줘",
  "알려주세요",
  "궁금해요",
  "궁금합니다",
  "어떻게",
  "무엇",
  "뭐야",
  "있나요",
  "인가요",
  "되나요",
  "해주세요",
  "부탁해",
  "신라대학교",
  "신라대",
]);

const KOREAN_JOSA_PATTERN =
  /(으로부터|에서부터|에서는|에서도|에서의|으로는|으로도|에게는|에게도|한테는|까지는|부터는|에서는|에서|으로|에게|한테|까지|부터|처럼|보다|라고|이나|이며|은|는|이|가|을|를|의|에|로|과|와|도|만|께)$/;

export function tokenizeKorean(text: string): string[] {
  const normalized = text
    .toLowerCase()
    .replace(/[^0-9a-z가-힣.\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return [];

  const rawWords = normalized.split(" ");
  const tokens: string[] = [];

  for (const rawWord of rawWords) {
    const word = rawWord.replace(/^[.\-]+|[.\-]+$/g, "");
    if (!word || word.length < 2) continue;

    const stemmed =
      word.length >= 3 ? word.replace(KOREAN_JOSA_PATTERN, "") : word;
    const base = stemmed.length >= 2 ? stemmed : word;

    if (!KOREAN_STOPWORDS.has(base)) {
      tokens.push(base);
    }

    if (/[가-힣]/.test(base) && base.length >= 4) {
      for (let i = 0; i <= base.length - 2; i++) {
        const bg = base.slice(i, i + 2);
        if (!KOREAN_STOPWORDS.has(bg)) {
          tokens.push(`ng2:${bg}`);
        }
      }
      for (let i = 0; i <= base.length - 3; i++) {
        tokens.push(`ng3:${base.slice(i, i + 3)}`);
      }
    }
  }

  return tokens;
}

export function extractDisplayTerms(text: string): string[] {
  const tokens = tokenizeKorean(text);
  const terms: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    if (t.startsWith("ng2:") || t.startsWith("ng3:")) continue;
    if (!seen.has(t)) {
      seen.add(t);
      terms.push(t);
    }
  }
  return terms;
}

function fnv1aHash(str: string, seed = 2166136261): number {
  let hash = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

export function normalizeVector(vec: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return vec;
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export class KoreanHybridHashEmbeddings implements EmbeddingsProvider {
  readonly modelName = "ko-hybrid-tfidf-256d (Local Deterministic Embedder)";
  readonly dimensions: number;
  private idf: Record<string, number>;

  constructor(dimensions = 256, idf: Record<string, number> = {}) {
    this.dimensions = dimensions;
    this.idf = idf;
  }

  fitIdf(documents: string[]): Record<string, number> {
    const df = new Map<string, number>();
    const totalDocs = Math.max(documents.length, 1);

    for (const doc of documents) {
      const uniqueTokens = new Set(tokenizeKorean(doc));
      for (const token of uniqueTokens) {
        df.set(token, (df.get(token) ?? 0) + 1);
      }
    }

    const idf: Record<string, number> = {};
    for (const [token, count] of df.entries()) {
      idf[token] = Number((Math.log((totalDocs + 1) / (count + 1)) + 1).toFixed(4));
    }
    this.idf = idf;
    return idf;
  }

  getIdf(): Record<string, number> {
    return this.idf;
  }

  private vectorize(text: string): number[] {
    const tokens = tokenizeKorean(text);
    const tf = new Map<string, number>();
    for (const token of tokens) {
      tf.set(token, (tf.get(token) ?? 0) + 1);
    }

    const vec = new Array<number>(this.dimensions).fill(0);

    for (const [token, count] of tf.entries()) {
      const isNgram = token.startsWith("ng2:") || token.startsWith("ng3:");
      const baseWeight = isNgram ? 0.55 : 1.4;
      const idfWeight = this.idf[token] ?? (isNgram ? 1.0 : 1.6);
      const tfWeight = 1 + Math.log(count);
      const weight = baseWeight * tfWeight * idfWeight;

      const idx1 = fnv1aHash(token, 2166136261) % this.dimensions;
      const sign1 = fnv1aHash(token, 1315423911) % 2 === 0 ? 1 : -1;
      vec[idx1] += sign1 * weight;

      const idx2 = fnv1aHash(token, 2654435761) % this.dimensions;
      const sign2 = fnv1aHash(token, 374761393) % 2 === 0 ? 1 : -1;
      vec[idx2] += sign2 * weight * 0.5;
    }

    return normalizeVector(vec);
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    if (Object.keys(this.idf).length === 0) {
      this.fitIdf(texts);
    }
    return texts.map((t) => this.vectorize(t));
  }

  async embedQuery(text: string): Promise<number[]> {
    return this.vectorize(text);
  }
}
