import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Download,
  Play,
  Plus,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { api, type ContractDetailPayload } from '../lib/api.ts';
import type { RiskClassification, RiskLevel, RiskRuleItem } from '../shared/types.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface Module3ClassifierViewProps {
  detail: ContractDetailPayload | null;
  onRefreshContract: () => Promise<void>;
  onJumpToRetrieval: (clauseText: string) => void;
  onJumpToRewrite: () => void;
}

type ReviewPresetId = 'standard' | 'strict' | 'focused';

interface ReviewPreset {
  id: ReviewPresetId;
  title: string;
  desc: string;
  highRiskThreshold: number;
  enableNegationGuard: boolean;
}

const REVIEW_PRESETS: ReviewPreset[] = [
  {
    id: 'standard',
    title: '标准审查（推荐）',
    desc: '平衡提醒范围与精准度，适合日常租房、用工与常规合作合同',
    highRiskThreshold: 0.55,
    enableNegationGuard: true,
  },
  {
    id: 'strict',
    title: '严格把关',
    desc: '扩大潜在风险预警范围，适合大额交易或关键商业协议',
    highRiskThreshold: 0.4,
    enableNegationGuard: true,
  },
  {
    id: 'focused',
    title: '重点聚焦',
    desc: '优先标出高确定性重大陷阱，减少常规条款干扰',
    highRiskThreshold: 0.72,
    enableNegationGuard: true,
  },
];

const RISK_LEVEL_STYLE: Record<
  RiskLevel,
  { label: string; text: string; bg: string; border: string; bar: string }
> = {
  HIGH: {
    label: '高风险',
    text: 'text-[#B42318]',
    bg: 'bg-[#FBF1F0]',
    border: 'border-[#ECC8C4]',
    bar: 'bg-[#C0392B]',
  },
  MEDIUM: {
    label: '中风险',
    text: 'text-[#9A5B13]',
    bg: 'bg-[#FDF6EA]',
    border: 'border-[#EBD3A7]',
    bar: 'bg-[#C67D24]',
  },
  LOW: {
    label: '低风险',
    text: 'text-[#2E6A46]',
    bg: 'bg-[#EFF7F1]',
    border: 'border-[#C6E2CE]',
    bar: 'bg-[#3B7A54]',
  },
};

export function Module3ClassifierView({
  detail,
  onRefreshContract,
  onJumpToRetrieval,
  onJumpToRewrite,
}: Module3ClassifierViewProps) {
  const [subTab, setSubTab] = useState<'classify' | 'rules' | 'sandbox'>('classify');
  const [reviewPresetId, setReviewPresetId] = useState<ReviewPresetId>('standard');
  const [levelFilter, setLevelFilter] = useState<RiskLevel | 'ALL'>('ALL');
  const [classifying, setClassifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingDeleteRule, setPendingDeleteRule] = useState<RiskRuleItem | null>(null);
  const [deletingRule, setDeletingRule] = useState(false);

  // Custom Risk Rules & Policy Redlines state
  const [rules, setRules] = useState<RiskRuleItem[]>([]);
  const [rulesLoading, setRulesLoading] = useState(false);
  const [ruleFilter, setRuleFilter] = useState<'all' | 'policy' | 'custom'>('all');
  const [ruleNotice, setRuleNotice] = useState<string | null>(null);
  const [showAddRuleForm, setShowAddRuleForm] = useState(false);
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleCategory, setNewRuleCategory] = useState('通用风控规则');
  const [newRuleKeywords, setNewRuleKeywords] = useState('');
  const [newRuleLevel, setNewRuleLevel] = useState<RiskLevel>('HIGH');
  const [newRuleAdvice, setNewRuleAdvice] = useState('');
  const [newRuleIsPolicy, setNewRuleIsPolicy] = useState(false);
  const [savingRule, setSavingRule] = useState(false);

  // Quick single-clause review
  const [sandboxText, setSandboxText] = useState(
    '如乙方提前解除本合同，甲方有权单方没收全部押金，并要求乙方支付相当于合同总价款百分之五十的违约金。'
  );
  const [sandboxResult, setSandboxResult] = useState<RiskClassification | null>(null);
  const [sandboxLoading, setSandboxLoading] = useState(false);

  const activePreset =
    REVIEW_PRESETS.find((p) => p.id === reviewPresetId) ?? REVIEW_PRESETS[0];

  const loadRules = async () => {
    setRulesLoading(true);
    try {
      const res = await api.listRules();
      setRules(res.rules);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载风控规则失败');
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
        high_risk_threshold: activePreset.highRiskThreshold,
        enable_negation_guard: activePreset.enableNegationGuard,
      });
      await onRefreshContract();
    } catch (err) {
      setError(err instanceof Error ? err.message : '合同风险审查失败，请稍后重试');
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
        category: newRuleIsPolicy ? '合规红线' : newRuleCategory,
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
      setRuleNotice('新规则已保存生效，当前合同风险评分已自动更新。');
      await onRefreshContract();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存规则失败');
    } finally {
      setSavingRule(false);
    }
  };

  const handleDeleteRule = async () => {
    if (!pendingDeleteRule) return;
    setDeletingRule(true);
    setError(null);
    setRuleNotice(null);
    try {
      const res = await api.deleteRule(pendingDeleteRule.id);
      setRules(res.rules);
      setPendingDeleteRule(null);
      await onRefreshContract();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除规则失败');
    } finally {
      setDeletingRule(false);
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
      setRuleNotice(`已导出 ${data.count} 条风控规则配置。`);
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
        throw new Error('规则文件格式不正确，请使用本平台导出的规则文件。');
      }
      const res = await api.importRules(rulesArray);
      setRules(res.rules);
      setRuleNotice(`已导入并合并 ${res.imported_count} 条风控规则，当前合同评分已同步更新。`);
      await onRefreshContract();
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入规则文件失败');
    } finally {
      e.target.value = '';
    }
  };

  const handleClassifySingle = async () => {
    if (!sandboxText.trim()) return;
    setSandboxLoading(true);
    setError(null);
    try {
      const res = await api.classifyContract({
        single_text: sandboxText,
        high_risk_threshold: activePreset.highRiskThreshold,
        enable_negation_guard: activePreset.enableNegationGuard,
      });
      setSandboxResult(res.single_result ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '条款速查失败');
    } finally {
      setSandboxLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-[#C25E3C]">合同风险审查</div>
          <h1 className="font-editorial text-xl font-semibold text-[#141413] mt-1">
            条款风险排查与合规红线核对
          </h1>
          <p className="text-xs text-[#3D3D3A] mt-1.5 leading-relaxed">
            逐条识别合同中的霸王条款、违约失衡与权属陷阱，核对自定义风控规则并给出综合风险评分。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EFECE3] border border-[#E5E2D7] rounded-lg shrink-0 self-start">
          {(
            [
              ['classify', '合同风险诊断'],
              ['rules', '风控规则管理'],
              ['sandbox', '单条条款速查'],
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

      {/* Plain-Language Review Strictness Presets */}
      {subTab !== 'rules' && (
        <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-[#141413]">审查严格度</div>
              <p className="text-xs text-[#5E5C55] mt-0.5">
                根据签约金额和重要程度选择审查档位，随时可重新评估当前合同。
              </p>
            </div>
            {subTab === 'classify' && (
              <button
                type="button"
                disabled={classifying || !detail}
                onClick={handleClassifyContract}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                {classifying ? '正在重新审查...' : '按所选档位重新审查'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {REVIEW_PRESETS.map((preset) => {
              const selected = reviewPresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setReviewPresetId(preset.id)}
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
      )}

      {error && (
        <div className="p-3.5 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-xl">
          {error}
        </div>
      )}

      {/* TAB 1: Full Contract Risk Diagnosis */}
      {subTab === 'classify' && (
        <div className="space-y-5">
          {/* Risk Index & Matched Redlines Summary */}
          {breakdown && (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-4 space-y-2.5 lg:border-r lg:border-[#E5E2D7] lg:pr-6">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#5E5C55]">合同综合风险指数</span>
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
                  <span className="text-xs font-mono text-[#87857D]">/ 100</span>
                </div>
                <div className="h-2 w-full bg-[#EAE6DA] rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${RISK_LEVEL_STYLE[breakdown.level].bar}`}
                    style={{ width: `${Math.max(4, breakdown.score)}%` }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 text-[11px] font-mono tabular-nums text-[#3D3D3A]">
                  <div>
                    <div className="font-sans text-[#5E5C55]">高风险条款</div>
                    <div
                      className={`font-semibold mt-0.5 ${
                        breakdown.high_clause_count > 0 ? 'text-[#B42318]' : 'text-[#141413]'
                      }`}
                    >
                      {breakdown.high_clause_count} 条
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[#5E5C55]">中风险条款</div>
                    <div
                      className={`font-semibold mt-0.5 ${
                        breakdown.medium_clause_count > 0 ? 'text-[#9A5B13]' : 'text-[#141413]'
                      }`}
                    >
                      {breakdown.medium_clause_count} 条
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[#5E5C55]">合规红线</div>
                    <div
                      className={`font-semibold mt-0.5 ${
                        breakdown.policy_conflict_count > 0 ? 'text-[#B42318]' : 'text-[#141413]'
                      }`}
                    >
                      {breakdown.policy_conflict_count} 项
                    </div>
                  </div>
                </div>
                <div className="pt-3 border-t border-[#E5E2D7]">
                  <button
                    type="button"
                    onClick={onJumpToRewrite}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#141413] rounded-lg hover:bg-[#2B2B28] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    一键改写这些风险并导出 Word
                  </button>
                </div>
              </div>

              <div className="lg:col-span-8 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#141413]">
                    已触发的风控规则与合规红线（共 {ruleHits.length} 项）
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubTab('rules')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#C25E3C] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    管理风控规则
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {ruleHits.length === 0 ? (
                  <div className="text-xs text-[#5E5C55] py-3">
                    当前合同未触发已启用的自定义风控规则或合规红线。
                  </div>
                ) : (
                  <div className="divide-y divide-[#E5E2D7] border border-[#E5E2D7] rounded-xl bg-[#FFFFFF] max-h-44 overflow-y-auto">
                    {ruleHits.map((hit) => (
                      <div key={hit.rule_id} className="px-4 py-3 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-semibold">
                            {hit.is_policy && (
                              <AlertTriangle className="w-3.5 h-3.5 text-[#B42318] shrink-0" />
                            )}
                            <span className={hit.is_policy ? 'text-[#B42318]' : 'text-[#141413]'}>
                              {hit.rule_name}
                            </span>
                            <span className="font-normal text-[#5E5C55]">
                              · {hit.is_policy ? '合规红线' : hit.category}
                            </span>
                          </div>
                          <span className="text-[11px] text-[#5E5C55]">
                            涉及词：{hit.matched_keywords.join('、')}
                            {hit.matched_clause_indices.length > 0 &&
                              `（第 ${hit.matched_clause_indices.join('、')} 段）`}
                          </span>
                        </div>
                        <div className="text-[#3D3D3A] leading-relaxed">{hit.advice}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Risk Level Filter Bar */}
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
                  `低风险 (${classifications.filter((c) => c.risk_level === 'LOW').length})`,
                ],
              ] as const
            ).map(([lvl, label]) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevelFilter(lvl)}
                className={`px-3.5 py-1.5 text-xs rounded-lg transition-colors cursor-pointer border ${
                  levelFilter === lvl
                    ? 'bg-[#141413] text-[#FAF9F5] border-[#141413] font-medium'
                    : 'bg-[#FAF9F5] border-[#E5E2D7] text-[#3D3D3A] hover:bg-[#EFECE3]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {filteredList.length === 0 ? (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-12 text-center text-sm text-[#5E5C55]">
              当前筛选下暂无条款记录。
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
                const riskKeywords = item.top_features
                  .filter((f) => f.polarity === 'risk')
                  .slice(0, 5)
                  .map((f) => f.term);

                return (
                  <div
                    key={item.clause_id}
                    className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-3.5"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E5E2D7]">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono text-xs text-[#5E5C55]">
                          第 {item.clause_index} 段
                        </span>
                        <span className="font-editorial font-semibold text-[#141413]">
                          {item.clause_heading}
                        </span>
                        <span aria-hidden="true" className="text-[#87857D]">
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
                      </div>

                      <button
                        type="button"
                        onClick={() => onJumpToRetrieval(item.clause_content ?? '')}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#C25E3C] hover:underline cursor-pointer whitespace-nowrap self-start sm:self-auto"
                      >
                        查看相关法条
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <p className="text-sm legal-prose text-[#3D3D3A]">{item.clause_content}</p>

                    {clauseHits.length > 0 && (
                      <div className="px-4 py-3 bg-[#FBF1F0] border border-[#ECC8C4] rounded-lg text-xs space-y-1.5">
                        {clauseHits.map((h) => (
                          <div key={h.rule_id} className="text-[#B42318] leading-relaxed">
                            <span className="font-semibold">
                              {h.is_policy ? '触发合规红线' : '触发风控规则'}：{h.rule_name}
                            </span>
                            <span className="text-[#7F231C]">
                              （涉及：{h.matched_keywords.join('、')}）· {h.advice}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {riskKeywords.length > 0 && item.risk_level !== 'LOW' && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5E5C55] pt-1">
                        <span className="font-medium text-[#3D3D3A]">风险关注词：</span>
                        {riskKeywords.map((kw, i) => (
                          <span key={kw} className="inline-flex items-center gap-2">
                            {i > 0 && <span className="text-[#D4D0C3]">·</span>}
                            <span className="text-[#B42318] font-medium">{kw}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Next-Step Closed-Loop Callout */}
              <div className="bg-[#FAF9F5] border border-[#E6C5B4] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-[#141413]">
                    看完风险条款，直接让系统帮您改好整份合同？
                  </div>
                  <p className="text-xs text-[#5E5C55] mt-0.5">
                    自动针对以上风险条款与合规红线进行修订，生成可直接签署的 Word 正式合同与对照清单。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onJumpToRewrite}
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  前往一键改写合同
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Custom Risk Rules & Policy Redlines */}
      {subTab === 'rules' && (
        <div className="space-y-5">
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', `全部规则 (${rules.length})`],
                  ['policy', `合规红线 (${rules.filter((r) => r.is_policy).length})`],
                  ['custom', `自定义规则 (${rules.filter((r) => !r.is_policy).length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRuleFilter(key)}
                  className={`px-3.5 py-1.5 text-xs rounded-lg transition-colors cursor-pointer border ${
                    ruleFilter === key
                      ? 'bg-[#141413] text-[#FAF9F5] border-[#141413] font-medium'
                      : 'bg-[#EFECE3] text-[#3D3D3A] border-[#E5E2D7] hover:bg-[#E5E1D5]'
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
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#141413] bg-[#EFECE3] border border-[#D4D0C3] rounded-lg hover:bg-[#E5E1D5] whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                导出规则
              </button>
              <label className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#141413] bg-[#EFECE3] border border-[#D4D0C3] rounded-lg hover:bg-[#E5E1D5] whitespace-nowrap cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                导入规则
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
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {showAddRuleForm ? '收起表单' : '新建风控规则'}
              </button>
            </div>
          </div>

          {ruleNotice && (
            <div className="p-3.5 text-xs text-[#2E6A46] bg-[#EFF7F1] border border-[#C6E2CE] rounded-xl">
              {ruleNotice}
            </div>
          )}

          {showAddRuleForm && (
            <form
              onSubmit={(e) => void handleCreateRule(e)}
              className="bg-[#FAF9F5] border border-[#E6C5B4] rounded-xl p-6 space-y-4"
            >
              <div className="font-editorial text-base font-semibold text-[#141413]">
                新增自定义风控规则或合规红线
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">
                    规则名称
                  </label>
                  <input
                    required
                    value={newRuleName}
                    onChange={(e) => setNewRuleName(e.target.value)}
                    placeholder="如：验收标准缺失预警"
                    className="w-full px-3.5 py-2 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] focus:outline-none focus:border-[#C25E3C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">
                    所属分类
                  </label>
                  <input
                    value={newRuleIsPolicy ? '合规红线' : newRuleCategory}
                    disabled={newRuleIsPolicy}
                    onChange={(e) => setNewRuleCategory(e.target.value)}
                    placeholder="如：付款与押金风险"
                    className="w-full px-3.5 py-2 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg disabled:bg-[#EFECE3] focus:outline-none focus:border-[#C25E3C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">
                    风险等级
                  </label>
                  <select
                    value={newRuleIsPolicy ? 'HIGH' : newRuleLevel}
                    disabled={newRuleIsPolicy}
                    onChange={(e) => setNewRuleLevel(e.target.value as RiskLevel)}
                    className="w-full px-3.5 py-2 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg disabled:bg-[#EFECE3] focus:outline-none focus:border-[#C25E3C]"
                  >
                    <option value="HIGH">高风险</option>
                    <option value="MEDIUM">中风险</option>
                    <option value="LOW">低风险</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">
                  敏感关键词（逗号或顿号分隔）
                </label>
                <input
                  required
                  value={newRuleKeywords}
                  onChange={(e) => setNewRuleKeywords(e.target.value)}
                  placeholder="例如：最终解释权，解释权归甲方，单方解释"
                  className="w-full px-3.5 py-2 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] focus:outline-none focus:border-[#C25E3C]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">
                  修改与谈判建议
                </label>
                <textarea
                  required
                  rows={2}
                  value={newRuleAdvice}
                  onChange={(e) => setNewRuleAdvice(e.target.value)}
                  placeholder="触发该规则时展示的具体修改建议..."
                  className="w-full px-3.5 py-2 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] focus:outline-none focus:border-[#C25E3C]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#E5E2D7]">
                <label className="inline-flex items-center gap-2 text-xs text-[#3D3D3A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newRuleIsPolicy}
                    onChange={(e) => setNewRuleIsPolicy(e.target.checked)}
                    className="rounded border-[#D4D0C3] accent-[#C25E3C]"
                  />
                  设为高危合规红线（触发后自动标为高风险，并同步体现在审查报告中）
                </label>

                <button
                  type="submit"
                  disabled={savingRule}
                  className="px-5 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 cursor-pointer"
                >
                  {savingRule ? '保存中...' : '保存并立即生效'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
            {rulesLoading ? (
              <div className="p-6 text-xs text-[#5E5C55]">正在加载风控规则...</div>
            ) : filteredRules.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#5E5C55]">当前筛选下暂无规则。</div>
            ) : (
              <div className="divide-y divide-[#E5E2D7] bg-[#FFFFFF]">
                {filteredRules.map((rule) => {
                  const style = RISK_LEVEL_STYLE[rule.risk_level];
                  const isMatchedOnActive = ruleHits.some((h) => h.rule_id === rule.id);
                  return (
                    <div
                      key={rule.id}
                      className={`px-6 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${
                        rule.enabled ? 'bg-[#FFFFFF]' : 'bg-[#F5F4ED]/70 opacity-75'
                      }`}
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {rule.is_policy && (
                            <AlertTriangle className="w-3.5 h-3.5 text-[#B42318] shrink-0" />
                          )}
                          <span className="text-sm font-semibold text-[#141413]">{rule.name}</span>
                          <span aria-hidden="true" className="text-[#87857D]">
                            ·
                          </span>
                          <span className={`font-semibold ${style.text}`}>
                            {rule.is_policy ? '合规红线（高风险）' : `${style.label} · ${rule.category}`}
                          </span>
                          {isMatchedOnActive && rule.enabled && (
                            <span className="text-[#B42318] font-medium">· 当前合同已触发</span>
                          )}
                        </div>
                        <div className="text-xs text-[#3D3D3A]">
                          <span className="text-[#5E5C55]">关注词：</span>
                          <span>{rule.keywords.join('、')}</span>
                        </div>
                        <div className="text-xs text-[#5E5C55] leading-relaxed">{rule.advice}</div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleToggleRule(rule)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                            rule.enabled
                              ? 'text-[#2E6A46] border-[#C6E2CE] bg-[#EFF7F1] hover:bg-[#E1F0E6]'
                              : 'text-[#5E5C55] border-[#D4D0C3] bg-[#FAF9F5] hover:bg-[#EFECE3]'
                          }`}
                        >
                          {rule.enabled ? '已启用' : '已停用'}
                        </button>
                        <button
                          type="button"
                          title="删除规则"
                          onClick={() => setPendingDeleteRule(rule)}
                          className="p-1.5 text-[#87857D] hover:text-[#B42318] rounded-lg cursor-pointer"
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

      {/* TAB 3: Single Clause Quick Check */}
      {subTab === 'sandbox' && (
        <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-editorial text-base font-semibold text-[#141413]">
                单条条款快速排查
              </h2>
              <p className="text-xs text-[#5E5C55] mt-1">
                粘贴任意一句对方发来的合同条文或补充约定，立即判断是否存在风险。
              </p>
            </div>
            <button
              type="button"
              disabled={sandboxLoading || !sandboxText.trim()}
              onClick={handleClassifySingle}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              {sandboxLoading ? '正在审查...' : '立即审查此条款'}
            </button>
          </div>
          <textarea
            rows={4}
            value={sandboxText}
            onChange={(e) => setSandboxText(e.target.value)}
            placeholder="输入或粘贴需要单独判断风险的条款内容..."
            className="w-full p-4 text-sm legal-prose bg-[#FFFFFF] border border-[#D4D0C3] rounded-xl text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
          />

          {sandboxResult && (
            <div className="pt-4 border-t border-[#E5E2D7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span
                    className={`font-semibold ${RISK_LEVEL_STYLE[sandboxResult.risk_level].text}`}
                  >
                    {RISK_LEVEL_STYLE[sandboxResult.risk_level].label} ·{' '}
                    {sandboxResult.risk_category}
                  </span>
                </div>
                {sandboxResult.top_features.filter((f) => f.polarity === 'risk').length > 0 && (
                  <div className="text-xs text-[#5E5C55]">
                    风险关注词：
                    <span className="text-[#B42318] font-medium ml-1">
                      {sandboxResult.top_features
                        .filter((f) => f.polarity === 'risk')
                        .slice(0, 5)
                        .map((f) => f.term)
                        .join('、')}
                    </span>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onJumpToRetrieval(sandboxText)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#C25E3C] hover:underline cursor-pointer whitespace-nowrap self-start sm:self-auto"
              >
                查找相关法条依据
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
      <ConfirmDialog
        open={Boolean(pendingDeleteRule)}
        title="确认删除这条风控规则？"
        description={
          pendingDeleteRule
            ? `删除规则“${pendingDeleteRule.name}”后，合同审查将不再按此规则提示风险，且删除后无法恢复。`
            : ''
        }
        loading={deletingRule}
        onConfirm={handleDeleteRule}
        onCancel={() => setPendingDeleteRule(null)}
      />
    </div>
  );
}
