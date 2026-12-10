import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  FileText,
  FolderOpen,
  Layers,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { ContractDetailPayload } from '../lib/api.ts';
import type { ContractSummary, ModuleId, RiskLevel } from '../shared/types.ts';

interface HomeHubViewProps {
  contracts: ContractSummary[];
  activeContractId: number | null;
  detail: ContractDetailPayload | null;
  loading: boolean;
  onOpenImportModal: () => void;
  onNavigateModule: (mod: ModuleId) => void;
}

const RISK_META: Record<RiskLevel, { label: string; text: string }> = {
  HIGH: { label: '高风险', text: 'text-[#B42318]' },
  MEDIUM: { label: '中风险', text: 'text-[#9A5B13]' },
  LOW: { label: '低风险', text: 'text-[#2E6A46]' },
};

interface HubFeatureCard {
  id: ModuleId;
  title: string;
  description: string;
  metric: string;
  metricTone?: 'default' | 'danger' | 'success';
  icon: React.ComponentType<{ className?: string }>;
}

export function HomeHubView({
  contracts,
  activeContractId,
  detail,
  loading,
  onOpenImportModal,
  onNavigateModule,
}: HomeHubViewProps) {
  const active = detail?.contract ?? contracts.find((c) => c.id === activeContractId) ?? null;
  const breakdown = detail?.risk_index_breakdown ?? null;
  const activeScore = breakdown?.score ?? active?.risk_index ?? 0;
  const activeLevel: RiskLevel = breakdown?.level ?? active?.risk_level ?? 'LOW';
  const riskMeta = RISK_META[activeLevel];

  const conflictCount = detail?.entity_conflicts.length ?? 0;
  const ruleHitCount = detail?.rule_hits.length ?? 0;
  const policyConflictCount = breakdown?.policy_conflict_count ?? 0;
  const highRiskCount = active?.high_risk_count ?? 0;

  const totalRevisions = contracts.reduce((sum, c) => sum + (c.revision_count ?? 0), 0);
  const totalReports = contracts.reduce((sum, c) => sum + c.report_count, 0);

  const primaryCards: HubFeatureCard[] = [
    {
      id: 'module3',
      title: '合同风险审查',
      description: '逐条揪出霸王条款、违约失衡与权属陷阱，对照风控规则与合规红线给出综合评分。',
      metric:
        policyConflictCount > 0
          ? `高风险 ${highRiskCount} 条 · 触发 ${policyConflictCount} 项红线`
          : ruleHitCount > 0 || highRiskCount > 0
            ? `高风险 ${highRiskCount} 条 · 触发 ${ruleHitCount} 条规则`
            : '支持自定义风控规则与单条速查',
      metricTone: policyConflictCount > 0 || highRiskCount > 0 ? 'danger' : 'default',
      icon: ShieldAlert,
    },
    {
      id: 'module5',
      title: '一键改写与报告',
      description: '一键改写整份合同并导出 Word 正式版或对照版，同时支持生成审查报告与合同问答。',
      metric:
        active && ((active.revision_count ?? 0) > 0 || active.report_count > 0)
          ? `已生成 ${active.revision_count ?? 0} 份修订合同 · ${active.report_count} 份报告`
          : '支持一键改写整份合同与导出 Word',
      metricTone:
        active && ((active.revision_count ?? 0) > 0 || active.report_count > 0)
          ? 'success'
          : 'default',
      icon: Sparkles,
    },
    {
      id: 'overview',
      title: '合同库与批量审查',
      description: '按租房、兼职、实习、入职、开发与采购分类管理合同，支持编辑原文并批量预审对比。',
      metric:
        contracts.length > 0
          ? `共 ${contracts.length} 份合同 · 当前风险指数 ${activeScore}`
          : '等待导入首份合同',
      metricTone: activeLevel === 'HIGH' ? 'danger' : 'default',
      icon: Layers,
    },
  ];

  const toolCards: HubFeatureCard[] = [
    {
      id: 'module2',
      title: '关键信息核验',
      description: '自动提取签约主体、金额、履约日期、违约标准与管辖机构，重点核查金额大小写是否一致。',
      metric:
        conflictCount > 0
          ? `已提取 ${active?.entity_count ?? 0} 项 · 发现 ${conflictCount} 处冲突`
          : active?.entity_count
            ? `已核验 ${active.entity_count} 项关键信息`
            : '自动核查六类关键签约信息',
      metricTone: conflictCount > 0 ? 'danger' : active?.entity_count ? 'success' : 'default',
      icon: FileText,
    },
    {
      id: 'module4',
      title: '法规与判例中心',
      description: '快速查询民法典、劳动法条文与典型司法判例，同时统一维护企业内部合规制度库。',
      metric: '随时查法条、增删内部制度',
      metricTone: 'default',
      icon: BookOpen,
    },
  ];

  return (
    <div className="max-w-[1120px] mx-auto py-4 lg:py-8 space-y-8">
      {/* Primary Hero Action Card: Immediate Upload Entry */}
      <section className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 lg:p-8 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="text-xs font-medium text-[#C25E3C]">法盾 LexGuard</div>
            <h1 className="font-editorial text-2xl sm:text-[32px] font-medium text-[#141413] leading-tight tracking-[-0.015em] text-balance">
              上传合同，快速查风险、改条款、导出 Word
            </h1>
            <p className="text-sm text-[#3D3D3A] leading-relaxed">
              支持 Word、PDF、纯文本文件及直接粘贴正文。覆盖租房、兼职、实习、入职、技术开发与商事采购场景，上传后自动识别隐患条款并进入审查页。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenImportModal}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              上传合同开始审查
            </button>
            <button
              type="button"
              onClick={() => onNavigateModule('overview')}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-3 text-sm font-medium text-[#141413] bg-[#EFECE3] border border-[#D4D0C3] rounded-lg hover:bg-[#E5E1D5] transition-colors whitespace-nowrap cursor-pointer"
            >
              从合同库选择
            </button>
          </div>
        </div>

        {/* Active Contract Quick Context Strip */}
        {active && (
          <div className="pt-5 border-t border-[#E5E2D7] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[#5E5C55] min-w-0">
              <span className="font-medium text-[#3D3D3A] shrink-0">当前待审合同</span>
              <span aria-hidden="true" className="text-[#D4D0C3]">/</span>
              <span className="font-semibold text-[#141413] truncate max-w-[300px]" title={active.title}>
                {active.title}
              </span>
              <span aria-hidden="true" className="text-[#87857D]">·</span>
              <span>{active.contract_type}</span>
              <span aria-hidden="true" className="text-[#87857D]">·</span>
              <span className={`font-mono tabular-nums font-semibold ${riskMeta.text}`}>
                风险指数 {activeScore}（{riskMeta.label}）
              </span>
              {policyConflictCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-[#87857D]">·</span>
                  <span className="inline-flex items-center gap-1 text-[#B42318] font-medium">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    触发 {policyConflictCount} 项合规红线
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-4 shrink-0">
              <button
                type="button"
                onClick={() => onNavigateModule('module3')}
                className="inline-flex items-center gap-1 font-medium text-[#C25E3C] hover:underline whitespace-nowrap cursor-pointer"
              >
                查看这份合同的风险
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onNavigateModule('module5')}
                className="inline-flex items-center gap-1 font-medium text-[#141413] hover:text-[#C25E3C] whitespace-nowrap cursor-pointer"
              >
                直接一键改写
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Tier 1: Core Workflow (3 Primary Cards) */}
      <section aria-label="常用主流程" className="space-y-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-editorial text-base font-semibold text-[#141413]">常用主流程</h2>
          <span className="text-xs text-[#5E5C55]">查风险、改条款、管合同，覆盖签约全过程</span>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-[212px] bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {primaryCards.map((card) => {
              const Icon = card.icon;
              const metricColor =
                card.metricTone === 'danger'
                  ? 'text-[#B42318]'
                  : card.metricTone === 'success'
                    ? 'text-[#2E6A46]'
                    : 'text-[#5E5C55]';

              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onNavigateModule(card.id)}
                  className="group text-left bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col justify-between gap-6 transition-colors duration-150 hover:bg-[#FFFFFF] hover:border-[#C25E3C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C25E3C]/40 cursor-pointer"
                >
                  <div className="space-y-3.5">
                    <div className="w-9 h-9 rounded-lg bg-[#EFECE3] text-[#3D3D3A] group-hover:bg-[#F6EAE3] group-hover:text-[#C25E3C] flex items-center justify-center transition-colors duration-150">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="space-y-1.5">
                      <h3 className="font-editorial text-[17px] font-semibold text-[#141413] group-hover:text-[#C25E3C] transition-colors duration-150">
                        {card.title}
                      </h3>
                      <p className="text-xs text-[#3D3D3A] leading-relaxed">{card.description}</p>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-[#E5E2D7] flex items-center justify-between gap-3">
                    <span className={`text-xs font-medium truncate tabular-nums ${metricColor}`}>
                      {card.metric}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#141413] group-hover:text-[#C25E3C] whitespace-nowrap shrink-0 transition-colors duration-150">
                      进入
                      <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Tier 2: Auxiliary Tools (2 Compact Cards) */}
      <section aria-label="辅助工具" className="space-y-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-editorial text-base font-semibold text-[#141413]">辅助工具</h2>
          <span className="text-xs text-[#5E5C55]">按需核验关键要素或查阅法律依据</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {toolCards.map((card) => {
            const Icon = card.icon;
            const metricColor =
              card.metricTone === 'danger'
                ? 'text-[#B42318]'
                : card.metricTone === 'success'
                  ? 'text-[#2E6A46]'
                  : 'text-[#5E5C55]';

            return (
              <button
                key={card.id}
                type="button"
                onClick={() => onNavigateModule(card.id)}
                className="group text-left bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-5 flex items-start justify-between gap-4 transition-colors duration-150 hover:bg-[#FFFFFF] hover:border-[#C25E3C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C25E3C]/40 cursor-pointer"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-[#EFECE3] text-[#3D3D3A] group-hover:bg-[#F6EAE3] group-hover:text-[#C25E3C] flex items-center justify-center shrink-0 transition-colors duration-150">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <h3 className="font-editorial text-[15px] font-semibold text-[#141413] group-hover:text-[#C25E3C] transition-colors duration-150">
                      {card.title}
                    </h3>
                    <p className="text-xs text-[#3D3D3A] leading-relaxed">{card.description}</p>
                    <div className={`text-xs font-medium pt-1 tabular-nums ${metricColor}`}>
                      {card.metric}
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#87857D] group-hover:text-[#C25E3C] shrink-0 mt-1 transition-transform duration-150 group-hover:translate-x-0.5" />
              </button>
            );
          })}
        </div>
      </section>

      {/* Secondary Entrance: Actionable My Document Center */}
      <section className="pt-4 border-t border-[#E5E2D7]">
        <button
          type="button"
          onClick={() => onNavigateModule('database')}
          className="group w-full px-5 py-4 bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl hover:bg-[#FFFFFF] hover:border-[#D4D0C3] transition-colors duration-150 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C25E3C]/40"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#EFECE3] text-[#5E5C55] group-hover:text-[#C25E3C] flex items-center justify-center shrink-0 transition-colors duration-150">
              <FolderOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-[#141413]">
                <span>我的文档中心</span>
                <span aria-hidden="true" className="text-[#D4D0C3] font-normal">·</span>
                <span className="text-xs font-normal font-mono tabular-nums text-[#5E5C55]">
                  {contracts.length} 份合同 · {totalRevisions} 份改写版 · {totalReports} 份报告
                </span>
              </div>
              <div className="text-xs text-[#5E5C55] mt-0.5">
                集中查看所有合同、已改写修订版与审查报告，支持一键跳转查看或直接导出 Word
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5E5C55] group-hover:text-[#C25E3C] whitespace-nowrap shrink-0 transition-colors duration-150">
            打开文档中心
            <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
          </span>
        </button>
      </section>
    </div>
  );
}
