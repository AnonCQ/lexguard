import { useEffect, useState } from 'react';
import {
  BookOpen,
  Download,
  FileText,
  FlaskConical,
  History,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api, type ContractDetailPayload } from '../lib/api.ts';
import type { RiskLevel, TestCaseResult } from '../shared/types.ts';
import { TestResultsTable } from './TestResultsTable.tsx';

interface Module5RagViewProps {
  detail: ContractDetailPayload | null;
  onRefreshContract: () => Promise<void>;
}

const RISK_LABEL: Record<RiskLevel, { text: string; color: string }> = {
  HIGH: { text: '高风险', color: 'text-[#B42318]' },
  MEDIUM: { text: '中风险', color: 'text-[#9A5B13]' },
  LOW: { text: '合规/低风险', color: 'text-[#2E6A46]' },
};

export function Module5RagView({ detail, onRefreshContract }: Module5RagViewProps) {
  const [subTab, setSubTab] = useState<'report' | 'qa' | 'tests'>('report');
  const [focusLevel, setFocusLevel] = useState<'risk_only' | 'all'>('risk_only');
  const [topLawsPerClause, setTopLawsPerClause] = useState(2);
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

  // Historical report version selection
  const reports = detail?.reports ?? (detail?.report ? [detail.report] : []);
  const [selectedReportId, setSelectedReportId] = useState<number | null>(reports[0]?.id ?? null);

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

  // Q&A state
  const [qaInput, setQaInput] = useState('');
  const [qaLoading, setQaLoading] = useState(false);
  const [qaError, setQaError] = useState<string | null>(null);
  const [qaHistory, setQaHistory] = useState<
    Array<{
      role: 'user' | 'assistant';
      content: string;
      cited_laws?: Array<{ code: string; title: string; content: string }>;
    }>
  >([]);

  // Tests state
  const [testResults, setTestResults] = useState<TestCaseResult[]>([]);
  const [testMetrics, setTestMetrics] = useState<{
    pass_rate: number;
    grounding_rate: number;
    model: string;
  } | null>(null);
  const [runningTests, setRunningTests] = useState(false);

  const handleGenerateReport = async () => {
    if (!detail?.contract) return;
    setGenerating(true);
    setError(null);
    setExportNotice(null);
    try {
      const res = await api.generateRagReport({
        contract_id: detail.contract.id,
        focus_level: focusLevel,
        top_laws_per_clause: topLawsPerClause,
      });
      await onRefreshContract();
      if (res.report.id) {
        setSelectedReportId(res.report.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成 RAG 审查报告失败');
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteReport = async (reportId: number) => {
    setError(null);
    setExportNotice(null);
    try {
      await api.deleteReport(reportId);
      await onRefreshContract();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除历史版本失败');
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
      setExportNotice(`已导出 Markdown 审查报告：${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出 Markdown 报告失败');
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
      setExportNotice(`已导出 Word 审查报告：${filename}，包含风险评分、规则红线命中表与原文改写对照表。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出 Word 报告失败');
    } finally {
      setExportingDocx(false);
    }
  };

  const handleAskQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail?.contract || !qaInput.trim()) return;
    const question = qaInput.trim();
    setQaInput('');
    setQaError(null);
    const nextHistory = [...qaHistory, { role: 'user' as const, content: question }];
    setQaHistory(nextHistory);
    setQaLoading(true);
    try {
      const res = await api.askRagQuestion({
        contract_id: detail.contract.id,
        question,
        history: nextHistory.map((h) => ({ role: h.role, content: h.content })),
      });
      setQaHistory([
        ...nextHistory,
        { role: 'assistant', content: res.answer, cited_laws: res.cited_laws },
      ]);
    } catch (err) {
      setQaError(err instanceof Error ? err.message : '法务问答失败');
    } finally {
      setQaLoading(false);
    }
  };

  const handleRunTests = async () => {
    setRunningTests(true);
    try {
      const res = await api.runModule5Tests(detail?.contract.id);
      setTestResults(res.results);
      setTestMetrics(res.metrics);
    } finally {
      setRunningTests(false);
    }
  };

  const lawLookup = new Map((activeReport?.cited_laws ?? []).map((l) => [l.code, l]));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-[#C25E3C]">检索增强生成（RAG）合规审查与报告归档</div>
          <h1 className="font-editorial text-xl font-medium text-[#141413] mt-1">
            智能审查报告与条款公平改写
          </h1>
          <p className="text-xs text-[#3D3D3A] mt-1.5 leading-relaxed">
            聚合条款解析、法律要素、企业内控红线与检索法条，生成带强制溯源依据的审查报告，支持历史版本回溯与 Word（.docx）/ Markdown 导出。
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFECE3] border border-[#E5E2D7] rounded-lg shrink-0 self-start">
          {(
            [
              ['report', 'RAG 审查报告与归档'],
              ['qa', '合同法务追问'],
              ['tests', '护栏与生成实测'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                subTab === key
                  ? 'bg-[#FAF9F5] text-[#141413] border border-[#E5E2D7]'
                  : 'text-[#5E5C55] hover:text-[#141413] border border-transparent'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: Structured RAG Contract Review Report + Version Archive */}
      {subTab === 'report' && (
        <div className="space-y-6">
          {/* Generation & Export Controls */}
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">审查范围</label>
                <select
                  value={focusLevel}
                  onChange={(e) => setFocusLevel(e.target.value as 'risk_only' | 'all')}
                  className="px-3 py-2 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] focus:outline-none focus:border-[#C25E3C]"
                >
                  <option value="risk_only">聚焦高/中风险与红线条款（推荐）</option>
                  <option value="all">全量逐条深度审查</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">
                  每条款召回法条数（Top-{topLawsPerClause}）
                </label>
                <select
                  value={topLawsPerClause}
                  onChange={(e) => setTopLawsPerClause(Number(e.target.value))}
                  className="px-3 py-2 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] focus:outline-none focus:border-[#C25E3C]"
                >
                  <option value={2}>Top-2 关联法条</option>
                  <option value={3}>Top-3 关联法条</option>
                  <option value={4}>Top-4 关联法条</option>
                </select>
              </div>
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
                    {exportingDocx ? '正在生成 Word...' : '导出 Word (.docx)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportMarkdown()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#3D3D3A] bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg hover:bg-[#EFECE3] whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    导出 Markdown
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={generating || !detail}
                onClick={handleGenerateReport}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {generating ? '正在聚合检索法条并生成报告...' : '生成新版本审查报告'}
              </button>
            </div>
          </div>

          {/* Historical Review Report Version Switcher */}
          {reports.length > 0 && (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-[#3D3D3A] shrink-0">
                <History className="w-3.5 h-3.5 text-[#C25E3C]" />
                <span>历史审查报告归档（共 {reports.length} 版）</span>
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
                          : 'bg-[#FFFFFF] border-[#E5E2D7] text-[#3D3D3A] hover:bg-[#EFECE3]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => rep.id && setSelectedReportId(rep.id)}
                        className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <span className="font-mono font-semibold">v{versionNum}</span>
                        <span className="text-[11px] font-mono tabular-nums">
                          {rep.created_at.slice(5, 16)}
                        </span>
                        <span className={`font-medium ${RISK_LABEL[rep.overall_risk].color}`}>
                          {RISK_LABEL[rep.overall_risk].text}
                        </span>
                      </button>
                      {reports.length > 1 && rep.id && (
                        <button
                          type="button"
                          title="删除此历史版本"
                          onClick={() => void handleDeleteReport(rep.id!)}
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
            <div className="p-3.5 text-xs text-[#2E6A46] bg-[#F0F6F2] border border-[#C4DCCB] rounded-xl">
              {exportNotice}
            </div>
          )}

          {generating && (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-3">
              <div className="text-sm font-medium text-[#C25E3C]">
                正在执行 RAG 审查流水线：召回法条与企业制度 → 注入风控红线命中上下文 → 生成改写建议...
              </div>
              <div className="h-4 bg-[#EFECE3] rounded animate-pulse w-3/4" />
              <div className="h-24 bg-[#EFECE3] rounded-lg animate-pulse w-full" />
              <div className="h-24 bg-[#EFECE3] rounded-lg animate-pulse w-full" />
            </div>
          )}

          {!generating && !activeReport && (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-12 text-center space-y-2">
              <div className="font-editorial text-base font-semibold text-[#141413]">
                当前合同尚未生成 RAG 审查报告
              </div>
              <p className="text-xs text-[#5E5C55] max-w-md mx-auto leading-relaxed">
                建议先在工作台一键预审当前合同，完成条款解析、要素核验与风险评级，再点击上方“生成新版本审查报告”获取带法条溯源的修改方案。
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
                      合同总体合规评估摘要
                    </span>
                    <span
                      className={`text-sm font-semibold ${RISK_LABEL[activeReport.overall_risk].color}`}
                    >
                      总体评级：{RISK_LABEL[activeReport.overall_risk].text}
                    </span>
                    {detail?.risk_index_breakdown && (
                      <span className="text-xs font-mono tabular-nums text-[#5E5C55]">
                        · 综合风险指数 {detail.risk_index_breakdown.score}/100
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#5E5C55] font-mono tabular-nums">
                    模型：{activeReport.model_name} · 溯源法条 {activeReport.cited_laws.length} 条 ·{' '}
                    {activeReport.created_at}
                  </div>
                </div>
                <p className="text-sm text-[#3D3D3A] leading-relaxed">
                  {activeReport.executive_summary}
                </p>

                {/* Cited Laws Quick Trace Row */}
                {activeReport.cited_laws.length > 0 && (
                  <div className="pt-4 border-t border-[#E5E2D7] flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                    <span className="text-[#5E5C55] inline-flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-[#C25E3C]" />
                      本报告核验溯源依据（点击查看原文）：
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
                          条款 #{finding.clause_index}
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
                      <span className="font-semibold text-[#141413]">风险解析：</span>
                      {finding.issue_analysis}
                    </div>

                    {/* Side-by-Side Original vs Suggested Rewrite Diff */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="border border-[#ECC8C4] bg-[#FBF1F0]/75 rounded-lg p-4">
                        <div className="text-xs font-semibold text-[#B42318] mb-2">
                          原合同风险条款摘录
                        </div>
                        <p className="text-xs legal-prose text-[#3D3D3A] whitespace-pre-wrap">
                          {finding.original_excerpt}
                        </p>
                      </div>
                      <div className="border border-[#C4DCCB] bg-[#F0F6F2]/80 rounded-lg p-4">
                        <div className="text-xs font-semibold text-[#2E6A46] mb-2">
                          推荐公平改写条款
                        </div>
                        <p className="text-xs legal-prose text-[#141413] whitespace-pre-wrap">
                          {finding.suggested_rewrite}
                        </p>
                      </div>
                    </div>

                    <div className="text-xs text-[#3D3D3A] bg-[#EFECE3]/65 border border-[#E5E2D7] rounded-lg px-4 py-3 leading-relaxed">
                      <span className="font-semibold text-[#141413]">商务谈判建议：</span>
                      {finding.negotiation_tip}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Interactive Contract-Grounded RAG Q&A */}
      {subTab === 'qa' && (
        <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl flex flex-col h-[580px] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5E2D7] flex items-center justify-between">
            <div className="flex items-center gap-2 font-editorial text-base font-semibold text-[#141413]">
              <MessageSquare className="w-4 h-4 text-[#C25E3C]" />
              基于当前合同与法条知识库的 RAG 法务追问
            </div>
            <span className="text-xs text-[#5E5C55]">
              当前上下文：{detail?.contract.title ?? '未选择'}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {qaHistory.length === 0 ? (
              <div className="py-12 text-center space-y-4 max-w-xl mx-auto">
                <p className="font-editorial text-base text-[#141413]">
                  针对当前合同任意条款细节发起深度法务追问
                </p>
                <p className="text-xs text-[#5E5C55] leading-relaxed">
                  系统将优先检索关联法律条文与企业内控制度，再结合合同原文生成带权威法条溯源的答复。
                </p>
                <div className="flex flex-wrap justify-center gap-2 text-xs pt-2">
                  {[
                    '这份合同里押金和违约金条款有哪些违反民法典或企业制度红线的地方？',
                    '如果对方坚持不改管辖法院，我签了会有什么维权风险？',
                    '请帮我草拟一段发给对方要求修改霸王条款的礼貌沟通话术。',
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => setQaInput(prompt)}
                      className="px-3.5 py-2 bg-[#FFFFFF] border border-[#E5E2D7] rounded-lg text-[#3D3D3A] hover:border-[#C25E3C] hover:text-[#C25E3C] transition-colors cursor-pointer text-left"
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
                    className={`max-w-2xl rounded-xl px-4 py-3.5 text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-[#141413] text-[#FAF9F5]'
                        : 'bg-[#FFFFFF] border border-[#E5E2D7] text-[#141413]'
                    }`}
                  >
                    {msg.content}
                    {msg.cited_laws && msg.cited_laws.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-[#E5E2D7] text-xs text-[#5E5C55] flex flex-wrap gap-2">
                        <span>检索溯源：</span>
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
              <div className="text-xs text-[#5E5C55]">正在检索关联法条并生成回答...</div>
            )}
            {qaError && (
              <div className="p-3.5 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-lg">
                {qaError}
              </div>
            )}
          </div>

          <form
            onSubmit={handleAskQuestion}
            className="p-4 bg-[#F5F4ED]/60 border-t border-[#E5E2D7] flex items-center gap-3"
          >
            <input
              type="text"
              value={qaInput}
              onChange={(e) => setQaInput(e.target.value)}
              placeholder="输入关于当前合同的合规问题（也可测试输入非合同闲聊以验证拒答）..."
              className="flex-1 px-4 py-2.5 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
            />
            <button
              type="submit"
              disabled={qaLoading || !qaInput.trim() || !detail}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              发送追问
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: Guardrail & Generation Tests */}
      {subTab === 'tests' && (
        <div className="space-y-5">
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-editorial text-base font-semibold text-[#141413]">
                RAG 防幻觉护栏与溯源生成质量实测
              </h2>
              <p className="text-xs text-[#5E5C55] mt-1">
                自动校验空文本拦截、非合同日常闲聊拒答护栏、检索法条注入及溯源生成响应质量。
              </p>
            </div>
            <button
              type="button"
              disabled={runningTests}
              onClick={handleRunTests}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              {runningTests ? '正在运行实测...' : '运行护栏与生成实测'}
            </button>
          </div>

          {testMetrics && (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl px-6 py-4 flex flex-wrap items-center gap-6 text-xs">
              <span>
                用例通过率：
                <strong className="font-mono tabular-nums text-[#2E6A46] text-sm ml-1">
                  {testMetrics.pass_rate}%
                </strong>
              </span>
              <span aria-hidden="true" className="text-[#87857D]">·</span>
              <span>
                法条核验溯源率：
                <strong className="font-mono tabular-nums text-[#C25E3C] text-sm ml-1">
                  {testMetrics.grounding_rate}%
                </strong>
              </span>
              <span aria-hidden="true" className="text-[#87857D]">·</span>
              <span>
                生成模型：<strong className="font-mono text-[#141413]">{testMetrics.model}</strong>
              </span>
            </div>
          )}

          <TestResultsTable results={testResults} />
        </div>
      )}

      {/* Cited Law Grounding Modal */}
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
    </div>
  );
}
