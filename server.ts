import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  getClassificationsByContract,
  getClausesByContract,
  getContractById,
  getDatabaseOverview,
  getDb,
  getDocumentCenterOverview,
  getEntitiesByContract,
  getLatestReviewReport,
  getReviewReportById,
  getRevisedContractById,
  listContracts,
  listLegalKnowledge,
  listReviewReportsByContract,
  listRevisedContractsByContract,
  listRiskRules,
  saveTestRun,
} from './server/db.ts';
import {
  buildReviewReportDocx,
  buildRevisedContractDocx,
  parseUploadedContractFile,
} from './server/nlp/docService.ts';
import {
  buildCorpusVocabularyStats,
  cleanContractText,
  runModule1Tests,
  segmentContractClauses,
} from './server/nlp/module1_corpus.ts';
import {
  detectEntityConflicts,
  evaluateModule2Ner,
  extractLegalEntities,
} from './server/nlp/module2_ner.ts';
import {
  classifyClauseRisk,
  evaluateModule3Classifier,
} from './server/nlp/module3_classifier.ts';
import {
  evaluateModule4Retrieval,
  retrieveLegalKnowledge,
  syncKnowledgeEmbeddings,
} from './server/nlp/module4_retrieval.ts';
import {
  askContractRagQuestion,
  formatReportAsMarkdown,
  generateRagContractReview,
  rewriteFullContract,
  runModule5Tests,
} from './server/nlp/module5_rag.ts';
import { computeContractRiskIndex, evaluateRiskRules } from './server/nlp/riskRules.ts';
import type { BatchPipelineItem, EntityType, RewriteStance, RiskLevel } from './src/shared/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const VALID_ENTITY_TYPES = new Set<EntityType>([
  'PARTY',
  'MONEY',
  'DATE',
  'PENALTY',
  'COURT',
  'LAW_REF',
]);
const VALID_RISK_LEVELS = new Set<RiskLevel>(['HIGH', 'MEDIUM', 'LOW']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max contract upload
});

function parseKeywordsInput(input: unknown): string[] {
  if (Array.isArray(input)) {
    return Array.from(
      new Set(input.map((k) => String(k ?? '').trim()).filter((k) => k.length >= 2))
    ).slice(0, 30);
  }
  return Array.from(
    new Set(
      String(input ?? '')
        .split(/[,，、;\n]+/)
        .map((k) => k.trim())
        .filter((k) => k.length >= 2)
    )
  ).slice(0, 30);
}

function buildContractRiskSnapshot(contractId: number) {
  const contract = getContractById(contractId);
  if (!contract) return null;
  const clauses = getClausesByContract(contractId);
  const entities = getEntitiesByContract(contractId);
  const classifications = getClassificationsByContract(contractId);
  const reports = listReviewReportsByContract(contractId);
  const revisions = listRevisedContractsByContract(contractId);
  const fullText = contract.cleaned_text || contract.raw_text;
  const entityConflicts =
    entities.length > 0
      ? detectEntityConflicts(fullText, entities)
      : extractLegalEntities(contractId, fullText, clauses).conflicts;
  const rules = listRiskRules();
  const ruleHits = evaluateRiskRules(fullText, clauses, rules);
  const riskIndexBreakdown = computeContractRiskIndex({
    classifications,
    ruleHits,
    entityConflicts,
    totalRulesCount: rules.filter((r) => r.enabled).length,
  });

  return {
    contract,
    clauses,
    entities,
    entity_conflicts: entityConflicts,
    classifications,
    rule_hits: ruleHits,
    risk_index_breakdown: riskIndexBreakdown,
    reports,
    report: reports[0] ?? null,
    revisions,
    latest_revision: revisions[0] ?? null,
  };
}

function runClassicalPipelineForContract(id: number) {
  const t0 = performance.now();
  const contract = getContractById(id);
  if (!contract) {
    throw new Error('未找到指定合同。');
  }

  const db = getDb();
  const { cleanedText, stats } = cleanContractText(contract.raw_text);
  const segmented = segmentContractClauses(cleanedText, {
    strategy: 'article',
    maxChunkSize: 380,
    overlap: 40,
  });

  const tx1 = db.transaction(() => {
    db.prepare(`UPDATE contracts SET cleaned_text = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`).run(
      cleanedText,
      id
    );
    db.prepare('DELETE FROM contract_clauses WHERE contract_id = ?').run(id);
    const ins = db.prepare(
      `INSERT INTO contract_clauses (contract_id, clause_index, heading, content, start_offset, end_offset, strategy)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const c of segmented) {
      ins.run(id, c.clause_index, c.heading, c.content, c.start_offset, c.end_offset, c.strategy);
    }
  });
  tx1();

  const clauses = getClausesByContract(id);

  // Module 2: Legal NER
  const nerRes = extractLegalEntities(id, cleanedText, clauses);
  const tx2 = db.transaction(() => {
    db.prepare('DELETE FROM extracted_entities WHERE contract_id = ?').run(id);
    const ins = db.prepare(
      `INSERT INTO extracted_entities (contract_id, clause_id, entity_type, entity_text, normalized_value, start_offset, end_offset, confidence, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const e of nerRes.entities) {
      ins.run(
        id,
        e.clause_id ?? null,
        e.entity_type,
        e.entity_text,
        e.normalized_value ?? null,
        e.start_offset,
        e.end_offset,
        e.confidence,
        e.source
      );
    }
  });
  tx2();

  // Module 3: Risk Classification
  const tx3 = db.transaction(() => {
    db.prepare('DELETE FROM risk_classifications WHERE contract_id = ?').run(id);
    const ins = db.prepare(
      `INSERT INTO risk_classifications (contract_id, clause_id, risk_category, risk_level, confidence, probabilities_json, top_features_json, negation_adjusted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const clause of clauses) {
      const cls = classifyClauseRisk(id, clause.id, clause.content);
      ins.run(
        id,
        clause.id,
        cls.risk_category,
        cls.risk_level,
        cls.confidence,
        JSON.stringify(cls.probabilities),
        JSON.stringify(cls.top_features),
        cls.negation_adjusted ? 1 : 0
      );
    }
  });
  tx3();

  const snapshot = buildContractRiskSnapshot(id)!;
  const latencyMs = Number((performance.now() - t0).toFixed(2));
  return {
    ...snapshot,
    clean_stats: stats,
    latency_ms: latencyMs,
  };
}

async function createApp() {
  // Initialize SQLite database, idempotent seed data, and warm-start unparsed seed contracts
  getDb();
  for (const c of listContracts()) {
    if (c.clause_count === 0) {
      try {
        runClassicalPipelineForContract(c.id);
      } catch {
        // Ignore non-fatal startup warm-up error for individual contract
      }
    }
  }

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // =========================================================================
  // Contracts & Global Pipeline Routes
  // =========================================================================

  app.get('/api/contracts', (_req, res) => {
    try {
      res.json({ contracts: listContracts() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '读取合同列表失败' });
    }
  });

  app.post('/api/contracts', (req, res) => {
    try {
      const title = String(req.body?.title ?? '').trim();
      const contractType = String(req.body?.contract_type ?? '通用商事合同').trim() || '通用商事合同';
      const rawText = String(req.body?.raw_text ?? '');
      const autoAnalyze = req.body?.auto_analyze !== false;

      if (!title || title.length > 120) {
        return res.status(400).json({ error: '请输入 1–120 字以内的合同标题。' });
      }
      if (!rawText.trim() || rawText.length > 60000) {
        return res.status(400).json({ error: '合同正文不能为空，且长度不能超过 60,000 字。' });
      }

      const { cleanedText } = cleanContractText(rawText);
      const db = getDb();
      const info = db
        .prepare(
          `INSERT INTO contracts (title, contract_type, raw_text, cleaned_text)
           VALUES (?, ?, ?, ?)`
        )
        .run(title, contractType, rawText, cleanedText);

      const newId = Number(info.lastInsertRowid);
      if (autoAnalyze) {
        const result = runClassicalPipelineForContract(newId);
        return res.status(201).json({
          contract: result.contract,
          detail: {
            contract: result.contract,
            clauses: result.clauses,
            entities: result.entities,
            entity_conflicts: result.entity_conflicts,
            classifications: result.classifications,
            rule_hits: result.rule_hits,
            risk_index_breakdown: result.risk_index_breakdown,
            reports: result.reports,
            report: result.report,
            revisions: result.revisions,
            latest_revision: result.latest_revision,
          },
          latency_ms: result.latency_ms,
          auto_analyzed: true,
        });
      }

      const created = getContractById(newId);
      res.status(201).json({ contract: created, auto_analyzed: false });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '创建合同失败' });
    }
  });

  app.patch('/api/contracts/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: '无效的合同编号。' });
      }
      const existing = getContractById(id);
      if (!existing) {
        return res.status(404).json({ error: '未找到指定合同。' });
      }

      const nextTitle =
        typeof req.body?.title === 'string' && req.body.title.trim()
          ? req.body.title.trim().slice(0, 120)
          : existing.title;
      const nextType =
        typeof req.body?.contract_type === 'string' && req.body.contract_type.trim()
          ? req.body.contract_type.trim().slice(0, 60)
          : existing.contract_type;
      const nextRawText =
        typeof req.body?.raw_text === 'string' ? req.body.raw_text : existing.raw_text;

      if (!nextRawText.trim() || nextRawText.length > 60000) {
        return res.status(400).json({ error: '合同正文不能为空，且长度不能超过 60,000 字。' });
      }

      const db = getDb();
      db.prepare(
        `UPDATE contracts
         SET title = ?, contract_type = ?, raw_text = ?, updated_at = datetime('now', 'localtime')
         WHERE id = ?`
      ).run(nextTitle, nextType, nextRawText, id);

      // Automatically re-run full review so clauses, entities, conflicts, and risk index stay synced
      const result = runClassicalPipelineForContract(id);
      res.json({
        contract: result.contract,
        detail: {
          contract: result.contract,
          clauses: result.clauses,
          entities: result.entities,
          entity_conflicts: result.entity_conflicts,
          classifications: result.classifications,
          rule_hits: result.rule_hits,
          risk_index_breakdown: result.risk_index_breakdown,
          reports: result.reports,
          report: result.report,
          revisions: result.revisions,
          latest_revision: result.latest_revision,
        },
        clean_stats: result.clean_stats,
        latency_ms: result.latency_ms,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '更新合同并重新审查失败' });
    }
  });

  app.delete('/api/contracts/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: '无效的合同编号。' });
      }
      const db = getDb();
      const count = (db.prepare('SELECT COUNT(*) AS cnt FROM contracts').get() as { cnt: number }).cnt;
      if (count <= 1) {
        return res.status(400).json({ error: '工作台需至少保留 1 份合同，无法删除最后一份合同。' });
      }
      db.prepare('DELETE FROM contracts WHERE id = ?').run(id);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '删除合同失败' });
    }
  });

  app.post('/api/contracts/parse-file', (req, res) => {
    upload.single('file')(req, res, async (uploadErr: unknown) => {
      if (uploadErr) {
        const isLimit =
          typeof uploadErr === 'object' &&
          uploadErr !== null &&
          (uploadErr as { code?: string }).code === 'LIMIT_FILE_SIZE';
        return res.status(400).json({
          error: isLimit
            ? '上传文件超过 10MB 大小限制，请压缩或精简后重试。'
            : uploadErr instanceof Error
              ? uploadErr.message
              : '文件上传失败',
        });
      }

      if (!req.file) {
        return res.status(400).json({ error: '请选择需要解析的合同文件（支持 DOCX、PDF、TXT、MD）。' });
      }

      try {
        // Decode UTF-8 filenames sent as Latin-1 by multipart clients when needed
        const rawName = req.file.originalname || 'contract.txt';
        const decodedName = Buffer.from(rawName, 'latin1').toString('utf8');
        const safeFilename = /[\u4e00-\u9fa5]/.test(decodedName) ? decodedName : rawName;
        const parsed = await parseUploadedContractFile(safeFilename, req.file.buffer);
        const suggestedTitle = path.basename(safeFilename, path.extname(safeFilename)).slice(0, 100);
        res.json({
          ...parsed,
          filename: safeFilename,
          suggested_title: suggestedTitle,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : '文档文本解析失败',
        });
      }
    });
  });

  app.post('/api/contracts/batch-pipeline', (_req, res) => {
    try {
      const t0 = performance.now();
      const allContracts = listContracts();
      const items: BatchPipelineItem[] = [];

      for (const c of allContracts) {
        const result = runClassicalPipelineForContract(c.id);
        items.push({
          contract_id: c.id,
          title: result.contract.title,
          contract_type: result.contract.contract_type,
          clause_count: result.clauses.length,
          entity_count: result.entities.length,
          conflict_count: result.entity_conflicts.length,
          high_risk_count: result.risk_index_breakdown.high_clause_count,
          medium_risk_count: result.risk_index_breakdown.medium_clause_count,
          rule_hit_count: result.risk_index_breakdown.rule_hit_count,
          policy_conflict_count: result.risk_index_breakdown.policy_conflict_count,
          risk_index: result.risk_index_breakdown.score,
          risk_level: result.risk_index_breakdown.level,
          latency_ms: result.latency_ms,
        });
      }

      res.json({
        items,
        total_latency_ms: Number((performance.now() - t0).toFixed(2)),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '批量预审执行失败' });
    }
  });

  app.get('/api/contracts/:id/detail', (req, res) => {
    try {
      const id = Number(req.params.id);
      const snapshot = buildContractRiskSnapshot(id);
      if (!snapshot) {
        return res.status(404).json({ error: '未找到指定合同。' });
      }
      res.json(snapshot);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '获取合同详情失败' });
    }
  });

  /**
   * One-click Classical NLP Pipeline (Segmentation -> NER -> Risk Classification & Rule Evaluation).
   */
  app.post('/api/contracts/:id/run-pipeline', (req, res) => {
    try {
      const id = Number(req.params.id);
      const contract = getContractById(id);
      if (!contract) {
        return res.status(404).json({ error: '未找到指定合同。' });
      }
      const result = runClassicalPipelineForContract(id);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '合同预审失败' });
    }
  });

  // =========================================================================
  // Custom Risk Rules & Corporate Policy Redlines CRUD + JSON Import/Export
  // =========================================================================

  app.get('/api/rules', (_req, res) => {
    try {
      res.json({ rules: listRiskRules() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '读取风险规则列表失败' });
    }
  });

  app.post('/api/rules', (req, res) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const category = String(req.body?.category ?? '自定义合规规则').trim() || '自定义合规规则';
      const keywords = parseKeywordsInput(req.body?.keywords);
      const rawLevel = String(req.body?.risk_level ?? 'HIGH').toUpperCase() as RiskLevel;
      const riskLevel: RiskLevel = VALID_RISK_LEVELS.has(rawLevel) ? rawLevel : 'HIGH';
      const advice = String(req.body?.advice ?? '').trim();
      const isPolicy = Boolean(req.body?.is_policy);

      if (!name || name.length > 80) {
        return res.status(400).json({ error: '请输入 1 至 80 字以内的规则名称。' });
      }
      if (keywords.length === 0) {
        return res.status(400).json({ error: '请至少填写 1 个长度不少于 2 字的风险触发关键词。' });
      }
      if (!advice || advice.length > 500) {
        return res.status(400).json({ error: '请填写 1 至 500 字以内的整改建议。' });
      }

      const db = getDb();
      const info = db
        .prepare(
          `INSERT INTO risk_rules (name, category, keywords_json, risk_level, advice, is_policy, enabled)
           VALUES (?, ?, ?, ?, ?, ?, 1)`
        )
        .run(name, category, JSON.stringify(keywords), isPolicy ? 'HIGH' : riskLevel, advice, isPolicy ? 1 : 0);

      res.status(201).json({ id: Number(info.lastInsertRowid), rules: listRiskRules() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '创建风险规则失败';
      if (msg.includes('UNIQUE')) {
        return res.status(409).json({ error: '已存在同名的风险规则，请修改名称。' });
      }
      res.status(500).json({ error: msg });
    }
  });

  app.patch('/api/rules/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: '无效的规则编号。' });
      }
      const db = getDb();
      const existing = db.prepare('SELECT * FROM risk_rules WHERE id = ?').get(id) as
        | {
            id: number;
            name: string;
            category: string;
            keywords_json: string;
            risk_level: RiskLevel;
            advice: string;
            is_policy: number;
            enabled: number;
          }
        | undefined;
      if (!existing) {
        return res.status(404).json({ error: '未找到指定风险规则。' });
      }

      const nextName =
        typeof req.body?.name === 'string' && req.body.name.trim()
          ? req.body.name.trim().slice(0, 80)
          : existing.name;
      const nextCategory =
        typeof req.body?.category === 'string' && req.body.category.trim()
          ? req.body.category.trim().slice(0, 40)
          : existing.category;
      const nextKeywords =
        req.body?.keywords !== undefined
          ? parseKeywordsInput(req.body.keywords)
          : null;
      if (nextKeywords !== null && nextKeywords.length === 0) {
        return res.status(400).json({ error: '关键词列表不能为空。' });
      }
      const rawLevel = String(req.body?.risk_level ?? existing.risk_level).toUpperCase() as RiskLevel;
      const nextIsPolicy =
        req.body?.is_policy !== undefined ? (req.body.is_policy ? 1 : 0) : existing.is_policy;
      const nextRiskLevel: RiskLevel =
        nextIsPolicy === 1
          ? 'HIGH'
          : VALID_RISK_LEVELS.has(rawLevel)
            ? rawLevel
            : existing.risk_level;
      const nextAdvice =
        typeof req.body?.advice === 'string' && req.body.advice.trim()
          ? req.body.advice.trim().slice(0, 500)
          : existing.advice;
      const nextEnabled =
        req.body?.enabled !== undefined ? (req.body.enabled ? 1 : 0) : existing.enabled;

      db.prepare(
        `UPDATE risk_rules
         SET name = ?, category = ?, keywords_json = ?, risk_level = ?, advice = ?, is_policy = ?, enabled = ?
         WHERE id = ?`
      ).run(
        nextName,
        nextCategory,
        nextKeywords ? JSON.stringify(nextKeywords) : existing.keywords_json,
        nextRiskLevel,
        nextAdvice,
        nextIsPolicy,
        nextEnabled,
        id
      );

      res.json({ rules: listRiskRules() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '更新风险规则失败';
      if (msg.includes('UNIQUE')) {
        return res.status(409).json({ error: '规则名称与现有规则冲突。' });
      }
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/rules/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: '无效的规则编号。' });
      }
      const db = getDb();
      db.prepare('DELETE FROM risk_rules WHERE id = ?').run(id);
      res.json({ ok: true, rules: listRiskRules() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '删除风险规则失败' });
    }
  });

  app.get('/api/rules/export', (_req, res) => {
    try {
      const rules = listRiskRules().map((r) => ({
        name: r.name,
        category: r.category,
        keywords: r.keywords,
        risk_level: r.risk_level,
        advice: r.advice,
        is_policy: r.is_policy,
        enabled: r.enabled,
      }));
      res.json({
        exported_at: new Date().toISOString(),
        count: rules.length,
        rules,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '导出规则配置失败' });
    }
  });

  app.post('/api/rules/import', (req, res) => {
    try {
      const rawRules = Array.isArray(req.body) ? req.body : req.body?.rules;
      if (!Array.isArray(rawRules) || rawRules.length === 0) {
        return res.status(400).json({ error: '导入的 JSON 格式无效，需要包含非空的 rules 数组。' });
      }
      if (rawRules.length > 100) {
        return res.status(400).json({ error: '单次最多导入 100 条规则。' });
      }

      const db = getDb();
      const upsert = db.prepare(`
        INSERT INTO risk_rules (name, category, keywords_json, risk_level, advice, is_policy, enabled)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(name) DO UPDATE SET
          category = excluded.category,
          keywords_json = excluded.keywords_json,
          risk_level = excluded.risk_level,
          advice = excluded.advice,
          is_policy = excluded.is_policy,
          enabled = excluded.enabled
      `);

      let importedCount = 0;
      const tx = db.transaction(() => {
        for (const item of rawRules) {
          if (typeof item !== 'object' || item === null) continue;
          const r = item as Record<string, unknown>;
          const name = String(r.name ?? '').trim().slice(0, 80);
          const category = String(r.category ?? '导入规则').trim().slice(0, 40) || '导入规则';
          const keywords = parseKeywordsInput(r.keywords);
          const advice = String(r.advice ?? '').trim().slice(0, 500);
          const isPolicy = Boolean(r.is_policy);
          const rawLevel = String(r.risk_level ?? 'HIGH').toUpperCase() as RiskLevel;
          const riskLevel: RiskLevel = isPolicy
            ? 'HIGH'
            : VALID_RISK_LEVELS.has(rawLevel)
              ? rawLevel
              : 'MEDIUM';
          const enabled = r.enabled === false ? 0 : 1;
          if (!name || keywords.length === 0 || !advice) continue;
          upsert.run(name, category, JSON.stringify(keywords), riskLevel, advice, isPolicy ? 1 : 0, enabled);
          importedCount += 1;
        }
      });
      tx();

      if (importedCount === 0) {
        return res.status(400).json({ error: '未解析到有效的规则记录，请确认每条规则包含 name、keywords 与 advice。' });
      }

      res.json({ imported_count: importedCount, rules: listRiskRules() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '导入规则配置失败' });
    }
  });

  // =========================================================================
  // Module 1: Legal Knowledge Base & Contract Corpus Segmentation
  // =========================================================================

  app.get('/api/module1/knowledge', (_req, res) => {
    try {
      const items = listLegalKnowledge();
      const vocabStats = buildCorpusVocabularyStats(
        items.map((i) => ({ id: i.id, text: `${i.title} ${i.content}` }))
      );
      res.json({ items, vocab_stats: vocabStats });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '读取知识库失败' });
    }
  });

  app.post('/api/module1/knowledge', (req, res) => {
    try {
      const code = String(req.body?.code ?? '').trim();
      const category = String(req.body?.category ?? '自定义法规').trim();
      const title = String(req.body?.title ?? '').trim();
      const content = String(req.body?.content ?? '').trim();
      const rawKeywords = Array.isArray(req.body?.keywords)
        ? req.body.keywords.map((k: unknown) => String(k).trim()).filter(Boolean)
        : String(req.body?.keywords ?? '')
            .split(/[,，、\s]+/)
            .map((k) => k.trim())
            .filter(Boolean);

      if (!code || !title || !content) {
        return res.status(400).json({ error: '条文编号、标题与正文均为必填项。' });
      }
      if (content.length > 5000) {
        return res.status(400).json({ error: '单条法条正文不能超过 5,000 字。' });
      }

      const db = getDb();
      const { cleanedText } = cleanContractText(content);
      const info = db
        .prepare(
          `INSERT INTO legal_knowledge (code, category, title, content, keywords_json)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(code, category, title, cleanedText, JSON.stringify(rawKeywords));

      // Quietly refresh semantic index in background so users never need a manual sync button
      if (process.env.GEMINI_API_KEY) {
        void syncKnowledgeEmbeddings().catch(() => {});
      }

      res.status(201).json({ id: Number(info.lastInsertRowid), items: listLegalKnowledge() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '新增知识库条文失败';
      if (msg.includes('UNIQUE')) {
        return res.status(409).json({ error: '该条文编号已存在，请使用唯一编号。' });
      }
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/module1/knowledge/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: '无效的条文编号。' });
      }
      const db = getDb();
      db.prepare('DELETE FROM legal_knowledge WHERE id = ?').run(id);
      res.json({ ok: true, items: listLegalKnowledge() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '删除条文失败' });
    }
  });

  app.post('/api/module1/segment', (req, res) => {
    try {
      const contractId = Number(req.body?.contract_id);
      const strategy = req.body?.strategy === 'window' ? 'window' : 'article';
      const maxChunkSize = Number(req.body?.max_chunk_size) || 350;
      const overlap = Number(req.body?.overlap) || 40;
      const customText = typeof req.body?.raw_text === 'string' ? req.body.raw_text : undefined;

      const contract = getContractById(contractId);
      if (!contract) {
        return res.status(404).json({ error: '未找到指定合同。' });
      }

      const sourceText = customText !== undefined ? customText : contract.raw_text;
      if (!sourceText.trim()) {
        return res.status(400).json({ error: '待清洗的合同正文为空，请输入有效文本。' });
      }

      const { cleanedText, stats } = cleanContractText(sourceText);
      const segmented = segmentContractClauses(cleanedText, {
        strategy,
        maxChunkSize,
        overlap,
      });

      const db = getDb();
      const tx = db.transaction(() => {
        db.prepare(
          `UPDATE contracts SET raw_text = ?, cleaned_text = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
        ).run(sourceText, cleanedText, contractId);
        db.prepare('DELETE FROM contract_clauses WHERE contract_id = ?').run(contractId);
        const ins = db.prepare(
          `INSERT INTO contract_clauses (contract_id, clause_index, heading, content, start_offset, end_offset, strategy)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        );
        for (const c of segmented) {
          ins.run(
            contractId,
            c.clause_index,
            c.heading,
            c.content,
            c.start_offset,
            c.end_offset,
            c.strategy
          );
        }
      });
      tx();

      const savedClauses = getClausesByContract(contractId);
      const vocabStats = buildCorpusVocabularyStats(
        savedClauses.map((c) => ({ id: c.id, text: c.content }))
      );

      res.json({
        cleaned_text: cleanedText,
        clean_stats: stats,
        clauses: savedClauses,
        vocab_stats: vocabStats,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '合同条款整理失败' });
    }
  });

  app.post('/api/module1/sync-embeddings', async (_req, res) => {
    try {
      const result = await syncKnowledgeEmbeddings();
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '同步法规库失败',
      });
    }
  });

  app.post('/api/module1/test', (_req, res) => {
    try {
      const outcome = runModule1Tests();
      const passed = outcome.results.filter((r) => r.passed).length;
      saveTestRun(
        'module1',
        '正常与边界测试',
        `通过率 ${outcome.metrics.pass_rate}%，平均耗时 ${outcome.metrics.avg_latency_ms}ms`,
        outcome.metrics,
        passed,
        outcome.results.length
      );
      res.json(outcome);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '模块一测试执行失败' });
    }
  });

  // =========================================================================
  // Module 2: Chinese Legal Named Entity Recognition (NER)
  // =========================================================================

  app.post('/api/module2/extract', (req, res) => {
    try {
      const contractId = Number(req.body?.contract_id);
      const customText = typeof req.body?.custom_text === 'string' ? req.body.custom_text : null;
      const rawCustomDict = Array.isArray(req.body?.custom_dictionary)
        ? req.body.custom_dictionary
        : [];

      const customDictionary = rawCustomDict
        .filter(
          (item: unknown): item is { term: string; entity_type: EntityType } =>
            typeof item === 'object' &&
            item !== null &&
            typeof (item as { term?: unknown }).term === 'string' &&
            VALID_ENTITY_TYPES.has((item as { entity_type?: EntityType }).entity_type as EntityType)
        )
        .slice(0, 50);

      if (customText !== null) {
        const nerRes = extractLegalEntities(0, customText, [], { customDictionary });
        return res.json(nerRes);
      }

      const contract = getContractById(contractId);
      if (!contract) {
        return res.status(404).json({ error: '未找到指定合同。' });
      }

      const clauses = getClausesByContract(contractId);
      const targetText = contract.cleaned_text || contract.raw_text;
      const nerRes = extractLegalEntities(contractId, targetText, clauses, { customDictionary });

      const db = getDb();
      const tx = db.transaction(() => {
        db.prepare('DELETE FROM extracted_entities WHERE contract_id = ?').run(contractId);
        const ins = db.prepare(
          `INSERT INTO extracted_entities (contract_id, clause_id, entity_type, entity_text, normalized_value, start_offset, end_offset, confidence, source)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const e of nerRes.entities) {
          ins.run(
            contractId,
            e.clause_id ?? null,
            e.entity_type,
            e.entity_text,
            e.normalized_value ?? null,
            e.start_offset,
            e.end_offset,
            e.confidence,
            e.source
          );
        }
      });
      tx();

      res.json({
        ...nerRes,
        entities: getEntitiesByContract(contractId),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '法律实体识别失败' });
    }
  });

  app.post('/api/module2/evaluate', (_req, res) => {
    try {
      const outcome = evaluateModule2Ner();
      const passed = outcome.test_cases.filter((r) => r.passed).length;
      saveTestRun(
        'module2',
        'NER 标注评测与边界测试',
        `P=${outcome.metrics.precision}% / R=${outcome.metrics.recall}% / F1=${outcome.metrics.f1}%`,
        outcome.metrics,
        passed,
        outcome.test_cases.length
      );
      res.json(outcome);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '模块二评测失败' });
    }
  });

  // =========================================================================
  // Module 3: Contract Clause Risk Classification
  // =========================================================================

  app.post('/api/module3/classify', (req, res) => {
    try {
      const contractId = Number(req.body?.contract_id);
      const highRiskThreshold = Number(req.body?.high_risk_threshold) || 0.55;
      const enableNegationGuard = req.body?.enable_negation_guard !== false;
      const singleText = typeof req.body?.single_text === 'string' ? req.body.single_text : null;

      if (singleText !== null) {
        if (!singleText.trim()) {
          return res.status(400).json({ error: '待分类条款文本不能为空。' });
        }
        const singleRes = classifyClauseRisk(0, 0, singleText, {
          highRiskThreshold,
          enableNegationGuard,
        });
        return res.json({ single_result: singleRes });
      }

      const contract = getContractById(contractId);
      if (!contract) {
        return res.status(404).json({ error: '未找到指定合同。' });
      }

      let clauses = getClausesByContract(contractId);
      if (clauses.length === 0) {
        // Automatically segment first so user never gets stuck
        const { cleanedText } = cleanContractText(contract.raw_text);
        const segmented = segmentContractClauses(cleanedText, { strategy: 'article' });
        const db = getDb();
        const ins = db.prepare(
          `INSERT INTO contract_clauses (contract_id, clause_index, heading, content, start_offset, end_offset, strategy)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        );
        const txSeg = db.transaction(() => {
          for (const c of segmented) {
            ins.run(contractId, c.clause_index, c.heading, c.content, c.start_offset, c.end_offset, c.strategy);
          }
        });
        txSeg();
        clauses = getClausesByContract(contractId);
      }

      const db = getDb();
      const tx = db.transaction(() => {
        db.prepare('DELETE FROM risk_classifications WHERE contract_id = ?').run(contractId);
        const ins = db.prepare(
          `INSERT INTO risk_classifications (contract_id, clause_id, risk_category, risk_level, confidence, probabilities_json, top_features_json, negation_adjusted)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const clause of clauses) {
          const cls = classifyClauseRisk(contractId, clause.id, clause.content, {
            highRiskThreshold,
            enableNegationGuard,
          });
          ins.run(
            contractId,
            clause.id,
            cls.risk_category,
            cls.risk_level,
            cls.confidence,
            JSON.stringify(cls.probabilities),
            JSON.stringify(cls.top_features),
            cls.negation_adjusted ? 1 : 0
          );
        }
      });
      tx();

      const snapshot = buildContractRiskSnapshot(contractId);
      res.json({
        classifications: snapshot?.classifications ?? [],
        rule_hits: snapshot?.rule_hits ?? [],
        risk_index_breakdown: snapshot?.risk_index_breakdown,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '条款风险分类失败' });
    }
  });

  app.post('/api/module3/evaluate', (req, res) => {
    try {
      const highRiskThreshold = Number(req.body?.high_risk_threshold) || 0.55;
      const enableNegationGuard = req.body?.enable_negation_guard !== false;
      const outcome = evaluateModule3Classifier({ highRiskThreshold, enableNegationGuard });
      const passed = outcome.test_cases.filter((r) => r.passed).length;
      saveTestRun(
        'module3',
        '留出集混淆矩阵与边界测试',
        `Accuracy=${outcome.metrics.accuracy}% / Macro-F1=${outcome.metrics.macro_f1}%`,
        {
          accuracy: outcome.metrics.accuracy,
          macro_f1: outcome.metrics.macro_f1,
          train_size: outcome.metrics.train_size,
          eval_size: outcome.metrics.eval_size,
        },
        passed,
        outcome.test_cases.length
      );
      res.json(outcome);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '模块三评测失败' });
    }
  });

  // =========================================================================
  // Module 4: Hybrid Legal Statute & Case Retrieval (BM25 + Semantic + RRF)
  // =========================================================================

  app.post('/api/module4/retrieve', async (req, res) => {
    try {
      const query = String(req.body?.query ?? '');
      const mode =
        req.body?.mode === 'bm25' || req.body?.mode === 'semantic' ? req.body.mode : 'hybrid';
      const topK = Number(req.body?.top_k) || 5;
      const k1 = Number(req.body?.k1) || 1.5;
      const b = req.body?.b !== undefined ? Number(req.body.b) : 0.75;
      const rrfAlpha = req.body?.rrf_alpha !== undefined ? Number(req.body.rrf_alpha) : 0.55;
      const customWords = Array.isArray(req.body?.custom_words)
        ? req.body.custom_words.map((w: unknown) => String(w))
        : [];

      const result = await retrieveLegalKnowledge(query, {
        mode,
        topK,
        k1,
        b,
        rrfAlpha,
        customWords,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '法条查询失败' });
    }
  });

  app.post('/api/module4/evaluate', async (req, res) => {
    try {
      const k1 = Number(req.body?.k1) || 1.5;
      const b = req.body?.b !== undefined ? Number(req.body.b) : 0.75;
      const rrfAlpha = req.body?.rrf_alpha !== undefined ? Number(req.body.rrf_alpha) : 0.55;

      const outcome = await evaluateModule4Retrieval({ k1, b, rrfAlpha });
      const passed = outcome.test_cases.filter((r) => r.passed).length;
      saveTestRun(
        'module4',
        '三路检索 Recall@3 / MRR@5 评测',
        `Hybrid Recall@3=${outcome.metrics.hybrid.recall_at_3}% / MRR@5=${outcome.metrics.hybrid.mrr_at_5}`,
        outcome.metrics,
        passed,
        outcome.test_cases.length
      );
      res.json(outcome);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '法条检索评测失败' });
    }
  });

  // =========================================================================
  // Module 5: RAG Contract Review Report & Clause Rewrite Generation
  // =========================================================================

  app.post('/api/module5/generate-report', async (req, res) => {
    try {
      const contractId = Number(req.body?.contract_id);
      const focusLevel = req.body?.focus_level === 'all' ? 'all' : 'risk_only';
      const topLawsPerClause = Number(req.body?.top_laws_per_clause) || 2;

      const report = await generateRagContractReview(contractId, {
        focusLevel,
        topLawsPerClause,
      });
      res.json({ report });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '审查报告生成失败，请稍后重试',
      });
    }
  });

  app.post('/api/module5/qa', async (req, res) => {
    try {
      const contractId = Number(req.body?.contract_id);
      const question = String(req.body?.question ?? '');
      const history = Array.isArray(req.body?.history)
        ? req.body.history
            .filter(
              (m: unknown): m is { role: 'user' | 'assistant'; content: string } =>
                typeof m === 'object' &&
                m !== null &&
                ((m as { role?: unknown }).role === 'user' ||
                  (m as { role?: unknown }).role === 'assistant') &&
                typeof (m as { content?: unknown }).content === 'string'
            )
            .slice(-8)
        : [];

      const qaResult = await askContractRagQuestion(contractId, question, history);
      res.json(qaResult);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '法务问答暂时不可用，请稍后重试',
      });
    }
  });

  app.get('/api/module5/reports/:contractId', (req, res) => {
    try {
      const contractId = Number(req.params.contractId);
      if (!Number.isInteger(contractId) || contractId <= 0) {
        return res.status(400).json({ error: '无效的合同编号。' });
      }
      res.json({ reports: listReviewReportsByContract(contractId) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '读取历史审查报告失败' });
    }
  });

  app.delete('/api/module5/reports/:reportId', (req, res) => {
    try {
      const reportId = Number(req.params.reportId);
      if (!Number.isInteger(reportId) || reportId <= 0) {
        return res.status(400).json({ error: '无效的报告编号。' });
      }
      const db = getDb();
      db.prepare('DELETE FROM review_reports WHERE id = ?').run(reportId);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '删除历史报告失败' });
    }
  });

  app.get('/api/module5/export/:contractId', (req, res) => {
    try {
      const contractId = Number(req.params.contractId);
      const reportIdParam = req.query.reportId ? Number(req.query.reportId) : null;
      const contract = getContractById(contractId);
      const report =
        reportIdParam && Number.isInteger(reportIdParam)
          ? getReviewReportById(reportIdParam)
          : getLatestReviewReport(contractId);
      if (!contract || !report || report.contract_id !== contractId) {
        return res.status(404).json({ error: '尚未生成该合同的审查报告。' });
      }
      const markdown = formatReportAsMarkdown(contract.title, report);
      res.json({ markdown, filename: `${contract.title}_合规审查报告_v${report.id ?? 1}.md` });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '导出报告失败' });
    }
  });

  app.get('/api/module5/export-docx/:reportId', async (req, res) => {
    try {
      const reportId = Number(req.params.reportId);
      if (!Number.isInteger(reportId) || reportId <= 0) {
        return res.status(400).json({ error: '无效的报告编号。' });
      }
      const report = getReviewReportById(reportId);
      if (!report) {
        return res.status(404).json({ error: '未找到指定审查报告记录。' });
      }
      const snapshot = buildContractRiskSnapshot(report.contract_id);
      if (!snapshot) {
        return res.status(404).json({ error: '报告关联的合同不存在。' });
      }

      const buffer = await buildReviewReportDocx({
        contractTitle: snapshot.contract.title,
        contractType: snapshot.contract.contract_type,
        report,
        riskBreakdown: snapshot.risk_index_breakdown,
        ruleHits: snapshot.rule_hits,
      });

      const downloadName = `${snapshot.contract.title}_合规审查报告_v${report.id ?? 1}.docx`.replace(
        /[/\\?%*:|"<>]/g,
        '_'
      );
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="review_report_${reportId}.docx"; filename*=UTF-8''${encodeURIComponent(downloadName)}`
      );
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '导出 Word 报告失败' });
    }
  });

  app.post('/api/module5/rewrite-contract', async (req, res) => {
    try {
      const contractId = Number(req.body?.contract_id);
      if (!Number.isInteger(contractId) || contractId <= 0) {
        return res.status(400).json({ error: '无效的合同编号。' });
      }
      const rawStance = String(req.body?.stance ?? 'balanced');
      const stance: RewriteStance =
        rawStance === 'protective' || rawStance === 'minimal' ? rawStance : 'balanced';

      const revision = await rewriteFullContract(contractId, { stance });
      res.json({ revision });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '一键改写合同失败',
      });
    }
  });

  app.delete('/api/module5/revisions/:revisionId', (req, res) => {
    try {
      const revisionId = Number(req.params.revisionId);
      if (!Number.isInteger(revisionId) || revisionId <= 0) {
        return res.status(400).json({ error: '无效的修订版本编号。' });
      }
      const db = getDb();
      db.prepare('DELETE FROM revised_contracts WHERE id = ?').run(revisionId);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '删除修订版本失败' });
    }
  });

  app.get('/api/module5/export-revised-docx/:revisionId', async (req, res) => {
    try {
      const revisionId = Number(req.params.revisionId);
      if (!Number.isInteger(revisionId) || revisionId <= 0) {
        return res.status(400).json({ error: '无效的修订版本编号。' });
      }
      const revision = getRevisedContractById(revisionId);
      if (!revision) {
        return res.status(404).json({ error: '未找到指定修订版合同。' });
      }
      const contract = getContractById(revision.contract_id);
      const includeRedlineAppendix = req.query.mode === 'compare';

      const buffer = await buildRevisedContractDocx({
        revision,
        contractType: contract?.contract_type ?? '通用商事合同',
        includeRedlineAppendix,
      });

      const suffix = includeRedlineAppendix ? '_修订对照版' : '_正式修订版';
      const baseTitle = revision.revised_title.replace(/[/\\?%*:|"<>]/g, '_');
      const downloadName = `${baseTitle}${suffix}.docx`;
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="revised_contract_${revisionId}.docx"; filename*=UTF-8''${encodeURIComponent(downloadName)}`
      );
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '导出改写合同 Word 失败' });
    }
  });

  app.get('/api/module5/export-revised-text/:revisionId', (req, res) => {
    try {
      const revisionId = Number(req.params.revisionId);
      if (!Number.isInteger(revisionId) || revisionId <= 0) {
        return res.status(400).json({ error: '无效的修订版本编号。' });
      }
      const revision = getRevisedContractById(revisionId);
      if (!revision) {
        return res.status(404).json({ error: '未找到指定修订版合同。' });
      }
      const baseTitle = revision.revised_title.replace(/[/\\?%*:|"<>]/g, '_');
      res.json({
        text: revision.revised_text,
        filename: `${baseTitle}.txt`,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '导出改写合同纯文本失败' });
    }
  });

  app.post('/api/module5/revisions/:revisionId/save-as-contract', (req, res) => {
    try {
      const revisionId = Number(req.params.revisionId);
      if (!Number.isInteger(revisionId) || revisionId <= 0) {
        return res.status(400).json({ error: '无效的修订版本编号。' });
      }
      const revision = getRevisedContractById(revisionId);
      if (!revision) {
        return res.status(404).json({ error: '未找到指定修订版合同。' });
      }
      const sourceContract = getContractById(revision.contract_id);
      const contractType = sourceContract?.contract_type ?? '通用商事合同';
      const title = revision.revised_title.slice(0, 120);
      const { cleanedText } = cleanContractText(revision.revised_text);

      const db = getDb();
      const info = db
        .prepare(
          `INSERT INTO contracts (title, contract_type, raw_text, cleaned_text)
           VALUES (?, ?, ?, ?)`
        )
        .run(title, contractType, revision.revised_text, cleanedText);

      const newId = Number(info.lastInsertRowid);
      const result = runClassicalPipelineForContract(newId);

      res.status(201).json({
        contract: result.contract,
        detail: {
          contract: result.contract,
          clauses: result.clauses,
          entities: result.entities,
          entity_conflicts: result.entity_conflicts,
          classifications: result.classifications,
          rule_hits: result.rule_hits,
          risk_index_breakdown: result.risk_index_breakdown,
          reports: result.reports,
          report: result.report,
          revisions: result.revisions,
          latest_revision: result.latest_revision,
        },
        risk_index: result.risk_index_breakdown.score,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '存入合同库失败' });
    }
  });

  app.post('/api/module5/test', async (req, res) => {
    try {
      const contractId = req.body?.contract_id ? Number(req.body.contract_id) : undefined;
      const outcome = await runModule5Tests(contractId);
      const passed = outcome.results.filter((r) => r.passed).length;
      saveTestRun(
        'module5',
        'RAG 防幻觉护栏与生成实测',
        `通过率 ${outcome.metrics.pass_rate}%，模型 ${outcome.metrics.model}`,
        outcome.metrics,
        passed,
        outcome.results.length
      );
      res.json(outcome);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '模块五测试失败' });
    }
  });

  // =========================================================================
  // Database Inspection Route (proves real SQLite persistence for defense)
  // =========================================================================

  app.get('/api/database/overview', (_req, res) => {
    try {
      res.json(getDatabaseOverview());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '读取归档概览失败' });
    }
  });

  app.get('/api/documents/overview', (_req, res) => {
    try {
      res.json(getDocumentCenterOverview());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '加载文档中心失败' });
    }
  });

  // =========================================================================
  // Vite Dev Middleware / Production Static Assets
  // =========================================================================

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[LexGuard] Server running at http://localhost:${PORT}`);
    if (process.env.GEMINI_API_KEY?.trim()) {
      void syncKnowledgeEmbeddings().catch(() => {
        // Silently ignore if offline or rate-limited at startup
      });
    }
  });
}

createApp().catch((err) => {
  console.error('[LexGuard] Fatal startup error:', err);
  process.exit(1);
});
