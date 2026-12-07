import { useEffect, useState } from 'react';
import { FlaskConical, Search } from 'lucide-react';
import { api, type ContractDetailPayload } from '../lib/api.ts';
import type { RetrievalHit, TestCaseResult } from '../shared/types.ts';
import { TestResultsTable } from './TestResultsTable.tsx';

interface Module4RetrievalViewProps {
  detail: ContractDetailPayload | null;
  initialQuery?: string;
}

export function Module4RetrievalView({ detail, initialQuery }: Module4RetrievalViewProps) {
  const [subTab, setSubTab] = useState<'search' | 'evaluate'>('search');
  const [query, setQuery] = useState(
    initialQuery || '房东提前3日单方解除合同收回房屋并没收押金是否合法？'
  );
  const [mode, setMode] = useState<'hybrid' | 'bm25' | 'semantic'>('hybrid');
  const [topK, setTopK] = useState(5);
  const [k1, setK1] = useState(1.5);
  const [b, setB] = useState(0.75);
  const [rrfAlpha, setRrfAlpha] = useState(0.55);

  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    query_tokens: string[];
    semantic_backend: string;
    hits: RetrievalHit[];
    latency_ms: number;
    notice?: string;
  } | null>(null);

  // Evaluation state
  const [evalMetrics, setEvalMetrics] = useState<{
    benchmark_queries: number;
    bm25: { recall_at_3: number; mrr_at_5: number };
    semantic: { recall_at_3: number; mrr_at_5: number };
    hybrid: { recall_at_3: number; mrr_at_5: number };
  } | null>(null);
  const [testCases, setTestCases] = useState<TestCaseResult[]>([]);
  const [evaluating, setEvaluating] = useState(false);

  const runSearch = async (targetQuery: string) => {
    setSearching(true);
    setError(null);
    try {
      const res = await api.retrieveKnowledge({
        query: targetQuery,
        mode,
        top_k: topK,
        k1,
        b,
        rrf_alpha: rrfAlpha,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '检索失败');
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (initialQuery && initialQuery.trim()) {
      setQuery(initialQuery);
      setSubTab('search');
      void runSearch(initialQuery);
    }
  }, [initialQuery]);

  const handleEvaluate = async () => {
    setEvaluating(true);
    try {
      const res = await api.evaluateModule4({ k1, b, rrf_alpha: rrfAlpha });
      setEvalMetrics(res.metrics);
      setTestCases(res.test_cases);
    } finally {
      setEvaluating(false);
    }
  };

  const quickQueries = [
    '房东提前赶人收回房屋还要没收押金合法吗',
    '民法典-第585条 违约金过分高于实际损失',
    '委托开发软件原有底层算法框架知识产权归谁',
    '竞业限制三年且不给经济补偿有效吗',
  ];

  const riskyClauses = (detail?.classifications ?? []).filter(
    (c) => c.risk_level === 'HIGH' || c.risk_level === 'MEDIUM'
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-[#C25E3C]">法律条文与司法判例检索引擎</div>
          <h1 className="font-editorial text-xl font-medium text-[#141413] mt-1">
            法条与类案三路混合检索
          </h1>
          <p className="text-xs text-[#3D3D3A] mt-1.5 leading-relaxed">
            支持中文法律词典 BM25 稀疏检索、语义向量余弦相似度检索与加权 RRF（倒数排名融合）重排，实时展示分词拆解与三路得分明细。
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFECE3] border border-[#E5E2D7] rounded-lg shrink-0 self-start">
          <button
            type="button"
            onClick={() => setSubTab('search')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'search'
                ? 'bg-[#FAF9F5] text-[#141413] border border-[#E5E2D7]'
                : 'text-[#5E5C55] hover:text-[#141413] border border-transparent'
            }`}
          >
            三路混合检索台
          </button>
          <button
            type="button"
            onClick={() => setSubTab('evaluate')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'evaluate'
                ? 'bg-[#FAF9F5] text-[#141413] border border-[#E5E2D7]'
                : 'text-[#5E5C55] hover:text-[#141413] border border-transparent'
            }`}
          >
            Recall@3 / MRR@5 评测
          </button>
        </div>
      </div>

      {subTab === 'search' && (
        <div className="space-y-6">
          {/* Search Input & Parameters */}
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runSearch(query);
              }}
              className="flex flex-col sm:flex-row gap-3"
            >
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="输入法律咨询问题、精确法条号或合同条款原文..."
                className="flex-1 px-4 py-2.5 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
              />
              <button
                type="submit"
                disabled={searching}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Search className="w-4 h-4" />
                {searching ? '检索中...' : '执行混合检索'}
              </button>
            </form>

            {/* Quick preset queries + Active contract risky clauses */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                <span className="text-[#5E5C55]">快捷示例查询：</span>
                {quickQueries.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setQuery(q);
                      void runSearch(q);
                    }}
                    className="text-[#C25E3C] hover:underline cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
              {riskyClauses.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs pt-1">
                  <span className="text-[#5E5C55]">当前合同风险条款直查：</span>
                  {riskyClauses.slice(0, 4).map((c) => (
                    <button
                      key={c.clause_id}
                      type="button"
                      onClick={() => {
                        const text = c.clause_content ?? '';
                        setQuery(text);
                        void runSearch(text);
                      }}
                      className="text-[#B42318] hover:underline cursor-pointer"
                    >
                      #{c.clause_index} {c.clause_heading}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Algorithm Hyperparameters */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-5 pt-5 border-t border-[#E5E2D7] items-end">
              <div>
                <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">检索模式</label>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'hybrid' | 'bm25' | 'semantic')}
                  className="w-full px-3 py-2 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] focus:outline-none focus:border-[#C25E3C]"
                >
                  <option value="hybrid">RRF 混合重排（推荐）</option>
                  <option value="bm25">仅 BM25 稀疏检索</option>
                  <option value="semantic">仅语义向量余弦检索</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">
                  BM25 k1（<span className="font-mono tabular-nums">{k1.toFixed(1)}</span>）
                </label>
                <input
                  type="range"
                  min={0.5}
                  max={2.5}
                  step={0.1}
                  value={k1}
                  onChange={(e) => setK1(Number(e.target.value))}
                  className="w-full accent-[#C25E3C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">
                  BM25 b（<span className="font-mono tabular-nums">{b.toFixed(2)}</span>）
                </label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={b}
                  onChange={(e) => setB(Number(e.target.value))}
                  className="w-full accent-[#C25E3C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">
                  RRF 语义权重 α（<span className="font-mono tabular-nums">{rrfAlpha.toFixed(2)}</span>）
                </label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={rrfAlpha}
                  onChange={(e) => setRrfAlpha(Number(e.target.value))}
                  className="w-full accent-[#C25E3C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">
                  返回条数 Top-K（<span className="font-mono tabular-nums">{topK}</span>）
                </label>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={topK}
                  onChange={(e) => setTopK(Number(e.target.value))}
                  className="w-full accent-[#C25E3C]"
                />
              </div>
            </div>
          </div>

          {error && (
            <div className="p-3.5 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-xl">
              {error}
            </div>
          )}

          {/* Tokenization Breakdown & Retrieval Results */}
          {result && (
            <div className="space-y-4">
              <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl px-5 py-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-[#3D3D3A]">
                  <span className="font-medium text-[#141413]">查询中文法律分词：</span>
                  {result.query_tokens.length > 0 ? (
                    <span className="font-mono text-[#C25E3C]">
                      {result.query_tokens.join(' / ')}
                    </span>
                  ) : (
                    <span>（无有效词项）</span>
                  )}
                </div>
                <div className="font-mono tabular-nums text-[#5E5C55]">
                  语义引擎：{result.semantic_backend} · 命中 {result.hits.length} 条 · 耗时{' '}
                  {result.latency_ms} ms
                </div>
              </div>

              {result.notice && (
                <div className="p-3.5 text-xs text-[#9A5B13] bg-[#FBF5EA] border border-[#E9D3AD] rounded-xl">
                  {result.notice}
                </div>
              )}

              {result.hits.length === 0 ? (
                <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-12 text-center text-sm text-[#5E5C55]">
                  未检索到高相关法条（低分无关结果已过滤）。请尝试更换法律关键词或选择上方示例查询。
                </div>
              ) : (
                <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="bg-[#EFECE3]/70 border-b border-[#E5E2D7] text-xs font-semibold text-[#3D3D3A]">
                          <th className="py-3 px-5 w-14">排名</th>
                          <th className="py-3 px-4 w-44">法条编号与分类</th>
                          <th className="py-3 px-4">标题、正文与命中词项</th>
                          <th className="py-3 px-4 text-right w-24">BM25</th>
                          <th className="py-3 px-4 text-right w-24">语义余弦</th>
                          <th className="py-3 px-5 text-right w-24">RRF 综合</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E2D7]">
                        {result.hits.map((hit, idx) => (
                          <tr key={hit.knowledge_id} className="hover:bg-[#EFECE3]/45 transition-colors">
                            <td className="py-4 px-5 align-top font-mono tabular-nums text-xs font-semibold text-[#5E5C55]">
                              #{idx + 1}
                            </td>
                            <td className="py-4 px-4 align-top">
                              <div className="font-mono text-xs font-semibold text-[#C25E3C]">
                                {hit.code}
                              </div>
                              <div className="text-xs text-[#5E5C55] mt-0.5">{hit.category}</div>
                            </td>
                            <td className="py-4 px-4 align-top space-y-1.5">
                              <div className="font-editorial text-sm font-semibold text-[#141413]">
                                {hit.title}
                              </div>
                              <p className="text-xs legal-prose text-[#3D3D3A] leading-relaxed">
                                {hit.content}
                              </p>
                              {hit.matched_terms.length > 0 && (
                                <div className="text-[11px] text-[#5E5C55]">
                                  BM25 命中词项：
                                  <span className="font-mono text-[#C25E3C] ml-1">
                                    {hit.matched_terms.join(' · ')}
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className="py-4 px-4 align-top text-right font-mono tabular-nums text-xs text-[#3D3D3A]">
                              {hit.bm25_score.toFixed(3)}
                            </td>
                            <td className="py-4 px-4 align-top text-right font-mono tabular-nums text-xs text-[#3D3D3A]">
                              {hit.semantic_score.toFixed(3)}
                            </td>
                            <td className="py-4 px-5 align-top text-right font-mono tabular-nums text-xs font-semibold text-[#C25E3C]">
                              {hit.rrf_score.toFixed(3)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Retrieval Metrics Comparison */}
      {subTab === 'evaluate' && (
        <div className="space-y-6">
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-editorial text-base font-semibold text-[#141413]">
                三路检索策略 Recall@3 与 MRR@5 基准评测
              </h2>
              <p className="text-xs text-[#5E5C55] mt-1">
                在 8 组标注法律查询（涵盖精确法条查询与口语化法律咨询）上对比纯 BM25、语义检索与 RRF 混合检索表现。
              </p>
            </div>
            <button
              type="button"
              disabled={evaluating}
              onClick={handleEvaluate}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              {evaluating ? '正在评测...' : '运行三路检索对比评测'}
            </button>
          </div>

          {evalMetrics && (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-[#EFECE3]/70 border-b border-[#E5E2D7] text-xs font-semibold text-[#3D3D3A]">
                    <th className="py-3 px-6">检索策略</th>
                    <th className="py-3 px-5 text-right">基准查询集规模</th>
                    <th className="py-3 px-5 text-right">Recall@3 命中率</th>
                    <th className="py-3 px-6 text-right">MRR@5 平均倒数排名</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2D7] font-mono tabular-nums text-xs">
                  <tr>
                    <td className="py-3.5 px-6 font-sans font-medium text-[#141413]">
                      BM25 稀疏关键词检索
                    </td>
                    <td className="py-3.5 px-5 text-right">{evalMetrics.benchmark_queries} 组</td>
                    <td className="py-3.5 px-5 text-right">{evalMetrics.bm25.recall_at_3}%</td>
                    <td className="py-3.5 px-6 text-right">{evalMetrics.bm25.mrr_at_5}</td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-6 font-sans font-medium text-[#141413]">
                      语义向量余弦检索
                    </td>
                    <td className="py-3.5 px-5 text-right">{evalMetrics.benchmark_queries} 组</td>
                    <td className="py-3.5 px-5 text-right">{evalMetrics.semantic.recall_at_3}%</td>
                    <td className="py-3.5 px-6 text-right">{evalMetrics.semantic.mrr_at_5}</td>
                  </tr>
                  <tr className="bg-[#F6EAE3]/65">
                    <td className="py-3.5 px-6 font-sans font-semibold text-[#C25E3C]">
                      RRF 混合重排检索（BM25 + 语义融合）
                    </td>
                    <td className="py-3.5 px-5 text-right">{evalMetrics.benchmark_queries} 组</td>
                    <td className="py-3.5 px-5 text-right font-semibold text-[#C25E3C]">
                      {evalMetrics.hybrid.recall_at_3}%
                    </td>
                    <td className="py-3.5 px-6 text-right font-semibold text-[#C25E3C]">
                      {evalMetrics.hybrid.mrr_at_5}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          <TestResultsTable results={testCases} />
        </div>
      )}
    </div>
  );
}
