import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import {
  SEED_CONTRACTS,
  SEED_LEGAL_KNOWLEDGE,
  SEED_RISK_RULES,
} from './seedData.ts';
import { detectEntityConflicts, extractLegalEntities } from './nlp/module2_ner.ts';
import { computeContractRiskIndex, evaluateRiskRules } from './nlp/riskRules.ts';
import type {
  ContractClause,
  ContractSummary,
  DatabaseOverview,
  DocumentCenterOverview,
  DocumentCenterReportItem,
  DocumentCenterRevisionItem,
  ExtractedEntity,
  LegalKnowledgeItem,
  ReviewReport,
  RevisedContractRecord,
  RewriteStance,
  RiskClassification,
  RiskRuleItem,
  TestRunRecord,
} from '../src/shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const DB_PATH = path.join(DATA_DIR, 'legal_nlp.db');

let dbInstance: Database.Database | null = null;

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS legal_knowledge (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      keywords_json TEXT NOT NULL DEFAULT '[]',
      embedding_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS risk_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      keywords_json TEXT NOT NULL DEFAULT '[]',
      risk_level TEXT NOT NULL DEFAULT 'HIGH',
      advice TEXT NOT NULL,
      is_policy INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS contracts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      contract_type TEXT NOT NULL DEFAULT '通用合同',
      raw_text TEXT NOT NULL,
      cleaned_text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS contract_clauses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      clause_index INTEGER NOT NULL,
      heading TEXT NOT NULL,
      content TEXT NOT NULL,
      start_offset INTEGER NOT NULL DEFAULT 0,
      end_offset INTEGER NOT NULL DEFAULT 0,
      strategy TEXT NOT NULL DEFAULT 'article',
      FOREIGN KEY (contract_id) REFERENCES contracts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS extracted_entities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      clause_id INTEGER,
      entity_type TEXT NOT NULL,
      entity_text TEXT NOT NULL,
      normalized_value TEXT,
      start_offset INTEGER NOT NULL DEFAULT 0,
      end_offset INTEGER NOT NULL DEFAULT 0,
      confidence REAL NOT NULL DEFAULT 0.9,
      source TEXT NOT NULL DEFAULT 'rule-dict',
      FOREIGN KEY (contract_id) REFERENCES contracts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS risk_classifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      clause_id INTEGER NOT NULL,
      risk_category TEXT NOT NULL,
      risk_level TEXT NOT NULL,
      confidence REAL NOT NULL,
      probabilities_json TEXT NOT NULL,
      top_features_json TEXT NOT NULL,
      negation_adjusted INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (contract_id) REFERENCES contracts(id) ON DELETE CASCADE,
      FOREIGN KEY (clause_id) REFERENCES contract_clauses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS review_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      overall_risk TEXT NOT NULL,
      executive_summary TEXT NOT NULL,
      findings_json TEXT NOT NULL,
      cited_laws_json TEXT NOT NULL,
      model_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (contract_id) REFERENCES contracts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS revised_contracts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      stance TEXT NOT NULL DEFAULT 'balanced',
      revised_title TEXT NOT NULL,
      summary_of_changes TEXT NOT NULL,
      revised_text TEXT NOT NULL,
      changes_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (contract_id) REFERENCES contracts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS test_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      module_id TEXT NOT NULL,
      run_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      metrics_json TEXT NOT NULL,
      passed_count INTEGER NOT NULL DEFAULT 0,
      total_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );
  `);

  dbInstance = db;
  seedInitialData(db);
  return db;
}

function seedInitialData(db: Database.Database): void {
  // Insert any missing seed laws (so existing DBs automatically receive new corporate policy entries)
  const insertLaw = db.prepare(`
    INSERT OR IGNORE INTO legal_knowledge (code, category, title, content, keywords_json)
    VALUES (?, ?, ?, ?, ?)
  `);
  const txLaws = db.transaction(() => {
    for (const law of SEED_LEGAL_KNOWLEDGE) {
      insertLaw.run(law.code, law.category, law.title, law.content, JSON.stringify(law.keywords));
    }
  });
  txLaws();

  // Idempotently insert any missing seed risk rules & corporate policy redlines
  const insertRule = db.prepare(`
    INSERT OR IGNORE INTO risk_rules (name, category, keywords_json, risk_level, advice, is_policy, enabled)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `);
  const txRules = db.transaction(() => {
    for (const r of SEED_RISK_RULES) {
      insertRule.run(
        r.name,
        r.category,
        JSON.stringify(r.keywords),
        r.risk_level,
        r.advice,
        r.is_policy ? 1 : 0
      );
    }
  });
  txRules();

  // Normalize legacy onboarding contract category label & title for existing database rows
  db.prepare(
    `UPDATE contracts SET contract_type = '正式入职合同' WHERE contract_type = '劳动与竞业协议'`
  ).run();
  db.prepare(
    `UPDATE contracts SET title = '北京市住宅房屋租赁合同' WHERE title = '北京市住宅房屋租赁合同（示范待审件）'`
  ).run();

  // Idempotently insert any missing built-in showcase contracts (covering all 6 core scenarios)
  const findByTitle = db.prepare('SELECT id FROM contracts WHERE title = ? LIMIT 1');
  const insertContract = db.prepare(`
    INSERT INTO contracts (title, contract_type, raw_text, cleaned_text)
    VALUES (?, ?, ?, ?)
  `);
  const txContracts = db.transaction(() => {
    for (const c of SEED_CONTRACTS) {
      const exists = findByTitle.get(c.title) as { id: number } | undefined;
      if (!exists) {
        insertContract.run(c.title, c.contract_type, c.raw_text, c.raw_text.trim());
      }
    }
  });
  txContracts();
}

export function listRiskRules(): RiskRuleItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, name, category, keywords_json, risk_level, advice, is_policy, enabled, created_at
       FROM risk_rules
       ORDER BY is_policy DESC, id ASC`
    )
    .all() as Array<{
    id: number;
    name: string;
    category: string;
    keywords_json: string;
    risk_level: RiskRuleItem['risk_level'];
    advice: string;
    is_policy: number;
    enabled: number;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category,
    keywords: safeJsonParse<string[]>(r.keywords_json, []),
    risk_level: r.risk_level,
    advice: r.advice,
    is_policy: Boolean(r.is_policy),
    enabled: Boolean(r.enabled),
    created_at: r.created_at,
  }));
}

export function listLegalKnowledge(): LegalKnowledgeItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, code, category, title, content, keywords_json,
              CASE WHEN embedding_json IS NOT NULL AND length(embedding_json) > 2 THEN 1 ELSE 0 END AS has_embedding,
              created_at
       FROM legal_knowledge
       ORDER BY id ASC`
    )
    .all() as Array<{
    id: number;
    code: string;
    category: string;
    title: string;
    content: string;
    keywords_json: string;
    has_embedding: number;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    category: r.category,
    title: r.title,
    content: r.content,
    keywords: safeJsonParse<string[]>(r.keywords_json, []),
    has_embedding: Boolean(r.has_embedding),
    created_at: r.created_at,
  }));
}

export function listLegalKnowledgeWithEmbeddings(): Array<
  LegalKnowledgeItem & { embedding: number[] | null }
> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, code, category, title, content, keywords_json, embedding_json, created_at
       FROM legal_knowledge ORDER BY id ASC`
    )
    .all() as Array<{
    id: number;
    code: string;
    category: string;
    title: string;
    content: string;
    keywords_json: string;
    embedding_json: string | null;
    created_at: string;
  }>;

  return rows.map((r) => {
    const emb = r.embedding_json ? safeJsonParse<number[] | null>(r.embedding_json, null) : null;
    return {
      id: r.id,
      code: r.code,
      category: r.category,
      title: r.title,
      content: r.content,
      keywords: safeJsonParse<string[]>(r.keywords_json, []),
      has_embedding: Array.isArray(emb) && emb.length > 0,
      embedding: emb,
      created_at: r.created_at,
    };
  });
}

interface ContractSummaryDbRow {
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
  revision_count: number;
  created_at: string;
  updated_at: string;
}

const CONTRACT_SUMMARY_SELECT = `
  SELECT c.id, c.title, c.contract_type, c.raw_text, c.cleaned_text, c.created_at, c.updated_at,
         (SELECT COUNT(*) FROM contract_clauses cc WHERE cc.contract_id = c.id) AS clause_count,
         (SELECT COUNT(*) FROM extracted_entities ee WHERE ee.contract_id = c.id) AS entity_count,
         (SELECT COUNT(*) FROM risk_classifications rc WHERE rc.contract_id = c.id AND rc.risk_level = 'HIGH') AS high_risk_count,
         (SELECT COUNT(*) FROM risk_classifications rc WHERE rc.contract_id = c.id AND rc.risk_level = 'MEDIUM') AS medium_risk_count,
         (SELECT COUNT(*) FROM review_reports rr WHERE rr.contract_id = c.id) AS report_count,
         (SELECT COUNT(*) FROM revised_contracts rv WHERE rv.contract_id = c.id) AS revision_count
  FROM contracts c
`;

function buildContractSummaryRow(r: ContractSummaryDbRow, rules: RiskRuleItem[]): ContractSummary {
  const fullText = r.cleaned_text || r.raw_text;
  const clauses = getClausesByContract(r.id);
  const classifications = getClassificationsByContract(r.id);
  const storedEntities = getEntitiesByContract(r.id);
  const entityConflicts =
    storedEntities.length > 0
      ? detectEntityConflicts(fullText, storedEntities)
      : extractLegalEntities(r.id, fullText, clauses).conflicts;
  const ruleHits = evaluateRiskRules(fullText, clauses, rules);
  const breakdown = computeContractRiskIndex({
    classifications,
    ruleHits,
    entityConflicts,
    totalRulesCount: rules.filter((x) => x.enabled).length,
  });

  return {
    id: r.id,
    title: r.title,
    contract_type: r.contract_type,
    raw_text: r.raw_text,
    cleaned_text: r.cleaned_text,
    clause_count: r.clause_count,
    entity_count: r.entity_count,
    high_risk_count: r.high_risk_count,
    medium_risk_count: r.medium_risk_count,
    report_count: r.report_count,
    revision_count: r.revision_count,
    has_report: r.report_count > 0,
    risk_index: breakdown.score,
    risk_level: breakdown.level,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function listContracts(): ContractSummary[] {
  const db = getDb();
  const rules = listRiskRules();
  const rows = db
    .prepare(`${CONTRACT_SUMMARY_SELECT} ORDER BY c.id ASC`)
    .all() as ContractSummaryDbRow[];

  return rows.map((r) => buildContractSummaryRow(r, rules));
}

export function getContractById(id: number): ContractSummary | null {
  const db = getDb();
  const row = db
    .prepare(`${CONTRACT_SUMMARY_SELECT} WHERE c.id = ? LIMIT 1`)
    .get(id) as ContractSummaryDbRow | undefined;
  if (!row) return null;
  const rules = listRiskRules();
  return buildContractSummaryRow(row, rules);
}

export function getClausesByContract(contractId: number): ContractClause[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT id, contract_id, clause_index, heading, content, start_offset, end_offset, strategy
       FROM contract_clauses WHERE contract_id = ? ORDER BY clause_index ASC`
    )
    .all(contractId) as ContractClause[];
}

export function getEntitiesByContract(contractId: number): ExtractedEntity[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT id, contract_id, clause_id, entity_type, entity_text, normalized_value,
              start_offset, end_offset, confidence, source
       FROM extracted_entities WHERE contract_id = ? ORDER BY start_offset ASC`
    )
    .all(contractId) as ExtractedEntity[];
}

export function getClassificationsByContract(contractId: number): RiskClassification[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT rc.id, rc.contract_id, rc.clause_id, rc.risk_category, rc.risk_level,
              rc.confidence, rc.probabilities_json, rc.top_features_json, rc.negation_adjusted,
              cc.clause_index, cc.heading AS clause_heading, cc.content AS clause_content
       FROM risk_classifications rc
       JOIN contract_clauses cc ON cc.id = rc.clause_id
       WHERE rc.contract_id = ?
       ORDER BY cc.clause_index ASC`
    )
    .all(contractId) as Array<{
    id: number;
    contract_id: number;
    clause_id: number;
    risk_category: RiskClassification['risk_category'];
    risk_level: RiskClassification['risk_level'];
    confidence: number;
    probabilities_json: string;
    top_features_json: string;
    negation_adjusted: number;
    clause_index: number;
    clause_heading: string;
    clause_content: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    contract_id: r.contract_id,
    clause_id: r.clause_id,
    clause_index: r.clause_index,
    clause_heading: r.clause_heading,
    clause_content: r.clause_content,
    risk_category: r.risk_category,
    risk_level: r.risk_level,
    confidence: r.confidence,
    probabilities: safeJsonParse(r.probabilities_json, {} as RiskClassification['probabilities']),
    top_features: safeJsonParse(r.top_features_json, []),
    negation_adjusted: Boolean(r.negation_adjusted),
  }));
}

function mapReportRow(row: {
  id: number;
  contract_id: number;
  overall_risk: ReviewReport['overall_risk'];
  executive_summary: string;
  findings_json: string;
  cited_laws_json: string;
  model_name: string;
  created_at: string;
}): ReviewReport {
  return {
    id: row.id,
    contract_id: row.contract_id,
    overall_risk: row.overall_risk,
    executive_summary: row.executive_summary,
    findings: safeJsonParse(row.findings_json, []),
    cited_laws: safeJsonParse(row.cited_laws_json, []),
    model_name: row.model_name,
    created_at: row.created_at,
  };
}

export function listReviewReportsByContract(contractId: number): ReviewReport[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, contract_id, overall_risk, executive_summary, findings_json, cited_laws_json, model_name, created_at
       FROM review_reports
       WHERE contract_id = ?
       ORDER BY id DESC`
    )
    .all(contractId) as Array<{
    id: number;
    contract_id: number;
    overall_risk: ReviewReport['overall_risk'];
    executive_summary: string;
    findings_json: string;
    cited_laws_json: string;
    model_name: string;
    created_at: string;
  }>;

  return rows.map(mapReportRow);
}

export function getReviewReportById(reportId: number): ReviewReport | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, contract_id, overall_risk, executive_summary, findings_json, cited_laws_json, model_name, created_at
       FROM review_reports
       WHERE id = ?`
    )
    .get(reportId) as
    | {
        id: number;
        contract_id: number;
        overall_risk: ReviewReport['overall_risk'];
        executive_summary: string;
        findings_json: string;
        cited_laws_json: string;
        model_name: string;
        created_at: string;
      }
    | undefined;

  return row ? mapReportRow(row) : null;
}

export function getLatestReviewReport(contractId: number): ReviewReport | null {
  const list = listReviewReportsByContract(contractId);
  return list[0] ?? null;
}

function mapRevisionRow(row: {
  id: number;
  contract_id: number;
  stance: string;
  revised_title: string;
  summary_of_changes: string;
  revised_text: string;
  changes_json: string;
  created_at: string;
}): RevisedContractRecord {
  const stance: RewriteStance =
    row.stance === 'protective' || row.stance === 'minimal' ? row.stance : 'balanced';
  return {
    id: row.id,
    contract_id: row.contract_id,
    stance,
    revised_title: row.revised_title,
    summary_of_changes: row.summary_of_changes,
    revised_text: row.revised_text,
    changes: safeJsonParse(row.changes_json, []),
    created_at: row.created_at,
  };
}

export function listRevisedContractsByContract(contractId: number): RevisedContractRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, contract_id, stance, revised_title, summary_of_changes, revised_text, changes_json, created_at
       FROM revised_contracts
       WHERE contract_id = ?
       ORDER BY id DESC`
    )
    .all(contractId) as Array<{
    id: number;
    contract_id: number;
    stance: string;
    revised_title: string;
    summary_of_changes: string;
    revised_text: string;
    changes_json: string;
    created_at: string;
  }>;

  return rows.map(mapRevisionRow);
}

export function getRevisedContractById(revisionId: number): RevisedContractRecord | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, contract_id, stance, revised_title, summary_of_changes, revised_text, changes_json, created_at
       FROM revised_contracts
       WHERE id = ?`
    )
    .get(revisionId) as
    | {
        id: number;
        contract_id: number;
        stance: string;
        revised_title: string;
        summary_of_changes: string;
        revised_text: string;
        changes_json: string;
        created_at: string;
      }
    | undefined;

  return row ? mapRevisionRow(row) : null;
}

export function saveTestRun(
  moduleId: string,
  runType: string,
  summary: string,
  metrics: Record<string, unknown>,
  passedCount: number,
  totalCount: number
): TestRunRecord {
  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO test_runs (module_id, run_type, summary, metrics_json, passed_count, total_count)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(moduleId, runType, summary, JSON.stringify(metrics), passedCount, totalCount);

  return db
    .prepare('SELECT * FROM test_runs WHERE id = ?')
    .get(info.lastInsertRowid) as TestRunRecord;
}

export function getDatabaseOverview(): DatabaseOverview {
  const db = getDb();
  const tableSpecs = [
    { name: 'legal_knowledge', label: '法律条文、类案与企业制度知识库' },
    { name: 'risk_rules', label: '自定义风险规则与内控红线表' },
    { name: 'contracts', label: '合同主表' },
    { name: 'contract_clauses', label: '合同条款切分表' },
    { name: 'extracted_entities', label: '命名实体识别结果表' },
    { name: 'risk_classifications', label: '条款风险分类评估表' },
    { name: 'review_reports', label: '合同审查历史报告表' },
    { name: 'revised_contracts', label: '改写修订合同归档表' },
    { name: 'test_runs', label: '引擎质量基准与测试记录表' },
  ];

  const tables = tableSpecs.map((spec) => {
    const cnt = db.prepare(`SELECT COUNT(*) AS cnt FROM ${spec.name}`).get() as { cnt: number };
    const cols = db.prepare(`PRAGMA table_info(${spec.name})`).all() as Array<{ name: string }>;
    return {
      name: spec.name,
      label: spec.label,
      row_count: cnt.cnt,
      columns: cols.map((c) => c.name),
    };
  });

  const recentTestRuns = db
    .prepare('SELECT * FROM test_runs ORDER BY id DESC LIMIT 20')
    .all() as TestRunRecord[];

  return {
    db_path: 'data/legal_nlp.db',
    tables,
    recent_test_runs: recentTestRuns,
  };
}

export function getDocumentCenterOverview(): DocumentCenterOverview {
  const db = getDb();
  const contracts = listContracts();

  const revRows = db
    .prepare(
      `SELECT r.id, r.contract_id, c.title AS contract_title, c.contract_type,
              r.stance, r.revised_title, r.summary_of_changes, r.changes_json, r.created_at
       FROM revised_contracts r
       JOIN contracts c ON c.id = r.contract_id
       ORDER BY r.id DESC`
    )
    .all() as Array<{
    id: number;
    contract_id: number;
    contract_title: string;
    contract_type: string;
    stance: string;
    revised_title: string;
    summary_of_changes: string;
    changes_json: string;
    created_at: string;
  }>;

  const revisions: DocumentCenterRevisionItem[] = revRows.map((r) => {
    const stance: RewriteStance =
      r.stance === 'protective' || r.stance === 'minimal' ? r.stance : 'balanced';
    const changes = safeJsonParse<unknown[]>(r.changes_json, []);
    return {
      id: r.id,
      contract_id: r.contract_id,
      contract_title: r.contract_title,
      contract_type: r.contract_type,
      stance,
      revised_title: r.revised_title,
      summary_of_changes: r.summary_of_changes,
      change_count: Array.isArray(changes) ? changes.length : 0,
      created_at: r.created_at,
    };
  });

  const repRows = db
    .prepare(
      `SELECT r.id, r.contract_id, c.title AS contract_title, c.contract_type,
              r.overall_risk, r.executive_summary, r.findings_json, r.cited_laws_json, r.created_at
       FROM review_reports r
       JOIN contracts c ON c.id = r.contract_id
       ORDER BY r.id DESC`
    )
    .all() as Array<{
    id: number;
    contract_id: number;
    contract_title: string;
    contract_type: string;
    overall_risk: ReviewReport['overall_risk'];
    executive_summary: string;
    findings_json: string;
    cited_laws_json: string;
    created_at: string;
  }>;

  const reports: DocumentCenterReportItem[] = repRows.map((r) => {
    const findings = safeJsonParse<unknown[]>(r.findings_json, []);
    const citedLaws = safeJsonParse<unknown[]>(r.cited_laws_json, []);
    return {
      id: r.id,
      contract_id: r.contract_id,
      contract_title: r.contract_title,
      contract_type: r.contract_type,
      overall_risk: r.overall_risk,
      executive_summary: r.executive_summary,
      finding_count: Array.isArray(findings) ? findings.length : 0,
      cited_law_count: Array.isArray(citedLaws) ? citedLaws.length : 0,
      created_at: r.created_at,
    };
  });

  return { contracts, revisions, reports };
}

export function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
