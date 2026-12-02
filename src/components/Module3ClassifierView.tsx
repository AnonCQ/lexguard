import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FlaskConical,
  Play,
  Plus,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Trash2,
  Upload,
} from 'lucide-react';
import { api, type ContractDetailPayload } from '../lib/api.ts';
import type {
  RiskClassification,
  RiskLevel,
  RiskRuleItem,
  TestCaseResult,
} from '../shared/types.ts';
import { TestResultsTable } from './TestResultsTable.tsx';

interface Module3ClassifierViewProps {
  detail: ContractDetailPayload | null;
  onRefreshContract: () => Promise<void>;
  onJumpToRetrieval: (clauseText: string) => void;
}

const RISK_LEVEL_STYLE: Record<
  RiskLevel,
  { label: string; text: string; bg: string; border: string; bar: string }
> = {
  HIGH: {
    label: '高风险',
    text: 'text-[#DC2626]',
    bg: 'bg-[#FEF2F2]',
    border: 'border-[#FECACA]',
    bar: 'bg-[#DC2626]',
  },
  MEDIUM: {
    label: '中风险',
    text: 'text-[#D97706]',
    bg: 'bg-[#FFFBEB]',
    border: 'border-[#FDE68A]',
    bar: 'bg-[#D97706]',
  },
  LOW: {
    label: '合规/低风险',
    text: 'text-[#16A34A]',
    bg: 'bg-[#F0FDF4]',
    border: 'border-[#BBF7D0]',
    bar: 'bg-[#16A34A]',
  },
};

const ALL_CATEGORIES = [
  '单方解约霸王条款',
  '违约责任失衡',
  '知识产权归属陷阱',
  '付款与押金风险',
  '管辖与争议不利',
  '合规正常条款',
];

export function Module3ClassifierView({
  detail,
  onRefreshContract,
  onJumpToRetrieval,
}: Module3ClassifierViewProps) {
  const [subTab, setSubTab] = useState<'classify' | 'rules' | 'sandbox' | 'evaluate'>('classify');
  const [highRiskThreshold, setHighRiskThreshold] = useState(0.55);
  const [enableNegationGuard, setEnableNegationGuard] = useState(true);
  const [levelFilter, setLevelFilter] = useState<RiskLevel | 'ALL'>('ALL');
  const [classifying, setClassifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Custom Risk Rules & Policy Redlines state
  const [rules, setRules] = useState<RiskRuleItem[]>([]);
  const [rulesLoading, setRulesLoading] = useState(false);
  const [ruleFilter, setRuleFilter] = useState<'all' | 'policy' | 'custom'>('all');
  const [ruleNotice, setRuleNotice] = useState<string | null>(null);
  const [showAddRuleForm, setShowAddRuleForm] = useState(false);
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleCategory, setNewRuleCategory] = useState('业务风控规则');
  const [newRuleKeywords, setNewRuleKeywords] = useState('');
  const [newRuleLevel, setNewRuleLevel] = useState<RiskLevel>('HIGH');
  const [newRuleAdvice, setNewRuleAdvice] = useState('');
  const [newRuleIsPolicy, setNewRuleIsPolicy] = useState(false);
  const [savingRule, setSavingRule] = useState(false);

  // Sandbox single-clause classifier
  const [sandboxText, setSandboxText] = useState(
    '双方解除劳动合同应遵守劳动合同法规定，提前三十日书面通知对方，本合同不得由任意一方无正当理由恶意单方解除。'
  );
  const [sandboxResult, setSandboxResult] = useState<RiskClassification | null>(null);
  const [sandboxLoading, setSandboxLoading] = useState(false);

  // Evaluation state
  const [evalMetrics, setEvalMetrics] = useState<{
    train_size: number;
    eval_size: number;
    accuracy: number;
    macro_f1: number;
    per_class: Array<{ category: string; precision: number; recall: number; f1: number }>;
    confusion_matrix: Record<string, Record<string, number>>;
  } | null>(null);
  const [testCases, setTestCases] = useState<TestCaseResult[]>([]);
  const [evaluating, setEvaluating] = useState(false);

  const loadRules = async () => {
    setRulesLoading(true);
    try {
      const res = await api.listRules();
      setRules(res.rules);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载风险规则失败');
    } finally {
      setRulesLoading(false);
    }
  };

  useEffect(() => {
    if (subTab === 'rules' && rules.length === 0) {
      void loadRules();
    }
  }, [subTab]);

  const classifications = detail?.classifications ?? [];
  const ruleHits = detail?.rule_hits ?? [];
  const breakdown = detail?.risk_index_breakdown ?? null;

  const filteredList =
    levelFilter === 'ALL'
      ? classifications
      : classifications.filter((c) => c.risk_level === levelFilter);

  const filteredRules = rules.filter((r) => {
    if (ruleFilter === 'policy') return r.is_policy;
    if (ruleFilter === 'custom') return !r.is_policy;
    return true;
  });

  const handleClassifyContract = async () => {
    if (!detail?.contract) return;
    setClassifying(true);
    setError(null);
    try {
      await api.classifyContract({
        contract_id: detail.contract.id,
        high_risk_threshold: highRiskThreshold,
        enable_negation_guard: enableNegationGuard,
      });
      await onRefreshContract();
    } catch (err) {
      setError(err instanceof Error ? err.message : '条款风险分类失败');
    } finally {
      setClassifying(false);
    }
  };

  const handleToggleRule = async (rule: RiskRuleItem) => {
    setError(null);
    setRuleNotice(null);
    try {
      const res = await api.updateRule(rule.id, { enabled: !rule.enabled });
      setRules(res.rules);
      await onRefreshContract();
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新规则状态失败');
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRule(true);
    setError(null);
    setRuleNotice(null);
    try {
      const res = await api.createRule({
        name: newRuleName,
        category: newRuleIsPolicy ? '企业制度红线' : newRuleCategory,
        keywords: newRuleKeywords,
        risk_level: newRuleIsPolicy ? 'HIGH' : newRuleLevel,
        advice: newRuleAdvice,
        is_policy: newRuleIsPolicy,
      });
      setRules(res.rules);
      setNewRuleName('');
      setNewRuleKeywords('');
      setNewRuleAdvice('');
      setNewRuleIsPolicy(false);
      setShowAddRuleForm(false);
      setRuleNotice('新规则已保存生效，当前合同风险指数已实时重算。');
      await onRefreshContract();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存规则失败');
    } finally {
      setSavingRule(false);
    }
  };

  const handleDeleteRule = async (id: number) => {
    setError(null);
    setRuleNotice(null);
    try {
      const res = await api.deleteRule(id);
      setRules(res.rules);
      await onRefreshContract();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除规则失败');
    }
  };

  const handleExportRules = async () => {
    setError(null);
    setRuleNotice(null);
    try {
      const data = await api.exportRules();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'lexguard_risk_rules.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setRuleNotice(`已导出 ${data.count} 条风控规则配置至 lexguard_risk_rules.json。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出规则失败');
    }
  };

  const handleImportRules = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setRuleNotice(null);
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as unknown;
      const rulesArray = Array.isArray(parsed)
        ? parsed
        : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { rules?: unknown }).rules)
          ? (parsed as { rules: unknown[] }).rules
          : null;
      if (!rulesArray) {
        throw new Error('JSON 文件缺少有效的 rules 数组结构。');
      }
      const res = await api.importRules(rulesArray);
      setRules(res.rules);
      setRuleNotice(`已成功导入并合并 ${res.imported_count} 条风控规则，合同风险指数已同步更新。`);
      await onRefreshContract();
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入规则 JSON 失败');
    } finally {
      e.target.value = '';
    }
  };

  const handleClassifySingle = async () => {
    setSandboxLoading(true);
    setError(null);
    try {
      const res = await api.classifyContract({
        single_text: sandboxText,
        high_risk_threshold: highRiskThreshold,
        enable_negation_guard: enableNegationGuard,
      });
      setSandboxResult(res.single_result ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '单句分类失败');
    } finally {
      setSandboxLoading(false);
    }
  };

  const handleEvaluate = async () => {
    setEvaluating(true);
    try {
      const res = await api.evaluateModule3({
        high_risk_threshold: highRiskThreshold,
        enable_negation_guard: enableNegationGuard,
      });
      setEvalMetrics(res.metrics);
      setTestCases(res.test_cases);
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="text-xs text-[#64748B]">统计学习分类 + 自定义规则与内控红线引擎</div>
          <h1 className="text-lg font-semibold text-[#0F172A] mt-0.5">
            合同条款风险评级与规则红线
          </h1>
          <p className="text-xs text-[#475569] mt-1">
            结合 TF-IDF 多项式朴素贝叶斯 6 分类、否定词极性反转修正与可配置企业制度红线，输出 0–100 综合风险指数与条款级归因。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F5F9] rounded-md shrink-0 self-start">
          {(
            [
              ['classify', '整份合同风险评级'],
              ['rules', '风险规则与制度红线'],
              ['sandbox', '单句即时测试箱'],
              ['evaluate', '混淆矩阵与 Macro-F1'],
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

      {/* Parameter Control Strip (shown on classify/sandbox/evaluate) */}
      {subTab !== 'rules' && (
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6">
            <div className="w-64">
              <label className="block text-xs font-medium text-[#334155] mb-1">
                高风险判定置信阈值（
                <span className="font-mono tabular-nums">
                  {(highRiskThreshold * 100).toFixed(0)}%
                </span>
                ）
              </label>
              <input
                type="range"
                min={0.35}
                max={0.9}
                step={0.05}
                value={highRiskThreshold}
                onChange={(e) => setHighRiskThreshold(Number(e.target.value))}
                className="w-full accent-[#1E3A8A]"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
              <input
                type="checkbox"
                checked={enableNegationGuard}
                onChange={(e) => setEnableNegationGuard(e.target.checked)}
                className="rounded border-[#CBD5E1] accent-[#1E3A8A]"
              />
              启用否定词极性反转修正（防范“不得单方解除”误报）
            </label>
          </div>

          {subTab === 'classify' && (
            <button
              type="button"
              disabled={classifying || !detail}
              onClick={handleClassifyContract}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Play className="w-4 h-4" />
              {classifying ? '正在计算风险评级...' : '对当前合同执行风险评级'}
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="p-3 text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
          {error}
        </div>
      )}

      {/* TAB 1: Full Contract Classification + 0-100 Risk Index + Active Rule Hits */}
      {subTab === 'classify' && (
        <div className="space-y-4">
          {/* 0-100 Risk Index & Policy Redline Summary */}
          {breakdown && (
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-4 space-y-2 lg:border-r lg:border-[#E2E8F0] lg:pr-5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#64748B]">合同综合风险指数（0–100）</span>
                  <span className={`font-semibold ${RISK_LEVEL_STYLE[breakdown.level].text}`}>
                    {RISK_LEVEL_STYLE[breakdown.level].label}
                  </span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span
                    className={`text-3xl font-semibold font-mono tabular-nums ${
                      RISK_LEVEL_STYLE[breakdown.level].text
                    }`}
                  >
                    {breakdown.score}
                  </span>
                  <span className="text-xs font-mono text-[#94A3B8]">/ 100</span>
                </div>
                <div className="h-2 w-full bg-[#F1F5F9] rounded-xs overflow-hidden">
                  <div
                    className={`h-full ${RISK_LEVEL_STYLE[breakdown.level].bar}`}
                    style={{ width: `${Math.max(4, breakdown.score)}%` }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 text-[11px] font-mono tabular-nums text-[#475569]">
                  <div>
                    <div className="font-sans text-[#64748B]">分类加权</div>
                    <div className="font-semibold text-[#0F172A] mt-0.5">
                      +{breakdown.classifier_score}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[#64748B]">规则命中</div>
                    <div className="font-semibold text-[#0F172A] mt-0.5">
                      +{breakdown.rule_score}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[#64748B]">红线/冲突</div>
                    <div
                      className={`font-semibold mt-0.5 ${
                        breakdown.policy_penalty > 0 ? 'text-[#DC2626]' : 'text-[#0F172A]'
                      }`}
                    >
                      +{breakdown.policy_penalty}
                    </div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-8 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#0F172A]">
                    自定义风控规则与企业制度红线命中（共 {ruleHits.length} 项）
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubTab('rules')}
                    className="text-xs font-medium text-[#1E3A8A] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    管理规则与制度红线 →
                  </button>
                </div>

                {ruleHits.length === 0 ? (
                  <div className="text-xs text-[#64748B] py-3">
                    当前合同未触发已启用的自定义风控规则或企业制度红线。
                  </div>
                ) : (
                  <div className="divide-y divide-[#F1F5F9] border border-[#E2E8F0] rounded-md max-h-44 overflow-y-auto">
                    {ruleHits.map((hit) => (
                      <div key={hit.rule_id} className="px-3.5 py-2.5 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-semibold">
                            {hit.is_policy && (
                              <AlertTriangle className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                            )}
                            <span className={hit.is_policy ? 'text-[#DC2626]' : 'text-[#0F172A]'}>
                              {hit.rule_name}
                            </span>
                            <span className="font-normal text-[#64748B]">
                              · {hit.is_policy ? '企业制度红线冲突（自动升级高风险）' : hit.category}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-[#475569]">
                            命中词：{hit.matched_keywords.join('、')}
                            {hit.matched_clause_indices.length > 0 &&
                              `（条款 #${hit.matched_clause_indices.join('、#')}）`}
                          </span>
                        </div>
                        <div className="text-[#475569]">{hit.advice}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['ALL', `全部条款 (${classifications.length})`],
                  [
                    'HIGH',
                    `高风险 (${classifications.filter((c) => c.risk_level === 'HIGH').length})`,
                  ],
                  [
                    'MEDIUM',
                    `中风险 (${classifications.filter((c) => c.risk_level === 'MEDIUM').length})`,
                  ],
                  [
                    'LOW',
                    `合规/低风险 (${classifications.filter((c) => c.risk_level === 'LOW').length})`,
                  ],
                ] as const
              ).map(([lvl, label]) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLevelFilter(lvl)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    levelFilter === lvl
                      ? 'bg-[#0F172A] text-white'
                      : 'bg-white border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredList.length === 0 ? (
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-10 text-center text-sm text-[#64748B]">
              当前筛选下暂无分类记录。请点击上方“对当前合同执行风险评级”运行分类引擎。
            </div>
          ) : (
            <div className="space-y-4">
              {filteredList.map((item) => {
                const style = RISK_LEVEL_STYLE[item.risk_level];
                const clauseHits = ruleHits.filter(
                  (h) =>
                    item.clause_index !== undefined &&
                    h.matched_clause_indices.includes(item.clause_index)
                );
                return (
                  <div
                    key={item.clause_id}
                    className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0]">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono text-xs text-[#64748B]">
                          #{item.clause_index}
                        </span>
                        <span className="font-semibold text-[#0F172A]">
                          {item.clause_heading}
                        </span>
                        <span aria-hidden="true" className="text-[#CBD5E1]">
                          ·
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${style.text}`}
                        >
                          {item.risk_level === 'HIGH' ? (
                            <ShieldAlert className="w-3.5 h-3.5" />
                          ) : item.risk_level === 'MEDIUM' ? (
                            <ShieldQuestion className="w-3.5 h-3.5" />
                          ) : (
                            <ShieldCheck className="w-3.5 h-3.5" />
                          )}
                          {style.label} · {item.risk_category}
                        </span>
                        {item.negation_adjusted && (
                          <span className="text-xs text-[#1E3A8A]">
                            （已触发否定词极性修正）
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 text-xs shrink-0">
                        <span className="font-mono tabular-nums text-[#475569]">
                          置信度 {(item.confidence * 100).toFixed(1)}%
                        </span>
                        <button
                          type="button"
                          onClick={() => onJumpToRetrieval(item.clause_content ?? '')}
                          className="text-[#1E3A8A] hover:underline font-medium cursor-pointer whitespace-nowrap"
                        >
                          检索关联法条 →
                        </button>
                      </div>
                    </div>

                    <p className="text-sm legal-prose text-[#334155]">
                      {item.clause_content}
                    </p>

                    {clauseHits.length > 0 && (
                      <div className="px-3.5 py-2.5 bg-[#FEF2F2]/60 border border-[#FECACA] rounded-md text-xs space-y-1">
                        {clauseHits.map((h) => (
                          <div key={h.rule_id} className="text-[#991B1B]">
                            <span className="font-semibold">
                              {h.is_policy ? '企业制度红线冲突' : '命中风控规则'}：{h.rule_name}
                            </span>
                            <span className="text-[#7F1D1D]">
                              （关键词：{h.matched_keywords.join('、')}）· {h.advice}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2">
                      {/* Probability Bars */}
                      <div className="lg:col-span-7 space-y-1.5">
                        <div className="text-xs font-medium text-[#64748B]">
                          六类风险后验概率分布（Softmax）
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1.5">
                          {ALL_CATEGORIES.map((cat) => {
                            const prob =
                              item.probabilities[cat as keyof typeof item.probabilities] ?? 0;
                            const isTop = cat === item.risk_category;
                            return (
                              <div key={cat} className="space-y-0.5">
                                <div className="flex justify-between text-xs">
                                  <span
                                    className={
                                      isTop ? 'font-semibold text-[#0F172A]' : 'text-[#64748B]'
                                    }
                                  >
                                    {cat}
                                  </span>
                                  <span className="font-mono tabular-nums text-[#475569]">
                                    {(prob * 100).toFixed(1)}%
                                  </span>
                                </div>
                                <div className="h-1.5 bg-[#F1F5F9] rounded-xs overflow-hidden">
                                  <div
                                    className={`h-full ${
                                      isTop
                                        ? item.risk_level === 'HIGH'
                                          ? 'bg-[#DC2626]'
                                          : item.risk_level === 'MEDIUM'
                                            ? 'bg-[#D97706]'
                                            : 'bg-[#16A34A]'
                                        : 'bg-[#CBD5E1]'
                                    }`}
                                    style={{ width: `${Math.max(2, prob * 100)}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Explainable Feature Weights */}
                      <div className="lg:col-span-5">
                        <div className="text-xs font-medium text-[#64748B] mb-1.5">
                          Top-K 触发特征词对数似然权重归因
                        </div>
                        {item.top_features.length === 0 ? (
                          <div className="text-xs text-[#94A3B8]">无显著风险触发词</div>
                        ) : (
                          <div className="divide-y divide-[#F1F5F9] border border-[#E2E8F0] rounded-md text-xs">
                            {item.top_features.slice(0, 4).map((f) => (
                              <div
                                key={f.term}
                                className="px-3 py-1.5 flex items-center justify-between"
                              >
                                <span className="font-medium text-[#0F172A]">{f.term}</span>
                                <span
                                  className={`font-mono tabular-nums ${
                                    f.polarity === 'risk'
                                      ? 'text-[#DC2626]'
                                      : 'text-[#16A34A]'
                                  }`}
                                >
                                  {f.weight >= 0 ? `+${f.weight.toFixed(2)}` : f.weight.toFixed(2)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Custom Risk Rules & Corporate Policy Redlines CRUD + JSON Import/Export */}
      {subTab === 'rules' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', `全部规则 (${rules.length})`],
                  ['policy', `企业制度红线 (${rules.filter((r) => r.is_policy).length})`],
                  ['custom', `业务风控规则 (${rules.filter((r) => !r.is_policy).length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRuleFilter(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    ruleFilter === key
                      ? 'bg-[#0F172A] text-white'
                      : 'bg-white border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleExportRules()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#334155] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                导出规则 JSON
              </button>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#334155] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] whitespace-nowrap cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                导入规则 JSON
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => void handleImportRules(e)}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() => setShowAddRuleForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1D4ED8] whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {showAddRuleForm ? '收起新建表单' : '新建风控规则'}
              </button>
            </div>
          </div>

          {ruleNotice && (
            <div className="p-3 text-xs text-[#16A34A] bg-[#F0FDF4] border border-[#BBF7D0] rounded-md">
              {ruleNotice}
            </div>
          )}

          {showAddRuleForm && (
            <form
              onSubmit={(e) => void handleCreateRule(e)}
              className="bg-white border border-[#BFDBFE] rounded-lg p-5 space-y-4"
            >
              <div className="text-sm font-semibold text-[#0F172A]">
                新增自定义风控规则或企业内控红线
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#334155] mb-1">规则名称</label>
                  <input
                    required
                    value={newRuleName}
                    onChange={(e) => setNewRuleName(e.target.value)}
                    placeholder="如：验收标准缺失预警"
                    className="w-full px-3 py-1.5 text-xs border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#334155] mb-1">所属分类</label>
                  <input
                    value={newRuleIsPolicy ? '企业制度红线' : newRuleCategory}
                    disabled={newRuleIsPolicy}
                    onChange={(e) => setNewRuleCategory(e.target.value)}
                    placeholder="如：付款与押金风险"
                    className="w-full px-3 py-1.5 text-xs border border-[#CBD5E1] rounded-md disabled:bg-[#F8FAFC] focus:outline-none focus:border-[#1E3A8A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#334155] mb-1">风险等级</label>
                  <select
                    value={newRuleIsPolicy ? 'HIGH' : newRuleLevel}
                    disabled={newRuleIsPolicy}
                    onChange={(e) => setNewRuleLevel(e.target.value as RiskLevel)}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-md disabled:bg-[#F8FAFC]"
                  >
                    <option value="HIGH">高风险（HIGH）</option>
                    <option value="MEDIUM">中风险（MEDIUM）</option>
                    <option value="LOW">低风险（LOW）</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#334155] mb-1">
                  触发关键词组（以逗号或顿号分隔，单关键词不少于 2 字）
                </label>
                <input
                  required
                  value={newRuleKeywords}
                  onChange={(e) => setNewRuleKeywords(e.target.value)}
                  placeholder="例如：最终解释权，解释权归甲方，单方解释"
                  className="w-full px-3 py-1.5 text-xs border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#334155] mb-1">合规整改建议</label>
                <textarea
                  required
                  rows={2}
                  value={newRuleAdvice}
                  onChange={(e) => setNewRuleAdvice(e.target.value)}
                  placeholder="命中该规则后向审查人员展示的具体修改与谈判指引..."
                  className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E8F0]">
                <label className="inline-flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newRuleIsPolicy}
                    onChange={(e) => setNewRuleIsPolicy(e.target.checked)}
                    className="rounded border-[#CBD5E1] accent-[#DC2626]"
                  />
                  设为企业内控红线（命中自动升级为高风险，综合风险指数保底 60 分并同步注入 RAG 审查报告）
                </label>

                <button
                  type="submit"
                  disabled={savingRule}
                  className="px-4 py-1.5 text-xs font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
                >
                  {savingRule ? '保存中...' : '保存并立即生效'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
            {rulesLoading ? (
              <div className="p-6 text-xs text-[#64748B]">正在加载风险规则库...</div>
            ) : filteredRules.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#64748B]">当前筛选下暂无风控规则。</div>
            ) : (
              <div className="divide-y divide-[#E2E8F0]">
                {filteredRules.map((rule) => {
                  const style = RISK_LEVEL_STYLE[rule.risk_level];
                  const isMatchedOnActive = ruleHits.some((h) => h.rule_id === rule.id);
                  return (
                    <div
                      key={rule.id}
                      className={`p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${
                        rule.enabled ? 'bg-white' : 'bg-[#F8FAFC] opacity-70'
                      }`}
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {rule.is_policy && (
                            <AlertTriangle className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                          )}
                          <span className="text-sm font-semibold text-[#0F172A]">{rule.name}</span>
                          <span aria-hidden="true" className="text-[#CBD5E1]">
                            ·
                          </span>
                          <span className={`font-semibold ${style.text}`}>
                            {rule.is_policy ? '企业制度红线（高风险）' : `${style.label} · ${rule.category}`}
                          </span>
                          {isMatchedOnActive && rule.enabled && (
                            <span className="text-[#DC2626] font-medium">· 当前合同已命中</span>
                          )}
                        </div>
                        <div className="text-xs text-[#334155]">
                          <span className="text-[#64748B]">关键词组：</span>
                          <span className="font-mono">{rule.keywords.join(' / ')}</span>
                        </div>
                        <div className="text-xs text-[#475569]">{rule.advice}</div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleToggleRule(rule)}
                          className={`px-3 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                            rule.enabled
                              ? 'text-[#16A34A] border-[#BBF7D0] bg-[#F0FDF4] hover:bg-[#DCFCE7]'
                              : 'text-[#64748B] border-[#CBD5E1] bg-white hover:bg-[#F1F5F9]'
                          }`}
                        >
                          {rule.enabled ? '已启用' : '已停用'}
                        </button>
                        <button
                          type="button"
                          title="删除规则"
                          onClick={() => void handleDeleteRule(rule.id)}
                          className="p-1.5 text-[#94A3B8] hover:text-[#DC2626] rounded cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Interactive Single Clause Sandbox */}
      {subTab === 'sandbox' && (
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                单条款即时预测与否定词边界实验箱
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                输入任意单条合同条款，可尝试切换上方“否定词极性反转修正”开关观察预测结果变化。
              </p>
            </div>
            <button
              type="button"
              disabled={sandboxLoading}
              onClick={handleClassifySingle}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {sandboxLoading ? '预测中...' : '即时预测风险'}
            </button>
          </div>
          <textarea
            rows={4}
            value={sandboxText}
            onChange={(e) => setSandboxText(e.target.value)}
            className="w-full p-3 text-sm legal-prose border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
          />

          {sandboxResult && (
            <div className="pt-4 border-t border-[#E2E8F0] space-y-3">
              <div className="flex flex-wrap items-center gap-4 text-sm">
                <span
                  className={`font-semibold ${RISK_LEVEL_STYLE[sandboxResult.risk_level].text}`}
                >
                  {RISK_LEVEL_STYLE[sandboxResult.risk_level].label} ·{' '}
                  {sandboxResult.risk_category}
                </span>
                <span className="font-mono tabular-nums text-xs text-[#475569]">
                  置信度 {(sandboxResult.confidence * 100).toFixed(2)}%
                </span>
                {sandboxResult.negation_adjusted && (
                  <span className="text-xs text-[#1E3A8A]">已触发否定词极性反转保护</span>
                )}
              </div>
              <div className="text-xs text-[#475569]">
                主要特征词：
                {sandboxResult.top_features
                  .map((f) => `${f.term}(${f.weight > 0 ? '+' : ''}${f.weight})`)
                  .join(' · ') || '无'}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Confusion Matrix & Macro-F1 Evaluation */}
      {subTab === 'evaluate' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                风险分类模型留出集混淆矩阵与 Macro-F1 评测
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                在 60 条训练集与 18 条独立留出测试集（每类 3 条）上实时计算准确率、宏平均 F1 与 6×6 混淆矩阵。
              </p>
            </div>
            <button
              type="button"
              disabled={evaluating}
              onClick={handleEvaluate}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              {evaluating ? '正在评测...' : '运行混淆矩阵与边界评测'}
            </button>
          </div>

          {evalMetrics && (
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <div className="text-xs text-[#64748B]">训练集规模</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
                    {evalMetrics.train_size} 条
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#64748B]">独立留出测试集</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
                    {evalMetrics.eval_size} 条
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#64748B]">总体准确率 Accuracy</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#16A34A] mt-1">
                    {evalMetrics.accuracy}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#64748B]">宏平均 Macro-F1</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-[#1E3A8A] mt-1">
                    {evalMetrics.macro_f1}%
                  </div>
                </div>
              </div>

              {/* 6x6 Confusion Matrix */}
              <div className="pt-4 border-t border-[#E2E8F0] overflow-x-auto">
                <div className="text-xs font-semibold text-[#334155] mb-2">
                  6 × 6 分类混淆矩阵（行：真实类别 / 列：预测类别）
                </div>
                <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569]">
                      <th className="py-2 px-3 font-sans">真实 \ 预测</th>
                      {ALL_CATEGORIES.map((c) => (
                        <th key={c} className="py-2 px-2 text-center font-sans">
                          {c.slice(0, 4)}
                        </th>
                      ))}
                      <th className="py-2 px-3 text-right font-sans">类别 F1</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {ALL_CATEGORIES.map((actual) => {
                      const clsStat = evalMetrics.per_class.find((x) => x.category === actual);
                      return (
                        <tr key={actual}>
                          <td className="py-2 px-3 font-sans font-medium text-[#0F172A] whitespace-nowrap">
                            {actual}
                          </td>
                          {ALL_CATEGORIES.map((pred) => {
                            const val = evalMetrics.confusion_matrix[actual]?.[pred] ?? 0;
                            const isDiag = actual === pred;
                            return (
                              <td
                                key={pred}
                                className={`py-2 px-2 text-center ${
                                  isDiag && val > 0
                                    ? 'bg-[#EFF6FF] text-[#1E3A8A] font-semibold'
                                    : val > 0
                                      ? 'bg-[#FEF2F2] text-[#DC2626]'
                                      : 'text-[#94A3B8]'
                                }`}
                              >
                                {val}
                              </td>
                            );
                          })}
                          <td className="py-2 px-3 text-right font-semibold text-[#1E3A8A]">
                            {clsStat?.f1 ?? 0}%
                          </td>
                        </tr>
                      );
                    })}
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
