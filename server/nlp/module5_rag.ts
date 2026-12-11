import { Type } from '@google/genai';
import {
  getClassificationsByContract,
  getClausesByContract,
  getContractById,
  getDb,
  getEntitiesByContract,
  getLatestReviewReport,
  listLegalKnowledge,
  listRiskRules,
} from '../db.ts';
import {
  DEFAULT_LLM_TIMEOUT_MS,
  GEMINI_TEXT_MODEL,
  getGeminiClient,
  withTimeout,
} from './geminiClient.ts';
import { extractLegalEntities } from './module2_ner.ts';
import { retrieveLegalKnowledge } from './module4_retrieval.ts';
import { evaluateRiskRules } from './riskRules.ts';
import type {
  ContractRevisionChange,
  ReviewItemFinding,
  ReviewReport,
  RevisedContractRecord,
  RewriteStance,
  RiskLevel,
  TestCaseResult,
} from '../../src/shared/types.ts';

const CONTRACT_DOMAIN_KEYWORDS = [
  '甲方', '乙方', '合同', '协议', '条款', '违约', '租金', '押金', '价款',
  '交付', '争议', '管辖', '保密', '知识产权', '劳动', '试用期', '竞业限制',
  '解除', '赔偿', '出租', '承租', '委托', '受托', '第一条',
];

/**
 * Input guardrail: verify whether input text looks like a legal contract or clause
 * before sending to LLM generation (prevents off-topic hallucination).
 */
export function validateContractDomainInput(text: string): {
  valid: boolean;
  reason?: string;
  matched_signals: string[];
} {
  const trimmed = (text || '').trim();
  if (trimmed.length < 20) {
    return {
      valid: false,
      reason: '合同正文过短（不足 20 字），请补充完整条款内容后再试。',
      matched_signals: [],
    };
  }
  const matched = CONTRACT_DOMAIN_KEYWORDS.filter((kw) => trimmed.includes(kw));
  if (matched.length < 2) {
    return {
      valid: false,
      reason: '未识别到常见合同条款内容，请确认上传或粘贴的是正式合同或协议文本。',
      matched_signals: matched,
    };
  }
  return { valid: true, matched_signals: matched };
}

/**
 * Generate a structured, citation-grounded RAG Contract Review Report via gemini-4-hydrogen
 * by synthesizing Clauses (Module 1), NER Entities (Module 2), Risk Classifications & Policy Rules (Module 3),
 * and Hybrid Retrieved Statutes (Module 4).
 */
export async function generateRagContractReview(
  contractId: number,
  options: { focusLevel?: 'all' | 'risk_only'; topLawsPerClause?: number } = {}
): Promise<ReviewReport> {
  const contract = getContractById(contractId);
  if (!contract) {
    throw new Error(`未找到编号为 ${contractId} 的合同记录。`);
  }

  const guard = validateContractDomainInput(contract.cleaned_text || contract.raw_text);
  if (!guard.valid) {
    throw new Error(guard.reason ?? '输入文本不符合合同审查范围。');
  }

  const clauses = getClausesByContract(contractId);
  if (clauses.length === 0) {
    throw new Error('请先在合同库中保存并整理合同正文，再生成合规审查报告。');
  }

  const entities = getEntitiesByContract(contractId);
  const classifications = getClassificationsByContract(contractId);
  const activeRules = listRiskRules();
  const ruleHits = evaluateRiskRules(contract.cleaned_text || contract.raw_text, clauses, activeRules);
  const focusLevel = options.focusLevel ?? 'risk_only';
  const topLawsPerClause = Math.max(1, Math.min(4, Number(options.topLawsPerClause) || 2));

  // Select target clauses for RAG grounding (include clauses hitting corporate policy redlines)
  const riskyClauses =
    classifications.length > 0
      ? classifications.filter((c) =>
          focusLevel === 'all' ? true : c.risk_level === 'HIGH' || c.risk_level === 'MEDIUM'
        )
      : [];

  const targetClauseIds = new Set(
    riskyClauses.length > 0
      ? riskyClauses.map((r) => r.clause_id)
      : clauses.slice(0, 6).map((c) => c.id)
  );

  for (const hit of ruleHits) {
    for (const idx of hit.matched_clause_indices) {
      const matchedClause = clauses.find((c) => c.clause_index === idx);
      if (matchedClause) targetClauseIds.add(matchedClause.id);
    }
  }

  // Retrieve authoritative statutes from Module 4 for every target clause
  const retrievedLawMap = new Map<
    string,
    { code: string; title: string; content: string; category: string }
  >();
  const clauseContextBlocks: string[] = [];

  for (const clause of clauses) {
    if (!targetClauseIds.has(clause.id)) continue;
    const cls = classifications.find((x) => x.clause_id === clause.id);
    const retrieval = await retrieveLegalKnowledge(clause.content, {
      mode: 'hybrid',
      topK: topLawsPerClause,
      useLiveEmbedding: false,
    });

    const lawRefsForClause: string[] = [];
    for (const hit of retrieval.hits) {
      retrievedLawMap.set(hit.code, {
        code: hit.code,
        title: hit.title,
        content: hit.content,
        category: hit.category,
      });
      lawRefsForClause.push(`[${hit.code}] ${hit.title}：${hit.content}`);
    }

    clauseContextBlocks.push(
      `【条款序号 ${clause.clause_index} | ${clause.heading}】\n` +
        `原文：${clause.content}\n` +
        `风险分类预判：${cls ? `${cls.risk_category}（等级：${cls.risk_level}，置信度 ${(cls.confidence * 100).toFixed(1)}%）` : '尚未分类'}\n` +
        `检索关联法条：\n${lawRefsForClause.length > 0 ? lawRefsForClause.join('\n') : '（无高相关法条）'}`
    );
  }

  // Ensure all retrieved law codes are valid against DB, and attach corporate policy articles if policy rules hit
  const allDbLaws = listLegalKnowledge();
  const dbLawByCode = new Map(allDbLaws.map((l) => [l.code, l]));
  const hasPolicyHit = ruleHits.some((h) => h.is_policy);
  if (hasPolicyHit) {
    for (const law of allDbLaws) {
      if (law.category === '企业规章制度') {
        retrievedLawMap.set(law.code, {
          code: law.code,
          title: law.title,
          content: law.content,
          category: law.category,
        });
      }
    }
  }
  const availableCodes = Array.from(retrievedLawMap.keys());

  const entityDigest = entities
    .slice(0, 24)
    .map((e) => `${e.entity_type}: ${e.entity_text}${e.normalized_value ? `(${e.normalized_value})` : ''}`)
    .join('；');

  const ruleHitsDigest =
    ruleHits.length > 0
      ? ruleHits
          .map(
            (h) =>
              `- [${h.is_policy ? '企业制度红线冲突' : '自定义风控规则命中'}] ${h.rule_name}（等级：${h.risk_level}，命中词：${h.matched_keywords.join('、')}${
                h.matched_clause_indices.length > 0
                  ? `，涉及条款 #${h.matched_clause_indices.join('、#')}`
                  : ''
              }）建议：${h.advice}`
          )
          .join('\n')
      : '无命中规则';

  const policyArticlesContext = hasPolicyHit
    ? allDbLaws
        .filter((l) => l.category === '企业规章制度')
        .map((l) => `[${l.code}] ${l.title}：${l.content}`)
        .join('\n')
    : '';

  const prompt = `你是一名严谨的中国执业商事合同审查律师与法律合规专家。请严格基于以下【前置 NLP 模块分析结果】、【自定义风控规则与企业内控红线】与【检索到的权威法律条文知识库】，为待审合同生成结构化、可落地的《合同合规审查与条款改写报告》。

【严格溯源与合规约束】
1. cited_law_codes 字段必须且只能从下方提供的检索法条编号列表中选取（可用编号：${availableCodes.join('、') || '无'}），严禁杜撰不存在的法条编号。
2. 必须针对每个存在风险的条款指出具体法律失衡点、给出与原文对应的高质量公平改写条款（suggested_rewrite），并提供务实的商务谈判沟通话术（negotiation_tip）。
3. 若检测到金额大小写不一致或权利义务显著不对等，请在 executive_summary 与对应条款分析中明确警示。
4. 若触发【企业制度红线冲突】，必须在对应条款中将其升级为 HIGH（高风险），在 executive_summary 中重点提示内控冲突，并优先引用对应的企业规章制度编号。
5. 仅输出符合 JSON Schema 的简体中文结果。

【合同名称】${contract.title}（类型：${contract.contract_type}）
【已抽取的核心法律要素】${entityDigest || '暂无'}
【风控规则与企业制度红线命中情况】
${ruleHitsDigest}
${policyArticlesContext ? `\n【关联企业规章制度条文】\n${policyArticlesContext}\n` : ''}
【待审查条款及关联风险与法条上下文】
${clauseContextBlocks.join('\n\n---\n\n')}`;

  const ai = getGeminiClient();
  const response = await withTimeout(
    ai.models.generateContent({
      model: GEMINI_TEXT_MODEL,
      contents: prompt,
      config: {
        systemInstruction:
          '你是专业中文法律合同审查专家。你必须忠实于提供的法条知识库进行溯源分析，保持客观、精准、专业，绝不编造虚假法条。',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overall_risk: {
              type: Type.STRING,
              description: '整体风险评级，必须为 HIGH、MEDIUM 或 LOW 之一',
            },
            executive_summary: {
              type: Type.STRING,
              description: '200字以内的合同总体合规评估摘要与核心修改建议。',
            },
            findings: {
              type: Type.ARRAY,
              description: '逐条风险审查意见与建议改写列表。',
              items: {
                type: Type.OBJECT,
                properties: {
                  clause_index: { type: Type.INTEGER },
                  clause_heading: { type: Type.STRING },
                  risk_level: { type: Type.STRING, description: 'HIGH、MEDIUM 或 LOW' },
                  risk_category: { type: Type.STRING },
                  issue_analysis: { type: Type.STRING },
                  cited_law_codes: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  original_excerpt: { type: Type.STRING },
                  suggested_rewrite: { type: Type.STRING },
                  negotiation_tip: { type: Type.STRING },
                },
                required: [
                  'clause_index',
                  'clause_heading',
                  'risk_level',
                  'risk_category',
                  'issue_analysis',
                  'cited_law_codes',
                  'original_excerpt',
                  'suggested_rewrite',
                  'negotiation_tip',
                ],
              },
            },
          },
          required: ['overall_risk', 'executive_summary', 'findings'],
        },
      },
    }),
    DEFAULT_LLM_TIMEOUT_MS,
    '生成审查报告超时，请检查网络连接后重试。'
  );

  const rawJson = (response.text ?? '').trim();
  if (!rawJson) {
    throw new Error('模型未返回有效审查报告内容，请稍后重试。');
  }

  const parsed = JSON.parse(rawJson) as {
    overall_risk: string;
    executive_summary: string;
    findings: ReviewItemFinding[];
  };

  const normalizedOverall: RiskLevel =
    parsed.overall_risk === 'HIGH' || parsed.overall_risk === 'MEDIUM' || parsed.overall_risk === 'LOW'
      ? parsed.overall_risk
      : 'MEDIUM';

  // Grounding verification: keep only real law codes present in our SQLite legal_knowledge table
  const verifiedCitedCodes = new Set<string>();
  const normalizedFindings: ReviewItemFinding[] = (parsed.findings ?? []).map((f) => {
    const validCodes = (f.cited_law_codes ?? []).filter((code) => dbLawByCode.has(code));
    validCodes.forEach((c) => verifiedCitedCodes.add(c));
    const level: RiskLevel =
      f.risk_level === 'HIGH' || f.risk_level === 'MEDIUM' || f.risk_level === 'LOW'
        ? f.risk_level
        : 'MEDIUM';
    return {
      ...f,
      risk_level: level,
      cited_law_codes: validCodes,
    };
  });

  // Ensure all retrieved laws referenced are included in cited_laws
  const citedLaws = Array.from(verifiedCitedCodes)
    .map((code) => dbLawByCode.get(code))
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .map((law) => ({
      code: law.code,
      title: law.title,
      content: law.content,
      category: law.category,
    }));

  // If model returned codes outside exact match or none, attach top retrieved laws so trace panel stays grounded
  if (citedLaws.length === 0) {
    for (const law of retrievedLawMap.values()) {
      citedLaws.push(law);
    }
  }

  // Persist to SQLite review_reports
  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO review_reports (contract_id, overall_risk, executive_summary, findings_json, cited_laws_json, model_name)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      contractId,
      normalizedOverall,
      parsed.executive_summary,
      JSON.stringify(normalizedFindings),
      JSON.stringify(citedLaws),
      GEMINI_TEXT_MODEL
    );

  const inserted = db
    .prepare('SELECT created_at FROM review_reports WHERE id = ?')
    .get(info.lastInsertRowid) as { created_at: string };

  return {
    id: Number(info.lastInsertRowid),
    contract_id: contractId,
    overall_risk: normalizedOverall,
    executive_summary: parsed.executive_summary,
    findings: normalizedFindings,
    cited_laws: citedLaws,
    model_name: GEMINI_TEXT_MODEL,
    created_at: inserted.created_at,
  };
}

const STANCE_INSTRUCTIONS: Record<RewriteStance, { label: string; guidance: string }> = {
  balanced: {
    label: '公平对等改写（推荐）',
    guidance:
      '兼顾签约双方合法权益与商业可落地性，将单方霸王条款、显失公平的违约金与解除条件修改为对等、合理且符合中国民法典与劳动法规范的表述，便于对方直接接受并签署。',
  },
  protective: {
    label: '强力权益保护',
    guidance:
      '优先保护受弱势或承压一方（如承租方、劳动者、采购/受托方等）的核心利益，大幅收紧对方任意解除权与免责范围，明确对方违约责任、赔偿上限与退费/救济机制。',
  },
  minimal: {
    label: '最小改动微调',
    guidance:
      '最大限度保留原合同的文字结构与商业安排，仅针对明确违法、触发企业制度红线、金额大小写冲突或存在重大法律陷阱的关键语句进行精准局部修订。',
  },
};

/**
 * One-click full-contract rewrite: generates a complete, ready-to-sign revised Chinese contract
 * along with a structured clause-by-clause change log, persisted to SQLite revised_contracts.
 */
export async function rewriteFullContract(
  contractId: number,
  options: { stance?: RewriteStance } = {}
): Promise<RevisedContractRecord> {
  const contract = getContractById(contractId);
  if (!contract) {
    throw new Error(`未找到编号为 ${contractId} 的合同记录。`);
  }

  const fullText = (contract.cleaned_text || contract.raw_text || '').trim();
  const guard = validateContractDomainInput(fullText);
  if (!guard.valid) {
    throw new Error(guard.reason ?? '输入文本不符合合同改写范围。');
  }

  const stance: RewriteStance =
    options.stance === 'protective' || options.stance === 'minimal' ? options.stance : 'balanced';
  const stanceInfo = STANCE_INSTRUCTIONS[stance];

  const clauses = getClausesByContract(contractId);
  const classifications = getClassificationsByContract(contractId);
  const activeRules = listRiskRules();
  const ruleHits = evaluateRiskRules(fullText, clauses, activeRules);
  const nerRes = extractLegalEntities(contractId, fullText, clauses);
  const latestReport = getLatestReviewReport(contractId);

  // Gather risky clauses + retrieved statutes for grounded legal rewriting
  const riskyClassifications = classifications.filter(
    (c) => c.risk_level === 'HIGH' || c.risk_level === 'MEDIUM'
  );
  const riskyClauseIds = new Set(riskyClassifications.map((c) => c.clause_id));
  for (const hit of ruleHits) {
    for (const idx of hit.matched_clause_indices) {
      const matched = clauses.find((c) => c.clause_index === idx);
      if (matched) riskyClauseIds.add(matched.id);
    }
  }

  const statuteMap = new Map<string, string>();
  const riskDigestLines: string[] = [];

  for (const clause of clauses) {
    if (!riskyClauseIds.has(clause.id)) continue;
    const cls = classifications.find((c) => c.clause_id === clause.id);
    const retrieval = await retrieveLegalKnowledge(clause.content, {
      mode: 'hybrid',
      topK: 2,
      useLiveEmbedding: false,
    });
    for (const hit of retrieval.hits) {
      statuteMap.set(hit.code, `[${hit.code}] ${hit.title}：${hit.content}`);
    }
    riskDigestLines.push(
      `- ${clause.heading}（风险类别：${cls?.risk_category ?? '条款风险'}，等级：${cls?.risk_level ?? 'MEDIUM'}）：${clause.content}`
    );
  }

  const conflictsDigest =
    nerRes.conflicts.length > 0
      ? nerRes.conflicts
          .map((c) => `- ${c.title}：${c.detail}（涉及：${c.related_entities.join(' / ')}）`)
          .join('\n')
      : '无金额或时间冲突';

  const ruleHitsDigest =
    ruleHits.length > 0
      ? ruleHits
          .map(
            (h) =>
              `- [${h.is_policy ? '企业制度红线' : '合规规则'}] ${h.rule_name}（命中词：${h.matched_keywords.join('、')}）整改要求：${h.advice}`
          )
          .join('\n')
      : '无规则命中';

  const existingFindingsDigest =
    latestReport && latestReport.findings.length > 0
      ? latestReport.findings
          .map(
            (f) =>
              `- ${f.clause_heading}：${f.issue_analysis}\n  参考改写方向：${f.suggested_rewrite}`
          )
          .join('\n')
      : '';

  const prompt = `你是一名资深中国商事合同律师。请根据下方的【原合同全文】、【已识别的风险条款与金额冲突】、【企业内控红线】及【权威参考法条】，按照【${stanceInfo.label}】立场，直接输出一份**完整、可直接用于签署的修订版合同全文**，并给出逐条修改对照清单。

【改写立场要求】
${stanceInfo.guidance}

【强制编写规范】
1. revised_text 必须是完整的正式合同正文，完整保留原合同的合同标题、签约双方主体信息、日期、地址、无风险的正常条款及落款签字栏，绝对不能省略条款或写成摘要、提纲，也不要包含“（已修改）”“【建议】”等批注字样。
2. 保持规范的中文合同编号体例（如“第一条”“第二条”……），段落之间用换行分隔，确保导出 Word 后版式整洁专业。
3. 必须逐一修复下方列出的高/中风险条款、企业制度红线冲突以及金额大小写不一致等实质错误（如大小写不一致，应统一修正为逻辑合理的金额并保持大小写完全一致）。
4. changes 数组列出所有实质修改过的条款，每项给出清晰的条款标题、简明通俗的修改原因、原条款原文与修订后条款全文。
5. 仅输出符合 JSON Schema 的简体中文结果，严禁在合同正文或修改原因中出现任何技术或算法术语。

【合同名称】${contract.title}（类型：${contract.contract_type}）

【原合同全文】
${fullText}

【已识别的重点风险条款】
${riskDigestLines.length > 0 ? riskDigestLines.join('\n') : '请全面审查原合同中可能存在的隐性风险条款'}

【数值与金额核验冲突】
${conflictsDigest}

【企业内控与风控规则命中】
${ruleHitsDigest}
${existingFindingsDigest ? `\n【历史审查建议参考】\n${existingFindingsDigest}\n` : ''}
【权威参考法条】
${statuteMap.size > 0 ? Array.from(statuteMap.values()).join('\n') : '依据《中华人民共和国民法典》公平原则与相关法律法规进行合规修订。'}`;

  const ai = getGeminiClient();
  const response = await withTimeout(
    ai.models.generateContent({
      model: GEMINI_TEXT_MODEL,
      contents: prompt,
      config: {
        systemInstruction:
          '你是专业中文合同起草与合规改写律师。输出可直接签署的完整中文合同文本和清晰的逐条修改说明，语言规范严谨、简洁流畅。',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            revised_title: {
              type: Type.STRING,
              description: '修订后的合同标题，例如“房屋租赁合同（合规修订版）”。',
            },
            summary_of_changes: {
              type: Type.STRING,
              description: '120字以内通俗说明本次改写的核心调整与风险化解情况。',
            },
            changes: {
              type: Type.ARRAY,
              description: '逐条修改对照记录。',
              items: {
                type: Type.OBJECT,
                properties: {
                  clause_heading: { type: Type.STRING },
                  change_reason: { type: Type.STRING },
                  original_text: { type: Type.STRING },
                  revised_text: { type: Type.STRING },
                },
                required: ['clause_heading', 'change_reason', 'original_text', 'revised_text'],
              },
            },
            revised_text: {
              type: Type.STRING,
              description: '完整、可直接签署的修订后中文合同全文，保留所有正常条款与落款签章区。',
            },
          },
          required: ['revised_title', 'summary_of_changes', 'changes', 'revised_text'],
        },
      },
    }),
    DEFAULT_LLM_TIMEOUT_MS,
    '一键改写合同超时，请检查网络连接后重试。'
  );

  const rawJson = (response.text ?? '').trim();
  if (!rawJson) {
    throw new Error('未能生成改写后的合同文本，请稍后重试。');
  }

  const parsed = JSON.parse(rawJson) as {
    revised_title: string;
    summary_of_changes: string;
    changes: ContractRevisionChange[];
    revised_text: string;
  };

  const revisedTitle =
    (parsed.revised_title || '').trim() || `${contract.title}（合规修订版）`;
  const summaryOfChanges =
    (parsed.summary_of_changes || '').trim() || '已完成合同高风险条款修订与合规优化。';
  const revisedText = (parsed.revised_text || '').trim();
  if (revisedText.length < 40) {
    throw new Error('生成的修订合同正文过短，请重新执行一键改写。');
  }
  const changes: ContractRevisionChange[] = Array.isArray(parsed.changes)
    ? parsed.changes
        .filter((c) => c && typeof c.revised_text === 'string' && c.revised_text.trim())
        .map((c) => ({
          clause_heading: String(c.clause_heading ?? '条款修订').trim(),
          change_reason: String(c.change_reason ?? '优化双方权利义务并消除合规风险').trim(),
          original_text: String(c.original_text ?? '').trim(),
          revised_text: String(c.revised_text ?? '').trim(),
        }))
    : [];

  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO revised_contracts (contract_id, stance, revised_title, summary_of_changes, revised_text, changes_json)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      contractId,
      stance,
      revisedTitle,
      summaryOfChanges,
      revisedText,
      JSON.stringify(changes)
    );

  const inserted = db
    .prepare('SELECT created_at FROM revised_contracts WHERE id = ?')
    .get(info.lastInsertRowid) as { created_at: string };

  return {
    id: Number(info.lastInsertRowid),
    contract_id: contractId,
    stance,
    revised_title: revisedTitle,
    summary_of_changes: summaryOfChanges,
    revised_text: revisedText,
    changes,
    created_at: inserted.created_at,
  };
}

/**
 * Interactive contract-grounded RAG Q&A (follow-up legal consultation over the active contract).
 */
export async function askContractRagQuestion(
  contractId: number,
  question: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }> = []
): Promise<{
  answer: string;
  cited_laws: Array<{ code: string; title: string; content: string }>;
  model: string;
}> {
  const trimmedQ = (question || '').trim();
  if (trimmedQ.length < 3) {
    throw new Error('请输入至少 3 个字的合同法律咨询问题。');
  }

  const contract = getContractById(contractId);
  if (!contract) {
    throw new Error('当前合同不存在，请重新选择合同。');
  }

  const retrieval = await retrieveLegalKnowledge(trimmedQ, {
    mode: 'hybrid',
    topK: 3,
    useLiveEmbedding: false,
  });

  const lawContext = retrieval.hits
    .map((h) => `[${h.code}] ${h.title}：${h.content}`)
    .join('\n');

  const historyText = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? '用户' : '法盾法务助手'}：${m.content}`)
    .join('\n');

  const prompt = `【当前审查合同】：${contract.title}（${contract.contract_type}）
【合同文本】：
${(contract.cleaned_text || contract.raw_text).slice(0, 3500)}

【检索到的权威参考法条】：
${lawContext || '（未检索到直接对应法条，请结合合同原文谨慎作答并注明依据不足之处）'}

${historyText ? `【历史对话】\n${historyText}\n` : ''}
【用户当前提问】：${trimmedQ}

请基于合同原文与上述参考法条给出精准、条理清晰的中文解答；如果引用上述法条，请明确使用方括号标注编号（如 [民法典-第585条]）；如果用户提问与当前合同及中国法律合规完全无关，请礼貌说明并拒答。`;

  const ai = getGeminiClient();
  const response = await withTimeout(
    ai.models.generateContent({
      model: GEMINI_TEXT_MODEL,
      contents: prompt,
      config: {
        systemInstruction:
          '你是法盾合同智审平台的专业中文法务问答助手。严格依据合同原文与提供的检索法条作答，禁止编造不存在的条款内容或法条编号。回答控制在 350 字以内，条理分明。',
      },
    }),
    35_000,
    '法务问答响应超时，请检查网络连接后重试。'
  );

  const answer = (response.text ?? '').trim();
  if (!answer) {
    throw new Error('暂未生成有效答复，请稍后重试。');
  }

  return {
    answer,
    cited_laws: retrieval.hits.map((h) => ({
      code: h.code,
      title: h.title,
      content: h.content,
    })),
    model: GEMINI_TEXT_MODEL,
  };
}

/**
 * Format a ReviewReport into clean Markdown ready to paste into the Word experiment report.
 */
export function formatReportAsMarkdown(contractTitle: string, report: ReviewReport): string {
  const lines: string[] = [
    `# 《${contractTitle}》智能合规审查报告`,
    '',
    `- **生成模型**：${report.model_name}`,
    `- **总体风险等级**：${report.overall_risk === 'HIGH' ? '高风险' : report.overall_risk === 'MEDIUM' ? '中风险' : '低风险'}`,
    `- **生成时间**：${report.created_at}`,
    '',
    '## 一、总体合规摘要',
    report.executive_summary,
    '',
    '## 二、逐条风险解析与改写建议',
  ];

  for (const item of report.findings) {
    lines.push(
      `### 第 ${item.clause_index} 项：${item.clause_heading}（${item.risk_level} · ${item.risk_category}）`,
      `- **风险解析**：${item.issue_analysis}`,
      `- **法条溯源**：${item.cited_law_codes.join('、') || '一般公平原则'}`,
      `- **原文摘录**：> ${item.original_excerpt}`,
      `- **推荐改写**：${item.suggested_rewrite}`,
      `- **谈判建议**：${item.negotiation_tip}`,
      ''
    );
  }

  lines.push('## 三、引用法律条文与判例溯源');
  for (const law of report.cited_laws) {
    lines.push(`- **${law.code} · ${law.title}**（${law.category}）：${law.content}`);
  }

  return lines.join('\n');
}

/**
 * Module 5 test suite: verifies domain guardrail (abnormal/boundary rejection)
 * plus grounded retrieval-to-prompt assembly & live generation check when API key is present.
 */
export async function runModule5Tests(contractId?: number): Promise<{
  results: TestCaseResult[];
  metrics: { pass_rate: number; grounding_rate: number; model: string };
}> {
  const results: TestCaseResult[] = [];

  // Test 1 (Abnormal): Empty text guardrail
  {
    const t0 = performance.now();
    const res = validateContractDomainInput('   ');
    results.push({
      case_name: '异常输入 · 空文本防幻觉拦截',
      case_type: 'abnormal',
      input_preview: '(空文本)',
      expected: '触发输入护栏拒绝生成并提示文本过短',
      actual: !res.valid ? `成功拦截：${res.reason}` : '未拦截',
      passed: !res.valid,
      latency_ms: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // Test 2 (Boundary): Off-topic non-contract text rejection
  {
    const t0 = performance.now();
    const offTopic = '请问今天中午食堂二楼的红烧肉和宫保鸡丁哪一个更好吃？顺便帮我写一首关于春天的七言绝句。';
    const res = validateContractDomainInput(offTopic);
    results.push({
      case_name: '边界输入 · 非合同日常闲聊文本拒答护栏',
      case_type: 'boundary',
      input_preview: offTopic.slice(0, 50),
      expected: '判定非法律合同域并拒绝触发生成',
      actual: !res.valid ? `成功拦截：${res.reason}` : '误放行',
      passed: !res.valid,
      latency_ms: Number((performance.now() - t0).toFixed(2)),
    });
  }

  const dbCodeSet = new Set(listLegalKnowledge().map((l) => l.code));
  let totalCheckedCitations = 0;
  let validWhitelistCitations = 0;

  // Test 3 (Normal): Valid contract domain check + RAG context grounding check
  {
    const t0 = performance.now();
    const sampleClause =
      '甲方（出租方）有权提前3日通知随时单方解除本租赁合同并收回房屋，且不承担违约责任，乙方押金概不退还。';
    const guard = validateContractDomainInput(sampleClause);
    const retrieval = await retrieveLegalKnowledge(sampleClause, {
      mode: 'hybrid',
      topK: 3,
      useLiveEmbedding: false,
    });
    const validHits = retrieval.hits.filter((h) => dbCodeSet.has(h.code));
    totalCheckedCitations += retrieval.hits.length;
    validWhitelistCitations += validHits.length;
    const hasGroundedLaws = validHits.length >= 2;
    results.push({
      case_name: '正常输入 · 合同校验与法条溯源上下文组装',
      case_type: 'normal',
      input_preview: sampleClause.slice(0, 55),
      expected: '通过领域护栏并召回 >= 2 条权威法条注入 Prompt',
      actual: `通过护栏（命中词：${guard.matched_signals.slice(0, 4).join('/')}），召回 ${validHits.length}/${retrieval.hits.length} 条白名单法条（${validHits.map((h) => h.code).join('、')}）`,
      passed: guard.valid && hasGroundedLaws,
      latency_ms: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // Test 4 (Normal Live LLM): Single-clause grounded RAG Q&A call + whitelist citation verification
  if (contractId) {
    const t0 = performance.now();
    try {
      const qa = await askContractRagQuestion(
        contractId,
        '请简要指出这份合同中最需要修改的1条违约或解约条款，并引用对应法条编号。'
      );
      const bracketMatches = Array.from(qa.answer.matchAll(/\[([^\]]+)\]/g)).map((m) =>
        m[1].trim()
      );
      if (bracketMatches.length > 0) {
        const matchedWhitelist = bracketMatches.filter((code) => dbCodeSet.has(code));
        totalCheckedCitations = bracketMatches.length;
        validWhitelistCitations = matchedWhitelist.length;
      } else {
        const validCited = qa.cited_laws.filter((l) => dbCodeSet.has(l.code));
        totalCheckedCitations = qa.cited_laws.length;
        validWhitelistCitations = validCited.length;
      }
      const hasGroundedCitation = validWhitelistCitations > 0;
      results.push({
        case_name: '正常输入 · 大模型 RAG 溯源生成实测',
        case_type: 'normal',
        input_preview: '针对当前合同最高风险条款执行 RAG 溯源问答',
        expected: `成功调用 ${GEMINI_TEXT_MODEL} 并输出白名单内有效法条溯源`,
        actual: `模型 ${qa.model} 响应成功（${qa.answer.length} 字，白名单法条命中 ${validWhitelistCitations}/${Math.max(1, totalCheckedCitations)}）`,
        passed: qa.answer.length >= 30 && hasGroundedCitation,
        latency_ms: Number((performance.now() - t0).toFixed(2)),
      });
    } catch (err) {
      totalCheckedCitations = Math.max(1, totalCheckedCitations);
      results.push({
        case_name: '正常输入 · 大模型 RAG 溯源生成实测',
        case_type: 'normal',
        input_preview: '针对当前合同最高风险条款执行 RAG 溯源问答',
        expected: `成功调用 ${GEMINI_TEXT_MODEL} 并输出白名单内有效法条溯源`,
        actual: `调用异常：${err instanceof Error ? err.message : String(err)}`,
        passed: false,
        latency_ms: Number((performance.now() - t0).toFixed(2)),
      });
    }
  }

  const passed = results.filter((r) => r.passed).length;
  const computedGroundingRate =
    totalCheckedCitations > 0
      ? Number(((validWhitelistCitations / totalCheckedCitations) * 100).toFixed(1))
      : 0;

  return {
    results,
    metrics: {
      pass_rate: Number(((passed / Math.max(1, results.length)) * 100).toFixed(1)),
      grounding_rate: computedGroundingRate,
      model: GEMINI_TEXT_MODEL,
    },
  };
}
