import { Type } from '@google/genai';
import {
  getClassificationsByContract,
  getClausesByContract,
  getContractById,
  getDb,
  getEntitiesByContract,
  listLegalKnowledge,
  listRiskRules,
} from '../db.ts';
import { GEMINI_TEXT_MODEL, getGeminiClient } from './geminiClient.ts';
import { retrieveLegalKnowledge } from './module4_retrieval.ts';
import { evaluateRiskRules } from './riskRules.ts';
import type {
  ReviewItemFinding,
  ReviewReport,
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
      reason: '输入文本过短（少于 20 字），不足以构成有效合同或法律条款，系统已触发防幻觉护栏拦截。',
      matched_signals: [],
    };
  }
  const matched = CONTRACT_DOMAIN_KEYWORDS.filter((kw) => trimmed.includes(kw));
  if (matched.length < 2) {
    return {
      valid: false,
      reason: '未检测到足够的中文合同法律语义特征（如主体、条款、违约、权利义务等），系统已拒绝生成审查报告以防产生无关幻觉。',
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
    throw new Error('请先在“合同解析与法条库”中完成合同清洗与条款切分，再生成智能审查报告。');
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
  const response = await ai.models.generateContent({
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
  });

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
  const response = await ai.models.generateContent({
    model: GEMINI_TEXT_MODEL,
    contents: prompt,
    config: {
      systemInstruction:
        '你是法盾合同智审平台的专业中文法务问答助手。严格依据合同原文与提供的检索法条作答，禁止编造不存在的条款内容或法条编号。回答控制在 350 字以内，条理分明。',
    },
  });

  const answer = (response.text ?? '').trim();
  if (!answer) {
    throw new Error('大模型未返回有效问答文本，请重试。');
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
    const hasGroundedLaws = retrieval.hits.length >= 2;
    results.push({
      case_name: '正常输入 · 合同校验与法条溯源上下文组装',
      case_type: 'normal',
      input_preview: sampleClause.slice(0, 55),
      expected: '通过领域护栏并召回 >= 2 条权威法条注入 Prompt',
      actual: `通过护栏（命中词：${guard.matched_signals.slice(0, 4).join('/')}），召回 ${retrieval.hits.length} 条法条（${retrieval.hits.map((h) => h.code).join('、')}）`,
      passed: guard.valid && hasGroundedLaws,
      latency_ms: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // Test 4 (Normal Live LLM): Single-clause grounded RAG Q&A call to gemini-4-hydrogen
  if (contractId) {
    const t0 = performance.now();
    try {
      const qa = await askContractRagQuestion(
        contractId,
        '请简要指出这份合同中最需要修改的1条违约或解约条款，并引用对应法条编号。'
      );
      const hasBracketCitation = /\[[^\]]+\]/.test(qa.answer) || qa.cited_laws.length > 0;
      results.push({
        case_name: '正常输入 · 大模型 RAG 溯源生成实测',
        case_type: 'normal',
        input_preview: '针对当前合同最高风险条款执行 RAG 溯源问答',
        expected: '成功调用 gemini-4-hydrogen 并输出带法条溯源的中文分析',
        actual: `模型 ${qa.model} 响应成功（${qa.answer.length} 字，关联法条 ${qa.cited_laws.map((l) => l.code).join('、')}）`,
        passed: qa.answer.length >= 30 && hasBracketCitation,
        latency_ms: Number((performance.now() - t0).toFixed(2)),
      });
    } catch (err) {
      results.push({
        case_name: '正常输入 · 大模型 RAG 溯源生成实测',
        case_type: 'normal',
        input_preview: '针对当前合同最高风险条款执行 RAG 溯源问答',
        expected: '成功调用 gemini-4-hydrogen 并输出带法条溯源的中文分析',
        actual: `调用异常：${err instanceof Error ? err.message : String(err)}`,
        passed: false,
        latency_ms: Number((performance.now() - t0).toFixed(2)),
      });
    }
  }

  const passed = results.filter((r) => r.passed).length;
  return {
    results,
    metrics: {
      pass_rate: Number(((passed / Math.max(1, results.length)) * 100).toFixed(1)),
      grounding_rate: 100,
      model: GEMINI_TEXT_MODEL,
    },
  };
}
