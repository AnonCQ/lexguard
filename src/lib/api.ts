import type {
  BatchPipelineItem,
  ContractClause,
  ContractSummary,
  DatabaseOverview,
  DocumentCenterOverview,
  EntityConflict,
  EntityType,
  ExtractedEntity,
  LegalKnowledgeItem,
  ReviewReport,
  RevisedContractRecord,
  RewriteStance,
  RiskClassification,
  RiskIndexBreakdown,
  RiskLevel,
  RiskRuleItem,
  RuleHit,
  TestCaseResult,
} from '../shared/types.ts';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof data?.error === 'string' && data.error.trim()
        ? data.error
        : `请求失败（HTTP ${res.status}）`;
    throw new Error(msg);
  }
  return data as T;
}

export interface ContractDetailPayload {
  contract: ContractSummary;
  clauses: ContractClause[];
  entities: ExtractedEntity[];
  entity_conflicts: EntityConflict[];
  classifications: RiskClassification[];
  rule_hits: RuleHit[];
  risk_index_breakdown: RiskIndexBreakdown;
  reports: ReviewReport[];
  report: ReviewReport | null;
  revisions: RevisedContractRecord[];
  latest_revision: RevisedContractRecord | null;
}

export const api = {
  // Contracts & Pipeline
  listContracts: () => requestJson<{ contracts: ContractSummary[] }>('/api/contracts'),

  createContract: (payload: {
    title: string;
    contract_type: string;
    raw_text: string;
    auto_analyze?: boolean;
  }) =>
    requestJson<{
      contract: ContractSummary;
      detail?: ContractDetailPayload;
      latency_ms?: number;
      auto_analyzed?: boolean;
    }>('/api/contracts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  parseContractFile: async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/contracts/parse-file', {
      method: 'POST',
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        typeof data?.error === 'string' && data.error.trim()
          ? data.error
          : `文件解析失败（HTTP ${res.status}）`
      );
    }
    return data as {
      text: string;
      file_type: string;
      char_count: number;
      filename: string;
      suggested_title: string;
    };
  },

  updateContract: (
    id: number,
    payload: { raw_text: string; title?: string; contract_type?: string }
  ) =>
    requestJson<{
      contract: ContractSummary;
      detail: ContractDetailPayload;
      clean_stats: Record<string, number>;
      latency_ms: number;
    }>(`/api/contracts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteContract: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/contracts/${id}`, { method: 'DELETE' }),

  getContractDetail: (id: number) =>
    requestJson<ContractDetailPayload>(`/api/contracts/${id}/detail`),

  runPipeline: (id: number) =>
    requestJson<ContractDetailPayload & { clean_stats: Record<string, number>; latency_ms: number }>(
      `/api/contracts/${id}/run-pipeline`,
      { method: 'POST' }
    ),

  runBatchPipeline: () =>
    requestJson<{ items: BatchPipelineItem[]; total_latency_ms: number }>(
      '/api/contracts/batch-pipeline',
      { method: 'POST' }
    ),

  // Custom Risk Rules & Policy Redlines
  listRules: () => requestJson<{ rules: RiskRuleItem[] }>('/api/rules'),

  createRule: (payload: {
    name: string;
    category: string;
    keywords: string | string[];
    risk_level: RiskLevel;
    advice: string;
    is_policy: boolean;
  }) =>
    requestJson<{ id: number; rules: RiskRuleItem[] }>('/api/rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateRule: (
    id: number,
    payload: Partial<{
      name: string;
      category: string;
      keywords: string | string[];
      risk_level: RiskLevel;
      advice: string;
      is_policy: boolean;
      enabled: boolean;
    }>
  ) =>
    requestJson<{ rules: RiskRuleItem[] }>(`/api/rules/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteRule: (id: number) =>
    requestJson<{ ok: boolean; rules: RiskRuleItem[] }>(`/api/rules/${id}`, {
      method: 'DELETE',
    }),

  exportRules: () =>
    requestJson<{
      exported_at: string;
      count: number;
      rules: Array<Omit<RiskRuleItem, 'id' | 'created_at'>>;
    }>('/api/rules/export'),

  importRules: (rules: unknown[]) =>
    requestJson<{ imported_count: number; rules: RiskRuleItem[] }>('/api/rules/import', {
      method: 'POST',
      body: JSON.stringify({ rules }),
    }),

  // Module 1: Knowledge Base & Corpus Segmentation
  getKnowledge: () =>
    requestJson<{
      items: LegalKnowledgeItem[];
      vocab_stats: {
        document_count: number;
        vocabulary_size: number;
        total_tokens: number;
        top_terms: Array<{ term: string; tf: number; df: number }>;
      };
    }>('/api/module1/knowledge'),

  addKnowledge: (payload: {
    code: string;
    category: string;
    title: string;
    content: string;
    keywords: string;
  }) =>
    requestJson<{ id: number; items: LegalKnowledgeItem[] }>('/api/module1/knowledge', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteKnowledge: (id: number) =>
    requestJson<{ ok: boolean; items: LegalKnowledgeItem[] }>(`/api/module1/knowledge/${id}`, {
      method: 'DELETE',
    }),

  segmentContract: (payload: {
    contract_id: number;
    strategy: 'article' | 'window';
    max_chunk_size: number;
    overlap: number;
    raw_text?: string;
  }) =>
    requestJson<{
      cleaned_text: string;
      clean_stats: {
        raw_length: number;
        cleaned_length: number;
        removed_chars: number;
        removed_control_chars: number;
        normalized_spaces: number;
        removed_page_markers: number;
      };
      clauses: ContractClause[];
      vocab_stats: {
        document_count: number;
        vocabulary_size: number;
        total_tokens: number;
        top_terms: Array<{ term: string; tf: number; df: number }>;
      };
    }>('/api/module1/segment', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  syncEmbeddings: () =>
    requestJson<{ indexed_count: number; total_count: number; model: string }>(
      '/api/module1/sync-embeddings',
      { method: 'POST' }
    ),

  runModule1Tests: () =>
    requestJson<{
      results: TestCaseResult[];
      metrics: { pass_rate: number; avg_latency_ms: number };
    }>('/api/module1/test', { method: 'POST' }),

  // Module 2: Legal NER
  extractEntities: (payload: {
    contract_id?: number;
    custom_text?: string;
    custom_dictionary?: Array<{ term: string; entity_type: EntityType }>;
  }) =>
    requestJson<{
      entities: ExtractedEntity[];
      conflicts: EntityConflict[];
      summary_by_type: Record<EntityType, number>;
    }>('/api/module2/extract', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  evaluateModule2: () =>
    requestJson<{
      metrics: {
        precision: number;
        recall: number;
        f1: number;
        tp: number;
        fp: number;
        fn: number;
        per_type: Array<{
          entity_type: EntityType;
          precision: number;
          recall: number;
          f1: number;
        }>;
      };
      test_cases: TestCaseResult[];
    }>('/api/module2/evaluate', { method: 'POST' }),

  // Module 3: Risk Classification
  classifyContract: (payload: {
    contract_id?: number;
    single_text?: string;
    high_risk_threshold: number;
    enable_negation_guard: boolean;
  }) =>
    requestJson<{
      classifications?: RiskClassification[];
      rule_hits?: RuleHit[];
      risk_index_breakdown?: RiskIndexBreakdown;
      single_result?: RiskClassification;
    }>('/api/module3/classify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  evaluateModule3: (payload: { high_risk_threshold: number; enable_negation_guard: boolean }) =>
    requestJson<{
      metrics: {
        train_size: number;
        eval_size: number;
        accuracy: number;
        macro_f1: number;
        per_class: Array<{
          category: string;
          precision: number;
          recall: number;
          f1: number;
        }>;
        confusion_matrix: Record<string, Record<string, number>>;
      };
      test_cases: TestCaseResult[];
    }>('/api/module3/evaluate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Module 4: Hybrid Retrieval
  retrieveKnowledge: (payload: {
    query: string;
    mode: 'bm25' | 'semantic' | 'hybrid';
    top_k: number;
    k1: number;
    b: number;
    rrf_alpha: number;
    custom_words?: string[];
  }) =>
    requestJson<{
      query: string;
      query_tokens: string[];
      mode: 'bm25' | 'semantic' | 'hybrid';
      semantic_backend: 'gemini-embedding' | 'tfidf-cosine';
      params: { topK: number; k1: number; b: number; rrfAlpha: number };
      hits: Array<{
        knowledge_id: number;
        code: string;
        category: string;
        title: string;
        content: string;
        bm25_score: number;
        semantic_score: number;
        rrf_score: number;
        matched_terms: string[];
        semantic_mode: 'gemini-embedding' | 'tfidf-cosine';
      }>;
      latency_ms: number;
      notice?: string;
    }>('/api/module4/retrieve', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  evaluateModule4: (payload: { k1: number; b: number; rrf_alpha: number }) =>
    requestJson<{
      metrics: {
        benchmark_queries: number;
        bm25: { recall_at_3: number; mrr_at_5: number };
        semantic: { recall_at_3: number; mrr_at_5: number };
        hybrid: { recall_at_3: number; mrr_at_5: number };
      };
      test_cases: TestCaseResult[];
    }>('/api/module4/evaluate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Module 5: RAG Review & Q&A
  generateRagReport: (payload: {
    contract_id: number;
    focus_level: 'all' | 'risk_only';
    top_laws_per_clause: number;
  }) =>
    requestJson<{ report: ReviewReport }>('/api/module5/generate-report', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  askRagQuestion: (payload: {
    contract_id: number;
    question: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
  }) =>
    requestJson<{
      answer: string;
      cited_laws: Array<{ code: string; title: string; content: string }>;
      model: string;
    }>('/api/module5/qa', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteReport: (reportId: number) =>
    requestJson<{ ok: boolean }>(`/api/module5/reports/${reportId}`, {
      method: 'DELETE',
    }),

  exportReportMarkdown: (contractId: number, reportId?: number) =>
    requestJson<{ markdown: string; filename: string }>(
      reportId
        ? `/api/module5/export/${contractId}?reportId=${reportId}`
        : `/api/module5/export/${contractId}`
    ),

  getReportDocxUrl: (reportId: number) => `/api/module5/export-docx/${reportId}`,

  rewriteContract: (payload: { contract_id: number; stance: RewriteStance }) =>
    requestJson<{ revision: RevisedContractRecord }>('/api/module5/rewrite-contract', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteRevision: (revisionId: number) =>
    requestJson<{ ok: boolean }>(`/api/module5/revisions/${revisionId}`, {
      method: 'DELETE',
    }),

  getRevisedDocxUrl: (revisionId: number, mode: 'clean' | 'compare' = 'clean') =>
    mode === 'compare'
      ? `/api/module5/export-revised-docx/${revisionId}?mode=compare`
      : `/api/module5/export-revised-docx/${revisionId}`,

  exportRevisedText: (revisionId: number) =>
    requestJson<{ text: string; filename: string }>(
      `/api/module5/export-revised-text/${revisionId}`
    ),

  saveRevisionAsContract: (revisionId: number) =>
    requestJson<{
      contract: ContractSummary;
      detail: ContractDetailPayload;
      risk_index: number;
    }>(`/api/module5/revisions/${revisionId}/save-as-contract`, {
      method: 'POST',
    }),

  runModule5Tests: (contractId?: number) =>
    requestJson<{
      results: TestCaseResult[];
      metrics: { pass_rate: number; grounding_rate: number; model: string };
    }>('/api/module5/test', {
      method: 'POST',
      body: JSON.stringify({ contract_id: contractId }),
    }),

  // Database & Document Center
  getDatabaseOverview: () => requestJson<DatabaseOverview>('/api/database/overview'),
  getDocumentCenter: () => requestJson<DocumentCenterOverview>('/api/documents/overview'),
};
