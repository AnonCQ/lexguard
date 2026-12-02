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
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs text-[#64748B]">法律条文与司法判例检索引擎</div>
          <h1 className="text-lg font-semibold text-[#0F172A] mt-0.5">
            法条与类案三路混合检索
          </h1>
          <p className="text-xs text-[#475569] mt-1">
            支持中文法律词典 BM25 稀疏检索、语义向量余弦相似度检索与加权 RRF（倒数排名融合）重排，实时展示分词拆解与三路得分明细。
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-md shrink-0 self-start">
          <button
            type="button"
            onClick={() => setSubTab('search')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'search'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            三路混合检索台
          </button>
          <button
            type="button"
            onClick={() => setSubTab('evaluate')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'evaluate'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            Recall@3 / MRR@5 评测
          </button>
        </div>
      </div>

      {subTab === 'search' && (
        <div className="space-y-5">
          {/* Search Input & Parameters */}
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4">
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
                className="flex-1 px-3.5 py-2 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
              />
              <button
                type="submit"
                disabled={searching}
                className="inline-flex items-center justify-center gap-2 px-5 py-2 text-sm font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Search className="w-4 h-4" />
                {searching ? '检索中...' : '执行混合检索'}
              </button>
            </form>

            {/* Quick preset queries + Active contract risky clauses */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                <span className="text-[#64748B]">快捷示例查询：</span>
                {quickQueries.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setQuery(q);
                      void runSearch(q);
                    }}
                    className="text-[#1E3A8A] hover:underline cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
              {riskyClauses.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs pt-1">
                  <span className="text-[#64748B]">当前合同风险条款直查：</span>
                  {riskyClauses.slice(0, 4).map((c) => (
                    <button
                      key={c.clause_id}
                      type="button"
                      onClick={() => {
                        const text = c.clause_content ?? '';
                        setQuery(text);
                        void runSearch(text);
                      }}
                      className="text-[#DC2626] hover:underline cursor-pointer"
                    >
                      #{c.clause_index} {c.clause_heading}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Algorithm Hyperparameters */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 pt-4 border-t border-[#E2E8F0] items-end">
              <div>
                <label className="block text-xs font-medium text-[#334155] mb-1">检索模式</label>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'hybrid' | 'bm25' | 'semantic')}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-md"
                >
                  <option value="hybrid">RRF 混合重排（推荐）</option>
                  <option value="bm25">仅 BM25 稀疏检索</option>
                  <option value="semantic">仅语义向量余弦检索</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#334155] mb-1">
                  BM25 k1（<span className="font-mono tabular-nums">{k1.toFixed(1)}</span>）
                </label>
                <input
                  type="range"
                  min={0.5}
                  max={2.5}
                  step={0.1}
                  value={k1}
                  onChange={(e) => setK1(Number(e.target.value))}
                  className="w-full accent-[#1E3A8A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#334155] mb-1">
                  BM25 b（<span className="font-mono tabular-nums">{b.toFixed(2)}</span>）
                </label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={b}
                  onChange={(e) => setB(Number(e.target.value))}
                  className="w-full accent-[#1E3A8A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#334155] mb-1">
                  RRF 语义权重 α（<span className="font-mono tabular-nums">{rrfAlpha.toFixed(2)}</span>）
                </label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={rrfAlpha}
                  onChange={(e) => setRrfAlpha(Number(e.target.value))}
                  className="w-full accent-[#1E3A8A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#334155] mb-1">
                  返回条数 Top-K（<span className="font-mono tabular-nums">{topK}</span>）
                </label>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={topK}
                  onChange={(e) => setTopK(Number(e.target.value))}
                  className="w-full accent-[#1E3A8A]"
                />
              </div>
            </div>
          </div>

          {error && (
            <div className="p-3 text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
              {error}
            </div>
          )}

          {/* Tokenization Breakdown & Retrieval Results */}
          {result && (
            <div className="space-y-4">
              <div className="bg-white border border-[#E2E8F0] rounded-lg px-5 py-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-[#475569]">
                  <span className="font-medium text-[#0F172A]">查询中文法律分词：</span>
                  {result.query_tokens.length > 0 ? (
                    <span className="font-mono text-[#1E3A8A]">
                      {result.query_tokens.join(' / ')}
                    </span>
                  ) : (
                    <span>（无有效词项）</span>
                  )}
                </div>
                <div className="font-mono tabular-nums text-[#64748B]">
                  语义引擎：{result.semantic_backend} · 命中 {result.hits.length} 条 · 耗时{' '}
                  {result.latency_ms} ms
                </div>
              </div>

              {result.notice && (
                <div className="p-3 text-xs text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-md">
                  {result.notice}
                </div>
              )}

              {result.hits.length === 0 ? (
                <div className="bg-white border border-[#E2E8F0] rounded-lg p-10 text-center text-sm text-[#64748B]">
                  未检索到高相关法条（低分无关结果已过滤）。请尝试更换法律关键词或选择上方示例查询。
                </div>
              ) : (
                <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-semibold text-[#475569]">
                          <th className="py-3 px-4 w-14">排名</th>
                          <th className="py-3 px-4 w-44">法条编号与分类</th>
                          <th className="py-3 px-4">标题、正文与命中词项</th>
                          <th className="py-3 px-4 text-right w-24">BM25</th>
                          <th className="py-3 px-4 text-right w-24">语义余弦</th>
                          <th className="py-3 px-4 text-right w-24">RRF 综合</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]">
                        {result.hits.map((hit, idx) => (
                          <tr key={hit.knowledge_id} className="hover:bg-[#F8FAFC]">
                            <td className="py-3.5 px-4 align-top font-mono tabular-nums text-xs font-semibold text-[#64748B]">
                              #{idx + 1}
                            </td>
                            <td className="py-3.5 px-4 align-top">
                              <div className="font-mono text-xs font-semibold text-[#1E3A8A]">
                                {hit.code}
                              </div>
                              <div className="text-xs text-[#64748B] mt-0.5">{hit.category}</div>
                            </td>
                            <td className="py-3.5 px-4 align-top space-y-1.5">
                              <div className="text-sm font-semibold text-[#0F172A]">
                                {hit.title}
                              </div>
                              <p className="text-xs legal-prose text-[#334155] leading-relaxed">
                                {hit.content}
                              </p>
                              {hit.matched_terms.length > 0 && (
                                <div className="text-[11px] text-[#64748B]">
                                  BM25 命中词项：
                                  <span className="font-mono text-[#1E3A8A] ml-1">
                                    {hit.matched_terms.join(' · ')}
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums text-xs text-[#334155]">
                              {hit.bm25_score.toFixed(3)}
                            </td>
                            <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums text-xs text-[#334155]">
                              {hit.semantic_score.toFixed(3)}
                            </td>
                            <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums text-xs font-semibold text-[#1E3A8A]">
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
        <div className="space-y-5">
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                三路检索策略 Recall@3 与 MRR@5 基准评测
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                在 8 组标注法律查询（涵盖精确法条查询与口语化法律咨询）上对比纯 BM25、语义检索与 RRF 混合检索表现。
              </p>
            </div>
            <button
              type="button"
              disabled={evaluating}
              onClick={handleEvaluate}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              {evaluating ? '正在评测...' : '运行三路检索对比评测'}
            </button>
          </div>

          {evalMetrics && (
            <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-semibold text-[#475569]">
                    <th className="py-3 px-5">检索策略</th>
                    <th className="py-3 px-5 text-right">基准查询集规模</th>
                    <th className="py-3 px-5 text-right">Recall@3 命中率</th>
                    <th className="py-3 px-5 text-right">MRR@5 平均倒数排名</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] font-mono tabular-nums text-xs">
                  <tr>
                    <td className="py-3 px-5 font-sans font-medium text-[#0F172A]">
                      BM25 稀疏关键词检索
                    </td>
                    <td className="py-3 px-5 text-right">{evalMetrics.benchmark_queries} 组</td>
                    <td className="py-3 px-5 text-right">{evalMetrics.bm25.recall_at_3}%</td>
                    <td className="py-3 px-5 text-right">{evalMetrics.bm25.mrr_at_5}</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-sans font-medium text-[#0F172A]">
                      语义向量余弦检索
                    </td>
                    <td className="py-3 px-5 text-right">{evalMetrics.benchmark_queries} 组</td>
                    <td className="py-3 px-5 text-right">{evalMetrics.semantic.recall_at_3}%</td>
                    <td className="py-3 px-5 text-right">{evalMetrics.semantic.mrr_at_5}</td>
                  </tr>
                  <tr className="bg-[#EFF6FF]/60">
                    <td className="py-3 px-5 font-sans font-semibold text-[#1E3A8A]">
                      RRF 混合重排检索（BM25 + 语义融合）
                    </td>
                    <td className="py-3 px-5 text-right">{evalMetrics.benchmark_queries} 组</td>
                    <td className="py-3 px-5 text-right font-semibold text-[#1E3A8A]">
                      {evalMetrics.hybrid.recall_at_3}%
                    </td>
                    <td className="py-3 px-5 text-right font-semibold text-[#1E3A8A]">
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
