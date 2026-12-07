import { useEffect, useState } from 'react';
import { Database, FlaskConical, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api, type ContractDetailPayload } from '../lib/api.ts';
import type { LegalKnowledgeItem, TestCaseResult } from '../shared/types.ts';
import { TestResultsTable } from './TestResultsTable.tsx';

interface Module1CorpusViewProps {
  detail: ContractDetailPayload | null;
  onRefreshContract: () => Promise<void>;
}

export function Module1CorpusView({ detail, onRefreshContract }: Module1CorpusViewProps) {
  const [subTab, setSubTab] = useState<'segment' | 'knowledge' | 'tests'>('segment');

  // Segmentation state
  const [strategy, setStrategy] = useState<'article' | 'window'>('article');
  const [maxChunkSize, setMaxChunkSize] = useState(350);
  const [overlap, setOverlap] = useState(40);
  const [editableText, setEditableText] = useState('');
  const [segmenting, setSegmenting] = useState(false);
  const [cleanStats, setCleanStats] = useState<{
    raw_length: number;
    cleaned_length: number;
    removed_chars: number;
    removed_control_chars: number;
    normalized_spaces: number;
    removed_page_markers: number;
  } | null>(null);
  const [segmentError, setSegmentError] = useState<string | null>(null);

  // Knowledge base state
  const [knowledge, setKnowledge] = useState<LegalKnowledgeItem[]>([]);
  const [vocabStats, setVocabStats] = useState<{
    document_count: number;
    vocabulary_size: number;
    total_tokens: number;
    top_terms: Array<{ term: string; tf: number; df: number }>;
  } | null>(null);
  const [kbSearch, setKbSearch] = useState('');
  const [syncingEmb, setSyncingEmb] = useState(false);
  const [embMessage, setEmbMessage] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newLaw, setNewLaw] = useState({
    code: '',
    category: '民法典·合同编',
    title: '',
    keywords: '',
    content: '',
  });
  const [kbError, setKbError] = useState<string | null>(null);

  // Test suite state
  const [testResults, setTestResults] = useState<TestCaseResult[]>([]);
  const [testMetrics, setTestMetrics] = useState<{
    pass_rate: number;
    avg_latency_ms: number;
  } | null>(null);
  const [runningTests, setRunningTests] = useState(false);

  useEffect(() => {
    if (detail?.contract) {
      setEditableText(detail.contract.raw_text);
      setCleanStats(null);
      setSegmentError(null);
    }
  }, [detail?.contract.id]);

  const loadKnowledge = async () => {
    try {
      const res = await api.getKnowledge();
      setKnowledge(res.items);
      setVocabStats(res.vocab_stats);
    } catch (err) {
      setKbError(err instanceof Error ? err.message : '加载知识库失败');
    }
  };

  useEffect(() => {
    void loadKnowledge();
  }, []);

  const handleSegment = async () => {
    if (!detail?.contract) return;
    setSegmenting(true);
    setSegmentError(null);
    try {
      const res = await api.segmentContract({
        contract_id: detail.contract.id,
        strategy,
        max_chunk_size: maxChunkSize,
        overlap,
        raw_text: editableText,
      });
      setCleanStats(res.clean_stats);
      await onRefreshContract();
    } catch (err) {
      setSegmentError(err instanceof Error ? err.message : '切分失败');
    } finally {
      setSegmenting(false);
    }
  };

  const handleSyncEmbeddings = async () => {
    setSyncingEmb(true);
    setEmbMessage(null);
    setKbError(null);
    try {
      const res = await api.syncEmbeddings();
      setEmbMessage(
        `语义向量索引同步完成（模型：${res.model}，本次新增向量 ${res.indexed_count} 条，总计 ${res.total_count} 条）。`
      );
      await loadKnowledge();
    } catch (err) {
      setKbError(err instanceof Error ? err.message : '语义向量构建失败');
    } finally {
      setSyncingEmb(false);
    }
  };

  const handleAddLaw = async (e: React.FormEvent) => {
    e.preventDefault();
    setKbError(null);
    try {
      await api.addKnowledge(newLaw);
      setNewLaw({ code: '', category: '民法典·合同编', title: '', keywords: '', content: '' });
      setShowAddForm(false);
      await loadKnowledge();
    } catch (err) {
      setKbError(err instanceof Error ? err.message : '新增法条失败');
    }
  };

  const handleDeleteLaw = async (id: number) => {
    setKbError(null);
    try {
      await api.deleteKnowledge(id);
      await loadKnowledge();
    } catch (err) {
      setKbError(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleRunTests = async () => {
    setRunningTests(true);
    try {
      const res = await api.runModule1Tests();
      setTestResults(res.results);
      setTestMetrics(res.metrics);
    } finally {
      setRunningTests(false);
    }
  };

  const filteredKnowledge = knowledge.filter((item) => {
    const q = kbSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      item.code.toLowerCase().includes(q) ||
      item.title.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      item.content.toLowerCase().includes(q)
    );
  });

  const indexedCount = knowledge.filter((k) => k.has_embedding).length;

  return (
    <div className="space-y-6">
      {/* Module Header & Segmented Sub-navigation */}
      <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-[#C25E3C]">文档预处理与法规知识库管理</div>
          <h1 className="font-editorial text-xl font-medium text-[#141413] mt-1">
            合同解析与法条知识库
          </h1>
          <p className="text-xs text-[#3D3D3A] mt-1.5 leading-relaxed">
            对合同原始文本执行噪声清洗、中文条款结构化切分与滑窗分块入库，并统一维护权威法律条文、司法判例及语义向量索引。
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFECE3] border border-[#E5E2D7] rounded-lg shrink-0 self-start">
          {(
            [
              ['segment', '合同清洗与切分'],
              ['knowledge', `法律知识库 (${knowledge.length})`],
              ['tests', '质量校验与测试'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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

      {/* TAB 1: Contract Cleaning & Clause Segmentation */}
      {subTab === 'segment' && (
        <div className="space-y-6">
          {/* Parameter Control Strip */}
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-5 items-end">
              <div>
                <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">
                  切分策略
                </label>
                <select
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value as 'article' | 'window')}
                  className="w-full px-3 py-2 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] focus:outline-none focus:border-[#C25E3C]"
                >
                  <option value="article">按中文“第X条”结构化切分</option>
                  <option value="window">按固定长度滑动窗口切分</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">
                  单块最大字数（<span className="font-mono tabular-nums">{maxChunkSize}</span> 字）
                </label>
                <input
                  type="range"
                  min={100}
                  max={800}
                  step={50}
                  value={maxChunkSize}
                  onChange={(e) => setMaxChunkSize(Number(e.target.value))}
                  className="w-full accent-[#C25E3C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3D3D3A] mb-1.5">
                  滑窗重叠长度（<span className="font-mono tabular-nums">{overlap}</span> 字）
                </label>
                <input
                  type="range"
                  min={0}
                  max={120}
                  step={10}
                  value={overlap}
                  onChange={(e) => setOverlap(Number(e.target.value))}
                  className="w-full accent-[#C25E3C]"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={segmenting || !detail}
                  onClick={handleSegment}
                  className="w-full md:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  {segmenting ? '正在清洗与切分...' : '执行清洗切分并入库'}
                </button>
              </div>
            </div>

            {segmentError && (
              <div className="mt-4 p-3.5 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-lg">
                {segmentError}
              </div>
            )}

            {cleanStats && (
              <div className="mt-5 pt-5 border-t border-[#E5E2D7] grid grid-cols-2 sm:grid-cols-6 gap-4 text-xs">
                <div>
                  <span className="text-[#5E5C55]">原始字符</span>
                  <div className="font-mono tabular-nums text-sm font-semibold text-[#141413] mt-1">
                    {cleanStats.raw_length}
                  </div>
                </div>
                <div>
                  <span className="text-[#5E5C55]">清洗后字符</span>
                  <div className="font-mono tabular-nums text-sm font-semibold text-[#141413] mt-1">
                    {cleanStats.cleaned_length}
                  </div>
                </div>
                <div>
                  <span className="text-[#5E5C55]">去除冗余字符</span>
                  <div className="font-mono tabular-nums text-sm font-semibold text-[#C25E3C] mt-1">
                    {cleanStats.removed_chars}
                  </div>
                </div>
                <div>
                  <span className="text-[#5E5C55]">清除控制符</span>
                  <div className="font-mono tabular-nums text-sm font-semibold text-[#141413] mt-1">
                    {cleanStats.removed_control_chars}
                  </div>
                </div>
                <div>
                  <span className="text-[#5E5C55]">清除页码标记</span>
                  <div className="font-mono tabular-nums text-sm font-semibold text-[#141413] mt-1">
                    {cleanStats.removed_page_markers}
                  </div>
                </div>
                <div>
                  <span className="text-[#5E5C55]">生成条款块数</span>
                  <div className="font-mono tabular-nums text-sm font-semibold text-[#2E6A46] mt-1">
                    {detail?.clauses.length ?? 0}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 2-Column Split: Raw Input vs Segmented Clauses */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl flex flex-col overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E5E2D7] flex items-center justify-between">
                <span className="font-editorial text-sm font-semibold text-[#141413]">待处理合同原文</span>
                <span className="text-xs text-[#5E5C55] font-mono tabular-nums">
                  {editableText.length} 字符
                </span>
              </div>
              <textarea
                value={editableText}
                onChange={(e) => setEditableText(e.target.value)}
                rows={18}
                placeholder="可在此直接编辑合同文本，或插入测试噪声（如“第 1 页 / 共 3 页”）以验证清洗效果..."
                className="w-full flex-1 p-5 text-sm legal-prose text-[#141413] bg-[#FFFFFF] placeholder:text-[#87857D] focus:outline-none resize-none"
              />
            </div>

            <div className="lg:col-span-7 bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E5E2D7] flex items-center justify-between">
                <span className="font-editorial text-sm font-semibold text-[#141413]">
                  条款结构化切分结果（SQLite contract_clauses）
                </span>
                <span className="text-xs text-[#5E5C55] font-mono tabular-nums">
                  共 {detail?.clauses.length ?? 0} 条
                </span>
              </div>

              {!detail || detail.clauses.length === 0 ? (
                <div className="p-12 text-center text-sm text-[#5E5C55]">
                  当前合同尚未执行条款切分，请点击上方“执行清洗切分并入库”。
                </div>
              ) : (
                <div className="divide-y divide-[#E5E2D7] max-h-[540px] overflow-y-auto">
                  {detail.clauses.map((clause) => (
                    <div key={clause.id} className="px-5 py-4 hover:bg-[#EFECE3]/45 transition-colors">
                      <div className="flex items-center justify-between gap-2 text-xs text-[#5E5C55] mb-2">
                        <span className="font-semibold text-[#141413]">
                          <span className="font-mono text-[#C25E3C] mr-1">#{clause.clause_index}</span>
                          · {clause.heading}
                        </span>
                        <span className="font-mono tabular-nums shrink-0">
                          [{clause.start_offset}, {clause.end_offset}] · {clause.content.length} 字 ·{' '}
                          {clause.strategy === 'article' ? '条款结构' : '滑动窗口'}
                        </span>
                      </div>
                      <p className="text-sm legal-prose text-[#3D3D3A] whitespace-pre-wrap">
                        {clause.content}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Legal Knowledge Base CRUD & Vocabulary/Vector Index */}
      {subTab === 'knowledge' && (
        <div className="space-y-6">
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#3D3D3A]">
                <span>
                  知识库条文：
                  <strong className="font-mono tabular-nums text-[#141413] ml-1">
                    {knowledge.length}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-[#87857D]">·</span>
                <span>
                  词表规模：
                  <strong className="font-mono tabular-nums text-[#141413] ml-1">
                    {vocabStats?.vocabulary_size ?? 0}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-[#87857D]">·</span>
                <span>
                  已构建语义向量：
                  <strong className="font-mono tabular-nums text-[#C25E3C] ml-1">
                    {indexedCount} / {knowledge.length}
                  </strong>
                </span>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={syncingEmb}
                  onClick={handleSyncEmbeddings}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#141413] bg-[#EFECE3] border border-[#D4D0C3] hover:bg-[#E5E1D5] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#C25E3C] ${syncingEmb ? 'animate-spin' : ''}`} />
                  {syncingEmb ? '正在同步语义向量...' : '构建/同步语义向量索引'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] hover:bg-[#AD4F30] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  新增法律条文
                </button>
              </div>
            </div>

            {embMessage && (
              <div className="mt-4 p-3.5 text-xs text-[#2E6A46] bg-[#F0F6F2] border border-[#C4DCCB] rounded-lg">
                {embMessage}
              </div>
            )}
            {kbError && (
              <div className="mt-4 p-3.5 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-lg">
                {kbError}
              </div>
            )}

            {/* Add New Statute Form */}
            {showAddForm && (
              <form
                onSubmit={handleAddLaw}
                className="mt-5 pt-5 border-t border-[#E5E2D7] grid grid-cols-1 md:grid-cols-2 gap-3.5"
              >
                <input
                  required
                  value={newLaw.code}
                  onChange={(e) => setNewLaw({ ...newLaw, code: e.target.value })}
                  placeholder="唯一条文编号（如：民法典-第509条）"
                  className="px-3.5 py-2 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                />
                <input
                  required
                  value={newLaw.category}
                  onChange={(e) => setNewLaw({ ...newLaw, category: e.target.value })}
                  placeholder="法规分类（如：民法典·合同编）"
                  className="px-3.5 py-2 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                />
                <input
                  required
                  value={newLaw.title}
                  onChange={(e) => setNewLaw({ ...newLaw, title: e.target.value })}
                  placeholder="条文主旨标题"
                  className="px-3.5 py-2 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                />
                <input
                  value={newLaw.keywords}
                  onChange={(e) => setNewLaw({ ...newLaw, keywords: e.target.value })}
                  placeholder="核心检索关键词（逗号分隔）"
                  className="px-3.5 py-2 text-sm bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                />
                <textarea
                  required
                  rows={3}
                  value={newLaw.content}
                  onChange={(e) => setNewLaw({ ...newLaw, content: e.target.value })}
                  placeholder="输入权威法条或司法判例正文..."
                  className="md:col-span-2 px-3.5 py-2.5 text-sm legal-prose bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
                />
                <div className="md:col-span-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="px-3.5 py-2 text-xs font-medium text-[#3D3D3A] border border-[#D4D0C3] rounded-lg hover:bg-[#EFECE3] cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] cursor-pointer"
                  >
                    写入 SQLite 知识库
                  </button>
                </div>
              </form>
            )}

            {/* Corpus High-Frequency Legal Terms */}
            {vocabStats && vocabStats.top_terms.length > 0 && (
              <div className="mt-5 pt-5 border-t border-[#E5E2D7]">
                <div className="text-xs font-medium text-[#5E5C55] mb-2.5">
                  语料库倒排索引高频法律术语（TF / DF）
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#3D3D3A]">
                  {vocabStats.top_terms.slice(0, 12).map((t) => (
                    <span key={t.term}>
                      {t.term}
                      <span className="font-mono tabular-nums text-[#5E5C55] ml-1">
                        ({t.tf}/{t.df})
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Search & Table */}
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E5E2D7] flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 font-editorial text-base font-semibold text-[#141413]">
                <Database className="w-4 h-4 text-[#C25E3C]" />
                法条与类案语料明细表
              </div>
              <input
                type="search"
                value={kbSearch}
                onChange={(e) => setKbSearch(e.target.value)}
                placeholder="筛选条文编号、标题或关键词..."
                className="w-64 px-3.5 py-1.5 text-xs bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg text-[#141413] placeholder:text-[#87857D] focus:outline-none focus:border-[#C25E3C]"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-[#EFECE3]/70 border-b border-[#E5E2D7] text-xs font-semibold text-[#3D3D3A]">
                    <th className="py-3 px-5 w-44">条文编号与分类</th>
                    <th className="py-3 px-4 w-56">标题</th>
                    <th className="py-3 px-4">法条正文</th>
                    <th className="py-3 px-4 w-28 text-right">向量索引</th>
                    <th className="py-3 px-5 w-16 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2D7]">
                  {filteredKnowledge.map((item) => (
                    <tr key={item.id} className="hover:bg-[#EFECE3]/45 transition-colors">
                      <td className="py-3.5 px-5 align-top">
                        <div className="font-mono text-xs font-semibold text-[#C25E3C]">
                          {item.code}
                        </div>
                        <div className="text-xs text-[#5E5C55] mt-0.5">{item.category}</div>
                      </td>
                      <td className="py-3.5 px-4 align-top font-medium text-[#141413] text-xs">
                        {item.title}
                      </td>
                      <td className="py-3.5 px-4 align-top text-xs legal-prose text-[#3D3D3A]">
                        {item.content}
                      </td>
                      <td className="py-3.5 px-4 align-top text-right text-xs font-mono">
                        <span className={item.has_embedding ? 'text-[#2E6A46]' : 'text-[#5E5C55]'}>
                          {item.has_embedding ? '已向量化' : 'BM25就绪'}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 align-top text-right">
                        <button
                          type="button"
                          title="删除条文"
                          onClick={() => handleDeleteLaw(item.id)}
                          className="p-1 text-[#87857D] hover:text-[#B42318] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Normal & Boundary Tests */}
      {subTab === 'tests' && (
        <div className="space-y-5">
          <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-editorial text-base font-semibold text-[#141413]">
                文本清洗与条款切分质量校验集
              </h2>
              <p className="text-xs text-[#5E5C55] mt-1">
                自动校验标准条文结构切分、页码与控制符去噪、无条文编号自动滑窗回退及纯空白异常拦截。
              </p>
            </div>
            <button
              type="button"
              disabled={runningTests}
              onClick={handleRunTests}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#C25E3C] rounded-lg hover:bg-[#AD4F30] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              {runningTests ? '正在运行...' : '运行标准测试与边界验证'}
            </button>
          </div>

          {testMetrics && (
            <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl px-6 py-4 flex flex-wrap items-center gap-6 text-xs">
              <span>
                测试通过率：
                <strong className="font-mono tabular-nums text-[#2E6A46] text-sm ml-1">
                  {testMetrics.pass_rate}%
                </strong>
              </span>
              <span aria-hidden="true" className="text-[#87857D]">·</span>
              <span>
                平均切分耗时：
                <strong className="font-mono tabular-nums text-[#141413] text-sm ml-1">
                  {testMetrics.avg_latency_ms} ms
                </strong>
              </span>
              <span aria-hidden="true" className="text-[#87857D]">·</span>
              <span className="text-[#5E5C55]">测试结果已持久化写入 SQLite test_runs 表</span>
            </div>
          )}

          <TestResultsTable results={testResults} />
        </div>
      )}
    </div>
  );
}
