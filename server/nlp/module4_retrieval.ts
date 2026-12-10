import { getDb, listLegalKnowledgeWithEmbeddings } from '../db.ts';
import { GEMINI_EMBEDDING_MODEL, getGeminiClient } from './geminiClient.ts';
import { cosineSimilarity, extractCharNgrams, tokenizeChineseLegal } from './tokenizer.ts';
import type { RetrievalHit, TestCaseResult } from '../../src/shared/types.ts';

export interface RetrievalOptions {
  mode?: 'bm25' | 'semantic' | 'hybrid';
  topK?: number;
  k1?: number;
  b?: number;
  rrfAlpha?: number; // Weight of semantic vs BM25 in weighted RRF (0 = pure BM25, 1 = pure semantic)
  customWords?: string[];
  useLiveEmbedding?: boolean;
}

export interface RetrievalResponse {
  query: string;
  query_tokens: string[];
  mode: 'bm25' | 'semantic' | 'hybrid';
  semantic_backend: 'gemini-embedding' | 'tfidf-cosine';
  params: { topK: number; k1: number; b: number; rrfAlpha: number };
  hits: RetrievalHit[];
  latency_ms: number;
  notice?: string;
}

/**
 * Compute and persist Gemini embeddings for all legal knowledge items missing vectors.
 */
export async function syncKnowledgeEmbeddings(): Promise<{
  indexed_count: number;
  total_count: number;
  model: string;
}> {
  const ai = getGeminiClient();
  const db = getDb();
  const items = listLegalKnowledgeWithEmbeddings();
  const missing = items.filter((item) => !item.has_embedding);

  if (missing.length === 0) {
    return {
      indexed_count: 0,
      total_count: items.length,
      model: GEMINI_EMBEDDING_MODEL,
    };
  }

  const texts = missing.map(
    (item) => `${item.code} ${item.title} ${item.keywords.join(' ')} ${item.content}`
  );
  const response = await ai.models.embedContent({
    model: GEMINI_EMBEDDING_MODEL,
    contents: texts,
  });

  const embeddings = response.embeddings ?? [];
  const updateStmt = db.prepare('UPDATE legal_knowledge SET embedding_json = ? WHERE id = ?');

  let updated = 0;
  const tx = db.transaction(() => {
    for (let i = 0; i < missing.length; i++) {
      const vec = embeddings[i]?.values;
      if (Array.isArray(vec) && vec.length > 0) {
        updateStmt.run(JSON.stringify(vec), missing[i].id);
        updated++;
      }
    }
  });
  tx();

  return {
    indexed_count: updated,
    total_count: items.length,
    model: GEMINI_EMBEDDING_MODEL,
  };
}

/**
 * Classic BM25 scoring over the Chinese legal knowledge corpus.
 */
function computeBm25Scores(
  queryTokens: string[],
  docsTokens: string[][],
  k1: number,
  b: number
): { scores: number[]; matchedTermsPerDoc: string[][] } {
  const N = docsTokens.length;
  if (N === 0 || queryTokens.length === 0) {
    return { scores: docsTokens.map(() => 0), matchedTermsPerDoc: docsTokens.map(() => []) };
  }

  const avgdl = docsTokens.reduce((s, d) => s + d.length, 0) / N;
  const df = new Map<string, number>();

  for (const tokens of docsTokens) {
    const unique = new Set(tokens);
    for (const t of unique) {
      df.set(t, (df.get(t) ?? 0) + 1);
    }
  }

  const scores: number[] = [];
  const matchedTermsPerDoc: string[][] = [];

  for (const docTokens of docsTokens) {
    const dl = docTokens.length;
    const tf = new Map<string, number>();
    for (const t of docTokens) {
      tf.set(t, (tf.get(t) ?? 0) + 1);
    }

    let score = 0;
    const matched = new Set<string>();

    for (const qt of queryTokens) {
      const freq = tf.get(qt) ?? 0;
      if (freq === 0) continue;
      matched.add(qt);
      const n_qi = df.get(qt) ?? 0;
      const idf = Math.log((N - n_qi + 0.5) / (n_qi + 0.5) + 1);
      const tfPart = (freq * (k1 + 1)) / (freq + k1 * (1 - b + b * (dl / Math.max(1, avgdl))));
      score += idf * tfPart;
    }

    scores.push(score);
    matchedTermsPerDoc.push(Array.from(matched));
  }

  return { scores, matchedTermsPerDoc };
}

/**
 * Character 2-gram + legal synonym expanded TF-IDF cosine vector similarity
 * (used when dense Gemini embeddings haven't been indexed yet or for fast offline benchmarking).
 */
const LEGAL_SYNONYM_GROUPS: string[][] = [
  ['房东', '出租人', '出租方'],
  ['租客', '承租人', '承租方'],
  ['赶人', '提前收回', '单方解除', '无条件搬离', '驱逐'],
  ['扣押金', '克扣押金', '没收押金', '押金概不退还', '押金'],
  ['赔钱', '违约金', '赔偿损失', '高额违约金', '过分高于'],
  ['离职', '跳槽', '竞业限制', '经济补偿'],
  ['代码', '源代码', '知识产权', '著作权', '通用组件', '背景知识产权'],
  ['打官司', '起诉', '诉讼', '管辖法院', '协议管辖', '仲裁'],
  ['修房子', '漏水', '维修义务', '维修费用', '自然老化'],
  ['霸王条款', '格式条款无效', '显失公平', '免责条款'],
];

function expandQuerySynonyms(text: string): string {
  let expanded = text;
  for (const group of LEGAL_SYNONYM_GROUPS) {
    if (group.some((term) => text.includes(term))) {
      expanded += ' ' + group.join(' ');
    }
  }
  return expanded;
}

function computeTfIdfSemanticCosine(query: string, docsText: string[]): number[] {
  const expandedQuery = expandQuerySynonyms(query);
  const allTexts = [...docsText, expandedQuery];
  const featureLists = allTexts.map((t) => [
    ...tokenizeChineseLegal(t, { removeStopwords: true }),
    ...extractCharNgrams(t),
  ]);

  const df = new Map<string, number>();
  for (const feats of featureLists) {
    const uniq = new Set(feats);
    for (const f of uniq) {
      df.set(f, (df.get(f) ?? 0) + 1);
    }
  }

  const N = allTexts.length;
  const vocab = Array.from(df.keys());
  const vocabIndex = new Map<string, number>();
  vocab.forEach((v, idx) => vocabIndex.set(v, idx));

  const toVec = (feats: string[]): number[] => {
    const vec = new Array<number>(vocab.length).fill(0);
    const tf = new Map<string, number>();
    for (const f of feats) tf.set(f, (tf.get(f) ?? 0) + 1);
    for (const [term, count] of tf.entries()) {
      const idx = vocabIndex.get(term);
      if (idx !== undefined) {
        const idf = Math.log((N + 1) / ((df.get(term) ?? 1) + 1)) + 1;
        vec[idx] = (1 + Math.log(count)) * idf;
      }
    }
    return vec;
  };

  const queryVec = toVec(featureLists[featureLists.length - 1]);
  return docsText.map((_d, i) => cosineSimilarity(queryVec, toVec(featureLists[i])));
}

/**
 * Execute Hybrid Retrieval (BM25 + Semantic Vector + Weighted RRF) against SQLite legal_knowledge.
 */
export async function retrieveLegalKnowledge(
  query: string,
  options: RetrievalOptions = {}
): Promise<RetrievalResponse> {
  const t0 = performance.now();
  const mode = options.mode ?? 'hybrid';
  const topK = Math.max(1, Math.min(12, Number(options.topK) || 5));
  const k1 = Math.max(0.2, Math.min(3.0, Number(options.k1) || 1.5));
  const b = Math.max(0.0, Math.min(1.0, Number(options.b) ?? 0.75));
  const rrfAlpha = Math.max(0.0, Math.min(1.0, Number(options.rrfAlpha) ?? 0.55));
  const customWords = options.customWords ?? [];

  const trimmedQuery = (query || '').trim();
  const queryTokens = tokenizeChineseLegal(trimmedQuery, {
    customWords,
    removeStopwords: true,
  });

  if (!trimmedQuery || queryTokens.length === 0) {
    return {
      query: trimmedQuery,
      query_tokens: [],
      mode,
      semantic_backend: 'tfidf-cosine',
      params: { topK, k1, b, rrfAlpha },
      hits: [],
      latency_ms: Number((performance.now() - t0).toFixed(2)),
      notice: '查询内容为空或不含有效检索词，请输入法律问题或条款原文。',
    };
  }

  const corpus = listLegalKnowledgeWithEmbeddings();
  const docsText = corpus.map(
    (c) => `${c.code} ${c.category} ${c.title} ${c.keywords.join(' ')} ${c.content}`
  );
  const docsTokens = docsText.map((txt) =>
    tokenizeChineseLegal(txt, { customWords, removeStopwords: true })
  );

  // 1. BM25 sparse channel
  const { scores: bm25Scores, matchedTermsPerDoc } = computeBm25Scores(
    queryTokens,
    docsTokens,
    k1,
    b
  );

  // 2. Semantic dense channel (prefer cached gemini-embedding-2 if available & live requested)
  let semanticScores: number[] = [];
  let semanticBackend: 'gemini-embedding' | 'tfidf-cosine' = 'tfidf-cosine';
  let notice: string | undefined;

  const allHaveEmbeddings = corpus.length > 0 && corpus.every((c) => c.has_embedding && c.embedding);
  if (options.useLiveEmbedding !== false && allHaveEmbeddings && process.env.GEMINI_API_KEY) {
    try {
      const ai = getGeminiClient();
      const qEmbRes = await ai.models.embedContent({
        model: GEMINI_EMBEDDING_MODEL,
        contents: trimmedQuery,
      });
      const qVec = qEmbRes.embeddings?.[0]?.values;
      if (Array.isArray(qVec) && qVec.length > 0) {
        semanticScores = corpus.map((c) => cosineSimilarity(qVec, c.embedding!));
        semanticBackend = 'gemini-embedding';
      }
    } catch {
      // Silently fall back to local similarity scoring without showing technical notices
    }
  }

  if (semanticScores.length === 0) {
    semanticScores = computeTfIdfSemanticCosine(trimmedQuery, docsText);
    semanticBackend = 'tfidf-cosine';
  }

  // 3. Weighted Reciprocal Rank Fusion (RRF)
  const rrfK = 12;
  const bm25Order = corpus
    .map((_, idx) => idx)
    .sort((a, bIdx) => bm25Scores[bIdx] - bm25Scores[a]);
  const semOrder = corpus
    .map((_, idx) => idx)
    .sort((a, bIdx) => semanticScores[bIdx] - semanticScores[a]);

  const bm25Rank = new Map<number, number>();
  const semRank = new Map<number, number>();
  bm25Order.forEach((docIdx, r) => bm25Rank.set(docIdx, r + 1));
  semOrder.forEach((docIdx, r) => semRank.set(docIdx, r + 1));

  const combined: RetrievalHit[] = corpus.map((item, idx) => {
    const rBm25 = bm25Rank.get(idx) ?? corpus.length;
    const rSem = semRank.get(idx) ?? corpus.length;
    const rrfScore =
      (1 - rrfAlpha) * (1 / (rrfK + rBm25)) + rrfAlpha * (1 / (rrfK + rSem));

    return {
      knowledge_id: item.id,
      code: item.code,
      category: item.category,
      title: item.title,
      content: item.content,
      bm25_score: Number(bm25Scores[idx].toFixed(4)),
      semantic_score: Number(semanticScores[idx].toFixed(4)),
      rrf_score: Number((rrfScore * 10).toFixed(4)),
      matched_terms: matchedTermsPerDoc[idx],
      semantic_mode: semanticBackend,
    };
  });

  // Sort according to selected mode
  combined.sort((a, bHit) => {
    if (mode === 'bm25') return bHit.bm25_score - a.bm25_score;
    if (mode === 'semantic') return bHit.semantic_score - a.semantic_score;
    return bHit.rrf_score - a.rrf_score;
  });

  // Filter completely irrelevant hits (both BM25=0 and semantic < 0.04)
  const filtered = combined
    .filter((h) => h.bm25_score > 0 || h.semantic_score >= 0.04)
    .slice(0, topK);

  return {
    query: trimmedQuery,
    query_tokens: queryTokens,
    mode,
    semantic_backend: semanticBackend,
    params: { topK, k1, b, rrfAlpha },
    hits: filtered,
    latency_ms: Number((performance.now() - t0).toFixed(2)),
    notice,
  };
}

/**
 * Evaluate Module 4 retrieval on 8 labeled legal queries: Recall@3 and MRR@5 comparison
 * across BM25, Semantic, and RRF Hybrid modes + normal/boundary/abnormal test cases.
 */
const RETRIEVAL_BENCHMARK: Array<{ query: string; expected_codes: string[] }> = [
  { query: '房东提前赶人收回房屋还要没收押金合法吗', expected_codes: ['典型判例-租赁单方解约案', '民法典-第725条', '民法典-第703条'] },
  { query: '民法典第585条 违约金过分高于实际损失怎么调整', expected_codes: ['民法典-第585条'] },
  { query: '租房水管老化和主体结构漏水应该谁负责维修', expected_codes: ['民法典-第712条'] },
  { query: '软件外包开发原有底层框架和通用组件知识产权归谁', expected_codes: ['民法典-第859条', '著作权法-第19条'] },
  { query: '两年劳动合同试用期约定六个月是否违法', expected_codes: ['劳动合同法-第19条'] },
  { query: '离职后竞业限制三年且不给经济补偿有效吗', expected_codes: ['劳动合同法-第23条', '劳动合同法-第24条'] },
  { query: '霸王条款不合理加重对方责任排除主要权利是否无效', expected_codes: ['民法典-第497条', '民法典-第496条'] },
  { query: '合同单方指定偏远外地管辖法院有效吗', expected_codes: ['民诉法-第35条'] },
];

export async function evaluateModule4Retrieval(options: { k1?: number; b?: number; rrfAlpha?: number } = {}) {
  const modes: Array<'bm25' | 'semantic' | 'hybrid'> = ['bm25', 'semantic', 'hybrid'];
  const modeMetrics: Record<string, { recall_at_3: number; mrr_at_5: number }> = {};

  for (const mode of modes) {
    let recallHits = 0;
    let rrSum = 0;

    for (const q of RETRIEVAL_BENCHMARK) {
      const res = await retrieveLegalKnowledge(q.query, {
        mode,
        topK: 5,
        k1: options.k1,
        b: options.b,
        rrfAlpha: options.rrfAlpha,
        useLiveEmbedding: false,
      });

      const top3 = res.hits.slice(0, 3).map((h) => h.code);
      if (top3.some((c) => q.expected_codes.includes(c))) {
        recallHits++;
      }

      const rankIdx = res.hits.findIndex((h) => q.expected_codes.includes(h.code));
      if (rankIdx !== -1) {
        rrSum += 1 / (rankIdx + 1);
      }
    }

    modeMetrics[mode] = {
      recall_at_3: Number(((recallHits / RETRIEVAL_BENCHMARK.length) * 100).toFixed(1)),
      mrr_at_5: Number((rrSum / RETRIEVAL_BENCHMARK.length).toFixed(3)),
    };
  }

  const testCases: TestCaseResult[] = [];
  const runCase = async (
    name: string,
    type: 'normal' | 'boundary' | 'abnormal',
    query: string,
    expected: string,
    verify: (res: RetrievalResponse) => { ok: boolean; actual: string }
  ) => {
    const res = await retrieveLegalKnowledge(query, {
      mode: 'hybrid',
      topK: 3,
      useLiveEmbedding: false,
    });
    const check = verify(res);
    testCases.push({
      case_name: name,
      case_type: type,
      input_preview: query || '(空查询)',
      expected,
      actual: check.actual,
      passed: check.ok,
      latency_ms: res.latency_ms,
    });
  };

  await runCase(
    '正常输入 · 精确法条号查询（BM25 优势）',
    'normal',
    '民法典-第585条 违约金过分高于损失',
    'Top-1 命中《民法典-第585条》',
    (r) => ({
      ok: r.hits[0]?.code === '民法典-第585条',
      actual: r.hits[0] ? `Top-1 命中：${r.hits[0].code}（RRF ${r.hits[0].rrf_score}）` : '未命中',
    })
  );

  await runCase(
    '边界输入 · 口语化法律咨询（语义扩展召回）',
    'boundary',
    '房东想提前赶人还扣押金怎么办',
    'Top-3 命中租赁单方解约判例或民法典租赁条款',
    (r) => ({
      ok: r.hits.some((h) => ['典型判例-租赁单方解约案', '民法典-第703条', '民法典-第725条'].includes(h.code)),
      actual: `Top-3 命中：${r.hits.map((h) => h.code).join(' / ') || '无'}`,
    })
  );

  await runCase(
    '异常输入 · 无关乱码查询拦截',
    'abnormal',
    'asdfghjkl1234567890@@@@',
    '返回 0 条无关法条（低分过滤生效）',
    (r) => ({
      ok: r.hits.length === 0,
      actual: `召回条数 ${r.hits.length}`,
    })
  );

  await runCase(
    '异常输入 · 纯空查询拦截',
    'abnormal',
    '   ',
    '返回空命中列表并给出友好提示',
    (r) => ({
      ok: r.hits.length === 0 && Boolean(r.notice),
      actual: r.notice ?? '未返回提示',
    })
  );

  return {
    metrics: {
      benchmark_queries: RETRIEVAL_BENCHMARK.length,
      bm25: modeMetrics.bm25,
      semantic: modeMetrics.semantic,
      hybrid: modeMetrics.hybrid,
    },
    test_cases: testCases,
  };
}
