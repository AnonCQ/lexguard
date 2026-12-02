import { useState } from 'react';
import { AlertTriangle, FlaskConical, Play, Plus, X } from 'lucide-react';
import { api, type ContractDetailPayload } from '../lib/api.ts';
import type { EntityType, ExtractedEntity, TestCaseResult } from '../shared/types.ts';
import { TestResultsTable } from './TestResultsTable.tsx';

interface Module2NerViewProps {
  detail: ContractDetailPayload | null;
  onRefreshContract: () => Promise<void>;
}

const ENTITY_META: Record<
  EntityType,
  { label: string; bg: string; text: string; border: string }
> = {
  PARTY: {
    label: '签约主体',
    bg: 'bg-[#EFF6FF]',
    text: 'text-[#1E3A8A]',
    border: 'border-[#BFDBFE]',
  },
  MONEY: {
    label: '金额数值',
    bg: 'bg-[#FEF3C7]',
    text: 'text-[#92400E]',
    border: 'border-[#FDE68A]',
  },
  DATE: {
    label: '日期期限',
    bg: 'bg-[#F0FDF4]',
    text: 'text-[#166534]',
    border: 'border-[#BBF7D0]',
  },
  PENALTY: {
    label: '违约标准',
    bg: 'bg-[#FEF2F2]',
    text: 'text-[#B91C1C]',
    border: 'border-[#FECACA]',
  },
  COURT: {
    label: '管辖机构',
    bg: 'bg-[#F5F3FF]',
    text: 'text-[#5B21B6]',
    border: 'border-[#DDD6FE]',
  },
  LAW_REF: {
    label: '法条引用',
    bg: 'bg-[#ECFEFF]',
    text: 'text-[#155E75]',
    border: 'border-[#A5F3FC]',
  },
};

const ALL_ENTITY_TYPES: EntityType[] = [
  'PARTY',
  'MONEY',
  'DATE',
  'PENALTY',
  'COURT',
  'LAW_REF',
];

export function Module2NerView({ detail, onRefreshContract }: Module2NerViewProps) {
  const [subTab, setSubTab] = useState<'extract' | 'evaluate'>('extract');
  const [activeFilter, setActiveFilter] = useState<EntityType | 'ALL'>('ALL');
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Custom dictionary injection
  const [customDict, setCustomDict] = useState<Array<{ term: string; entity_type: EntityType }>>([]);
  const [newTerm, setNewTerm] = useState('');
  const [newTermType, setNewTermType] = useState<EntityType>('PARTY');

  // Evaluation state
  const [evalMetrics, setEvalMetrics] = useState<{
    precision: number;
    recall: number;
    f1: number;
    tp: number;
    fp: number;
    fn: number;
    per_type: Array<{ entity_type: EntityType; precision: number; recall: number; f1: number }>;
  } | null>(null);
  const [testCases, setTestCases] = useState<TestCaseResult[]>([]);
  const [evaluating, setEvaluating] = useState(false);

  const entities = detail?.entities ?? [];
  const conflicts = detail?.entity_conflicts ?? [];
  const contractText = detail?.contract.cleaned_text || detail?.contract.raw_text || '';

  const filteredEntities =
    activeFilter === 'ALL'
      ? entities
      : entities.filter((e) => e.entity_type === activeFilter);

  const handleExtract = async () => {
    if (!detail?.contract) return;
    setExtracting(true);
    setError(null);
    try {
      await api.extractEntities({
        contract_id: detail.contract.id,
        custom_dictionary: customDict,
      });
      await onRefreshContract();
    } catch (err) {
      setError(err instanceof Error ? err.message : '实体抽取失败');
    } finally {
      setExtracting(false);
    }
  };

  const handleAddCustomTerm = () => {
    const cleaned = newTerm.trim();
    if (cleaned.length < 2) return;
    if (!customDict.some((d) => d.term === cleaned)) {
      setCustomDict([...customDict, { term: cleaned, entity_type: newTermType }]);
    }
    setNewTerm('');
  };

  const handleEvaluate = async () => {
    setEvaluating(true);
    try {
      const res = await api.evaluateModule2();
      setEvalMetrics(res.metrics);
      setTestCases(res.test_cases);
    } finally {
      setEvaluating(false);
    }
  };

  // Safe inline entity highlighting using React nodes (zero dangerouslySetInnerHTML)
  const renderHighlightedText = (text: string, items: ExtractedEntity[]) => {
    if (!text) return null;
    if (items.length === 0) {
      return <span className="whitespace-pre-wrap">{text}</span>;
    }

    const sorted = [...items]
      .filter((e) => e.start_offset >= 0 && e.end_offset <= text.length && e.end_offset > e.start_offset)
      .sort((a, b) => a.start_offset - b.start_offset);

    const nodes: React.ReactNode[] = [];
    let cursor = 0;

    sorted.forEach((ent, idx) => {
      if (ent.start_offset < cursor) return;
      if (ent.start_offset > cursor) {
        nodes.push(
          <span key={`t-${idx}`} className="whitespace-pre-wrap">
            {text.slice(cursor, ent.start_offset)}
          </span>
        );
      }
      const meta = ENTITY_META[ent.entity_type];
      nodes.push(
        <mark
          key={`e-${idx}`}
          className={`${meta.bg} ${meta.text} border-b-2 ${meta.border} px-1 py-0.5 rounded-xs mx-0.5 font-sans text-[13px]`}
          title={`${meta.label} · 置信度 ${(ent.confidence * 100).toFixed(0)}%`}
        >
          {text.slice(ent.start_offset, ent.end_offset)}
          <sub className="ml-1 text-[10px] opacity-80 font-medium">{meta.label}</sub>
        </mark>
      );
      cursor = ent.end_offset;
    });

    if (cursor < text.length) {
      nodes.push(
        <span key="t-tail" className="whitespace-pre-wrap">
          {text.slice(cursor)}
        </span>
      );
    }

    return nodes;
  };

  return (
    <div className="space-y-5">
      {/* Module Header */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs text-[#64748B]">合同核心要素结构化抽取引擎</div>
          <h1 className="text-lg font-semibold text-[#0F172A] mt-0.5">
            法律要素与命名实体识别
          </h1>
          <p className="text-xs text-[#475569] mt-1">
            结合法律领域词典逆向最大匹配与上下文模式规则，自动抽取签约主体、金额、期限、违约标准、管辖机构与法条引用，并实时执行大小写金额一致性核验。
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-md shrink-0 self-start">
          <button
            type="button"
            onClick={() => setSubTab('extract')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'extract'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            实体抽取与核验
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
            F1 评测与边界测试
          </button>
        </div>
      </div>

      {subTab === 'extract' && (
        <div className="space-y-5">
          {/* Action & Custom Dictionary Bar */}
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newTerm}
                  onChange={(e) => setNewTerm(e.target.value)}
                  placeholder="补充自定义法律实体词典（如公司简称）"
                  className="w-60 px-3 py-1.5 text-xs border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
                />
                <select
                  value={newTermType}
                  onChange={(e) => setNewTermType(e.target.value as EntityType)}
                  className="px-2.5 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
                >
                  {ALL_ENTITY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {ENTITY_META[t].label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddCustomTerm}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#334155] border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  加入词典
                </button>
              </div>

              <button
                type="button"
                disabled={extracting || !detail}
                onClick={handleExtract}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Play className="w-4 h-4" />
                {extracting ? '正在抽取实体...' : '执行实体识别并入库'}
              </button>
            </div>

            {customDict.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E2E8F0] text-xs">
                <span className="text-[#64748B]">已注入自定义词典：</span>
                {customDict.map((item) => (
                  <span
                    key={`${item.entity_type}-${item.term}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#F1F5F9] text-[#0F172A] rounded"
                  >
                    {item.term} · {ENTITY_META[item.entity_type].label}
                    <button
                      type="button"
                      onClick={() =>
                        setCustomDict(customDict.filter((d) => d.term !== item.term))
                      }
                      className="text-[#64748B] hover:text-[#DC2626] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {error && (
              <div className="p-3 text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
                {error}
              </div>
            )}

            {/* Entity Filter Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setActiveFilter('ALL')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  activeFilter === 'ALL'
                    ? 'bg-[#0F172A] text-white'
                    : 'bg-[#F1F5F9] text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                全部实体 ({entities.length})
              </button>
              {ALL_ENTITY_TYPES.map((t) => {
                const count = entities.filter((e) => e.entity_type === t).length;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setActiveFilter(t)}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      activeFilter === t
                        ? 'bg-[#1E3A8A] text-white'
                        : 'bg-[#F1F5F9] text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {ENTITY_META[t].label} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Conflict Alert Banner (e.g. Arabic vs Chinese Uppercase Amount Mismatch) */}
          {conflicts.length > 0 && (
            <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-4 space-y-2">
              {conflicts.map((c, idx) => (
                <div key={idx} className="flex items-start gap-2.5 text-sm">
                  <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-[#991B1B]">{c.title}</div>
                    <p className="text-xs text-[#7F1D1D] mt-0.5 leading-relaxed">{c.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Split View: Highlighted Contract Prose + Structured Entity Table */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between">
                <span className="text-sm font-semibold text-[#0F172A]">原文实体标注视图</span>
                <span className="text-xs text-[#64748B]">
                  高亮显示 {filteredEntities.length} 处匹配
                </span>
              </div>
              <div className="p-5 text-sm legal-prose text-[#1E293B] max-h-[540px] overflow-y-auto">
                {renderHighlightedText(contractText, filteredEntities)}
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between">
                <span className="text-sm font-semibold text-[#0F172A]">结构化要素核对表</span>
                <span className="text-xs text-[#64748B] font-mono tabular-nums">
                  {filteredEntities.length} 条记录
                </span>
              </div>
              {filteredEntities.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#64748B]">
                  暂无抽取结果，请点击上方“执行实体识别并入库”。
                </div>
              ) : (
                <div className="overflow-y-auto max-h-[540px]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569]">
                        <th className="py-2.5 px-3">类别</th>
                        <th className="py-2.5 px-3">实体文本</th>
                        <th className="py-2.5 px-3 text-right">归一化 / 置信度</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {filteredEntities.map((ent, idx) => {
                        const meta = ENTITY_META[ent.entity_type];
                        return (
                          <tr key={`${ent.start_offset}-${idx}`} className="hover:bg-[#F8FAFC]">
                            <td className="py-2.5 px-3 align-top whitespace-nowrap">
                              <span className={`font-medium ${meta.text}`}>{meta.label}</span>
                              <div className="text-[10px] font-mono text-[#94A3B8]">
                                {ent.entity_type}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 align-top font-medium text-[#0F172A] break-all">
                              {ent.entity_text}
                              <div className="text-[10px] font-mono text-[#64748B] mt-0.5">
                                偏移 [{ent.start_offset}, {ent.end_offset}] · {ent.source}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 align-top text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="text-[#0F172A]">{ent.normalized_value ?? '—'}</div>
                              <div className="text-[#64748B]">
                                {(ent.confidence * 100).toFixed(0)}%
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Benchmark P/R/F1 & Boundary Tests */}
      {subTab === 'evaluate' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                实体识别引擎 Precision / Recall / F1 基准评测
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                在中文法律要素标注基准集上执行严格边界匹配评估，并检验金额大小写冲突预警与空文本边界用例。
              </p>
            </div>
            <button
              type="button"
              disabled={evaluating}
              onClick={handleEvaluate}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              {evaluating ? '正在评测...' : '运行标注集 F1 评测与测试'}
            </button>
          </div>

          {evalMetrics && (
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-4">
                <div>
                  <div className="text-xs text-[#64748B]">精确率 Precision</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
                    {evalMetrics.precision}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#64748B]">召回率 Recall</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
                    {evalMetrics.recall}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#64748B]">微平均 F1-Score</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#1E3A8A] mt-1">
                    {evalMetrics.f1}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#64748B]">精确命中 (TP)</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#16A34A] mt-1">
                    {evalMetrics.tp}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#64748B]">误报 (FP)</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#D97706] mt-1">
                    {evalMetrics.fp}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#64748B]">漏报 (FN)</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#DC2626] mt-1">
                    {evalMetrics.fn}
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-[#E2E8F0] overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569]">
                      <th className="py-2 px-3">实体类别</th>
                      <th className="py-2 px-3 text-right">Precision</th>
                      <th className="py-2 px-3 text-right">Recall</th>
                      <th className="py-2 px-3 text-right">F1-Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] font-mono tabular-nums">
                    {evalMetrics.per_type.map((row) => (
                      <tr key={row.entity_type}>
                        <td className="py-2 px-3 font-sans font-medium text-[#0F172A]">
                          {ENTITY_META[row.entity_type].label} ({row.entity_type})
                        </td>
                        <td className="py-2 px-3 text-right">{row.precision}%</td>
                        <td className="py-2 px-3 text-right">{row.recall}%</td>
                        <td className="py-2 px-3 text-right font-semibold text-[#1E3A8A]">
                          {row.f1}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <TestResultsTable results={testCases} />
        </div>
      )}
    </div>
  );
}
