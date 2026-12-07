import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Database,
  FileText,
  Layers,
  Loader2,
  Menu,
  Plus,
  Scale,
  Search,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { api, type ContractDetailPayload } from './lib/api.ts';
import type { BatchPipelineItem, ContractSummary, ModuleId } from './shared/types.ts';
import { DatabaseView } from './components/DatabaseView.tsx';
import { Module1CorpusView } from './components/Module1CorpusView.tsx';
import { Module2NerView } from './components/Module2NerView.tsx';
import { Module3ClassifierView } from './components/Module3ClassifierView.tsx';
import { Module4RetrievalView } from './components/Module4RetrievalView.tsx';
import { Module5RagView } from './components/Module5RagView.tsx';
import { OverviewView } from './components/OverviewView.tsx';

interface NavItem {
  id: ModuleId;
  label: string;
  sublabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: '审查工作台', sublabel: '合同库与全流程总览', icon: Layers },
  { id: 'module1', label: '合同解析与法条库', sublabel: '文本清洗、切分与法规索引', icon: BookOpen },
  { id: 'module2', label: '法律要素识别', sublabel: '主体、金额、期限与冲突核验', icon: FileText },
  { id: 'module3', label: '条款风险评级', sublabel: '风险判别、自定义规则与红线', icon: ShieldAlert },
  { id: 'module4', label: '法条与类案检索', sublabel: 'BM25 与语义混合重排', icon: Search },
  { id: 'module5', label: '智能审查与改写', sublabel: '溯源审查报告与法务问答', icon: Sparkles },
  { id: 'database', label: '数据中心与审计', sublabel: '持久化存储与质量评测记录', icon: Database },
];

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>('overview');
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

  // Cross-module retrieval handoff
  const [retrievalSeedQuery, setRetrievalSeedQuery] = useState<string>('');

  // New contract modal
  const [newContractOpen, setNewContractOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState('房屋租赁合同');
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
      setGlobalError(err instanceof Error ? err.message : '执行流水线失败');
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

  const handleCreateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      const res = await api.createContract({
        title: newTitle,
        contract_type: newType,
        raw_text: newRawText,
      });
      setNewContractOpen(false);
      setNewTitle('');
      setNewRawText('');
      setParsedFileInfo(null);
      await loadContractsAndDetail(res.contract.id);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : '导入合同失败');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteContract = async (id: number) => {
    try {
      await api.deleteContract(id);
      await loadContractsAndDetail(null);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '删除合同失败');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsingFile(true);
    setCreateError(null);
    setParsedFileInfo(null);
    try {
      const parsed = await api.parseContractFile(file);
      setNewRawText(parsed.text);
      setParsedFileInfo({
        filename: parsed.filename,
        file_type: parsed.file_type,
        char_count: parsed.char_count,
      });
      if (!newTitle.trim() && parsed.suggested_title) {
        setNewTitle(parsed.suggested_title);
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : '文档解析失败');
    } finally {
      setParsingFile(false);
      e.target.value = '';
    }
  };

  const handleJumpToRetrieval = (clauseText: string) => {
    setRetrievalSeedQuery(clauseText);
    setActiveModule('module4');
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === activeModule) ?? NAV_ITEMS[0];

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#F0EEE6] border-r border-[#E5E2D7]">
      <div className="h-16 px-5 flex items-center gap-2.5 border-b border-[#E5E2D7] shrink-0">
        <div className="w-7 h-7 rounded-lg bg-[#C25E3C] text-[#FAF9F5] flex items-center justify-center shrink-0">
          <Scale className="w-4 h-4" />
        </div>
        <span className="font-editorial text-[17px] font-semibold text-[#141413] whitespace-nowrap">
          法盾 LexGuard
        </span>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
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
        <div className="font-medium text-[#3D3D3A]">法盾智能法务引擎</div>
        <div>合同合规审查 · 法条精准溯源</div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F4ED] text-[#141413]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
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
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-[#5E5C55] hover:text-[#141413] cursor-pointer"
              aria-label="打开导航菜单"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#5E5C55] whitespace-nowrap hidden sm:inline">法盾工作台</span>
              <span className="text-[#D4D0C3] hidden sm:inline">/</span>
              <span className="font-editorial text-[15px] font-semibold text-[#141413] truncate">
                {activeNav.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {contracts.length > 0 && (
              <select
                aria-label="切换当前审查合同"
                value={activeContractId ?? ''}
                onChange={(e) => void handleSelectContract(Number(e.target.value))}
                className="max-w-[200px] sm:max-w-[280px] px-3 py-1.5 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] focus:outline-none focus:border-[#C25E3C] truncate"
              >
                {contracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => setNewContractOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FAF9F5] bg-[#141413] rounded-lg hover:bg-[#2B2B28] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              新建合同
            </button>
          </div>
        </header>

        {/* Main Workspace Viewport */}
        <main className="flex-1 px-5 py-6 lg:px-8 lg:py-7 max-w-[1320px] w-full mx-auto">
          {globalError && (
            <div className="mb-6 p-4 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-xl">
              {globalError}
            </div>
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
              onOpenNewContract={() => setNewContractOpen(true)}
              onDeleteContract={(id) => void handleDeleteContract(id)}
              onNavigateModule={(mod) => setActiveModule(mod)}
            />
          )}

          {activeModule === 'module1' && (
            <Module1CorpusView detail={detail} onRefreshContract={handleRefreshActive} />
          )}

          {activeModule === 'module2' && (
            <Module2NerView detail={detail} onRefreshContract={handleRefreshActive} />
          )}

          {activeModule === 'module3' && (
            <Module3ClassifierView
              detail={detail}
              onRefreshContract={handleRefreshActive}
              onJumpToRetrieval={handleJumpToRetrieval}
            />
          )}

          {activeModule === 'module4' && (
            <Module4RetrievalView detail={detail} initialQuery={retrievalSeedQuery} />
          )}

          {activeModule === 'module5' && (
            <Module5RagView detail={detail} onRefreshContract={handleRefreshActive} />
          )}

          {activeModule === 'database' && <DatabaseView />}
        </main>
      </div>

      {/* New Contract Import Modal */}
      {newContractOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#141413]/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setNewContractOpen(false)}
        >
          <div
            className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl max-w-2xl w-full p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between pb-4 border-b border-[#E5E2D7]">
              <div>
                <h2 className="font-editorial text-lg font-semibold text-[#141413]">
                  导入新待审中文合同
                </h2>
                <p className="text-xs text-[#5E5C55] mt-1">
                  支持直接粘贴正文，或上传本地 Word（.docx）、PDF（.pdf）、TXT 与 Markdown 文件自动提取文本（上限 10MB）。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewContractOpen(false)}
                className="p-1.5 text-[#5E5C55] hover:text-[#141413] rounded-lg hover:bg-[#EFECE3] cursor-pointer"
                aria-label="关闭弹窗"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateContract} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">合同标题</label>
                  <input
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="如：商铺租赁合同（待审版）"
                    className="w-full px-3.5 py-2 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">合同类型</label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] focus:outline-none focus:border-[#C25E3C]"
                  >
                    <option value="房屋租赁合同">房屋租赁合同</option>
                    <option value="技术开发合同">技术开发合同</option>
                    <option value="劳动与竞业协议">劳动与竞业协议</option>
                    <option value="买卖与采购合同">买卖与采购合同</option>
                    <option value="通用商事合同">通用商事合同</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-medium text-[#3D3D3A]">合同正文文本</label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C25E3C] hover:underline cursor-pointer">
                    {parsingFile ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    {parsingFile ? '正在解析文档正文...' : '上传 .docx / .pdf / .txt / .md 文件'}
                    <input
                      type="file"
                      accept=".docx,.pdf,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                      disabled={parsingFile}
                      onChange={(e) => void handleFileUpload(e)}
                      className="hidden"
                    />
                  </label>
                </div>
                {parsedFileInfo && (
                  <div className="mb-2.5 px-3.5 py-2 text-xs text-[#C25E3C] bg-[#F6EAE3] border border-[#E6C5B4] rounded-lg flex items-center justify-between">
                    <span className="truncate">
                      已解析 {parsedFileInfo.file_type} 文档：{parsedFileInfo.filename}
                    </span>
                    <span className="font-mono tabular-nums shrink-0 ml-3">
                      共 {parsedFileInfo.char_count} 字
                    </span>
                  </div>
                )}
                <textarea
                  required
                  rows={10}
                  value={newRawText}
                  onChange={(e) => setNewRawText(e.target.value)}
                  placeholder="粘贴包含“甲方/乙方”、“第一条...第二条...”结构的完整合同正文，或点击右上角上传 DOCX / PDF 文件自动提取..."
                  className="w-full p-3.5 text-sm legal-prose bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                />
              </div>

              {createError && (
                <div className="p-3 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-lg">
                  {createError}
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-3 border-t border-[#E5E2D7]">
                <button
                  type="button"
                  onClick={() => setNewContractOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-[#3D3D3A] bg-[#FAF9F5] border border-[#D4D0C3] rounded-lg hover:bg-[#EFECE3] transition-colors cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {creating ? '正在保存...' : '导入并切换审查'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
