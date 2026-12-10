import { useEffect, useState } from 'react';
import { BookOpen, Check, Plus, Search, Trash2 } from 'lucide-react';
import { api, type ContractDetailPayload } from '../lib/api.ts';
import type { LegalKnowledgeItem, RetrievalHit } from '../shared/types.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface Module4RetrievalViewProps {
  detail: ContractDetailPayload | null;
  initialQuery?: string;
  queryNonce?: number;
}

type SearchPresetId = 'smart' | 'exact' | 'similar';

interface SearchPreset {
  id: SearchPresetId;
  title: string;
  desc: string;
  mode: 'hybrid' | 'bm25' | 'semantic';
  topK: number;
  k1: number;
  b: number;
  rrfAlpha: number;
}

const SEARCH_PRESETS: SearchPreset[] = [
  {
    id: 'smart',
    title: '智能综合查询（推荐）',
    desc: '同时理解日常提问与法律术语，兼顾准确度与覆盖面',
    mode: 'hybrid',
    topK: 5,
    k1: 1.5,
    b: 0.75,
    rrfAlpha: 0.55,
  },
  {
    id: 'exact',
    title: '精准条文查找',
    desc: '适合直接搜索法条编号（如“民法典第585条”）或精确关键词',
    mode: 'bm25',
    topK: 5,
    k1: 1.5,
    b: 0.75,
    rrfAlpha: 0.15,
  },
  {
    id: 'similar',
    title: '相似条款联想',
    desc: '适合粘贴整段合同原文，广泛查找相近的法律规定与判例',
    mode: 'semantic',
    topK: 8,
    k1: 1.5,
    b: 0.75,
    rrfAlpha: 0.85,
  },
];

export function Module4RetrievalView({
  detail,
  initialQuery,
  queryNonce,
}: Module4RetrievalViewProps) {
  const [subTab, setSubTab] = useState<'search' | 'library'>('search');

  // Search state
  const [query, setQuery] = useState(
    initialQuery || '房东提前3日单方解除合同收回房屋并没收押金是否合法？'
  );
  const [searchPresetId, setSearchPresetId] = useState<SearchPresetId>('smart');
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    hits: RetrievalHit[];
    notice?: string;
  } | null>(null);

  // Statute & Policy Library management state
  const [knowledge, setKnowledge] = useState<LegalKnowledgeItem[]>([]);
  const [kbSearch, setKbSearch] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [savingLaw, setSavingLaw] = useState(false);
  const [newLaw, setNewLaw] = useState({
    code: '',
    category: '民法典·合同编',
    title: '',
    keywords: '',
    content: '',
  });
  const [kbError, setKbError] = useState<string | null>(null);
  const [kbSuccess, setKbSuccess] = useState<string | null>(null);
  const [pendingDeleteLaw, setPendingDeleteLaw] = useState<LegalKnowledgeItem | null>(null);
  const [deletingLaw, setDeletingLaw] = useState(false);

  const loadKnowledge = async () => {
    try {
      const res = await api.getKnowledge();
      setKnowledge(res.items);
    } catch (err) {
      setKbError(err instanceof Error ? err.message : '加载法规库失败，请稍后重试');
    }
  };

  useEffect(() => {
    void loadKnowledge();
  }, []);

  const runSearch = async (targetQuery: string, presetOverride?: SearchPresetId) => {
    const cleaned = targetQuery.trim();
    if (!cleaned) return;
    const preset =
      SEARCH_PRESETS.find((p) => p.id === (presetOverride ?? searchPresetId)) ?? SEARCH_PRESETS[0];

    setSearching(true);
    setError(null);
    try {
      const res = await api.retrieveKnowledge({
        query: cleaned,
        mode: preset.mode,
        top_k: preset.topK,
        k1: preset.k1,
        b: preset.b,
        rrf_alpha: preset.rrfAlpha,
      });
      setResult({ hits: res.hits, notice: res.notice });
    } catch (err) {
      setError(err instanceof Error ? err.message : '法条查询失败，请稍后重试');
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (initialQuery && initialQuery.trim()) {
      setSubTab('search');
      setQuery(initialQuery);
      void runSearch(initialQuery);
    }
  }, [initialQuery, queryNonce]);

  const handleSelectPreset = (id: SearchPresetId) => {
    setSearchPresetId(id);
    if (result && query.trim()) {
      void runSearch(query, id);
    }
  };

  const handleAddLaw = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLaw(true);
    setKbError(null);
    setKbSuccess(null);
    try {
      await api.addKnowledge(newLaw);
      setNewLaw({ code: '', category: '民法典·合同编', title: '', keywords: '', content: '' });
      setShowAddForm(false);
      await loadKnowledge();
      setKbSuccess('已添加到法规与制度库，审查与查询时将自动引用。');
    } catch (err) {
      setKbError(err instanceof Error ? err.message : '添加法规失败，请稍后重试');
    } finally {
      setSavingLaw(false);
    }
  };

  const handleConfirmDeleteLaw = async () => {
    if (!pendingDeleteLaw) return;
    setDeletingLaw(true);
    setKbError(null);
    setKbSuccess(null);
    try {
      await api.deleteKnowledge(pendingDeleteLaw.id);
      setPendingDeleteLaw(null);
      await loadKnowledge();
    } catch (err) {
      setKbError(err instanceof Error ? err.message : '删除失败，请稍后重试');
    } finally {
      setDeletingLaw(false);
    }
  };

  const quickQueries = [
    '房东提前赶人收回房屋还要没收押金合法吗',
    '民法典-第585条 违约金过分高于实际损失',
    '兼职或试用期不发工资、扣押身份证违法吗',
    '竞业限制三年且不给经济补偿有效吗',
  ];

  const riskyClauses = (detail?.classifications ?? []).filter(
    (c) => c.risk_level === 'HIGH' || c.risk_level === 'MEDIUM'
  );

  const filteredKnowledge = knowledge.filter((item) => {
    const q = kbSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      item.code.toLowerCase().includes(q) ||
      item.title.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      item.content.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Header with 2-Tab Switcher */}
      <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-[#C25E3C]">法规与判例中心</div>
          <h1 className="font-editorial text-xl font-semibold text-[#141413] mt-1">
            法规判例查询与内部制度库
          </h1>
          <p className="text-xs text-[#3D3D3A] mt-1.5 leading-relaxed">
            输入日常法律疑问或合同原文快速查找法律依据，也可以补充和维护常用的法规、判例与企业内部制度。
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFECE3] border border-[#E5E2D7] rounded-lg shrink-0 self-start">
          {(
            [
              ['search', '法条与判例查询'],
              ['library', `管理法规与制度 (${knowledge.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3.5 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                subTab === key
                  ? 'bg-[#FAF9F5] text-[#141413] font-semibold border-[#E5E2D7]'
                  : 'text-[#5E5C55] hover:text-[#141413] font-medium border-transparent'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: Statute & Case Query */}
      {subTab === 'search' && (
        <div className="space-y-6">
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
                placeholder="输入想查询的法律问题、法条号或合同条款原文..."
                className="flex-1 px-4 py-2.5 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
              />
              <button
                type="submit"
                disabled={searching || !query.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Search className="w-4 h-4" />
                {searching ? '正在查询...' : '查询法条与判例'}
              </button>
            </form>

            {/* Quick Examples + Current Contract Risk Clauses */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                <span className="text-[#5E5C55]">常见查询：</span>
                {quickQueries.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setQuery(q);
                      void runSearch(q);
                    }}
                    className="text-[#C25E3C] hover:underline cursor-pointer text-left"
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
                      第 {c.clause_index} 段 {c.clause_heading}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 3 Preset Query Modes */}
            <div className="pt-5 border-t border-[#E5E2D7] space-y-2.5">
              <div className="text-xs font-semibold text-[#3D3D3A]">查询方式</div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {SEARCH_PRESETS.map((preset) => {
                  const selected = searchPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset.id)}
                      className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#F6EAE3]/70 border-[#C25E3C]'
                          : 'bg-[#FFFFFF] border-[#E5E2D7] hover:border-[#D4D0C3]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs font-semibold ${
                            selected ? 'text-[#C25E3C]' : 'text-[#141413]'
                          }`}
                        >
                          {preset.title}
                        </span>
                        {selected && <Check className="w-3.5 h-3.5 text-[#C25E3C] shrink-0" />}
                      </div>
                      <p className="text-[11px] text-[#5E5C55] mt-1.5 leading-relaxed">
                        {preset.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {error && (
            <div className="p-3.5 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-xl">
              {error}
            </div>
          )}

          {/* Search Results */}
          {result && (
            <div className="space-y-4">
              {result.notice && (
                <div className="p-3.5 text-xs text-[#9A5B13] bg-[#FDF6EA] border border-[#EBD3A7] rounded-xl">
                  {result.notice}
                </div>
              )}

              {result.hits.length === 0 ? (
                <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-12 text-center text-sm text-[#5E5C55]">
                  未找到直接相关的法规或判例，建议换用更具体的法律关键词或切换为“相似条款联想”。
                </div>
              ) : (
                <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-[#E5E2D7] flex items-center justify-between">
                    <div className="flex items-center gap-2 font-editorial text-base font-semibold text-[#141413]">
                      <BookOpen className="w-4 h-4 text-[#C25E3C]" />
                      相关法规与判例依据
                    </div>
                    <span className="text-xs text-[#5E5C55] font-mono tabular-nums">
                      共找到 {result.hits.length} 条
                    </span>
                  </div>

                  <div className="divide-y divide-[#E5E2D7] bg-[#FFFFFF]">
                    {result.hits.map((hit, idx) => {
                      const isHighRelevance = idx < 2;
                      return (
                        <div
                          key={hit.knowledge_id}
                          className="px-6 py-5 hover:bg-[#FAF9F5] transition-colors space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-[#C25E3C]">
                                {hit.code}
                              </span>
                              <span aria-hidden="true" className="text-[#D4D0C3]">
                                ·
                              </span>
                              <span className="text-xs text-[#5E5C55]">{hit.category}</span>
                            </div>
                            <span
                              className={`text-xs font-medium ${
                                isHighRelevance ? 'text-[#2E6A46]' : 'text-[#5E5C55]'
                              }`}
                            >
                              {isHighRelevance ? '高度相关' : '相关参考'}
                            </span>
                          </div>

                          <h3 className="font-editorial text-[15px] font-semibold text-[#141413]">
                            {hit.title}
                          </h3>

                          <p className="text-sm legal-prose text-[#3D3D3A] leading-relaxed">
                            {hit.content}
                          </p>

                          {hit.matched_terms.length > 0 && (
                            <div className="text-xs text-[#5E5C55] pt-1">
                              匹配要点：
                              <span className="text-[#141413] font-medium ml-1">
                                {hit.matched_terms.join('、')}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Manage Statutes & Company Policies */}
      {subTab === 'library' && (
        <div className="space-y-6">
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="text-xs text-[#3D3D3A] leading-relaxed">
                当前已收录{' '}
                <strong className="font-mono tabular-nums text-[#141413]">
                  {knowledge.length}
                </strong>{' '}
                条法律条文、典型判例与企业制度。新添加的条款会自动生效，无需额外配置。
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowAddForm((v) => !v);
                  setKbError(null);
                  setKbSuccess(null);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#141413] hover:bg-[#2B2B28] rounded-lg transition-colors whitespace-nowrap shrink-0 self-start md:self-auto cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {showAddForm ? '收起表单' : '添加法规或制度'}
              </button>
            </div>

            {kbSuccess && (
              <div className="p-3.5 text-xs text-[#2E6A46] bg-[#EFF7F1] border border-[#C6E2CE] rounded-lg">
                {kbSuccess}
              </div>
            )}
            {kbError && (
              <div className="p-3.5 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-lg">
                {kbError}
              </div>
            )}

            {showAddForm && (
              <form
                onSubmit={handleAddLaw}
                className="pt-5 border-t border-[#E5E2D7] grid grid-cols-1 md:grid-cols-2 gap-3.5"
              >
                <input
                  required
                  value={newLaw.code}
                  onChange={(e) => setNewLaw({ ...newLaw, code: e.target.value })}
                  placeholder="条文编号（如：民法典-第509条 或 公司制度-采购第3条）"
                  className="px-3.5 py-2 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                />
                <input
                  required
                  value={newLaw.category}
                  onChange={(e) => setNewLaw({ ...newLaw, category: e.target.value })}
                  placeholder="所属分类（如：民法典·合同编、企业内控制度）"
                  className="px-3.5 py-2 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                />
                <input
                  required
                  value={newLaw.title}
                  onChange={(e) => setNewLaw({ ...newLaw, title: e.target.value })}
                  placeholder="条文标题"
                  className="px-3.5 py-2 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                />
                <input
                  value={newLaw.keywords}
                  onChange={(e) => setNewLaw({ ...newLaw, keywords: e.target.value })}
                  placeholder="相关主题词（逗号分隔，方便后续查找）"
                  className="px-3.5 py-2 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                />
                <textarea
                  required
                  rows={3}
                  value={newLaw.content}
                  onChange={(e) => setNewLaw({ ...newLaw, content: e.target.value })}
                  placeholder="输入完整的法条、判例或公司制度内容..."
                  className="md:col-span-2 px-3.5 py-2.5 text-sm legal-prose bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                />
                <div className="md:col-span-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="px-4 py-2 text-xs font-medium text-[#3D3D3A] bg-[#FAF9F5] border border-[#D4D0C3] rounded-lg hover:bg-[#EFECE3] cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={savingLaw}
                    className="px-5 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 cursor-pointer"
                  >
                    {savingLaw ? '正在保存...' : '保存到法规库'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Search & Statute List */}
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E5E2D7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-editorial text-base font-semibold text-[#141413]">
                <BookOpen className="w-4 h-4 text-[#C25E3C]" />
                已收录法规与判例明细
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#87857D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={kbSearch}
                  onChange={(e) => setKbSearch(e.target.value)}
                  placeholder="搜索条文编号、标题或内容..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                />
              </div>
            </div>

            {filteredKnowledge.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#5E5C55] bg-[#FFFFFF]">
                未找到匹配的法规或制度条目，请调整搜索关键词。
              </div>
            ) : (
              <div className="overflow-x-auto bg-[#FFFFFF]">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#EFECE3]/70 border-b border-[#E5E2D7] text-xs font-semibold text-[#3D3D3A]">
                      <th className="py-3 px-6 w-48">编号与分类</th>
                      <th className="py-3 px-4 w-52">标题</th>
                      <th className="py-3 px-4">条文内容</th>
                      <th className="py-3 px-6 w-16 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E2D7]">
                    {filteredKnowledge.map((item) => (
                      <tr key={item.id} className="hover:bg-[#FAF9F5] transition-colors">
                        <td className="py-3.5 px-6 align-top">
                          <div className="font-mono text-xs font-semibold text-[#C25E3C]">
                            {item.code}
                          </div>
                          <div className="text-xs text-[#5E5C55] mt-0.5">{item.category}</div>
                        </td>
                        <td className="py-3.5 px-4 align-top font-medium text-[#141413] text-xs">
                          {item.title}
                        </td>
                        <td className="py-3.5 px-4 align-top text-xs legal-prose text-[#3D3D3A]">
                          {item.content}
                        </td>
                        <td className="py-3.5 px-6 align-top text-right">
                          <button
                            type="button"
                            title="删除条文"
                            onClick={() => setPendingDeleteLaw(item)}
                            className="p-1 text-[#87857D] hover:text-[#B42318] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingDeleteLaw !== null}
        title="确认删除法规或制度？"
        description={
          pendingDeleteLaw
            ? `删除“${pendingDeleteLaw.code} ${pendingDeleteLaw.title}”后，后续合同审查与法条查询将不再引用该条文。`
            : ''
        }
        confirmLabel="确认删除"
        loading={deletingLaw}
        onCancel={() => setPendingDeleteLaw(null)}
        onConfirm={() => void handleConfirmDeleteLaw()}
      />
    </div>
  );
}
