import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  FileCheck2,
  FileText,
  FolderOpen,
  RefreshCw,
  Search,
  ShieldAlert,
  Upload,
  Wand2,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import type { DocumentCenterOverview, RewriteStance, RiskLevel } from '../shared/types.ts';

interface DatabaseViewProps {
  onOpenImportModal: () => void;
  onOpenContractDocument: (
    contractId: number,
    target: 'risk' | 'rewrite' | 'report',
    options?: { revisionId?: number; reportId?: number }
  ) => Promise<void> | void;
}

const RISK_META: Record<RiskLevel, { label: string; color: string }> = {
  HIGH: { label: '高风险', color: 'text-[#B42318]' },
  MEDIUM: { label: '中风险', color: 'text-[#9A5B13]' },
  LOW: { label: '低风险', color: 'text-[#2E6A46]' },
};

const STANCE_LABEL: Record<RewriteStance, string> = {
  balanced: '公平对等',
  protective: '强力保护',
  minimal: '最小微调',
};

export function DatabaseView({
  onOpenImportModal,
  onOpenContractDocument,
}: DatabaseViewProps) {
  const [data, setData] = useState<DocumentCenterOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'contracts' | 'revisions' | 'reports'>('contracts');
  const [searchTerm, setSearchTerm] = useState('');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDocumentCenter();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载文档中心失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleDownloadWord = async (url: string, filename: string, key: string) => {
    setExportingKey(key);
    setError(null);
    setExportNotice(null);
    try {
      const res = await fetch(url);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(
          typeof body?.error === 'string' ? body.error : `导出 Word 文件失败（HTTP ${res.status}）`
        );
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
      setExportNotice(`已导出 Word 文档：${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出 Word 失败，请稍后重试');
    } finally {
      setExportingKey(null);
    }
  };

  const q = searchTerm.trim().toLowerCase();

  const filteredContracts = useMemo(() => {
    const list = data?.contracts ?? [];
    if (!q) return list;
    return list.filter(
      (c) => c.title.toLowerCase().includes(q) || c.contract_type.toLowerCase().includes(q)
    );
  }, [data?.contracts, q]);

  const filteredRevisions = useMemo(() => {
    const list = data?.revisions ?? [];
    if (!q) return list;
    return list.filter(
      (r) =>
        r.revised_title.toLowerCase().includes(q) ||
        r.contract_title.toLowerCase().includes(q) ||
        r.contract_type.toLowerCase().includes(q) ||
        r.summary_of_changes.toLowerCase().includes(q)
    );
  }, [data?.revisions, q]);

  const filteredReports = useMemo(() => {
    const list = data?.reports ?? [];
    if (!q) return list;
    return list.filter(
      (r) =>
        r.contract_title.toLowerCase().includes(q) ||
        r.contract_type.toLowerCase().includes(q) ||
        r.executive_summary.toLowerCase().includes(q)
    );
  }, [data?.reports, q]);

  const contractCount = data?.contracts.length ?? 0;
  const revisionCount = data?.revisions.length ?? 0;
  const reportCount = data?.reports.length ?? 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-[#C25E3C]">我的文档中心</div>
          <h1 className="font-editorial text-xl font-semibold text-[#141413] mt-1">
            全部合同、改写版与审查报告
          </h1>
          <p className="text-xs text-[#3D3D3A] mt-1.5 leading-relaxed">
            集中查看已导入的合同、一键改写后的修订版正式合同以及历史审查报告，支持直接导出 Word 或一键打开查阅。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#141413] bg-[#EFECE3] border border-[#D4D0C3] rounded-lg hover:bg-[#E5E1D5] transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#C25E3C] ${loading ? 'animate-spin' : ''}`} />
            刷新列表
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-xl">
          {error}
        </div>
      )}

      {exportNotice && (
        <div className="p-3.5 text-xs text-[#2E6A46] bg-[#EFF7F1] border border-[#C6E2CE] rounded-xl">
          {exportNotice}
        </div>
      )}

      {/* Unified Document Browser Card */}
      <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E5E2D7] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#EFECE3] border border-[#E5E2D7] rounded-lg self-start">
            {(
              [
                ['contracts', `全部合同 (${contractCount})`],
                ['revisions', `已改写合同 (${revisionCount})`],
                ['reports', `审查报告 (${reportCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`px-3.5 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer border ${
                  activeTab === key
                    ? 'bg-[#FAF9F5] text-[#141413] font-semibold border-[#E5E2D7]'
                    : 'text-[#5E5C55] hover:text-[#141413] font-medium border-transparent'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-[#87857D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="按合同名称、类型或摘要搜索..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
            />
          </div>
        </div>

        {loading && !data ? (
          <div className="p-6 space-y-3 bg-[#FFFFFF]">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-14 bg-[#EFECE3] rounded-lg animate-pulse" />
            ))}
          </div>
        ) : activeTab === 'contracts' ? (
          filteredContracts.length === 0 ? (
            <div className="p-12 text-center bg-[#FFFFFF] space-y-3">
              <FolderOpen className="w-7 h-7 text-[#87857D] mx-auto" />
              <div className="font-editorial text-base font-semibold text-[#141413]">
                {contractCount === 0 ? '尚未导入任何合同' : '没有找到匹配的合同'}
              </div>
              <p className="text-xs text-[#5E5C55]">
                {contractCount === 0
                  ? '上传本地 Word、PDF 或纯文本合同，即可自动完成风险排查与改写。'
                  : '请尝试更换搜索关键词。'}
              </p>
              {contractCount === 0 && (
                <button
                  type="button"
                  onClick={onOpenImportModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  上传合同开始审查
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-[#E5E2D7] bg-[#FFFFFF]">
              {filteredContracts.map((c) => {
                const risk = RISK_META[c.risk_level];
                return (
                  <div
                    key={c.id}
                    className="px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-[#FAF9F5] transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="font-editorial text-[15px] font-semibold text-[#141413] truncate">
                          {c.title}
                        </span>
                        <span className="text-xs text-[#5E5C55]">{c.contract_type}</span>
                        <span aria-hidden="true" className="text-[#D4D0C3]">·</span>
                        <span className={`text-xs font-semibold font-mono tabular-nums ${risk.color}`}>
                          {risk.label} {c.risk_index}/100
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5E5C55]">
                        <span className="font-mono tabular-nums">{c.clause_count} 条款</span>
                        <span className="font-mono tabular-nums">
                          {c.revision_count ?? 0} 份改写版
                        </span>
                        <span className="font-mono tabular-nums">{c.report_count} 份审查报告</span>
                        <span className="font-mono tabular-nums text-[#87857D]">
                          更新于 {c.updated_at.slice(0, 16)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void onOpenContractDocument(c.id, 'risk')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#141413] bg-[#EFECE3] border border-[#D4D0C3] rounded-lg hover:bg-[#E5E1D5] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <ShieldAlert className="w-3.5 h-3.5 text-[#C25E3C]" />
                        查看风险
                      </button>
                      <button
                        type="button"
                        onClick={() => void onOpenContractDocument(c.id, 'rewrite')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#C25E3C] bg-[#F6EAE3]/70 border border-[#E6C5B4] rounded-lg hover:bg-[#F6EAE3] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        一键改写
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : activeTab === 'revisions' ? (
          filteredRevisions.length === 0 ? (
            <div className="p-12 text-center bg-[#FFFFFF] space-y-2.5">
              <FileCheck2 className="w-7 h-7 text-[#87857D] mx-auto" />
              <div className="font-editorial text-base font-semibold text-[#141413]">
                {revisionCount === 0 ? '还没有生成过改写合同' : '没有找到匹配的改写合同'}
              </div>
              <p className="text-xs text-[#5E5C55] max-w-md mx-auto leading-relaxed">
                {revisionCount === 0
                  ? '在“合同风险审查”或“一键改写与报告”中点击一键改写整份合同后，所有修订版都会汇总在这里，随时可导出 Word。'
                  : '请尝试更换搜索关键词。'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E5E2D7] bg-[#FFFFFF]">
              {filteredRevisions.map((rev) => {
                const exportKey = `rev-${rev.id}`;
                return (
                  <div
                    key={rev.id}
                    className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#FAF9F5] transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="font-editorial text-[15px] font-semibold text-[#141413]">
                          {rev.revised_title}
                        </span>
                        <span className="text-xs font-medium text-[#2E6A46]">
                          {STANCE_LABEL[rev.stance]}
                        </span>
                        <span aria-hidden="true" className="text-[#D4D0C3]">·</span>
                        <span className="text-xs font-mono tabular-nums text-[#5E5C55]">
                          修订 {rev.change_count} 处条款
                        </span>
                      </div>
                      <p className="text-xs text-[#5E5C55] line-clamp-1">
                        {rev.summary_of_changes}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#87857D]">
                        <span>原合同：{rev.contract_title}</span>
                        <span>·</span>
                        <span>{rev.contract_type}</span>
                        <span>·</span>
                        <span className="font-mono tabular-nums">{rev.created_at.slice(0, 16)}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={exportingKey !== null}
                        onClick={() =>
                          void handleDownloadWord(
                            api.getRevisedDocxUrl(rev.id, 'clean'),
                            `${rev.revised_title}_正式修订版.docx`,
                            exportKey
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FAF9F5] bg-[#141413] rounded-lg hover:bg-[#2B2B28] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <FileCheck2 className="w-3.5 h-3.5" />
                        {exportingKey === exportKey ? '正在导出...' : '导出正式 Word'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void onOpenContractDocument(rev.contract_id, 'rewrite', {
                            revisionId: rev.id,
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#141413] bg-[#EFECE3] border border-[#D4D0C3] rounded-lg hover:bg-[#E5E1D5] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        查看全文与对照
                        <ArrowRight className="w-3.5 h-3.5 text-[#C25E3C]" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : filteredReports.length === 0 ? (
          <div className="p-12 text-center bg-[#FFFFFF] space-y-2.5">
            <FileText className="w-7 h-7 text-[#87857D] mx-auto" />
            <div className="font-editorial text-base font-semibold text-[#141413]">
              {reportCount === 0 ? '还没有生成过审查报告' : '没有找到匹配的审查报告'}
            </div>
            <p className="text-xs text-[#5E5C55] max-w-md mx-auto leading-relaxed">
              {reportCount === 0
                ? '在“一键改写与报告”页面生成合规审查报告后，所有历史报告都会集中在这里方便查阅和导出。'
                : '请尝试更换搜索关键词。'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E5E2D7] bg-[#FFFFFF]">
            {filteredReports.map((rep) => {
              const risk = RISK_META[rep.overall_risk];
              const exportKey = `rep-${rep.id}`;
              return (
                <div
                  key={rep.id}
                  className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#FAF9F5] transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="font-editorial text-[15px] font-semibold text-[#141413]">
                        {rep.contract_title} · 合规审查报告
                      </span>
                      <span className={`text-xs font-semibold ${risk.color}`}>{risk.label}</span>
                      <span aria-hidden="true" className="text-[#D4D0C3]">·</span>
                      <span className="text-xs font-mono tabular-nums text-[#5E5C55]">
                        {rep.finding_count} 条问题建议 / 引用 {rep.cited_law_count} 条依据
                      </span>
                    </div>
                    <p className="text-xs text-[#5E5C55] line-clamp-1">{rep.executive_summary}</p>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#87857D]">
                      <span>{rep.contract_type}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">{rep.created_at.slice(0, 16)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={exportingKey !== null}
                      onClick={() =>
                        void handleDownloadWord(
                          api.getReportDocxUrl(rep.id),
                          `${rep.contract_title}_合规审查报告_v${rep.id}.docx`,
                          exportKey
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#141413] bg-[#EFECE3] border border-[#D4D0C3] rounded-lg hover:bg-[#E5E1D5] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#C25E3C]" />
                      {exportingKey === exportKey ? '正在导出...' : '导出 Word 报告'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void onOpenContractDocument(rep.contract_id, 'report', {
                          reportId: rep.id,
                        })
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#C25E3C] bg-[#F6EAE3]/70 border border-[#E6C5B4] rounded-lg hover:bg-[#F6EAE3] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      查看报告
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
