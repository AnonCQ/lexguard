import { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Download,
  FileCheck2,
  FileDiff,
  FileText,
  FolderPlus,
  History,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { api, type ContractDetailPayload } from '../lib/api.ts';
import type { ContractSummary, RewriteStance, RiskLevel } from '../shared/types.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface QaMessage {
  role: 'user' | 'assistant';
  content: string;
  cited_laws?: Array<{ code: string; title: string; content: string }>;
}

interface Module5RagViewProps {
  detail: ContractDetailPayload | null;
  onRefreshContract: () => Promise<void>;
  onContractSaved?: (saved: {
    contract: ContractSummary;
    detail: ContractDetailPayload;
    risk_index: number;
  }) => Promise<void> | void;
  initialSubTab?: 'rewrite' | 'report' | 'qa';
  initialRevisionId?: number | null;
  initialReportId?: number | null;
  navigationNonce?: number;
}

type ReportPresetId = 'concise' | 'comprehensive' | 'negotiation';

interface ReportPreset {
  id: ReportPresetId;
  title: string;
  desc: string;
  focusLevel: 'risk_only' | 'all';
  topLawsPerClause: number;
}

const REPORT_PRESETS: ReportPreset[] = [
  {
    id: 'concise',
    title: '精简风险版（推荐）',
    desc: '聚焦高、中风险条款与核心法律依据，快速把握必改重点',
    focusLevel: 'risk_only',
    topLawsPerClause: 2,
  },
  {
    id: 'comprehensive',
    title: '全面逐条版',
    desc: '覆盖合同全部条款并提供详细法律对照，适合正式归档',
    focusLevel: 'all',
    topLawsPerClause: 3,
  },
  {
    id: 'negotiation',
    title: '谈判深度版',
    desc: '为重点风险条款匹配更充分的法条与判例支撑，方便协商',
    focusLevel: 'risk_only',
    topLawsPerClause: 4,
  },
];

interface StanceOption {
  id: RewriteStance;
  title: string;
  desc: string;
}

const REWRITE_STANCES: StanceOption[] = [
  {
    id: 'balanced',
    title: '公平对等改写（推荐）',
    desc: '消除霸王条款与失衡约定，兼顾双方权益，便于对方直接接受并签署',
  },
  {
    id: 'protective',
    title: '强力权益保护',
    desc: '收紧对方免责与单方解约权，优先保障己方核心权益与退费赔偿机制',
  },
  {
    id: 'minimal',
    title: '最小改动微调',
    desc: '最大程度保留原合同结构，仅修正违法条款、合规红线与金额表述错误',
  },
];

const STANCE_SHORT_LABEL: Record<RewriteStance, string> = {
  balanced: '公平对等',
  protective: '强力保护',
  minimal: '最小微调',
};

const RISK_LABEL: Record<RiskLevel, { text: string; color: string }> = {
  HIGH: { text: '高风险', color: 'text-[#B42318]' },
  MEDIUM: { text: '中风险', color: 'text-[#9A5B13]' },
  LOW: { text: '低风险', color: 'text-[#2E6A46]' },
};

export function Module5RagView({
  detail,
  onRefreshContract,
  onContractSaved,
  initialSubTab,
  initialRevisionId,
  initialReportId,
  navigationNonce,
}: Module5RagViewProps) {
  const [subTab, setSubTab] = useState<'rewrite' | 'report' | 'qa'>(initialSubTab ?? 'rewrite');

  // Full-contract one-click rewrite state
  const [stance, setStance] = useState<RewriteStance>('balanced');
  const [rewriting, setRewriting] = useState(false);
  const [rewriteError, setRewriteError] = useState<string | null>(null);
  const [rewriteNotice, setRewriteNotice] = useState<string | null>(null);
  const [revisionViewMode, setRevisionViewMode] = useState<'full' | 'diff'>('full');
  const [exportingRevisedMode, setExportingRevisedMode] = useState<'clean' | 'compare' | null>(null);
  const [savingToLibrary, setSavingToLibrary] = useState(false);
  const [copiedFullText, setCopiedFullText] = useState(false);

  const revisions = detail?.revisions ?? (detail?.latest_revision ? [detail.latest_revision] : []);
  const [selectedRevisionId, setSelectedRevisionId] = useState<number | null>(
    initialRevisionId ?? revisions[0]?.id ?? null
  );

  useEffect(() => {
    if (revisions.length === 0) {
      setSelectedRevisionId(null);
      return;
    }
    const stillExists = revisions.some((r) => r.id === selectedRevisionId);
    if (!stillExists) {
      setSelectedRevisionId(revisions[0]?.id ?? null);
    }
  }, [detail?.contract.id, revisions.length]);

  const activeRevision =
    revisions.find((r) => r.id === selectedRevisionId) ?? revisions[0] ?? null;

  // Report generation state
  const [reportPresetId, setReportPresetId] = useState<ReportPresetId>('concise');
  const [generating, setGenerating] = useState(false);
  const [exportingDocx, setExportingDocx] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeLawModal, setActiveLawModal] = useState<{
    code: string;
    title: string;
    content: string;
    category: string;
  } | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const reports = detail?.reports ?? (detail?.report ? [detail.report] : []);
  const [selectedReportId, setSelectedReportId] = useState<number | null>(
    initialReportId ?? reports[0]?.id ?? null
  );

  useEffect(() => {
    if (reports.length === 0) {
      setSelectedReportId(null);
      return;
    }
    const stillExists = reports.some((r) => r.id === selectedReportId);
    if (!stillExists) {
      setSelectedReportId(reports[0]?.id ?? null);
    }
  }, [detail?.contract.id, reports.length]);

  const activeReport =
    reports.find((r) => r.id === selectedReportId) ?? reports[0] ?? null;

  // Cross-module focus handoff (e.g. jump from Risk Review or Document Center)
  useEffect(() => {
    if (!navigationNonce) return;
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
    if (initialRevisionId !== undefined && initialRevisionId !== null) {
      setSelectedRevisionId(initialRevisionId);
    }
    if (initialReportId !== undefined && initialReportId !== null) {
      setSelectedReportId(initialReportId);
    }
  }, [navigationNonce, initialSubTab, initialRevisionId, initialReportId]);

  // Clear stale notices/errors when switching active contract
  useEffect(() => {
    setRewriteError(null);
    setRewriteNotice(null);
    setError(null);
    setExportNotice(null);
    setQaInput('');
    setQaError(null);
  }, [detail?.contract.id]);

  // Confirm delete modal states
  const [pendingDeleteRevision, setPendingDeleteRevision] = useState<{
    id: number;
    label: string;
  } | null>(null);
  const [deletingRevision, setDeletingRevision] = useState(false);
  const [pendingDeleteReport, setPendingDeleteReport] = useState<{
    id: number;
    label: string;
  } | null>(null);
  const [deletingReport, setDeletingReport] = useState(false);

  // Per-contract isolated Q&A state
  const currentContractId = detail?.contract.id ?? 0;
  const [qaInput, setQaInput] = useState('');
  const [qaLoading, setQaLoading] = useState(false);
  const [qaError, setQaError] = useState<string | null>(null);
  const [qaHistoryByContract, setQaHistoryByContract] = useState<Record<number, QaMessage[]>>({});
  const qaHistory = qaHistoryByContract[currentContractId] ?? [];

  // =========================================================================
  // Full-Contract Rewrite & Export Handlers
  // =========================================================================

  const handleRewriteFullContract = async () => {
    if (!detail?.contract) return;
    setRewriting(true);
    setRewriteError(null);
    setRewriteNotice(null);
    try {
      const res = await api.rewriteContract({
        contract_id: detail.contract.id,
        stance,
      });
      await onRefreshContract();
      if (res.revision.id) {
        setSelectedRevisionId(res.revision.id);
      }
      setRevisionViewMode('full');
      setRewriteNotice(
        `已完成整份合同改写，共修订 ${res.revision.changes.length} 处风险条款，可直接导出 Word 正式版。`
      );
    } catch (err) {
      setRewriteError(err instanceof Error ? err.message : '一键改写合同失败，请稍后重试');
    } finally {
      setRewriting(false);
    }
  };

  const handleConfirmDeleteRevision = async () => {
    if (!pendingDeleteRevision) return;
    setDeletingRevision(true);
    setRewriteError(null);
    setRewriteNotice(null);
    try {
      await api.deleteRevision(pendingDeleteRevision.id);
      setPendingDeleteRevision(null);
      await onRefreshContract();
    } catch (err) {
      setRewriteError(err instanceof Error ? err.message : '删除修订版本失败');
    } finally {
      setDeletingRevision(false);
    }
  };

  const handleExportRevisedDocx = async (mode: 'clean' | 'compare') => {
    if (!activeRevision?.id) return;
    setExportingRevisedMode(mode);
    setRewriteError(null);
    setRewriteNotice(null);
    try {
      const res = await fetch(api.getRevisedDocxUrl(activeRevision.id, mode));
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(
          typeof data?.error === 'string' ? data.error : `导出合同 Word 失败（HTTP ${res.status}）`
        );
      }
      const blob = await res.blob();
      const suffix = mode === 'compare' ? '_修订对照版' : '_正式修订版';
      const filename = `${activeRevision.revised_title}${suffix}.docx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setRewriteNotice(
        mode === 'compare'
          ? `已导出修订对照版 Word 合同：${filename}`
          : `已导出正式修订版 Word 合同：${filename}`
      );
    } catch (err) {
      setRewriteError(err instanceof Error ? err.message : '导出 Word 合同失败');
    } finally {
      setExportingRevisedMode(null);
    }
  };

  const handleExportRevisedText = async () => {
    if (!activeRevision?.id) return;
    setRewriteError(null);
    setRewriteNotice(null);
    try {
      const { text, filename } = await api.exportRevisedText(activeRevision.id);
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setRewriteNotice(`已导出纯文本合同：${filename}`);
    } catch (err) {
      setRewriteError(err instanceof Error ? err.message : '导出纯文本失败');
    }
  };

  const handleCopyRevisedText = async () => {
    if (!activeRevision?.revised_text) return;
    try {
      await navigator.clipboard.writeText(activeRevision.revised_text);
      setCopiedFullText(true);
      setTimeout(() => setCopiedFullText(false), 2000);
    } catch {
      setRewriteError('复制失败，请手动选中下方正文进行复制。');
    }
  };

  const handleSaveRevisionAsContract = async () => {
    if (!activeRevision?.id) return;
    setSavingToLibrary(true);
    setRewriteError(null);
    setRewriteNotice(null);
    try {
      const saved = await api.saveRevisionAsContract(activeRevision.id);
      if (onContractSaved) {
        await onContractSaved(saved);
      } else {
        await onRefreshContract();
      }
      setRewriteNotice(
        `已将《${saved.contract.title}》存入合同库并完成复审，复审后综合风险指数为 ${saved.risk_index}/100。`
      );
    } catch (err) {
      setRewriteError(err instanceof Error ? err.message : '存入合同库失败');
    } finally {
      setSavingToLibrary(false);
    }
  };

  // =========================================================================
  // Structured Review Report & Q&A Handlers
  // =========================================================================

  const handleGenerateReport = async () => {
    if (!detail?.contract) return;
    const preset = REPORT_PRESETS.find((p) => p.id === reportPresetId) ?? REPORT_PRESETS[0];
    setGenerating(true);
    setError(null);
    setExportNotice(null);
    try {
      const res = await api.generateRagReport({
        contract_id: detail.contract.id,
        focus_level: preset.focusLevel,
        top_laws_per_clause: preset.topLawsPerClause,
      });
      await onRefreshContract();
      if (res.report.id) {
        setSelectedReportId(res.report.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成审查报告失败，请稍后重试');
    } finally {
      setGenerating(false);
    }
  };

  const handleConfirmDeleteReport = async () => {
    if (!pendingDeleteReport) return;
    setDeletingReport(true);
    setError(null);
    setExportNotice(null);
    try {
      await api.deleteReport(pendingDeleteReport.id);
      setPendingDeleteReport(null);
      await onRefreshContract();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除历史版本失败');
    } finally {
      setDeletingReport(false);
    }
  };

  const handleExportMarkdown = async () => {
    if (!detail?.contract || !activeReport) return;
    setExportNotice(null);
    setError(null);
    try {
      const { markdown, filename } = await api.exportReportMarkdown(
        detail.contract.id,
        activeReport.id
      );
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setExportNotice(`已导出文本报告：${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出报告失败');
    }
  };

  const handleExportDocx = async () => {
    if (!detail?.contract || !activeReport?.id) return;
    setExportingDocx(true);
    setExportNotice(null);
    setError(null);
    try {
      const res = await fetch(api.getReportDocxUrl(activeReport.id));
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(
          typeof data?.error === 'string' ? data.error : `导出 Word 报告失败（HTTP ${res.status}）`
        );
      }
      const blob = await res.blob();
      const filename = `${detail.contract.title}_合规审查报告_v${activeReport.id}.docx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setExportNotice(`已导出 Word 审查报告：${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出 Word 报告失败');
    } finally {
      setExportingDocx(false);
    }
  };

  const handleAskQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail?.contract || !qaInput.trim()) return;
    const contractId = detail.contract.id;
    const question = qaInput.trim();
    setQaInput('');
    setQaError(null);
    const prevHistory = qaHistoryByContract[contractId] ?? [];
    const nextHistory: QaMessage[] = [...prevHistory, { role: 'user', content: question }];
    setQaHistoryByContract((prev) => ({ ...prev, [contractId]: nextHistory }));
    setQaLoading(true);
    try {
      const res = await api.askRagQuestion({
        contract_id: contractId,
        question,
        history: nextHistory.map((h) => ({ role: h.role, content: h.content })),
      });
      setQaHistoryByContract((prev) => ({
        ...prev,
        [contractId]: [
          ...nextHistory,
          { role: 'assistant', content: res.answer, cited_laws: res.cited_laws },
        ],
      }));
    } catch (err) {
      setQaError(err instanceof Error ? err.message : '法务问答失败，请稍后重试');
    } finally {
      setQaLoading(false);
    }
  };

  const lawLookup = new Map((activeReport?.cited_laws ?? []).map((l) => [l.code, l]));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-[#C25E3C]">一键改写与审查报告</div>
          <h1 className="font-editorial text-xl font-semibold text-[#141413] mt-1">
            整份合同改写、导出与合规报告
          </h1>
          <p className="text-xs text-[#3D3D3A] mt-1.5 leading-relaxed">
            一键将风险合同改写为可直接签署的合规正式版并导出 Word 文档，也可生成完整审查报告或继续法务问答。
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFECE3] border border-[#E5E2D7] rounded-lg shrink-0 self-start">
          {(
            [
              ['rewrite', '一键改写合同'],
              ['report', '合规审查报告'],
              ['qa', '合同法务问答'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3.5 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer border ${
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

      {/* TAB 1: One-Click Full-Contract Rewrite & Export */}
      {subTab === 'rewrite' && (
        <div className="space-y-6">
          {/* Stance Preset Selection & Primary Rewrite Action */}
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-4">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-[#141413]">
                  选择合同改写立场，一键生成修订版正式合同
                </div>
                <p className="text-xs text-[#5E5C55] mt-0.5">
                  自动保留原合同签约主体与正常条款，重点修正霸王条款、违规约定与金额错误，生成后可直接导出 Word。
                </p>
              </div>

              <button
                type="button"
                disabled={rewriting || !detail}
                onClick={() => void handleRewriteFullContract()}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start xl:self-auto"
              >
                {rewriting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                {rewriting
                  ? '正在改写整份合同...'
                  : activeRevision
                    ? '按所选立场重新改写'
                    : '一键改写整份合同'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {REWRITE_STANCES.map((opt) => {
                const selected = stance === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStance(opt.id)}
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
                        {opt.title}
                      </span>
                      {selected && <Check className="w-3.5 h-3.5 text-[#C25E3C] shrink-0" />}
                    </div>
                    <p className="text-[11px] text-[#5E5C55] mt-1.5 leading-relaxed">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Saved Revision Version Archive */}
          {revisions.length > 0 && (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-[#3D3D3A] shrink-0">
                <History className="w-3.5 h-3.5 text-[#C25E3C]" />
                <span>已生成的改写版本（共 {revisions.length} 份）</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {revisions.map((rev, idx) => {
                  const versionNum = revisions.length - idx;
                  const selected = rev.id === activeRevision?.id;
                  return (
                    <div
                      key={rev.id}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border text-xs transition-colors ${
                        selected
                          ? 'bg-[#F6EAE3] border-[#E6C5B4] text-[#C25E3C]'
                          : 'bg-[#EFECE3] border-[#E5E2D7] text-[#3D3D3A] hover:bg-[#E5E1D5]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedRevisionId(rev.id)}
                        className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <span className="font-mono font-semibold">v{versionNum}</span>
                        <span>{STANCE_SHORT_LABEL[rev.stance]}</span>
                        <span className="text-[11px] font-mono tabular-nums text-[#5E5C55]">
                          {rev.created_at.slice(5, 16)}
                        </span>
                      </button>
                      {revisions.length > 1 && (
                        <button
                          type="button"
                          title="删除此修订版本"
                          onClick={() =>
                            setPendingDeleteRevision({
                              id: rev.id,
                              label: `v${versionNum}（${STANCE_SHORT_LABEL[rev.stance]}）`,
                            })
                          }
                          className="p-0.5 text-[#87857D] hover:text-[#B42318] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {rewriteError && (
            <div className="p-4 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-xl">
              {rewriteError}
            </div>
          )}

          {rewriteNotice && (
            <div className="p-3.5 text-xs text-[#2E6A46] bg-[#EFF7F1] border border-[#C6E2CE] rounded-xl">
              {rewriteNotice}
            </div>
          )}

          {rewriting && (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-3">
              <div className="text-sm font-medium text-[#C25E3C]">
                正在逐条修订风险条款、核对金额与违约表述并整理完整正式合同，请稍候...
              </div>
              <div className="h-4 bg-[#EFECE3] rounded-lg animate-pulse w-2/3" />
              <div className="h-32 bg-[#EFECE3] rounded-xl animate-pulse w-full" />
              <div className="h-24 bg-[#EFECE3] rounded-xl animate-pulse w-full" />
            </div>
          )}

          {!rewriting && !activeRevision && (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-12 text-center space-y-2.5">
              <div className="font-editorial text-base font-semibold text-[#141413]">
                当前合同尚未生成修订版全文
              </div>
              <p className="text-xs text-[#5E5C55] max-w-md mx-auto leading-relaxed">
                在上方选择改写立场并点击“一键改写整份合同”，即可直接获得改写完成的正式合同，支持一键导出 Word 正式版、修订对照版或存入合同库复审。
              </p>
            </div>
          )}

          {!rewriting && activeRevision && (
            <div className="space-y-6">
              {/* Revision Summary & One-Click Export Bar */}
              <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-4 border-b border-[#E5E2D7]">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-editorial text-lg font-semibold text-[#141413]">
                        {activeRevision.revised_title}
                      </h2>
                      <span className="text-xs font-medium text-[#2E6A46]">
                        · {STANCE_SHORT_LABEL[activeRevision.stance]}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-[#5E5C55]">
                        · 共修订 {activeRevision.changes.length} 处条款
                      </span>
                    </div>
                    <p className="text-sm text-[#3D3D3A] leading-relaxed">
                      {activeRevision.summary_of_changes}
                    </p>
                  </div>
                  <div className="text-xs text-[#5E5C55] font-mono tabular-nums shrink-0">
                    {activeRevision.created_at}
                  </div>
                </div>

                {/* Primary Export & Workflow Actions */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={exportingRevisedMode !== null}
                    onClick={() => void handleExportRevisedDocx('clean')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#141413] rounded-lg hover:bg-[#2B2B28] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <FileCheck2 className="w-3.5 h-3.5" />
                    {exportingRevisedMode === 'clean'
                      ? '正在导出 Word...'
                      : '一键导出正式合同 (Word)'}
                  </button>

                  <button
                    type="button"
                    disabled={exportingRevisedMode !== null}
                    onClick={() => void handleExportRevisedDocx('compare')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#141413] bg-[#EFECE3] border border-[#D4D0C3] rounded-lg hover:bg-[#E5E1D5] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <FileDiff className="w-3.5 h-3.5 text-[#C25E3C]" />
                    {exportingRevisedMode === 'compare'
                      ? '正在导出对照版...'
                      : '导出修订对照版 (Word)'}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleExportRevisedText()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#141413] bg-[#FAF9F5] border border-[#D4D0C3] rounded-lg hover:bg-[#EFECE3] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    导出纯文本 (.txt)
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyRevisedText()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#141413] bg-[#FAF9F5] border border-[#D4D0C3] rounded-lg hover:bg-[#EFECE3] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {copiedFullText ? (
                      <Check className="w-3.5 h-3.5 text-[#2E6A46]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedFullText ? '已复制全文' : '复制合同全文'}
                  </button>

                  <button
                    type="button"
                    disabled={savingToLibrary}
                    onClick={() => void handleSaveRevisionAsContract()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#C25E3C] bg-[#F6EAE3]/70 border border-[#E6C5B4] rounded-lg hover:bg-[#F6EAE3] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {savingToLibrary ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FolderPlus className="w-3.5 h-3.5" />
                    )}
                    {savingToLibrary ? '正在存入并复审...' : '存入合同库并复审'}
                  </button>
                </div>
              </div>

              {/* Dual Preview Card: Clean Full Contract vs Clause-by-Clause Diff */}
              <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-[#E5E2D7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="font-editorial text-base font-semibold text-[#141413]">
                    {revisionViewMode === 'full' ? '修订后正式合同全文' : '逐条修改对照清单'}
                  </div>
                  <div className="flex items-center gap-1 p-1 bg-[#EFECE3] border border-[#E5E2D7] rounded-lg self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setRevisionViewMode('full')}
                      className={`px-3 py-1 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer border ${
                        revisionViewMode === 'full'
                          ? 'bg-[#FAF9F5] text-[#141413] font-semibold border-[#E5E2D7]'
                          : 'text-[#5E5C55] hover:text-[#141413] font-medium border-transparent'
                      }`}
                    >
                      完整修订版全文
                    </button>
                    <button
                      type="button"
                      onClick={() => setRevisionViewMode('diff')}
                      className={`px-3 py-1 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer border ${
                        revisionViewMode === 'diff'
                          ? 'bg-[#FAF9F5] text-[#141413] font-semibold border-[#E5E2D7]'
                          : 'text-[#5E5C55] hover:text-[#141413] font-medium border-transparent'
                      }`}
                    >
                      逐条修改对照 ({activeRevision.changes.length})
                    </button>
                  </div>
                </div>

                {revisionViewMode === 'full' ? (
                  <div className="p-6 sm:p-10 bg-[#FFFFFF]">
                    <div className="max-w-3xl mx-auto space-y-6">
                      <h3 className="font-editorial text-xl font-semibold text-center text-[#141413] pb-4 border-b border-[#E5E2D7]">
                        {activeRevision.revised_title}
                      </h3>
                      <div className="text-sm legal-prose text-[#141413] whitespace-pre-wrap leading-8">
                        {activeRevision.revised_text}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-6 space-y-4 bg-[#FFFFFF]">
                    {activeRevision.changes.length === 0 ? (
                      <div className="py-10 text-center text-xs text-[#5E5C55]">
                        本次改写未记录独立条款对照项，请在“完整修订版全文”中查阅完整文本。
                      </div>
                    ) : (
                      activeRevision.changes.map((chg, idx) => (
                        <div
                          key={`${chg.clause_heading}-${idx}`}
                          className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-5 space-y-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E2D7]">
                            <span className="font-editorial text-sm font-semibold text-[#141413]">
                              {chg.clause_heading}
                            </span>
                            <span className="text-xs text-[#5E5C55]">
                              修改原因：{chg.change_reason}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="border border-[#ECC8C4] bg-[#FBF1F0]/80 rounded-xl p-4">
                              <div className="text-xs font-semibold text-[#B42318] mb-2">
                                原合同条款
                              </div>
                              <p className="text-xs legal-prose text-[#3D3D3A] whitespace-pre-wrap">
                                {chg.original_text || '（原合同缺失此项保障条款）'}
                              </p>
                            </div>
                            <div className="border border-[#C6E2CE] bg-[#EFF7F1]/80 rounded-xl p-4">
                              <div className="text-xs font-semibold text-[#2E6A46] mb-2">
                                修订后条款
                              </div>
                              <p className="text-xs legal-prose text-[#141413] whitespace-pre-wrap">
                                {chg.revised_text}
                              </p>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Structured Review Report + Version Archive */}
      {subTab === 'report' && (
        <div className="space-y-6">
          {/* Report Depth Presets & Export Actions */}
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-4">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-[#141413]">选择报告详略模式</div>
                <p className="text-xs text-[#5E5C55] mt-0.5">
                  按使用场景选择报告深度，生成的历史版本会自动保存在当前合同下。
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {activeReport?.id && (
                  <>
                    <button
                      type="button"
                      disabled={exportingDocx}
                      onClick={() => void handleExportDocx()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#141413] bg-[#EFECE3] border border-[#D4D0C3] rounded-lg hover:bg-[#E5E1D5] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#C25E3C]" />
                      {exportingDocx ? '正在导出 Word...' : '导出审查报告 (Word)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportMarkdown()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#141413] bg-[#FAF9F5] border border-[#D4D0C3] rounded-lg hover:bg-[#EFECE3] whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      导出文本报告
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setSubTab('rewrite')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#141413] bg-[#FAF9F5] border border-[#D4D0C3] rounded-lg hover:bg-[#EFECE3] whitespace-nowrap cursor-pointer"
                >
                  <Wand2 className="w-3.5 h-3.5 text-[#C25E3C]" />
                  一键改写整份合同
                </button>
                <button
                  type="button"
                  disabled={generating || !detail}
                  onClick={handleGenerateReport}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {generating ? '正在生成审查报告...' : '生成审查报告'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {REPORT_PRESETS.map((preset) => {
                const selected = reportPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setReportPresetId(preset.id)}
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

          {/* Historical Review Report Version Switcher */}
          {reports.length > 0 && (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-[#3D3D3A] shrink-0">
                <History className="w-3.5 h-3.5 text-[#C25E3C]" />
                <span>已归档报告版本（共 {reports.length} 份）</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {reports.map((rep, idx) => {
                  const versionNum = reports.length - idx;
                  const selected = rep.id === activeReport?.id;
                  return (
                    <div
                      key={rep.id ?? idx}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border text-xs transition-colors ${
                        selected
                          ? 'bg-[#F6EAE3] border-[#E6C5B4] text-[#C25E3C]'
                          : 'bg-[#EFECE3] border-[#E5E2D7] text-[#3D3D3A] hover:bg-[#E5E1D5]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => rep.id && setSelectedReportId(rep.id)}
                        className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <span className="font-mono font-semibold">v{versionNum}</span>
                        <span className="text-[11px] font-mono tabular-nums text-[#5E5C55]">
                          {rep.created_at.slice(5, 16)}
                        </span>
                        <span className={`font-medium ${RISK_LABEL[rep.overall_risk].color}`}>
                          {RISK_LABEL[rep.overall_risk].text}
                        </span>
                      </button>
                      {reports.length > 1 && rep.id && (
                        <button
                          type="button"
                          title="删除此版本"
                          onClick={() =>
                            setPendingDeleteReport({
                              id: rep.id!,
                              label: `v${versionNum}（${rep.created_at.slice(5, 16)}）`,
                            })
                          }
                          className="p-0.5 text-[#87857D] hover:text-[#B42318] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {error && (
            <div className="p-4 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-xl">
              {error}
            </div>
          )}

          {exportNotice && (
            <div className="p-3.5 text-xs text-[#2E6A46] bg-[#EFF7F1] border border-[#C6E2CE] rounded-xl">
              {exportNotice}
            </div>
          )}

          {generating && (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-3">
              <div className="text-sm font-medium text-[#C25E3C]">
                正在结合相关法条与合同原文撰写审查意见和改写建议，请稍候...
              </div>
              <div className="h-4 bg-[#EFECE3] rounded-lg animate-pulse w-3/4" />
              <div className="h-24 bg-[#EFECE3] rounded-xl animate-pulse w-full" />
              <div className="h-24 bg-[#EFECE3] rounded-xl animate-pulse w-full" />
            </div>
          )}

          {!generating && !activeReport && (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-12 text-center space-y-2">
              <div className="font-editorial text-base font-semibold text-[#141413]">
                当前合同尚未生成审查报告
              </div>
              <p className="text-xs text-[#5E5C55] max-w-md mx-auto leading-relaxed">
                点击上方“生成审查报告”，即可获取逐条风险分析、法律依据与推荐修改条款。
              </p>
            </div>
          )}

          {!generating && activeReport && (
            <div className="space-y-6">
              {/* Executive Summary */}
              <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#E5E2D7]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-editorial text-lg font-semibold text-[#141413]">
                      合同总体合规评估
                    </span>
                    <span
                      className={`text-sm font-semibold ${RISK_LABEL[activeReport.overall_risk].color}`}
                    >
                      {RISK_LABEL[activeReport.overall_risk].text}
                    </span>
                    {detail?.risk_index_breakdown && (
                      <span className="text-xs font-mono tabular-nums text-[#5E5C55]">
                        · 综合风险指数 {detail.risk_index_breakdown.score}/100
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#5E5C55] font-mono tabular-nums">
                    引用法条 {activeReport.cited_laws.length} 条 · {activeReport.created_at}
                  </div>
                </div>
                <p className="text-sm text-[#3D3D3A] leading-relaxed">
                  {activeReport.executive_summary}
                </p>

                {/* Cited Laws Quick View */}
                {activeReport.cited_laws.length > 0 && (
                  <div className="pt-4 border-t border-[#E5E2D7] flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                    <span className="text-[#5E5C55] inline-flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-[#C25E3C]" />
                      本报告引用依据（点击查看原文）：
                    </span>
                    {activeReport.cited_laws.map((law) => (
                      <button
                        key={law.code}
                        type="button"
                        onClick={() => setActiveLawModal(law)}
                        className="font-mono text-[#C25E3C] hover:underline cursor-pointer"
                      >
                        [{law.code}]
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Clause-by-Clause Findings & Original vs Rewrite Comparison */}
              <div className="space-y-4">
                {activeReport.findings.map((finding, idx) => (
                  <div
                    key={`${finding.clause_index}-${idx}`}
                    className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-[#E5E2D7]">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono text-xs text-[#5E5C55]">
                          第 {finding.clause_index} 段
                        </span>
                        <span className="font-editorial font-semibold text-[#141413]">
                          {finding.clause_heading}
                        </span>
                        <span aria-hidden="true" className="text-[#87857D]">
                          ·
                        </span>
                        <span
                          className={`text-xs font-semibold ${RISK_LABEL[finding.risk_level].color}`}
                        >
                          {RISK_LABEL[finding.risk_level].text} · {finding.risk_category}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {finding.cited_law_codes.map((code) => {
                          const lawObj = lawLookup.get(code);
                          return (
                            <button
                              key={code}
                              type="button"
                              onClick={() => lawObj && setActiveLawModal(lawObj)}
                              className="font-mono text-[#C25E3C] hover:underline cursor-pointer"
                            >
                              [{code}]
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="text-sm text-[#3D3D3A] leading-relaxed">
                      <span className="font-semibold text-[#141413]">问题说明：</span>
                      {finding.issue_analysis}
                    </div>

                    {/* Side-by-Side Original vs Suggested Rewrite */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="border border-[#ECC8C4] bg-[#FBF1F0]/80 rounded-xl p-4">
                        <div className="text-xs font-semibold text-[#B42318] mb-2">
                          原合同风险条款
                        </div>
                        <p className="text-xs legal-prose text-[#3D3D3A] whitespace-pre-wrap">
                          {finding.original_excerpt}
                        </p>
                      </div>
                      <div className="border border-[#C6E2CE] bg-[#EFF7F1]/80 rounded-xl p-4">
                        <div className="text-xs font-semibold text-[#2E6A46] mb-2">
                          建议修改为
                        </div>
                        <p className="text-xs legal-prose text-[#141413] whitespace-pre-wrap">
                          {finding.suggested_rewrite}
                        </p>
                      </div>
                    </div>

                    <div className="text-xs text-[#3D3D3A] bg-[#EFECE3]/70 border border-[#E5E2D7] rounded-lg px-4 py-3 leading-relaxed">
                      <span className="font-semibold text-[#141413]">沟通谈判建议：</span>
                      {finding.negotiation_tip}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Contract Legal Q&A */}
      {subTab === 'qa' && (
        <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl flex flex-col h-[580px] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5E2D7] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-editorial text-base font-semibold text-[#141413]">
              <MessageSquare className="w-4 h-4 text-[#C25E3C]" />
              合同法务问答
            </div>
            <div className="flex items-center gap-3 min-w-0">
              <span className="text-xs text-[#5E5C55] truncate">
                当前合同：{detail?.contract.title ?? '未选择'}
              </span>
              {qaHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setQaHistoryByContract((prev) => ({ ...prev, [currentContractId]: [] }));
                    setQaError(null);
                  }}
                  className="text-xs text-[#5E5C55] hover:text-[#C25E3C] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  清空当前对话
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-[#FFFFFF]">
            {qaHistory.length === 0 ? (
              <div className="py-10 text-center space-y-3 max-w-xl mx-auto">
                <p className="font-editorial text-base font-semibold text-[#141413]">
                  针对当前合同任意细节继续提问
                </p>
                <p className="text-xs text-[#5E5C55] leading-relaxed">
                  结合当前合同正文与相关法律条文，为您解答签约隐患、维权风险或起草沟通话术。
                </p>
                <div className="flex flex-wrap justify-center gap-2 text-xs pt-2">
                  {[
                    '这份合同里押金和违约金条款有哪些不合理或违法的地方？',
                    '如果对方坚持不改管辖法院，签了之后会有什么维权风险？',
                    '请帮我写一段发给对方要求修改霸王条款的礼貌沟通话术。',
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => setQaInput(prompt)}
                      className="px-3.5 py-2 bg-[#FAF9F5] border border-[#E5E2D7] rounded-lg text-[#141413] hover:border-[#C25E3C] hover:text-[#C25E3C] transition-colors cursor-pointer text-left"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              qaHistory.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-2xl rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-[#141413] text-[#FAF9F5]'
                        : 'bg-[#FAF9F5] border border-[#E5E2D7] text-[#141413]'
                    }`}
                  >
                    {msg.content}
                    {msg.cited_laws && msg.cited_laws.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-[#E5E2D7] text-xs text-[#5E5C55] flex flex-wrap gap-2">
                        <span>参考依据：</span>
                        {msg.cited_laws.map((l) => (
                          <span key={l.code} className="font-mono text-[#C25E3C]">
                            [{l.code} · {l.title}]
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
            {qaLoading && (
              <div className="text-xs text-[#5E5C55]">正在查阅相关法条并整理答复...</div>
            )}
            {qaError && (
              <div className="p-3.5 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-lg">
                {qaError}
              </div>
            )}
          </div>

          <form
            onSubmit={handleAskQuestion}
            className="p-4 bg-[#FAF9F5] border-t border-[#E5E2D7] flex items-center gap-3"
          >
            <input
              type="text"
              value={qaInput}
              onChange={(e) => setQaInput(e.target.value)}
              placeholder="输入关于当前合同的疑问，例如押金退还、违约金或解约条件..."
              className="flex-1 px-4 py-2.5 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
            />
            <button
              type="submit"
              disabled={qaLoading || !qaInput.trim() || !detail}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              发送问题
            </button>
          </form>
        </div>
      )}

      {/* Cited Law Detail Modal */}
      {activeLawModal && (
        <div
          className="fixed inset-0 z-50 bg-[#141413]/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setActiveLawModal(null)}
        >
          <div
            className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl max-w-xl w-full p-6 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="font-mono text-xs font-semibold text-[#C25E3C]">
                  {activeLawModal.code} · {activeLawModal.category}
                </div>
                <h3 className="font-editorial text-lg font-semibold text-[#141413] mt-1">
                  {activeLawModal.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveLawModal(null)}
                className="p-1.5 text-[#5E5C55] hover:text-[#141413] rounded-lg hover:bg-[#EFECE3] cursor-pointer"
                aria-label="关闭法条原文弹窗"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm legal-prose text-[#3D3D3A] pt-3 border-t border-[#E5E2D7]">
              {activeLawModal.content}
            </p>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={pendingDeleteRevision !== null}
        title="确认删除修订版本？"
        description={
          pendingDeleteRevision
            ? `删除修订版本 ${pendingDeleteRevision.label} 后将无法恢复，已导出的 Word 文件不受影响。`
            : ''
        }
        confirmLabel="确认删除"
        loading={deletingRevision}
        onCancel={() => setPendingDeleteRevision(null)}
        onConfirm={() => void handleConfirmDeleteRevision()}
      />

      <ConfirmDialog
        open={pendingDeleteReport !== null}
        title="确认删除历史审查报告？"
        description={
          pendingDeleteReport
            ? `删除审查报告 ${pendingDeleteReport.label} 后将无法恢复，已导出的 Word 文件不受影响。`
            : ''
        }
        confirmLabel="确认删除"
        loading={deletingReport}
        onCancel={() => setPendingDeleteReport(null)}
        onConfirm={() => void handleConfirmDeleteReport()}
      />
    </div>
  );
}
