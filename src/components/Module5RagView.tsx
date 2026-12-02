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
  HIGH: { text: '高风险', color: 'text-[#DC2626]' },
  MEDIUM: { text: '中风险', color: 'text-[#D97706]' },
  LOW: { text: '合规/低风险', color: 'text-[#16A34A]' },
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
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs text-[#64748B]">检索增强生成（RAG）合规审查与报告归档</div>
          <h1 className="text-lg font-semibold text-[#0F172A] mt-0.5">
            智能审查报告与条款公平改写
          </h1>
          <p className="text-xs text-[#475569] mt-1">
            聚合条款解析、法律要素、企业内控红线与检索法条，生成带强制溯源依据的审查报告，支持历史版本回溯与 Word（.docx）/ Markdown 导出。
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-md shrink-0 self-start">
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
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                subTab === key
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: Structured RAG Contract Review Report + Version Archive */}
      {subTab === 'report' && (
        <div className="space-y-5">
          {/* Generation & Export Controls */}
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <label className="block text-xs font-medium text-[#334155] mb-1">审查范围</label>
                <select
                  value={focusLevel}
                  onChange={(e) => setFocusLevel(e.target.value as 'risk_only' | 'all')}
                  className="px-3 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-md"
                >
                  <option value="risk_only">聚焦高/中风险与红线条款（推荐）</option>
                  <option value="all">全量逐条深度审查</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#334155] mb-1">
                  每条款召回法条数（Top-{topLawsPerClause}）
                </label>
                <select
                  value={topLawsPerClause}
                  onChange={(e) => setTopLawsPerClause(Number(e.target.value))}
                  className="px-3 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-md"
                >
                  <option value={2}>Top-2 关联法条</option>
                  <option value={3}>Top-3 关联法条</option>
                  <option value={4}>Top-4 关联法条</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {activeReport?.id && (
                <>
                  <button
                    type="button"
                    disabled={exportingDocx}
                    onClick={() => void handleExportDocx()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1E3A8A] bg-[#EFF6FF] border border-[#BFDBFE] rounded-md hover:bg-[#DBEAFE] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    {exportingDocx ? '正在生成 Word...' : '导出 Word (.docx)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportMarkdown()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#334155] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] whitespace-nowrap cursor-pointer"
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
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                {generating ? '正在聚合检索法条并生成报告...' : '生成新版本审查报告'}
              </button>
            </div>
          </div>

          {/* Historical Review Report Version Switcher */}
          {reports.length > 0 && (
            <div className="bg-white border border-[#E2E8F0] rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-[#334155] shrink-0">
                <History className="w-3.5 h-3.5 text-[#1E3A8A]" />
                <span>历史审查报告归档（共 {reports.length} 版）</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {reports.map((rep, idx) => {
                  const versionNum = reports.length - idx;
                  const selected = rep.id === activeReport?.id;
                  return (
                    <div
                      key={rep.id ?? idx}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs transition-colors ${
                        selected
                          ? 'bg-[#EFF6FF] border-[#93C5FD] text-[#1E3A8A]'
                          : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569] hover:bg-white'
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
                          className="p-0.5 text-[#94A3B8] hover:text-[#DC2626] cursor-pointer"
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
            <div className="p-3.5 text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
              {error}
            </div>
          )}

          {exportNotice && (
            <div className="p-3 text-xs text-[#16A34A] bg-[#F0FDF4] border border-[#BBF7D0] rounded-md">
              {exportNotice}
            </div>
          )}

          {generating && (
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 space-y-3">
              <div className="text-sm font-medium text-[#1E3A8A]">
                正在执行 RAG 审查流水线：召回法条与企业制度 → 注入风控红线命中上下文 → 生成改写建议...
              </div>
              <div className="h-4 bg-[#F1F5F9] rounded animate-pulse w-3/4" />
              <div className="h-24 bg-[#F1F5F9] rounded animate-pulse w-full" />
              <div className="h-24 bg-[#F1F5F9] rounded animate-pulse w-full" />
            </div>
          )}

          {!generating && !activeReport && (
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-12 text-center space-y-2">
              <div className="text-sm font-semibold text-[#0F172A]">
                当前合同尚未生成 RAG 审查报告
              </div>
              <p className="text-xs text-[#64748B] max-w-md mx-auto">
                建议先在工作台一键预审当前合同，完成条款解析、要素核验与风险评级，再点击上方“生成新版本审查报告”获取带法条溯源的修改方案。
              </p>
            </div>
          )}

          {!generating && activeReport && (
            <div className="space-y-5">
              {/* Executive Summary */}
              <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0]">
                  <div className="flex items-center gap-3">
                    <span className="text-base font-semibold text-[#0F172A]">
                      合同总体合规评估摘要
                    </span>
                    <span
                      className={`text-sm font-semibold ${RISK_LABEL[activeReport.overall_risk].color}`}
                    >
                      总体评级：{RISK_LABEL[activeReport.overall_risk].text}
                    </span>
                    {detail?.risk_index_breakdown && (
                      <span className="text-xs font-mono tabular-nums text-[#475569]">
                        · 综合风险指数 {detail.risk_index_breakdown.score}/100
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#64748B] font-mono tabular-nums">
                    模型：{activeReport.model_name} · 溯源法条 {activeReport.cited_laws.length} 条 ·{' '}
                    {activeReport.created_at}
                  </div>
                </div>
                <p className="text-sm text-[#334155] leading-relaxed">
                  {activeReport.executive_summary}
                </p>

                {/* Cited Laws Quick Trace Row */}
                {activeReport.cited_laws.length > 0 && (
                  <div className="pt-3 border-t border-[#E2E8F0] flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                    <span className="text-[#64748B] inline-flex items-center gap-1">
                      <BookOpen className="w-3.5 h-3.5" />
                      本报告核验溯源依据（点击查看原文）：
                    </span>
                    {activeReport.cited_laws.map((law) => (
                      <button
                        key={law.code}
                        type="button"
                        onClick={() => setActiveLawModal(law)}
                        className="font-mono text-[#1E3A8A] hover:underline cursor-pointer"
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
                    className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0]">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono text-xs text-[#64748B]">
                          条款 #{finding.clause_index}
                        </span>
                        <span className="font-semibold text-[#0F172A]">
                          {finding.clause_heading}
                        </span>
                        <span aria-hidden="true" className="text-[#CBD5E1]">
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
                              className="font-mono text-[#1E3A8A] hover:underline cursor-pointer"
                            >
                              [{code}]
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="text-sm text-[#334155] leading-relaxed">
                      <span className="font-semibold text-[#0F172A]">风险解析：</span>
                      {finding.issue_analysis}
                    </div>

                    {/* Side-by-Side Original vs Suggested Rewrite Diff */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="border border-[#FECACA] bg-[#FEF2F2]/40 rounded-md p-4">
                        <div className="text-xs font-semibold text-[#B91C1C] mb-1.5">
                          原合同风险条款摘录
                        </div>
                        <p className="text-xs legal-prose text-[#334155] whitespace-pre-wrap">
                          {finding.original_excerpt}
                        </p>
                      </div>
                      <div className="border border-[#BBF7D0] bg-[#F0FDF4]/50 rounded-md p-4">
                        <div className="text-xs font-semibold text-[#15803D] mb-1.5">
                          推荐公平改写条款
                        </div>
                        <p className="text-xs legal-prose text-[#0F172A] whitespace-pre-wrap">
                          {finding.suggested_rewrite}
                        </p>
                      </div>
                    </div>

                    <div className="text-xs text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-3.5 py-2.5">
                      <span className="font-semibold text-[#0F172A]">商务谈判建议：</span>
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
        <div className="bg-white border border-[#E2E8F0] rounded-lg flex flex-col h-[560px]">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
              <MessageSquare className="w-4 h-4 text-[#1E3A8A]" />
              基于当前合同与法条知识库的 RAG 法务追问
            </div>
            <span className="text-xs text-[#64748B]">
              当前上下文：{detail?.contract.title ?? '未选择'}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {qaHistory.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <p className="text-sm text-[#475569]">
                  针对当前合同任意细节发起法务咨询，系统将先检索关联法条与企业制度，再生成溯源回答。
                </p>
                <div className="flex flex-wrap justify-center gap-2 text-xs">
                  {[
                    '这份合同里押金和违约金条款有哪些违反民法典或企业制度红线的地方？',
                    '如果对方坚持不改管辖法院，我签了会有什么维权风险？',
                    '请帮我草拟一段发给对方要求修改霸王条款的礼貌沟通话术。',
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => setQaInput(prompt)}
                      className="px-3 py-1.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md text-[#1E3A8A] hover:bg-[#EFF6FF] cursor-pointer"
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
                    className={`max-w-2xl rounded-lg px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-[#1E3A8A] text-white'
                        : 'bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F172A]'
                    }`}
                  >
                    {msg.content}
                    {msg.cited_laws && msg.cited_laws.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-[#E2E8F0] text-xs text-[#64748B] flex flex-wrap gap-2">
                        <span>检索溯源：</span>
                        {msg.cited_laws.map((l) => (
                          <span key={l.code} className="font-mono text-[#1E3A8A]">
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
              <div className="text-xs text-[#64748B]">正在检索关联法条并生成回答...</div>
            )}
            {qaError && (
              <div className="p-3 text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
                {qaError}
              </div>
            )}
          </div>

          <form
            onSubmit={handleAskQuestion}
            className="p-4 border-t border-[#E2E8F0] flex items-center gap-3"
          >
            <input
              type="text"
              value={qaInput}
              onChange={(e) => setQaInput(e.target.value)}
              placeholder="输入关于当前合同的合规问题（也可测试输入非合同闲聊以验证拒答）..."
              className="flex-1 px-3.5 py-2 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
            />
            <button
              type="submit"
              disabled={qaLoading || !qaInput.trim() || !detail}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Send className="w-4 h-4" />
              发送追问
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: Guardrail & Generation Tests */}
      {subTab === 'tests' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                RAG 防幻觉护栏与溯源生成质量实测
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                自动校验空文本拦截、非合同日常闲聊拒答护栏、检索法条注入及溯源生成响应质量。
              </p>
            </div>
            <button
              type="button"
              disabled={runningTests}
              onClick={handleRunTests}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              {runningTests ? '正在运行实测...' : '运行护栏与生成实测'}
            </button>
          </div>

          {testMetrics && (
            <div className="bg-white border border-[#E2E8F0] rounded-lg px-5 py-3 flex flex-wrap items-center gap-6 text-xs">
              <span>
                用例通过率：
                <strong className="font-mono tabular-nums text-[#16A34A] text-sm ml-1">
                  {testMetrics.pass_rate}%
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                法条核验溯源率：
                <strong className="font-mono tabular-nums text-[#1E3A8A] text-sm ml-1">
                  {testMetrics.grounding_rate}%
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                生成模型：<strong className="font-mono text-[#0F172A]">{testMetrics.model}</strong>
              </span>
            </div>
          )}

          <TestResultsTable results={testResults} />
        </div>
      )}

      {/* Cited Law Grounding Modal */}
      {activeLawModal && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/40 flex items-center justify-center p-4"
          onClick={() => setActiveLawModal(null)}
        >
          <div
            className="bg-white border border-[#E2E8F0] rounded-lg max-w-xl w-full p-6 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="font-mono text-xs font-semibold text-[#1E3A8A]">
                  {activeLawModal.code} · {activeLawModal.category}
                </div>
                <h3 className="text-base font-semibold text-[#0F172A] mt-0.5">
                  {activeLawModal.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveLawModal(null)}
                className="p-1 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm legal-prose text-[#334155] pt-2 border-t border-[#E2E8F0]">
              {activeLawModal.content}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
