export type ModuleId =
  | 'home'
  | 'overview'
  | 'module2'
  | 'module3'
  | 'module4'
  | 'module5'
  | 'database';

export type EntityType = 'PARTY' | 'MONEY' | 'DATE' | 'PENALTY' | 'COURT' | 'LAW_REF';

export type RiskLevel = 'HIGH' | 'MEDIUM' | 'LOW';

export type RiskCategory =
  | '单方解约霸王条款'
  | '违约责任失衡'
  | '知识产权归属陷阱'
  | '付款与押金风险'
  | '管辖与争议不利'
  | '合规正常条款';

export interface LegalKnowledgeItem {
  id: number;
  code: string;
  category: string;
  title: string;
  content: string;
  keywords: string[];
  has_embedding: boolean;
  created_at: string;
}

export interface RiskRuleItem {
  id: number;
  name: string;
  category: string;
  keywords: string[];
  risk_level: RiskLevel;
  advice: string;
  is_policy: boolean;
  enabled: boolean;
  created_at: string;
}

export interface RuleHit {
  rule_id: number;
  rule_name: string;
  category: string;
  risk_level: RiskLevel;
  is_policy: boolean;
  matched_keywords: string[];
  matched_clause_indices: number[];
  advice: string;
}

export interface RiskIndexBreakdown {
  score: number; // 0 - 100
  level: RiskLevel;
  classifier_score: number;
  rule_score: number;
  policy_penalty: number;
  high_clause_count: number;
  medium_clause_count: number;
  rule_hit_count: number;
  policy_conflict_count: number;
}

export interface ContractSummary {
  id: number;
  title: string;
  contract_type: string;
  raw_text: string;
  cleaned_text: string;
  clause_count: number;
  entity_count: number;
  high_risk_count: number;
  medium_risk_count: number;
  report_count: number;
  revision_count?: number;
  has_report: boolean;
  risk_index: number;
  risk_level: RiskLevel;
  created_at: string;
  updated_at: string;
}

export interface ContractClause {
  id: number;
  contract_id: number;
  clause_index: number;
  heading: string;
  content: string;
  start_offset: number;
  end_offset: number;
  strategy: string;
}

export interface ExtractedEntity {
  id?: number;
  contract_id: number;
  clause_id?: number | null;
  entity_type: EntityType;
  entity_text: string;
  normalized_value?: string;
  start_offset: number;
  end_offset: number;
  confidence: number;
  source: string;
}

export interface EntityConflict {
  severity: 'WARNING' | 'ERROR';
  title: string;
  detail: string;
  related_entities: string[];
}

export interface FeatureWeight {
  term: string;
  weight: number;
  polarity: 'risk' | 'safe';
}

export interface RiskClassification {
  id?: number;
  contract_id: number;
  clause_id: number;
  clause_index?: number;
  clause_heading?: string;
  clause_content?: string;
  risk_category: RiskCategory;
  risk_level: RiskLevel;
  confidence: number;
  probabilities: Record<RiskCategory, number>;
  top_features: FeatureWeight[];
  negation_adjusted: boolean;
}

export interface RetrievalHit {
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
}

export interface ReviewItemFinding {
  clause_index: number;
  clause_heading: string;
  risk_level: RiskLevel;
  risk_category: string;
  issue_analysis: string;
  cited_law_codes: string[];
  original_excerpt: string;
  suggested_rewrite: string;
  negotiation_tip: string;
}

export interface ReviewReport {
  id?: number;
  contract_id: number;
  overall_risk: RiskLevel;
  executive_summary: string;
  findings: ReviewItemFinding[];
  cited_laws: Array<{
    code: string;
    title: string;
    content: string;
    category: string;
  }>;
  model_name: string;
  created_at: string;
}

export type RewriteStance = 'balanced' | 'protective' | 'minimal';

export interface ContractRevisionChange {
  clause_heading: string;
  change_reason: string;
  original_text: string;
  revised_text: string;
}

export interface RevisedContractRecord {
  id: number;
  contract_id: number;
  stance: RewriteStance;
  revised_title: string;
  summary_of_changes: string;
  revised_text: string;
  changes: ContractRevisionChange[];
  created_at: string;
}

export interface BatchPipelineItem {
  contract_id: number;
  title: string;
  contract_type: string;
  clause_count: number;
  entity_count: number;
  conflict_count: number;
  high_risk_count: number;
  medium_risk_count: number;
  rule_hit_count: number;
  policy_conflict_count: number;
  risk_index: number;
  risk_level: RiskLevel;
  latency_ms: number;
}

export interface TestCaseResult {
  case_name: string;
  case_type: 'normal' | 'boundary' | 'abnormal';
  input_preview: string;
  expected: string;
  actual: string;
  passed: boolean;
  latency_ms: number;
}

export interface TestRunRecord {
  id: number;
  module_id: string;
  run_type: string;
  summary: string;
  metrics_json: string;
  passed_count: number;
  total_count: number;
  created_at: string;
}

export interface DatabaseOverview {
  db_path: string;
  tables: Array<{
    name: string;
    label: string;
    row_count: number;
    columns: string[];
  }>;
  recent_test_runs: TestRunRecord[];
}

export interface DocumentCenterRevisionItem {
  id: number;
  contract_id: number;
  contract_title: string;
  contract_type: string;
  stance: RewriteStance;
  revised_title: string;
  summary_of_changes: string;
  change_count: number;
  created_at: string;
}

export interface DocumentCenterReportItem {
  id: number;
  contract_id: number;
  contract_title: string;
  contract_type: string;
  overall_risk: RiskLevel;
  executive_summary: string;
  finding_count: number;
  cited_law_count: number;
  created_at: string;
}

export interface DocumentCenterOverview {
  contracts: ContractSummary[];
  revisions: DocumentCenterRevisionItem[];
  reports: DocumentCenterReportItem[];
}
