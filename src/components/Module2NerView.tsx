import { useState } from 'react';
import { AlertTriangle, Play, Plus, Wand2, X } from 'lucide-react';
import { api, type ContractDetailPayload } from '../lib/api.ts';
import type { EntityType, ExtractedEntity } from '../shared/types.ts';

interface Module2NerViewProps {
  detail: ContractDetailPayload | null;
  onRefreshContract: () => Promise<void>;
  onJumpToRewrite?: () => void;
}

const ENTITY_META: Record<
  EntityType,
  { label: string; bg: string; text: string; border: string }
> = {
  PARTY: {
    label: '签约主体',
    bg: 'bg-[#EEF3F8]',
    text: 'text-[#294D73]',
    border: 'border-[#BDD0E4]',
  },
  MONEY: {
    label: '金额数值',
    bg: 'bg-[#FCF4E4]',
    text: 'text-[#8C530D]',
    border: 'border-[#E9CE99]',
  },
  DATE: {
    label: '日期期限',
    bg: 'bg-[#ECF5EF]',
    text: 'text-[#265D3B]',
    border: 'border-[#B5D9C1]',
  },
  PENALTY: {
    label: '违约标准',
    bg: 'bg-[#FBF0EE]',
    text: 'text-[#A8281D]',
    border: 'border-[#EABDB8]',
  },
  COURT: {
    label: '管辖机构',
    bg: 'bg-[#F4EFF9]',
    text: 'text-[#5F3A82]',
    border: 'border-[#D6C3E8]',
  },
  LAW_REF: {
    label: '引用法条',
    bg: 'bg-[#ECF5F5]',
    text: 'text-[#1E5C63]',
    border: 'border-[#B4D8DC]',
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

export function Module2NerView({
  detail,
  onRefreshContract,
  onJumpToRewrite,
}: Module2NerViewProps) {
  const [activeFilter, setActiveFilter] = useState<EntityType | 'ALL'>('ALL');
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // User-defined custom watch words (e.g. company abbreviations)
  const [customDict, setCustomDict] = useState<Array<{ term: string; entity_type: EntityType }>>([]);
  const [newTerm, setNewTerm] = useState('');
  const [newTermType, setNewTermType] = useState<EntityType>('PARTY');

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
      setError(err instanceof Error ? err.message : '关键信息核验失败，请稍后重试');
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

  // Safe inline highlighting using React nodes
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
          className={`${meta.bg} ${meta.text} border-b ${meta.border} px-1.5 py-0.5 rounded-[4px] mx-0.5 font-sans text-[13.5px]`}
          title={meta.label}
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
      {/* Header */}
      <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-[#C25E3C]">关键信息核验</div>
          <h1 className="font-editorial text-xl font-semibold text-[#141413] mt-1">
            合同核心要素提取与冲突检查
          </h1>
          <p className="text-xs text-[#3D3D3A] mt-1.5 leading-relaxed">
            自动标出签约主体、金额、履约日期、违约标准、管辖机构与引用法条，并核查金额大小写是否存在出入。
          </p>
        </div>

        <button
          type="button"
          disabled={extracting || !detail}
          onClick={handleExtract}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 self-start md:self-auto cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" />
          {extracting ? '正在核验关键信息...' : '重新核验当前合同'}
        </button>
      </div>

      {/* Filter & Custom Watch Words */}
      <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveFilter('ALL')}
              className={`px-3 py-1.5 text-xs rounded-lg transition-colors cursor-pointer whitespace-nowrap border ${
                activeFilter === 'ALL'
                  ? 'bg-[#141413] text-[#FAF9F5] border-[#141413] font-medium'
                  : 'bg-[#EFECE3] text-[#3D3D3A] border-[#E5E2D7] hover:bg-[#E5E1D5]'
              }`}
            >
              全部信息 ({entities.length})
            </button>
            {ALL_ENTITY_TYPES.map((t) => {
              const count = entities.filter((e) => e.entity_type === t).length;
              const active = activeFilter === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setActiveFilter(t)}
                  className={`px-3 py-1.5 text-xs rounded-lg transition-colors cursor-pointer whitespace-nowrap border ${
                    active
                      ? 'bg-[#F6EAE3] text-[#C25E3C] border-[#E6C5B4] font-semibold'
                      : 'bg-[#EFECE3] text-[#3D3D3A] border-[#E5E2D7] hover:bg-[#E5E1D5]'
                  }`}
                >
                  {ENTITY_META[t].label} ({count})
                </button>
              );
            })}
          </div>

          {/* Optional Custom Focus Words */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newTerm}
              onChange={(e) => setNewTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomTerm();
                }
              }}
              placeholder="添加重点关注词（如公司简称）"
              className="w-52 px-3 py-1.5 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
            />
            <select
              value={newTermType}
              onChange={(e) => setNewTermType(e.target.value as EntityType)}
              className="px-2.5 py-1.5 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] focus:outline-none focus:border-[#C25E3C]"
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
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#141413] bg-[#EFECE3] border border-[#D4D0C3] rounded-lg hover:bg-[#E5E1D5] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-[#C25E3C]" />
              添加
            </button>
          </div>
        </div>

        {customDict.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E5E2D7] text-xs">
            <span className="text-[#5E5C55]">已添加关注词（点击上方“重新核验当前合同”生效）：</span>
            {customDict.map((item) => (
              <span
                key={`${item.entity_type}-${item.term}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#EFECE3] border border-[#E5E2D7] text-[#141413] rounded-md"
              >
                {item.term} · {ENTITY_META[item.entity_type].label}
                <button
                  type="button"
                  onClick={() => setCustomDict(customDict.filter((d) => d.term !== item.term))}
                  className="text-[#5E5C55] hover:text-[#B42318] cursor-pointer"
                  aria-label="移除关注词"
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
      </div>

      {/* Conflict Alert Banner */}
      {conflicts.length > 0 && (
        <div className="bg-[#FBF1F0] border border-[#ECC8C4] rounded-xl p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-2.5 flex-1">
            {conflicts.map((c, idx) => (
              <div key={idx} className="flex items-start gap-2.5 text-sm">
                <AlertTriangle className="w-4 h-4 text-[#B42318] shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-[#B42318]">{c.title}</div>
                  <p className="text-xs text-[#7F231C] mt-1 leading-relaxed">{c.detail}</p>
                </div>
              </div>
            ))}
          </div>
          {onJumpToRewrite && (
            <button
              type="button"
              onClick={onJumpToRewrite}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FAF9F5] bg-[#B42318] rounded-lg hover:bg-[#961D14] transition-colors whitespace-nowrap shrink-0 self-start cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" />
              去一键改写自动修正
            </button>
          )}
        </div>
      )}

      {/* Split View: Highlighted Contract Prose + Structured Verification Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E5E2D7] flex items-center justify-between">
            <span className="font-editorial text-sm font-semibold text-[#141413]">
              合同原文高亮对照
            </span>
            <span className="text-xs text-[#5E5C55]">
              已标出 {filteredEntities.length} 处关键信息
            </span>
          </div>
          <div className="p-6 text-[14.5px] legal-prose text-[#141413] bg-[#FFFFFF] max-h-[560px] overflow-y-auto">
            {renderHighlightedText(contractText, filteredEntities)}
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E5E2D7] flex items-center justify-between">
            <span className="font-editorial text-sm font-semibold text-[#141413]">
              关键信息核对清单
            </span>
            <span className="text-xs text-[#5E5C55] font-mono tabular-nums">
              {filteredEntities.length} 项
            </span>
          </div>
          {filteredEntities.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#5E5C55] bg-[#FFFFFF]">
              暂无核验记录，请点击上方“重新核验当前合同”。
            </div>
          ) : (
            <div className="overflow-y-auto max-h-[560px] bg-[#FFFFFF]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EFECE3]/70 border-b border-[#E5E2D7] text-[#3D3D3A]">
                    <th className="py-3 px-4 font-semibold">信息类别</th>
                    <th className="py-3 px-3 font-semibold">原文内容</th>
                    <th className="py-3 px-4 text-right font-semibold">换算核对</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2D7]">
                  {filteredEntities.map((ent, idx) => {
                    const meta = ENTITY_META[ent.entity_type];
                    return (
                      <tr
                        key={`${ent.start_offset}-${idx}`}
                        className="hover:bg-[#FAF9F5] transition-colors"
                      >
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <span className={`font-medium ${meta.text}`}>{meta.label}</span>
                        </td>
                        <td className="py-3 px-3 align-top font-medium text-[#141413] break-all">
                          {ent.entity_text}
                        </td>
                        <td className="py-3 px-4 align-top text-right font-mono tabular-nums text-[#5E5C55] whitespace-nowrap">
                          {ent.normalized_value ?? '—'}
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
  );
}
