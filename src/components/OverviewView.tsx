import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  Layers,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { ContractDetailPayload } from '../lib/api.ts';
import type { BatchPipelineItem, ContractSummary, ModuleId, RiskLevel } from '../shared/types.ts';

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
  onOpenNewContract: () => void;
  onDeleteContract: (id: number) => void;
  onNavigateModule: (mod: ModuleId) => void;
}

const RISK_META: Record<RiskLevel, { label: string; text: string; bar: string }> = {
  HIGH: { label: '高风险', text: 'text-[#DC2626]', bar: 'bg-[#DC2626]' },
  MEDIUM: { label: '中风险', text: 'text-[#D97706]', bar: 'bg-[#D97706]' },
  LOW: { label: '低风险', text: 'text-[#16A34A]', bar: 'bg-[#16A34A]' },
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
  onOpenNewContract,
  onDeleteContract,
  onNavigateModule,
}: OverviewViewProps) {
  const active = detail?.contract ?? contracts.find((c) => c.id === activeContractId) ?? null;
  const breakdown = detail?.risk_index_breakdown ?? null;
  const activeScore = breakdown?.score ?? active?.risk_index ?? 0;
  const activeLevel: RiskLevel = breakdown?.level ?? active?.risk_level ?? 'LOW';
  const riskMeta = RISK_META[activeLevel];

  const pipelineSteps: Array<{
    id: ModuleId;
    stage: string;
    title: string;
    capability: string;
    algorithm: string;
    done: boolean;
    metricText: string;
  }> = [
    {
      id: 'module1',
      stage: '阶段 01',
      title: '合同解析与法条知识库',
      capability: '语料清洗与索引',
      algorithm: '噪声清洗 · 中文“第X条”结构切分 · 倒排词频与向量索引',
      done: (active?.clause_count ?? 0) > 0,
      metricText: active?.clause_count ? `已切分 ${active.clause_count} 条款` : '待解析',
    },
    {
      id: 'module2',
      stage: '阶段 02',
      title: '法律要素与命名实体识别',
      capability: '关键要素抽取',
      algorithm: '法律词典逆向最大匹配 + 上下文规则 · 金额大小写一致性核验',
      done: (active?.entity_count ?? 0) > 0,
      metricText: active?.entity_count ? `已识别 ${active.entity_count} 项要素` : '待抽取',
    },
    {
      id: 'module3',
      stage: '阶段 03',
      title: '条款风险评级与制度红线引擎',
      capability: '分类评级 + 规则红线',
      algorithm: 'TF-IDF 朴素贝叶斯 6 分类 + 自定义风控规则与企业内控红线评分',
      done: (detail?.classifications.length ?? 0) > 0,
      metricText: detail?.classifications.length
        ? `指数 ${activeScore} · 命中 ${detail.rule_hits.length} 规则`
        : '待评级',
    },
    {
      id: 'module4',
      stage: '阶段 04',
      title: '法条与司法类案混合检索',
      capability: '法律依据召回',
      algorithm: 'BM25 稀疏检索 + 语义向量余弦相似度 + 加权 RRF 融合排序',
      done: true,
      metricText: '法规、类案与企业制度库就绪',
    },
    {
      id: 'module5',
      stage: '阶段 05',
      title: 'RAG 智能审查报告与条款改写',
      capability: '溯源报告与 Word 导出',
      algorithm: '法条与制度红线溯源生成 · 公平改写对照 · 历史版本归档与 DOCX 导出',
      done: Boolean(active?.has_report),
      metricText:
        active && active.report_count > 0
          ? `已归档 ${active.report_count} 份报告`
          : '待生成',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Summary Strip */}
      <section className="bg-white border border-[#E2E8F0] rounded-lg p-6">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <h1 className="text-xl font-semibold text-[#0F172A] tracking-tight">
              中文合同智能审查与法律合规工作台
            </h1>
            <p className="text-sm text-[#475569] leading-relaxed">
              面向企业法务与商事签约的一体化审查平台：支持 Word/PDF 合同导入、批量预审对比、0–100 综合风险量化评分、企业制度红线冲突拦截以及带法条溯源的 Word 审查报告导出。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenNewContract}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              导入合同
            </button>
            <button
              type="button"
              disabled={contracts.length === 0 || runningBatch || runningPipeline}
              onClick={onRunBatchPipeline}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1E3A8A] bg-[#EFF6FF] border border-[#BFDBFE] rounded-md hover:bg-[#DBEAFE] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" />
              {runningBatch ? '正在批量预审...' : `批量预审全部 (${contracts.length})`}
            </button>
            <button
              type="button"
              disabled={!active || runningPipeline || runningBatch}
              onClick={onRunPipeline}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1D4ED8] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {runningPipeline ? '正在执行智能解析...' : '一键预审当前合同'}
            </button>
          </div>
        </div>

        {/* Active Contract Quantitative KPI Strip */}
        {active && (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-5 mt-6 pt-5 border-t border-[#E2E8F0]">
            <div>
              <div className="text-xs text-[#64748B]">当前待审合同</div>
              <div className="text-sm font-semibold text-[#0F172A] mt-1 truncate" title={active.title}>
                {active.title}
              </div>
              <div className="text-xs text-[#64748B] mt-0.5">
                {active.contract_type} · {active.raw_text.length} 字
              </div>
            </div>

            {/* 0-100 Weighted Risk Index KPI */}
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#64748B]">综合风险指数</span>
                <span className={`font-semibold ${riskMeta.text}`}>{riskMeta.label}</span>
              </div>
              <div className="flex items-baseline gap-1 mt-1">
                <span className={`text-2xl font-semibold font-mono tabular-nums ${riskMeta.text}`}>
                  {activeScore}
                </span>
                <span className="text-xs font-mono text-[#94A3B8]">/ 100</span>
              </div>
              <div className="h-1.5 w-full bg-[#F1F5F9] rounded-xs overflow-hidden mt-1.5">
                <div
                  className={`h-full transition-all duration-300 ${riskMeta.bar}`}
                  style={{ width: `${Math.max(4, activeScore)}%` }}
                />
              </div>
              {breakdown && (
                <div className="text-[11px] text-[#64748B] mt-1 font-mono tabular-nums">
                  {breakdown.policy_conflict_count > 0 ? (
                    <span className="text-[#DC2626] font-sans font-medium inline-flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      触发 {breakdown.policy_conflict_count} 项企业制度红线
                    </span>
                  ) : (
                    `分类 ${breakdown.classifier_score} + 规则 ${breakdown.rule_score} + 加权 ${breakdown.policy_penalty}`
                  )}
                </div>
              )}
            </div>

            <div>
              <div className="text-xs text-[#64748B]">已解析条款</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
                {active.clause_count}
              </div>
              <div className="text-xs text-[#64748B]">
                高危 {active.high_risk_count} · 中危 {active.medium_risk_count}
              </div>
            </div>

            <div>
              <div className="text-xs text-[#64748B]">识别法律要素</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
                {active.entity_count}
              </div>
              <div className="text-xs text-[#64748B]">
                {(detail?.entity_conflicts.length ?? 0) > 0 ? (
                  <span className="text-[#DC2626] font-medium">
                    含 {detail?.entity_conflicts.length} 项冲突预警
                  </span>
                ) : (
                  '六大类核心要素'
                )}
              </div>
            </div>

            <div>
              <div className="text-xs text-[#64748B]">审查报告归档</div>
              <div
                className={`text-base font-semibold mt-1.5 ${
                  active.report_count > 0 ? 'text-[#16A34A]' : 'text-[#475569]'
                }`}
              >
                {active.report_count > 0 ? `已归档 ${active.report_count} 份版本` : '尚未生成'}
              </div>
              <button
                type="button"
                onClick={() => onNavigateModule('module5')}
                className="text-xs text-[#1E3A8A] hover:underline mt-1 cursor-pointer"
              >
                {active.report_count > 0 ? '查看报告与导出 Word →' : '前往生成审查报告 →'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Batch Pre-Review Comparative Drawer */}
      {batchResult && (
        <section className="bg-white border border-[#BFDBFE] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 bg-[#EFF6FF]/60 border-b border-[#E2E8F0] flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                全库批量预审对比结果（共 {batchResult.items.length} 份合同）
              </h2>
              <p className="text-xs text-[#475569] mt-0.5 font-mono tabular-nums">
                总耗时 {batchResult.total_latency_ms} ms · 点击任意合同行可切换全局审查上下文
              </p>
            </div>
            <button
              type="button"
              onClick={onClearBatchResult}
              className="p-1.5 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              aria-label="收起批量预审结果"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569]">
                  <th className="py-2.5 px-4 font-semibold">合同名称</th>
                  <th className="py-2.5 px-3 font-semibold">条款 / 要素</th>
                  <th className="py-2.5 px-3 font-semibold">高危 / 中危</th>
                  <th className="py-2.5 px-3 font-semibold">规则 / 红线命中</th>
                  <th className="py-2.5 px-3 font-semibold">综合风险指数</th>
                  <th className="py-2.5 px-3 font-semibold text-right">耗时</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {batchResult.items.map((item) => {
                  const meta = RISK_META[item.risk_level];
                  const isSelected = item.contract_id === activeContractId;
                  return (
                    <tr
                      key={item.contract_id}
                      onClick={() => onSelectContract(item.contract_id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#EFF6FF]/60' : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-[#0F172A]">{item.title}</div>
                        <div className="text-[11px] text-[#64748B]">{item.contract_type}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[#334155]">
                        {item.clause_count} 条 / {item.entity_count} 要素
                        {item.conflict_count > 0 && (
                          <span className="text-[#DC2626] font-sans ml-1.5">
                            ({item.conflict_count}冲突)
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums">
                        <span className="text-[#DC2626] font-semibold">{item.high_risk_count}</span>
                        <span className="text-[#94A3B8] mx-1">/</span>
                        <span className="text-[#D97706]">{item.medium_risk_count}</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[#334155]">
                        {item.rule_hit_count} 条规则
                        {item.policy_conflict_count > 0 && (
                          <span className="text-[#DC2626] font-sans font-semibold ml-1.5">
                            · {item.policy_conflict_count} 项红线冲突
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2">
                          <span className={`font-mono tabular-nums font-semibold ${meta.text}`}>
                            {item.risk_index}
                          </span>
                          <span className={`text-[11px] font-medium ${meta.text}`}>
                            {meta.label}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#64748B]">
                        {item.latency_ms} ms
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Main 2-Column Split: Contract Library + 5-Stage Compliance Pipeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Contract Corpus Selection List */}
        <section className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">待审合同库</h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                共 {contracts.length} 份合同 · 点击切换全局审查上下文
              </p>
            </div>
          </div>

          {loading ? (
            <div className="p-5 space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-16 bg-[#F1F5F9] rounded animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {contracts.map((c) => {
                const selected = c.id === activeContractId;
                const cMeta = RISK_META[c.risk_level ?? 'LOW'];
                return (
                  <div
                    key={c.id}
                    onClick={() => onSelectContract(c.id)}
                    className={`p-4 cursor-pointer transition-colors ${
                      selected ? 'bg-[#EFF6FF]/70' : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-sm font-semibold truncate ${
                              selected ? 'text-[#1E3A8A]' : 'text-[#0F172A]'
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
                        <div className="text-xs text-[#64748B] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{c.contract_type}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{c.raw_text.length} 字</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{c.clause_count} 条款</span>
                          {c.high_risk_count > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#DC2626] font-medium">
                                {c.high_risk_count} 项高风险
                              </span>
                            </>
                          )}
                          {c.report_count > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#16A34A]">{c.report_count} 份报告</span>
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
                            onDeleteContract(c.id);
                          }}
                          className="p-1.5 text-[#94A3B8] hover:text-[#DC2626] rounded transition-colors cursor-pointer shrink-0"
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

        {/* Right: 5-Stage Compliance Pipeline Matrix */}
        <section className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0]">
            <h2 className="text-base font-semibold text-[#0F172A]">
              智能合同合规审查工作流
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              五个核心引擎串联协作，支持参数调优、自定义内控规则配置与质量基准评测
            </p>
          </div>
          <div className="divide-y divide-[#E2E8F0]">
            {pipelineSteps.map((step) => (
              <div
                key={step.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F8FAFC] transition-colors"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs text-[#64748B]">
                    <span className="font-semibold text-[#1E3A8A]">{step.stage}</span>
                    <span aria-hidden="true">·</span>
                    <span>{step.capability}</span>
                  </div>
                  <div className="text-sm font-semibold text-[#0F172A]">{step.title}</div>
                  <div className="text-xs text-[#475569]">{step.algorithm}</div>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <div className="text-right">
                    <div
                      className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                        step.done ? 'text-[#16A34A]' : 'text-[#64748B]'
                      }`}
                    >
                      {step.done ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <CircleDashed className="w-3.5 h-3.5" />
                      )}
                      <span>{step.metricText}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateModule(step.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E3A8A] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    打开工作台
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
