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
    bg: 'bg-[#F6EAE3]',
    text: 'text-[#9E4527]',
    border: 'border-[#E0B39D]',
  },
  MONEY: {
    label: '金额数值',
    bg: 'bg-[#FBF3E2]',
    text: 'text-[#8A500F]',
    border: 'border-[#E6C78A]',
  },
  DATE: {
    label: '日期期限',
    bg: 'bg-[#EDF5EF]',
    text: 'text-[#285C3D]',
    border: 'border-[#B6D4BF]',
  },
  PENALTY: {
    label: '违约标准',
    bg: 'bg-[#FBECEB]',
    text: 'text-[#A62117]',
    border: 'border-[#E5B4B0]',
  },
  COURT: {
    label: '管辖机构',
    bg: 'bg-[#F4EEF7]',
    text: 'text-[#66367A]',
    border: 'border-[#D3BEE0]',
  },
  LAW_REF: {
    label: '法条引用',
    bg: 'bg-[#EAF3F2]',
    text: 'text-[#1F5A5B]',
    border: 'border-[#B0D2D0]',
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
          className={`${meta.bg} ${meta.text} border-b-2 ${meta.border} px-1.5 py-0.5 rounded-xs mx-0.5 font-sans text-[13px]`}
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
    <div className="space-y-6">
      {/* Module Header */}
      <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-[#C25E3C]">合同核心要素结构化抽取引擎</div>
          <h1 className="font-editorial text-xl font-medium text-[#141413] mt-1">
            法律要素与命名实体识别
          </h1>
          <p className="text-xs text-[#3D3D3A] mt-1.5 leading-relaxed">
            结合法律领域词典逆向最大匹配与上下文模式规则，自动抽取签约主体、金额、期限、违约标准、管辖机构与法条引用，并实时执行大小写金额一致性核验。
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFECE3] border border-[#E5E2D7] rounded-lg shrink-0 self-start">
          <button
            type="button"
            onClick={() => setSubTab('extract')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'extract'
                ? 'bg-[#FAF9F5] text-[#141413] border border-[#E5E2D7]'
                : 'text-[#5E5C55] hover:text-[#141413] border border-transparent'
            }`}
          >
            实体抽取与核验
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
            F1 评测与边界测试
          </button>
        </div>
      </div>

      {subTab === 'extract' && (
        <div className="space-y-6">
          {/* Action & Custom Dictionary Bar */}
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newTerm}
                  onChange={(e) => setNewTerm(e.target.value)}
                  placeholder="补充自定义法律实体词典（如公司简称）"
                  className="w-64 px-3.5 py-2 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                />
                <select
                  value={newTermType}
                  onChange={(e) => setNewTermType(e.target.value as EntityType)}
                  className="px-3 py-2 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] focus:outline-none focus:border-[#C25E3C]"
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
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-[#141413] bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg hover:bg-[#EFECE3] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  加入词典
                </button>
              </div>

              <button
                type="button"
                disabled={extracting || !detail}
                onClick={handleExtract}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                {extracting ? '正在抽取实体...' : '执行实体识别并入库'}
              </button>
            </div>

            {customDict.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E5E2D7] text-xs">
                <span className="text-[#5E5C55]">已注入自定义词典：</span>
                {customDict.map((item) => (
                  <span
                    key={`${item.entity_type}-${item.term}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#EFECE3] text-[#141413] rounded-md"
                  >
                    {item.term} · {ENTITY_META[item.entity_type].label}
                    <button
                      type="button"
                      onClick={() =>
                        setCustomDict(customDict.filter((d) => d.term !== item.term))
                      }
                      className="text-[#5E5C55] hover:text-[#B42318] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {error && (
              <div className="p-3.5 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-lg">
                {error}
              </div>
            )}

            {/* Entity Filter Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 pt-4 border-t border-[#E5E2D7]">
              <button
                type="button"
                onClick={() => setActiveFilter('ALL')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  activeFilter === 'ALL'
                    ? 'bg-[#141413] text-[#FAF9F5]'
                    : 'bg-[#EFECE3] text-[#3D3D3A] hover:bg-[#E5E1D5]'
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
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      activeFilter === t
                        ? 'bg-[#C25E3C] text-[#FAF9F5]'
                        : 'bg-[#EFECE3] text-[#3D3D3A] hover:bg-[#E5E1D5]'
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
            <div className="bg-[#FBF1F0] border border-[#ECC8C4] rounded-xl p-5 space-y-2.5">
              {conflicts.map((c, idx) => (
                <div key={idx} className="flex items-start gap-2.5 text-sm">
                  <AlertTriangle className="w-4 h-4 text-[#B42318] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-[#8E1C13]">{c.title}</div>
                    <p className="text-xs text-[#7A2018] mt-1 leading-relaxed">{c.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Split View: Highlighted Contract Prose + Structured Entity Table */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E5E2D7] flex items-center justify-between">
                <span className="font-editorial text-sm font-semibold text-[#141413]">原文实体标注视图</span>
                <span className="text-xs text-[#5E5C55]">
                  高亮显示 {filteredEntities.length} 处匹配
                </span>
              </div>
              <div className="p-6 text-[15px] legal-prose text-[#141413] bg-[#FFFFFF] max-h-[560px] overflow-y-auto">
                {renderHighlightedText(contractText, filteredEntities)}
              </div>
            </div>

            <div className="lg:col-span-5 bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E5E2D7] flex items-center justify-between">
                <span className="font-editorial text-sm font-semibold text-[#141413]">结构化要素核对表</span>
                <span className="text-xs text-[#5E5C55] font-mono tabular-nums">
                  {filteredEntities.length} 条记录
                </span>
              </div>
              {filteredEntities.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#5E5C55]">
                  暂无抽取结果，请点击上方“执行实体识别并入库”。
                </div>
              ) : (
                <div className="overflow-y-auto max-h-[560px]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#EFECE3]/70 border-b border-[#E5E2D7] text-[#3D3D3A]">
                        <th className="py-3 px-4">类别</th>
                        <th className="py-3 px-3">实体文本</th>
                        <th className="py-3 px-4 text-right">归一化 / 置信度</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E2D7]">
                      {filteredEntities.map((ent, idx) => {
                        const meta = ENTITY_META[ent.entity_type];
                        return (
                          <tr key={`${ent.start_offset}-${idx}`} className="hover:bg-[#EFECE3]/45 transition-colors">
                            <td className="py-3 px-4 align-top whitespace-nowrap">
                              <span className={`font-medium ${meta.text}`}>{meta.label}</span>
                              <div className="text-[10px] font-mono text-[#87857D]">
                                {ent.entity_type}
                              </div>
                            </td>
                            <td className="py-3 px-3 align-top font-medium text-[#141413] break-all">
                              {ent.entity_text}
                              <div className="text-[10px] font-mono text-[#5E5C55] mt-0.5">
                                偏移 [{ent.start_offset}, {ent.end_offset}] · {ent.source}
                              </div>
                            </td>
                            <td className="py-3 px-4 align-top text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="text-[#141413]">{ent.normalized_value ?? '-'}</div>
                              <div className="text-[#5E5C55]">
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
        <div className="space-y-6">
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-editorial text-base font-semibold text-[#141413]">
                实体识别引擎 Precision / Recall / F1 基准评测
              </h2>
              <p className="text-xs text-[#5E5C55] mt-1">
                在中文法律要素标注基准集上执行严格边界匹配评估，并检验金额大小写冲突预警与空文本边界用例。
              </p>
            </div>
            <button
              type="button"
              disabled={evaluating}
              onClick={handleEvaluate}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              {evaluating ? '正在评测...' : '运行标注集 F1 评测与测试'}
            </button>
          </div>

          {evalMetrics && (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-4">
                <div>
                  <div className="text-xs text-[#5E5C55]">精确率 Precision</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#141413] mt-1">
                    {evalMetrics.precision}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#5E5C55]">召回率 Recall</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#141413] mt-1">
                    {evalMetrics.recall}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#5E5C55]">微平均 F1-Score</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#C25E3C] mt-1">
                    {evalMetrics.f1}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#5E5C55]">精确命中 (TP)</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#2E6A46] mt-1">
                    {evalMetrics.tp}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#5E5C55]">误报 (FP)</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#9A5B13] mt-1">
                    {evalMetrics.fp}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#5E5C55]">漏报 (FN)</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#B42318] mt-1">
                    {evalMetrics.fn}
                  </div>
                </div>
              </div>

              <div className="pt-5 border-t border-[#E5E2D7] overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#EFECE3]/70 border-b border-[#E5E2D7] text-[#3D3D3A]">
                      <th className="py-2.5 px-4">实体类别</th>
                      <th className="py-2.5 px-4 text-right">Precision</th>
                      <th className="py-2.5 px-4 text-right">Recall</th>
                      <th className="py-2.5 px-4 text-right">F1-Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E2D7] font-mono tabular-nums">
                    {evalMetrics.per_type.map((row) => (
                      <tr key={row.entity_type} className="hover:bg-[#EFECE3]/45">
                        <td className="py-2.5 px-4 font-sans font-medium text-[#141413]">
                          {ENTITY_META[row.entity_type].label} ({row.entity_type})
                        </td>
                        <td className="py-2.5 px-4 text-right">{row.precision}%</td>
                        <td className="py-2.5 px-4 text-right">{row.recall}%</td>
                        <td className="py-2.5 px-4 text-right font-semibold text-[#C25E3C]">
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
