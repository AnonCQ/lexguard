import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardPaste,
  FileText,
  FileUp,
  FolderOpen,
  Layers,
  Loader2,
  Menu,
  Scale,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { api, type ContractDetailPayload } from './lib/api.ts';
import type { BatchPipelineItem, ContractSummary, ModuleId, RiskLevel } from './shared/types.ts';
import { DatabaseView } from './components/DatabaseView.tsx';
import { HomeHubView } from './components/HomeHubView.tsx';
import { Module2NerView } from './components/Module2NerView.tsx';
import { Module3ClassifierView } from './components/Module3ClassifierView.tsx';
import { Module4RetrievalView } from './components/Module4RetrievalView.tsx';
import { Module5RagView } from './components/Module5RagView.tsx';
import { OverviewView } from './components/OverviewView.tsx';

interface NavItem {
  id: Exclude<ModuleId, 'home'>;
  label: string;
  sublabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface ImportNotice {
  title: string;
  contract_type: string;
  clause_count: number;
  entity_count: number;
  risk_index: number;
  risk_level: RiskLevel;
  latency_ms: number;
}

const CONTRACT_TYPE_OPTIONS = [
  '房屋租赁合同',
  '暑假工兼职合同',
  '实习生合同',
  '正式入职合同',
  '技术开发合同',
  '买卖与采购合同',
  '通用商事合同',
] as const;

const RISK_LEVEL_LABEL: Record<RiskLevel, { label: string; color: string }> = {
  HIGH: { label: '高风险', color: 'text-[#B42318]' },
  MEDIUM: { label: '中风险', color: 'text-[#9A5B13]' },
  LOW: { label: '低风险', color: 'text-[#2E6A46]' },
};

const NAV_ITEMS: NavItem[] = [
  { id: 'module3', label: '合同风险审查', sublabel: '风险排查、规则与合规红线', icon: ShieldAlert },
  { id: 'module5', label: '一键改写与报告', sublabel: '整份改写、Word导出与报告', icon: Sparkles },
  { id: 'overview', label: '合同库与批量审查', sublabel: '分类管理、编辑原文与批量预审', icon: Layers },
  { id: 'module2', label: '关键信息核验', sublabel: '主体、金额、日期与冲突核查', icon: FileText },
  { id: 'module4', label: '法规与判例中心', sublabel: '法条判例查询与制度库管理', icon: BookOpen },
  { id: 'database', label: '我的文档中心', sublabel: '合同、改写版与报告一键直达', icon: FolderOpen },
];

function inferContractType(title: string, text: string): string | null {
  const sample = `${title}\n${text.slice(0, 1200)}`;
  if (!sample.trim()) return null;
  if (/暑期|暑假工|兼职|小时工|试岗期|钟点工/.test(sample)) return '暑假工兼职合同';
  if (/实习生|实习协议|在校大学生|实习津贴|实习单位|专业实习/.test(sample)) return '实习生合同';
  if (/劳动合同|试用期|社会保险|住房公积金|竞业限制|用人单位|入职/.test(sample)) return '正式入职合同';
  if (/房屋租赁|出租方|承租方|月租金|退房|租期/.test(sample)) return '房屋租赁合同';
  if (/委托开发|源代码|软件系统|技术开发|里程碑|背景知识产权/.test(sample)) return '技术开发合同';
  if (/采购合同|买卖合同|买受人|出卖人|供货|批次验收|硬件/.test(sample)) return '买卖与采购合同';
  return null;
}

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [contracts, setContracts] = useState<ContractSummary[]>([]);
  const [activeContractId, setActiveContractId] = useState<number | null>(null);
  const [detail, setDetail] = useState<ContractDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningPipeline, setRunningPipeline] = useState(false);
  const [runningBatch, setRunningBatch] = useState(false);
  const [batchResult, setBatchResult] = useState<{
    items: BatchPipelineItem[];
    total_latency_ms: number;
  } | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<ImportNotice | null>(null);

  // Cross-module navigation handoffs
  const [retrievalSeed, setRetrievalSeed] = useState<{ query: string; nonce: number }>({
    query: '',
    nonce: 0,
  });
  const [module5Focus, setModule5Focus] = useState<{
    subTab: 'rewrite' | 'report' | 'qa';
    revisionId?: number | null;
    reportId?: number | null;
    nonce: number;
  }>({
    subTab: 'rewrite',
    nonce: 0,
  });

  // Unified global import modal state
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importMode, setImportMode] = useState<'upload' | 'paste'>('upload');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<string>('房屋租赁合同');
  const [typeManuallyPicked, setTypeManuallyPicked] = useState(false);
  const [autoDetectedType, setAutoDetectedType] = useState(false);
  const [newRawText, setNewRawText] = useState('');
  const [parsingFile, setParsingFile] = useState(false);
  const [parsedFileInfo, setParsedFileInfo] = useState<{
    filename: string;
    file_type: string;
    char_count: number;
  } | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const loadContractsAndDetail = useCallback(
    async (preferredId?: number | null) => {
      setGlobalError(null);
      try {
        const listRes = await api.listContracts();
        setContracts(listRes.contracts);
        const targetId =
          preferredId ??
          (listRes.contracts.some((c) => c.id === activeContractId)
            ? activeContractId
            : listRes.contracts[0]?.id ?? null);

        setActiveContractId(targetId);
        if (targetId !== null) {
          const det = await api.getContractDetail(targetId);
          setDetail(det);
        } else {
          setDetail(null);
        }
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : '加载工作台数据失败');
      } finally {
        setLoading(false);
      }
    },
    [activeContractId]
  );

  useEffect(() => {
    void loadContractsAndDetail(null);
  }, []);

  const resetImportModal = () => {
    setImportModalOpen(false);
    setImportMode('upload');
    setIsDraggingFile(false);
    setNewTitle('');
    setNewType('房屋租赁合同');
    setTypeManuallyPicked(false);
    setAutoDetectedType(false);
    setNewRawText('');
    setParsedFileInfo(null);
    setCreateError(null);
  };

  const applySmartTypeDetection = (titleVal: string, textVal: string) => {
    if (typeManuallyPicked) return;
    const inferred = inferContractType(titleVal, textVal);
    if (inferred) {
      setNewType(inferred);
      setAutoDetectedType(true);
    }
  };

  const handleSelectContract = async (id: number) => {
    setActiveContractId(id);
    setGlobalError(null);
    try {
      const det = await api.getContractDetail(id);
      setDetail(det);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '切换合同失败');
    }
  };

  const handleRefreshActive = async () => {
    if (activeContractId !== null) {
      await loadContractsAndDetail(activeContractId);
    }
  };

  const handleRunPipeline = async () => {
    if (activeContractId === null) return;
    setRunningPipeline(true);
    setGlobalError(null);
    try {
      await api.runPipeline(activeContractId);
      await loadContractsAndDetail(activeContractId);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '合同预审失败，请稍后重试');
    } finally {
      setRunningPipeline(false);
    }
  };

  const handleRunBatchPipeline = async () => {
    setRunningBatch(true);
    setGlobalError(null);
    try {
      const res = await api.runBatchPipeline();
      setBatchResult(res);
      await loadContractsAndDetail(activeContractId);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '批量预审执行失败');
    } finally {
      setRunningBatch(false);
    }
  };

  const processUploadedFile = async (file: File) => {
    setParsingFile(true);
    setCreateError(null);
    setParsedFileInfo(null);
    try {
      const parsed = await api.parseContractFile(file);
      const nextTitle = newTitle.trim() ? newTitle : parsed.suggested_title || '';
      setNewRawText(parsed.text);
      if (!newTitle.trim() && parsed.suggested_title) {
        setNewTitle(parsed.suggested_title);
      }
      setParsedFileInfo({
        filename: parsed.filename,
        file_type: parsed.file_type,
        char_count: parsed.char_count,
      });
      applySmartTypeDetection(nextTitle, parsed.text);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : '文档解析失败');
    } finally {
      setParsingFile(false);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processUploadedFile(file);
    e.target.value = '';
  };

  const handleDropFile = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFile(false);
    if (parsingFile) return;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processUploadedFile(file);
  };

  const handleCreateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRawText.trim()) {
      setCreateError('请先上传合同文件或粘贴完整合同正文后再提交预审。');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const res = await api.createContract({
        title: newTitle.trim(),
        contract_type: newType,
        raw_text: newRawText,
        auto_analyze: true,
      });

      const listRes = await api.listContracts();
      setContracts(listRes.contracts);
      setActiveContractId(res.contract.id);
      if (res.detail) {
        setDetail(res.detail);
      } else {
        const det = await api.getContractDetail(res.contract.id);
        setDetail(det);
      }

      const finalRiskIndex =
        res.detail?.risk_index_breakdown?.score ?? res.contract.risk_index ?? 0;
      const finalRiskLevel: RiskLevel =
        res.detail?.risk_index_breakdown?.level ?? res.contract.risk_level ?? 'LOW';

      setImportNotice({
        title: res.contract.title,
        contract_type: res.contract.contract_type,
        clause_count: res.detail?.clauses.length ?? res.contract.clause_count,
        entity_count: res.detail?.entities.length ?? res.contract.entity_count,
        risk_index: finalRiskIndex,
        risk_level: finalRiskLevel,
        latency_ms: res.latency_ms ?? 0,
      });

      resetImportModal();
      // Jump straight into Contract Risk Review so the user sees flagged clauses immediately
      setActiveModule('module3');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : '导入合同失败');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateContractText = async (
    id: number,
    rawText: string
  ): Promise<{ risk_index: number }> => {
    setGlobalError(null);
    const res = await api.updateContract(id, { raw_text: rawText });
    const listRes = await api.listContracts();
    setContracts(listRes.contracts);
    if (id === activeContractId) {
      setDetail(res.detail);
    }
    const nextRiskIndex =
      res.detail?.risk_index_breakdown?.score ?? res.contract.risk_index ?? 0;
    return { risk_index: nextRiskIndex };
  };

  const handleDeleteContract = async (id: number) => {
    try {
      await api.deleteContract(id);
      await loadContractsAndDetail(null);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '删除合同失败');
    }
  };

  const handleJumpToRetrieval = (clauseText: string) => {
    setRetrievalSeed((prev) => ({ query: clauseText, nonce: prev.nonce + 1 }));
    setActiveModule('module4');
  };

  const handleJumpToModule5 = (
    subTab: 'rewrite' | 'report' | 'qa',
    options?: { revisionId?: number | null; reportId?: number | null }
  ) => {
    setModule5Focus((prev) => ({
      subTab,
      revisionId: options?.revisionId ?? null,
      reportId: options?.reportId ?? null,
      nonce: prev.nonce + 1,
    }));
    setActiveModule('module5');
  };

  const handleOpenContractDocument = async (
    contractId: number,
    target: 'risk' | 'rewrite' | 'report',
    options?: { revisionId?: number; reportId?: number }
  ) => {
    if (contractId !== activeContractId) {
      await handleSelectContract(contractId);
    }
    if (target === 'risk') {
      setActiveModule('module3');
      return;
    }
    handleJumpToModule5(target, {
      revisionId: options?.revisionId ?? null,
      reportId: options?.reportId ?? null,
    });
  };

  const isHome = activeModule === 'home';
  const activeNav = NAV_ITEMS.find((n) => n.id === activeModule) ?? NAV_ITEMS[0];

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#F0EEE6] border-r border-[#E5E2D7]">
      <div className="h-16 px-5 flex items-center justify-between border-b border-[#E5E2D7] shrink-0">
        <button
          type="button"
          onClick={() => {
            setActiveModule('home');
            setMobileMenuOpen(false);
          }}
          className="flex items-center gap-2.5 cursor-pointer group"
        >
          <div className="w-7 h-7 rounded-lg bg-[#C25E3C] text-[#FAF9F5] flex items-center justify-center shrink-0">
            <Scale className="w-4 h-4" />
          </div>
          <span className="font-editorial text-[17px] font-semibold text-[#141413] group-hover:text-[#C25E3C] transition-colors whitespace-nowrap">
            法盾 LexGuard
          </span>
        </button>
      </div>

      <div className="px-3 pt-3 pb-2 border-b border-[#E5E2D7]">
        <button
          type="button"
          onClick={() => {
            setActiveModule('home');
            setMobileMenuOpen(false);
          }}
          className="w-full px-3 py-2 rounded-lg text-xs font-medium text-[#3D3D3A] bg-[#FAF9F5] border border-[#E5E2D7] hover:border-[#C25E3C] hover:text-[#C25E3C] transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          返回功能主页
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeModule === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveModule(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full text-left px-3 py-2.5 rounded-lg flex items-start gap-2.5 transition-colors duration-150 cursor-pointer border ${
                active
                  ? 'bg-[#FAF9F5] border-[#E5E2D7] text-[#141413]'
                  : 'border-transparent text-[#3D3D3A] hover:bg-[#EAE6DA]/70 hover:text-[#141413]'
              }`}
            >
              <Icon
                className={`w-4 h-4 mt-0.5 shrink-0 ${
                  active ? 'text-[#C25E3C]' : 'text-[#5E5C55]'
                }`}
              />
              <div className="min-w-0">
                <div className={`text-[13px] truncate ${active ? 'font-semibold' : 'font-medium'}`}>
                  {item.label}
                </div>
                <div className="text-[11px] text-[#5E5C55] truncate mt-0.5">{item.sublabel}</div>
              </div>
            </button>
          );
        })}
      </nav>

      <div className="px-5 py-4 border-t border-[#E5E2D7] text-[11px] text-[#5E5C55] space-y-1">
        <div className="font-medium text-[#3D3D3A]">法盾 LexGuard</div>
        <div>合同合规审查 · 法律依据对照</div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F4ED] text-[#141413]">
      {/* Desktop Left Sidebar (Expanded only inside focused sub-modules) */}
      {!isHome && (
        <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
          {SidebarContent}
        </aside>
      )}

      {/* Mobile Drawer (Sub-modules only) */}
      {!isHome && mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#141413]/40 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div className="w-64 h-full" onClick={(e) => e.stopPropagation()}>
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Single-Row Top Bar */}
        <header className="h-16 bg-[#FAF9F5]/95 backdrop-blur-xs border-b border-[#E5E2D7] px-5 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            {isHome ? (
              <div className="flex items-center gap-2.5 shrink-0">
                <div className="w-7 h-7 rounded-lg bg-[#C25E3C] text-[#FAF9F5] flex items-center justify-center shrink-0">
                  <Scale className="w-4 h-4" />
                </div>
                <span className="font-editorial text-[17px] font-semibold text-[#141413] whitespace-nowrap">
                  法盾 LexGuard
                </span>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  className="lg:hidden p-1.5 text-[#5E5C55] hover:text-[#141413] cursor-pointer"
                  aria-label="打开导航菜单"
                >
                  <Menu className="w-5 h-5" />
                </button>
                <div className="flex items-center gap-2 text-sm min-w-0">
                  <button
                    type="button"
                    onClick={() => setActiveModule('home')}
                    className="text-[#5E5C55] hover:text-[#C25E3C] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    法盾主页
                  </button>
                  <span className="text-[#D4D0C3]">/</span>
                  <span className="font-editorial text-[15px] font-semibold text-[#141413] truncate">
                    {activeNav.label}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {contracts.length > 0 && (
              <select
                aria-label="切换当前审查合同"
                value={activeContractId ?? ''}
                onChange={(e) => void handleSelectContract(Number(e.target.value))}
                className="max-w-[200px] sm:max-w-[340px] px-3 py-1.5 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] focus:outline-none focus:border-[#C25E3C] truncate"
              >
                {contracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} · {c.contract_type}（{RISK_LEVEL_LABEL[c.risk_level].label}）
                  </option>
                ))}
              </select>
            )}
            {!isHome && (
              <button
                type="button"
                onClick={() => setImportModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FAF9F5] bg-[#141413] rounded-lg hover:bg-[#2B2B28] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                上传合同
              </button>
            )}
          </div>
        </header>

        {/* Main Workspace Viewport */}
        <main className="flex-1 px-5 py-6 lg:px-8 lg:py-7 max-w-[1320px] w-full mx-auto">
          {globalError && (
            <div className="mb-6 p-4 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-xl">
              {globalError}
            </div>
          )}

          {/* Post-Import Auto-Review Completion Strip */}
          {importNotice && (
            <div
              className={`mb-6 px-5 py-3.5 bg-[#FAF9F5] border border-[#E6C5B4] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                isHome ? 'max-w-[1120px] mx-auto' : ''
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-[#2E6A46] mt-0.5 shrink-0" />
                <div className="text-xs text-[#3D3D3A] space-y-0.5 min-w-0">
                  <div className="font-semibold text-[#141413] truncate">
                    已完成导入并自动预审：{importNotice.title}
                  </div>
                  <div className="text-[#5E5C55] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>{importNotice.contract_type}</span>
                    <span aria-hidden="true" className="text-[#87857D]">·</span>
                    <span className="font-mono tabular-nums">{importNotice.clause_count} 条款</span>
                    <span aria-hidden="true" className="text-[#87857D]">·</span>
                    <span className="font-mono tabular-nums">{importNotice.entity_count} 项关键信息</span>
                    <span aria-hidden="true" className="text-[#87857D]">·</span>
                    <span
                      className={`font-semibold font-mono tabular-nums ${
                        RISK_LEVEL_LABEL[importNotice.risk_level].color
                      }`}
                    >
                      风险指数 {importNotice.risk_index}（{RISK_LEVEL_LABEL[importNotice.risk_level].label}）
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {activeModule !== 'module3' && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveModule('module3');
                      setImportNotice(null);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#141413] hover:text-[#C25E3C] whitespace-nowrap cursor-pointer"
                  >
                    查看风险条款
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    handleJumpToModule5('rewrite');
                    setImportNotice(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#C25E3C] hover:underline whitespace-nowrap cursor-pointer"
                >
                  一键改写合同
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setImportNotice(null)}
                  className="p-1 text-[#5E5C55] hover:text-[#141413] rounded-lg hover:bg-[#EFECE3] cursor-pointer"
                  aria-label="关闭导入提示"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {activeModule === 'home' && (
            <HomeHubView
              contracts={contracts}
              activeContractId={activeContractId}
              detail={detail}
              loading={loading}
              onOpenImportModal={() => setImportModalOpen(true)}
              onNavigateModule={(mod) => setActiveModule(mod)}
            />
          )}

          {activeModule === 'overview' && (
            <OverviewView
              contracts={contracts}
              activeContractId={activeContractId}
              detail={detail}
              loading={loading}
              runningPipeline={runningPipeline}
              runningBatch={runningBatch}
              batchResult={batchResult}
              onClearBatchResult={() => setBatchResult(null)}
              onSelectContract={(id) => void handleSelectContract(id)}
              onRunPipeline={() => void handleRunPipeline()}
              onRunBatchPipeline={() => void handleRunBatchPipeline()}
              onUpdateContractText={handleUpdateContractText}
              onDeleteContract={handleDeleteContract}
              onNavigateModule={(mod) => setActiveModule(mod)}
            />
          )}

          {activeModule === 'module2' && (
            <Module2NerView
              detail={detail}
              onRefreshContract={handleRefreshActive}
              onJumpToRewrite={() => handleJumpToModule5('rewrite')}
            />
          )}

          {activeModule === 'module3' && (
            <Module3ClassifierView
              detail={detail}
              onRefreshContract={handleRefreshActive}
              onJumpToRetrieval={handleJumpToRetrieval}
              onJumpToRewrite={() => handleJumpToModule5('rewrite')}
            />
          )}

          {activeModule === 'module4' && (
            <Module4RetrievalView
              detail={detail}
              initialQuery={retrievalSeed.query}
              queryNonce={retrievalSeed.nonce}
            />
          )}

          {activeModule === 'module5' && (
            <Module5RagView
              detail={detail}
              onRefreshContract={handleRefreshActive}
              initialSubTab={module5Focus.subTab}
              initialRevisionId={module5Focus.revisionId}
              initialReportId={module5Focus.reportId}
              navigationNonce={module5Focus.nonce}
              onContractSaved={async (saved) => {
                const listRes = await api.listContracts();
                setContracts(listRes.contracts);
                setActiveContractId(saved.contract.id);
                setDetail(saved.detail);
                setImportNotice({
                  title: saved.contract.title,
                  contract_type: saved.contract.contract_type,
                  clause_count: saved.detail.clauses.length,
                  entity_count: saved.detail.entities.length,
                  risk_index: saved.risk_index,
                  risk_level: saved.detail.risk_index_breakdown.level,
                  latency_ms: 0,
                });
              }}
            />
          )}

          {activeModule === 'database' && (
            <DatabaseView
              onOpenImportModal={() => setImportModalOpen(true)}
              onOpenContractDocument={handleOpenContractDocument}
            />
          )}
        </main>
      </div>

      {/* Unified Contract Import Modal (Drag-and-Drop File Upload / Direct Text Paste) */}
      {importModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#141413]/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={resetImportModal}
        >
          <div
            className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl max-w-2xl w-full p-6 space-y-5 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between pb-4 border-b border-[#E5E2D7]">
              <div>
                <h2 className="font-editorial text-lg font-semibold text-[#141413]">
                  导入待审中文合同
                </h2>
                <p className="text-xs text-[#5E5C55] mt-1">
                  导入后将自动完成条款拆解、关键信息核验与风险排查，立即可查看风险评分与隐患条款。
                </p>
              </div>
              <button
                type="button"
                onClick={resetImportModal}
                className="p-1.5 text-[#5E5C55] hover:text-[#141413] rounded-lg hover:bg-[#EFECE3] cursor-pointer"
                aria-label="关闭弹窗"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Dual-Mode Segmented Control */}
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFECE3] border border-[#E5E2D7] rounded-lg">
              <button
                type="button"
                onClick={() => setImportMode('upload')}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  importMode === 'upload'
                    ? 'bg-[#FAF9F5] text-[#141413] font-semibold border border-[#E5E2D7]'
                    : 'text-[#5E5C55] hover:text-[#141413] font-medium border border-transparent'
                }`}
              >
                <FileUp className="w-3.5 h-3.5 text-[#C25E3C]" />
                上传文档（拖拽或选择）
              </button>
              <button
                type="button"
                onClick={() => setImportMode('paste')}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  importMode === 'paste'
                    ? 'bg-[#FAF9F5] text-[#141413] font-semibold border border-[#E5E2D7]'
                    : 'text-[#5E5C55] hover:text-[#141413] font-medium border border-transparent'
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5 text-[#C25E3C]" />
                粘贴合同文本
              </button>
            </div>

            <form onSubmit={handleCreateContract} className="space-y-4">
              {importMode === 'upload' && (
                <div className="space-y-3">
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(false);
                    }}
                    onDrop={(e) => void handleDropFile(e)}
                    className={`border border-dashed rounded-xl p-6 text-center transition-colors ${
                      isDraggingFile
                        ? 'border-[#C25E3C] bg-[#F6EAE3]/60'
                        : 'border-[#D4D0C3] bg-[#FFFFFF] hover:border-[#C25E3C]/60'
                    }`}
                  >
                    <div className="flex flex-col items-center gap-2">
                      {parsingFile ? (
                        <Loader2 className="w-6 h-6 text-[#C25E3C] animate-spin" />
                      ) : (
                        <Upload className="w-6 h-6 text-[#C25E3C]" />
                      )}
                      <div className="text-sm font-medium text-[#141413]">
                        {parsingFile ? '正在提取合同正文与标题...' : '拖拽本地合同文件到此处，或点击选择文件'}
                      </div>
                      <div className="text-xs text-[#5E5C55]">
                        支持 Word（.docx）、PDF（.pdf）、纯文本（.txt / .md），单文件上限 10MB
                      </div>
                      <label className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#141413] bg-[#EFECE3] border border-[#D4D0C3] rounded-lg hover:bg-[#E5E1D5] transition-colors cursor-pointer whitespace-nowrap">
                        选择本地文件
                        <input
                          type="file"
                          accept=".docx,.pdf,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                          disabled={parsingFile}
                          onChange={(e) => void handleFileInputChange(e)}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  {parsedFileInfo && (
                    <div className="px-3.5 py-2.5 text-xs text-[#C25E3C] bg-[#F6EAE3] border border-[#E6C5B4] rounded-lg flex items-center justify-between gap-3">
                      <span className="truncate font-medium">
                        已解析 {parsedFileInfo.file_type} 文档：{parsedFileInfo.filename}
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        共 {parsedFileInfo.char_count} 字
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">合同标题</label>
                  <input
                    required
                    value={newTitle}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewTitle(val);
                      applySmartTypeDetection(val, newRawText);
                    }}
                    placeholder="如：暑期门店兼职协议（待审版）"
                    className="w-full px-3.5 py-2 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-[#3D3D3A]">合同类型</label>
                    {autoDetectedType && !typeManuallyPicked && (
                      <span className="text-[11px] text-[#C25E3C]">已根据正文自动识别</span>
                    )}
                  </div>
                  <select
                    value={newType}
                    onChange={(e) => {
                      setNewType(e.target.value);
                      setTypeManuallyPicked(true);
                      setAutoDetectedType(false);
                    }}
                    className="w-full px-3.5 py-2 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] focus:outline-none focus:border-[#C25E3C]"
                  >
                    {CONTRACT_TYPE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {(importMode === 'paste' || newRawText.trim().length > 0) && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="text-xs font-medium text-[#3D3D3A]">
                      {importMode === 'upload' ? '解析正文预览（提交前可校对微调）' : '合同正文文本'}
                    </label>
                    <span className="text-[11px] font-mono tabular-nums text-[#5E5C55]">
                      {newRawText.trim().length} 字
                    </span>
                  </div>
                  <textarea
                    required
                    rows={importMode === 'upload' ? 7 : 10}
                    value={newRawText}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewRawText(val);
                      applySmartTypeDetection(newTitle, val);
                    }}
                    placeholder="粘贴包含“甲方/乙方”、“第一条...第二条...”结构的完整合同正文，系统将自动识别合同类型并执行全流程风险预审..."
                    className="w-full p-3.5 text-sm legal-prose bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                  />
                </div>
              )}

              {createError && (
                <div className="p-3 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-lg">
                  {createError}
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-3 border-t border-[#E5E2D7]">
                <button
                  type="button"
                  onClick={resetImportModal}
                  className="px-4 py-2 text-xs font-medium text-[#3D3D3A] bg-[#FAF9F5] border border-[#D4D0C3] rounded-lg hover:bg-[#EFECE3] transition-colors whitespace-nowrap cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={creating || parsingFile || !newRawText.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {creating ? '正在导入并智能预审...' : '导入并立即预审'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
