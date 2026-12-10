import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileEdit,
  FileWarning,
  Layers,
  Loader2,
  Play,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ContractDetailPayload } from '../lib/api.ts';
import type { BatchPipelineItem, ContractSummary, ModuleId, RiskLevel } from '../shared/types.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface OverviewViewProps {
  contracts: ContractSummary[];
  activeContractId: number | null;
  detail: ContractDetailPayload | null;
  loading: boolean;
  runningPipeline: boolean;
  runningBatch: boolean;
  batchResult: { items: BatchPipelineItem[]; total_latency_ms: number } | null;
  onClearBatchResult: () => void;
  onSelectContract: (id: number) => void;
  onRunPipeline: () => void;
  onRunBatchPipeline: () => void;
  onUpdateContractText: (id: number, rawText: string) => Promise<{ risk_index: number }>;
  onDeleteContract: (id: number) => Promise<void>;
  onNavigateModule: (mod: ModuleId) => void;
}

const RISK_META: Record<RiskLevel, { label: string; text: string; bar: string }> = {
  HIGH: { label: '高风险', text: 'text-[#B42318]', bar: 'bg-[#C0392B]' },
  MEDIUM: { label: '中风险', text: 'text-[#9A5B13]', bar: 'bg-[#C67D24]' },
  LOW: { label: '低风险', text: 'text-[#2E6A46]', bar: 'bg-[#3B7A54]' },
};

const CORE_CATEGORIES = [
  '房屋租赁合同',
  '暑假工兼职合同',
  '实习生合同',
  '正式入职合同',
  '技术开发合同',
  '买卖与采购合同',
] as const;

const CATEGORY_SHORT_LABEL: Record<string, string> = {
  房屋租赁合同: '房屋租赁',
  暑假工兼职合同: '暑假工兼职',
  实习生合同: '实习生',
  正式入职合同: '正式入职',
  技术开发合同: '技术开发',
  买卖与采购合同: '买卖采购',
  通用商事合同: '通用商事',
};

export function OverviewView({
  contracts,
  activeContractId,
  detail,
  loading,
  runningPipeline,
  runningBatch,
  batchResult,
  onClearBatchResult,
  onSelectContract,
  onRunPipeline,
  onRunBatchPipeline,
  onUpdateContractText,
  onDeleteContract,
  onNavigateModule,
}: OverviewViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [rightTab, setRightTab] = useState<'summary' | 'edit'>('summary');
  const [draftText, setDraftText] = useState<string>('');
  const [savingText, setSavingText] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ContractSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const active = detail?.contract ?? contracts.find((c) => c.id === activeContractId) ?? null;

  useEffect(() => {
    setDraftText(active?.raw_text ?? '');
    setSaveNotice(null);
    setSaveError(null);
  }, [active?.id, active?.raw_text]);

  const isTextDirty = active ? draftText !== active.raw_text : false;

  const handleSaveEditedText = async () => {
    if (!active || !draftText.trim()) return;
    setSavingText(true);
    setSaveError(null);
    setSaveNotice(null);
    try {
      const res = await onUpdateContractText(active.id, draftText);
      setSaveNotice(`正文已保存并自动重新完成审查，当前综合风险指数更新为 ${res.risk_index}/100。`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '保存合同正文失败，请稍后重试');
    } finally {
      setSavingText(false);
    }
  };

  const handleConfirmDeleteContract = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await onDeleteContract(pendingDelete.id);
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };
  const breakdown = detail?.risk_index_breakdown ?? null;
  const activeScore = breakdown?.score ?? active?.risk_index ?? 0;
  const activeLevel: RiskLevel = breakdown?.level ?? active?.risk_level ?? 'LOW';
  const riskMeta = RISK_META[activeLevel];

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of contracts) {
      counts[c.contract_type] = (counts[c.contract_type] ?? 0) + 1;
    }
    return counts;
  }, [contracts]);

  const filterCategories = useMemo(() => {
    const set = new Set<string>(CORE_CATEGORIES);
    for (const c of contracts) {
      set.add(c.contract_type);
    }
    return Array.from(set).filter((cat) => (categoryCounts[cat] ?? 0) > 0);
  }, [contracts, categoryCounts]);

  const filteredContracts = useMemo(() => {
    const kw = searchQuery.trim().toLowerCase();
    return contracts.filter((c) => {
      if (selectedCategory !== 'ALL' && c.contract_type !== selectedCategory) {
        return false;
      }
      if (kw) {
        return (
          c.title.toLowerCase().includes(kw) ||
          c.contract_type.toLowerCase().includes(kw) ||
          c.raw_text.toLowerCase().includes(kw)
        );
      }
      return true;
    });
  }, [contracts, selectedCategory, searchQuery]);

  const topRiskClauses = useMemo(() => {
    if (!detail?.classifications) return [];
    const rank: Record<RiskLevel, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
    return [...detail.classifications]
      .filter((c) => c.risk_level !== 'LOW')
      .sort((a, b) => rank[b.risk_level] - rank[a.risk_level] || b.confidence - a.confidence)
      .slice(0, 4);
  }, [detail]);

  const topRuleHits = useMemo(() => {
    return (detail?.rule_hits ?? []).slice(0, 4);
  }, [detail]);

  return (
    <div className="space-y-6">
      {/* Focused Header: Contract Library & Batch Pre-Review */}
      <section className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 lg:p-7">
        <div className="flex flex-col xl:flex-row xl:items-end xl:justify-between gap-5">
          <div className="space-y-2 max-w-3xl">
            <div className="text-xs font-medium text-[#C25E3C]">合同库与批量审查</div>
            <h1 className="font-editorial text-2xl font-medium text-[#141413] leading-snug">
              待审合同管理与全库风险对比
            </h1>
            <p className="text-sm text-[#3D3D3A] leading-relaxed">
              按房屋租赁、暑期兼职、在校实习、正式入职、技术开发与商事采购快速查找和切换合同，支持一键全库批量预审对比并查看核心风险摘要。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={contracts.length === 0 || runningBatch || runningPipeline}
              onClick={onRunBatchPipeline}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#141413] bg-[#EFECE3] border border-[#D4D0C3] rounded-lg hover:bg-[#E5E1D5] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-[#C25E3C]" />
              {runningBatch ? '正在批量预审...' : `批量预审全部 (${contracts.length})`}
            </button>
            <button
              type="button"
              disabled={!active || runningPipeline || runningBatch}
              onClick={onRunPipeline}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {runningPipeline ? '正在重新预审...' : '重新预审当前合同'}
            </button>
          </div>
        </div>

        {/* Active Contract Quantitative KPI Strip */}
        {active && (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-6 mt-7 pt-6 border-t border-[#E5E2D7]">
            <div>
              <div className="text-xs text-[#5E5C55]">当前待审合同</div>
              <div className="text-sm font-semibold text-[#141413] mt-1.5 truncate" title={active.title}>
                {active.title}
              </div>
              <div className="text-xs text-[#5E5C55] mt-1">
                {active.contract_type} · {active.raw_text.length} 字
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#5E5C55]">综合风险指数</span>
                <span className={`font-semibold ${riskMeta.text}`}>{riskMeta.label}</span>
              </div>
              <div className="flex items-baseline gap-1 mt-1">
                <span className={`text-2xl font-semibold font-mono tabular-nums ${riskMeta.text}`}>
                  {activeScore}
                </span>
                <span className="text-xs font-mono text-[#87857D]">/ 100</span>
              </div>
              <div className="h-1.5 w-full bg-[#EAE6DA] rounded-full overflow-hidden mt-2">
                <div
                  className={`h-full transition-all duration-300 ${riskMeta.bar}`}
                  style={{ width: `${Math.max(4, activeScore)}%` }}
                />
              </div>
              {breakdown && (
                <div className="text-[11px] text-[#5E5C55] mt-1.5 tabular-nums">
                  {breakdown.policy_conflict_count > 0 ? (
                    <span className="text-[#B42318] font-medium inline-flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      触发 {breakdown.policy_conflict_count} 项合规红线
                    </span>
                  ) : (
                    `高风险 ${breakdown.high_clause_count} 条 · 触发规则 ${breakdown.rule_hit_count} 项`
                  )}
                </div>
              )}
            </div>

            <div>
              <div className="text-xs text-[#5E5C55]">已拆解条款</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[#141413] mt-1">
                {active.clause_count}
              </div>
              <div className="text-xs text-[#5E5C55] mt-1">
                高风险 {active.high_risk_count} · 中风险 {active.medium_risk_count}
              </div>
            </div>

            <div>
              <div className="text-xs text-[#5E5C55]">关键信息核验</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[#141413] mt-1">
                {active.entity_count}
              </div>
              <div className="text-xs text-[#5E5C55] mt-1">
                {(detail?.entity_conflicts.length ?? 0) > 0 ? (
                  <span className="text-[#B42318] font-medium">
                    含 {detail?.entity_conflicts.length} 项冲突预警
                  </span>
                ) : (
                  '六类核心信息'
                )}
              </div>
            </div>

            <div>
              <div className="text-xs text-[#5E5C55]">改写合同与报告</div>
              <div
                className={`text-base font-semibold mt-1.5 ${
                  (active.revision_count ?? 0) > 0 || active.report_count > 0
                    ? 'text-[#2E6A46]'
                    : 'text-[#3D3D3A]'
                }`}
              >
                {(active.revision_count ?? 0) > 0
                  ? `已改写 ${active.revision_count} 份修订版`
                  : active.report_count > 0
                    ? `已归档 ${active.report_count} 份报告`
                    : '待一键改写'}
              </div>
              <button
                type="button"
                onClick={() => onNavigateModule('module5')}
                className="text-xs font-medium text-[#C25E3C] hover:underline mt-1 cursor-pointer"
              >
                {(active.revision_count ?? 0) > 0
                  ? '查看修订版与导出 Word →'
                  : '一键改写并导出合同 →'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Batch Pre-Review Comparative Drawer */}
      {batchResult && (
        <section className="bg-[#FAF9F5] border border-[#E6C5B4] rounded-xl overflow-hidden">
          <div className="px-6 py-4 bg-[#F6EAE3]/70 border-b border-[#E5E2D7] flex items-center justify-between gap-4">
            <div>
              <h2 className="font-editorial text-base font-semibold text-[#141413]">
                全库批量预审对比结果（共 {batchResult.items.length} 份合同）
              </h2>
              <p className="text-xs text-[#5E5C55] mt-0.5">
                点击任意合同行即可切换查看详情与风险条款
              </p>
            </div>
            <button
              type="button"
              onClick={onClearBatchResult}
              className="p-1.5 text-[#5E5C55] hover:text-[#141413] rounded-lg hover:bg-[#EFECE3] cursor-pointer"
              aria-label="收起批量预审结果"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#EFECE3]/70 border-b border-[#E5E2D7] text-[#3D3D3A]">
                  <th className="py-3 px-5 font-semibold">合同名称</th>
                  <th className="py-3 px-3 font-semibold">条款 / 关键信息</th>
                  <th className="py-3 px-3 font-semibold">高风险 / 中风险</th>
                  <th className="py-3 px-3 font-semibold">触发规则与红线</th>
                  <th className="py-3 px-5 font-semibold text-right">综合风险指数</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2D7]">
                {batchResult.items.map((item) => {
                  const meta = RISK_META[item.risk_level];
                  const isSelected = item.contract_id === activeContractId;
                  return (
                    <tr
                      key={item.contract_id}
                      onClick={() => onSelectContract(item.contract_id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#F6EAE3]/60' : 'hover:bg-[#EFECE3]/50'
                      }`}
                    >
                      <td className="py-3 px-5">
                        <div className="font-semibold text-[#141413]">{item.title}</div>
                        <div className="text-[11px] text-[#5E5C55]">{item.contract_type}</div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-[#3D3D3A]">
                        {item.clause_count} 条 / {item.entity_count} 项
                        {item.conflict_count > 0 && (
                          <span className="text-[#B42318] font-sans ml-1.5">
                            ({item.conflict_count}处冲突)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums">
                        <span className="text-[#B42318] font-semibold">{item.high_risk_count}</span>
                        <span className="text-[#87857D] mx-1">/</span>
                        <span className="text-[#9A5B13]">{item.medium_risk_count}</span>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-[#3D3D3A]">
                        {item.rule_hit_count} 条规则
                        {item.policy_conflict_count > 0 && (
                          <span className="text-[#B42318] font-sans font-semibold ml-1.5">
                            · {item.policy_conflict_count} 项红线
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <span className={`font-mono tabular-nums font-semibold ${meta.text}`}>
                            {item.risk_index}
                          </span>
                          <span className={`text-[11px] font-medium ${meta.text}`}>
                            {meta.label}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Main 2-Column Split: Searchable 6-Category Library + Active Contract Risk Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Searchable & Filterable Contract Library */}
        <section className="lg:col-span-7 bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5E2D7] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-editorial text-[17px] font-semibold text-[#141413]">待审合同库</h2>
                <p className="text-xs text-[#5E5C55] mt-0.5">
                  共 {contracts.length} 份合同 · 当前展示 {filteredContracts.length} 份 · 点击行切换当前审查件
                </p>
              </div>
              {(selectedCategory !== 'ALL' || searchQuery.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('ALL');
                    setSearchQuery('');
                  }}
                  className="text-xs font-medium text-[#C25E3C] hover:underline whitespace-nowrap cursor-pointer"
                >
                  重置筛选
                </button>
              )}
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#87857D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="检索合同标题、类型或条款关键词..."
                className="w-full pl-8 pr-8 py-1.5 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="清空搜索词"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#87857D] hover:text-[#141413] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Interactive Category Filter Buttons */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className={`px-2.5 py-1 text-[11px] rounded-md transition-colors whitespace-nowrap cursor-pointer border ${
                  selectedCategory === 'ALL'
                    ? 'bg-[#141413] text-[#FAF9F5] border-[#141413] font-medium'
                    : 'bg-[#EFECE3] text-[#3D3D3A] border-[#E5E2D7] hover:bg-[#E5E1D5]'
                }`}
              >
                全部 ({contracts.length})
              </button>
              {filterCategories.map((cat) => {
                const isActive = selectedCategory === cat;
                const shortLabel = CATEGORY_SHORT_LABEL[cat] ?? cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-2.5 py-1 text-[11px] rounded-md transition-colors whitespace-nowrap cursor-pointer border ${
                      isActive
                        ? 'bg-[#F6EAE3] text-[#C25E3C] border-[#E6C5B4] font-semibold'
                        : 'bg-[#EFECE3] text-[#3D3D3A] border-[#E5E2D7] hover:bg-[#E5E1D5]'
                    }`}
                  >
                    {shortLabel} ({categoryCounts[cat] ?? 0})
                  </button>
                );
              })}
            </div>
          </div>

          {loading ? (
            <div className="p-5 space-y-3">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-16 bg-[#EFECE3] rounded-lg animate-pulse" />
              ))}
            </div>
          ) : filteredContracts.length === 0 ? (
            <div className="px-6 py-10 text-center space-y-2.5">
              <div className="text-sm font-medium text-[#3D3D3A]">未匹配到符合条件的合同</div>
              <p className="text-xs text-[#5E5C55]">
                可切换上方合同分类或清空关键词重新检索，也可通过顶栏“导入合同”上传新文件。
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('ALL');
                  setSearchQuery('');
                }}
                className="inline-flex items-center px-3 py-1.5 text-xs font-medium text-[#141413] bg-[#EFECE3] border border-[#D4D0C3] rounded-lg hover:bg-[#E5E1D5] transition-colors cursor-pointer"
              >
                显示全部合同
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#E5E2D7]">
              {filteredContracts.map((c) => {
                const selected = c.id === activeContractId;
                const cMeta = RISK_META[c.risk_level ?? 'LOW'];
                return (
                  <div
                    key={c.id}
                    onClick={() => onSelectContract(c.id)}
                    className={`px-6 py-4 cursor-pointer transition-colors ${
                      selected ? 'bg-[#F6EAE3]/70' : 'hover:bg-[#EFECE3]/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-sm font-semibold truncate ${
                              selected ? 'text-[#C25E3C]' : 'text-[#141413]'
                            }`}
                          >
                            {c.title}
                          </span>
                          <span
                            className={`text-xs font-mono tabular-nums font-semibold shrink-0 ${cMeta.text}`}
                          >
                            指数 {c.risk_index ?? 0}
                          </span>
                        </div>
                        <div className="text-xs text-[#5E5C55] mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{c.contract_type}</span>
                          <span aria-hidden="true" className="text-[#87857D]">·</span>
                          <span className="font-mono tabular-nums">{c.raw_text.length} 字</span>
                          <span aria-hidden="true" className="text-[#87857D]">·</span>
                          <span className="font-mono tabular-nums">{c.clause_count} 条款</span>
                          {c.high_risk_count > 0 && (
                            <>
                              <span aria-hidden="true" className="text-[#87857D]">·</span>
                              <span className="text-[#B42318] font-medium">
                                {c.high_risk_count} 项高风险
                              </span>
                            </>
                          )}
                          {(c.revision_count ?? 0) > 0 && (
                            <>
                              <span aria-hidden="true" className="text-[#87857D]">·</span>
                              <span className="text-[#2E6A46] font-medium">
                                {c.revision_count} 份修订版
                              </span>
                            </>
                          )}
                          {c.report_count > 0 && (
                            <>
                              <span aria-hidden="true" className="text-[#87857D]">·</span>
                              <span className="text-[#2E6A46]">{c.report_count} 份报告</span>
                            </>
                          )}
                        </div>
                      </div>
                      {contracts.length > 1 && (
                        <button
                          type="button"
                          title="删除此合同"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDelete(c);
                          }}
                          className="p-1.5 text-[#87857D] hover:text-[#B42318] rounded-lg transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Active Contract Risk Snapshot & Inline Original Text Editor */}
        <section className="lg:col-span-5 bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5E2D7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-editorial text-[17px] font-semibold text-[#141413]">
                {rightTab === 'summary' ? '当前合同风险速览' : '查看与编辑合同原文'}
              </h2>
              <p className="text-xs text-[#5E5C55] mt-0.5 truncate">
                {active ? active.title : '请从左侧选择一份合同'}
              </p>
            </div>

            {active && (
              <div className="flex items-center gap-1 p-1 bg-[#EFECE3] border border-[#E5E2D7] rounded-lg shrink-0 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setRightTab('summary')}
                  className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer border ${
                    rightTab === 'summary'
                      ? 'bg-[#FAF9F5] text-[#141413] font-semibold border-[#E5E2D7]'
                      : 'text-[#5E5C55] hover:text-[#141413] font-medium border-transparent'
                  }`}
                >
                  风险速览
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('edit')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer border ${
                    rightTab === 'edit'
                      ? 'bg-[#FAF9F5] text-[#141413] font-semibold border-[#E5E2D7]'
                      : 'text-[#5E5C55] hover:text-[#141413] font-medium border-transparent'
                  }`}
                >
                  <FileEdit className="w-3 h-3" />
                  编辑原文
                </button>
              </div>
            )}
          </div>

          {!active ? (
            <div className="px-6 py-10 text-center text-xs text-[#5E5C55]">
              请选择左侧合同以查看预审风险要点或编辑正文。
            </div>
          ) : rightTab === 'edit' ? (
            <div className="p-5 space-y-3.5 bg-[#FFFFFF]">
              <div className="flex items-center justify-between gap-2 text-xs text-[#5E5C55]">
                <span>修改正文并保存后，将自动重新整理条款、核验金额并更新风险评分。</span>
                <span className="font-mono tabular-nums shrink-0">{draftText.length} 字</span>
              </div>

              <textarea
                rows={15}
                value={draftText}
                onChange={(e) => {
                  setDraftText(e.target.value);
                  setSaveNotice(null);
                }}
                placeholder="在此修改合同正文..."
                className="w-full p-3.5 text-xs legal-prose bg-[#FAF9F5] border border-[#D4D0C3] rounded-lg text-[#141413] focus:outline-none focus:border-[#C25E3C]"
              />

              {saveError && (
                <div className="p-3 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-lg">
                  {saveError}
                </div>
              )}

              {saveNotice && (
                <div className="p-3 text-xs text-[#2E6A46] bg-[#EFF7F1] border border-[#C6E2CE] rounded-lg flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{saveNotice}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#E5E2D7]">
                <button
                  type="button"
                  disabled={!isTextDirty || savingText}
                  onClick={() => {
                    setDraftText(active.raw_text);
                    setSaveNotice(null);
                    setSaveError(null);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#5E5C55] bg-[#FAF9F5] border border-[#D4D0C3] rounded-lg hover:bg-[#EFECE3] disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  还原修改
                </button>
                <button
                  type="button"
                  disabled={savingText || !draftText.trim() || !isTextDirty}
                  onClick={() => void handleSaveEditedText()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {savingText && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {savingText ? '正在保存并重新审查...' : '保存修改并重新审查'}
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[#E5E2D7]">
              {/* Matched Policy / Custom Risk Rules */}
              <div className="px-6 py-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#141413] inline-flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 text-[#C25E3C]" />
                    命中风控规则与制度红线
                  </span>
                  <span className="font-mono tabular-nums text-[#5E5C55]">
                    {detail?.rule_hits.length ?? 0} 项
                  </span>
                </div>
                {topRuleHits.length === 0 ? (
                  <p className="text-xs text-[#5E5C55]">当前合同暂未触发高危内控规则。</p>
                ) : (
                  <div className="space-y-2">
                    {topRuleHits.map((hit) => (
                      <div key={hit.rule_id} className="text-xs space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`font-medium truncate ${
                              hit.is_policy ? 'text-[#B42318]' : 'text-[#141413]'
                            }`}
                          >
                            {hit.rule_name}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-[#5E5C55] shrink-0">
                            {hit.matched_keywords.length} 处命中
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5E5C55] line-clamp-2">{hit.advice}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Top Flagged Clauses */}
              <div className="px-6 py-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#141413] inline-flex items-center gap-1.5">
                    <FileWarning className="w-3.5 h-3.5 text-[#C25E3C]" />
                    重点风险条款摘录
                  </span>
                  <span className="font-mono tabular-nums text-[#5E5C55]">
                    {topRiskClauses.length} 条
                  </span>
                </div>
                {topRiskClauses.length === 0 ? (
                  <p className="text-xs text-[#5E5C55]">暂无中高风险条款记录，可点击上方重新预审。</p>
                ) : (
                  <div className="space-y-2.5">
                    {topRiskClauses.map((cls) => {
                      const meta = RISK_META[cls.risk_level];
                      return (
                        <div key={cls.id} className="text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[#141413] truncate">
                              {cls.clause_heading}
                            </span>
                            <span className={`text-[11px] font-semibold shrink-0 ${meta.text}`}>
                              {cls.risk_category}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#5E5C55] line-clamp-2 leading-relaxed">
                            {cls.clause_content}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Focused Next-Step Action Links */}
              <div className="px-6 py-4 bg-[#F5F4ED]/60 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onNavigateModule('module3')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#141413] hover:text-[#C25E3C] transition-colors whitespace-nowrap cursor-pointer"
                >
                  查看完整风险审查
                  <ArrowRight className="w-3.5 h-3.5 text-[#C25E3C]" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateModule('module5')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FAF9F5] bg-[#141413] rounded-lg hover:bg-[#2B2B28] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  一键改写与导出合同
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="确认删除这份合同？"
        description={
          pendingDelete
            ? `删除《${pendingDelete.title}》后，该合同下的风险诊断记录、改写修订版与历史审查报告也会一并移除，且无法恢复。`
            : ''
        }
        loading={deleting}
        onConfirm={handleConfirmDeleteContract}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
