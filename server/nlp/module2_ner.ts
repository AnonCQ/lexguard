import type {
  ContractClause,
  EntityConflict,
  EntityType,
  ExtractedEntity,
  TestCaseResult,
} from '../../src/shared/types.ts';

export interface NerOptions {
  customDictionary?: Array<{ term: string; entity_type: EntityType }>;
}

export interface NerResult {
  entities: ExtractedEntity[];
  conflicts: EntityConflict[];
  summary_by_type: Record<EntityType, number>;
}

const ENTITY_PATTERNS: Array<{
  type: EntityType;
  regex: RegExp;
  groupIndex?: number;
  confidence: number;
  source: string;
}> = [
  // 1. PARTY: 甲方/乙方 + 公司或个人姓名
  {
    type: 'PARTY',
    regex:
      /(?:甲方|乙方|出租方|承租方|委托方|受托方|用人单位|劳动者)(?:（[^）]{1,10}）|\([^)]{1,10}\))?[：:]\s*([^\n，。；、]{2,32})/g,
    groupIndex: 1,
    confidence: 0.96,
    source: 'legal-role-pattern',
  },
  // 2. MONEY: 人民币金额、阿拉伯数字金额、中文大写金额
  {
    type: 'MONEY',
    regex:
      /(?:人民币\s*)?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?\s*(?:万元|元整|元)|人民币\s*[零壹贰叁肆伍陆柒捌玖拾佰仟万亿]+元(?:整)?/g,
    confidence: 0.95,
    source: 'currency-regex',
  },
  // 3. DATE: 年月日、固定期限、工作日、通知期
  {
    type: 'DATE',
    regex:
      /\d{4}年\d{1,2}月\d{1,2}日|(?:共计|期限为|满|提前|超过|逾期|内|离职后)\s*\d{1,3}\s*(?:个工作日|个月|年|日|天)|(?:[一二三四五六七八九十两]{1,3}年|[一二三四五六七八九十]{1,3}个月|三十日|十五日|九十日)/g,
    confidence: 0.91,
    source: 'temporal-regex',
  },
  // 4. PENALTY: 违约金比例、赔偿比例、双倍扣除、没收押金
  {
    type: 'PENALTY',
    regex:
      /(?:按(?:月租金|年租金总额|合同总价款|总价款)的\s*\d+(?:\.\d+)?%|支付违约金(?:人民币)?\s*[\d,]+元|双倍扣除维修费|押金概不退还|违约金[^\n。；，]{0,16}(?:\d+(?:\.\d+)?%|百分之[一二三四五六七八九十]+)|赔偿责任不设上限)/g,
    confidence: 0.92,
    source: 'penalty-pattern',
  },
  // 5. COURT: 人民法院、仲裁委员会（提取后配合左边界清洗，避免吞并“提交/向/由”等引导词）
  {
    type: 'COURT',
    regex:
      /[\u4e00-\u9fff]{2,26}(?:高级|中级|基层|城郊|新区|区|市|县)?人民法院|[\u4e00-\u9fff]{2,26}(?:劳动人事争议|国际经济贸易|经济贸易|商事)?仲裁委员会/g,
    confidence: 0.97,
    source: 'jurisdiction-pattern',
  },
  // 6. LAW_REF: 书名号法律文件及条文编号
  {
    type: 'LAW_REF',
    regex: /《[\u4e00-\u9fff]{2,24}(?:法|法典|条例|规定|办法)》(?:第[一二三四五六七八九十百零\d]+条)?/g,
    confidence: 0.98,
    source: 'statute-ref-regex',
  },
];

const COURT_REGION_ANCHOR_RE =
  /(最高|中国|北京|上海|天津|重庆|河北|山西|辽宁|吉林|黑龙江|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|海南|四川|贵州|云南|陕西|甘肃|青海|台湾|内蒙古|广西|西藏|宁夏|新疆|深圳|广州|杭州|南京|成都|武汉|西安|苏州|青岛|大连|厦门|宁波|长沙|郑州|合肥|福州|济南|昆明|三亚|珠海|佛山|东莞|无锡|常州|南通|温州|嘉兴|绍兴|泉州|烟台|海口|合同履行地|标的物所在地|被告住所地|原告住所地|合同签订地|房屋所在地|用工所在地|当地)/;

const COURT_LEAD_PREFIX_RE =
  /^(?:双方|各方|甲乙双方|甲方|乙方|出租方|承租方|委托方|受托方|用人单位|劳动者|任意一方|一方|协商不成(?:的)?|发生争议(?:的)?|产生纠纷(?:的)?|如有争议|争议|纠纷|同意将|将|依法|均|应|应当|须|需|可|可以|只能|仅可|有权|自愿|提交给?|提请|诉至|起诉至|申请至|呈交|交由|向|由|至|到|在|赴|归|选择|指定|总部|关联公司|公司|注册地|住所地|所在地|偏远|外省|外地|的)+/;

function trimCourtEntitySpan(raw: string): { value: string; delta: number } {
  const regionMatch = COURT_REGION_ANCHOR_RE.exec(raw);
  if (regionMatch && regionMatch.index > 0) {
    const sliced = raw.slice(regionMatch.index);
    if (sliced.length >= 4) {
      return { value: sliced, delta: regionMatch.index };
    }
  }

  let trimmed = raw;
  let delta = 0;
  while (true) {
    const m = COURT_LEAD_PREFIX_RE.exec(trimmed);
    if (!m || m[0].length === 0) break;
    const candidate = trimmed.slice(m[0].length);
    if (candidate.length < 4) break;
    delta += m[0].length;
    trimmed = candidate;
  }

  return { value: trimmed, delta };
}

/**
 * Parse Chinese uppercase currency (e.g. "人民币玖仟伍佰元整") into numeric RMB value
 * to detect inconsistencies against Arabic numeral amounts in the same clause.
 */
export function parseChineseUpperAmount(text: string): number | null {
  const cleaned = text.replace(/人民币|元整|元|\s/g, '');
  if (!/^[零壹贰叁肆伍陆柒捌玖拾佰仟万亿]+$/.test(cleaned)) return null;

  const digitMap: Record<string, number> = {
    零: 0, 壹: 1, 贰: 2, 叁: 3, 肆: 4, 伍: 5, 陆: 6, 柒: 7, 捌: 8, 玖: 9,
  };
  const unitMap: Record<string, number> = {
    拾: 10, 佰: 100, 仟: 1000,
  };

  let total = 0;
  let section = 0;
  let currentDigit = 0;

  for (const ch of cleaned) {
    if (ch in digitMap) {
      currentDigit = digitMap[ch];
    } else if (ch in unitMap) {
      const unit = unitMap[ch];
      section += (currentDigit === 0 ? 1 : currentDigit) * unit;
      currentDigit = 0;
    } else if (ch === '万') {
      section = (section + currentDigit) * 10000;
      total += section;
      section = 0;
      currentDigit = 0;
    } else if (ch === '亿') {
      section = (section + currentDigit) * 100000000;
      total += section;
      section = 0;
      currentDigit = 0;
    }
  }
  total += section + currentDigit;
  return total > 0 ? total : null;
}

export function parseArabicAmount(text: string): number | null {
  const m = text.match(/(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?)\s*(万元|元)?/);
  if (!m) return null;
  const num = Number(m[1].replace(/,/g, ''));
  if (Number.isNaN(num)) return null;
  return m[2] === '万元' ? num * 10000 : num;
}

/**
 * Extract legal entities across the contract text using dictionary + context rules
 * and resolve overlapping spans greedily (longest & highest confidence first).
 */
export function extractLegalEntities(
  contractId: number,
  text: string,
  clauses: ContractClause[] = [],
  options: NerOptions = {}
): NerResult {
  const rawMatches: ExtractedEntity[] = [];

  if (!text || !text.trim()) {
    return {
      entities: [],
      conflicts: [],
      summary_by_type: { PARTY: 0, MONEY: 0, DATE: 0, PENALTY: 0, COURT: 0, LAW_REF: 0 },
    };
  }

  // 1. Custom dictionary exact matching (highest priority when user injects domain entities)
  if (options.customDictionary && options.customDictionary.length > 0) {
    for (const item of options.customDictionary) {
      const term = item.term.trim();
      if (term.length < 2) continue;
      let idx = text.indexOf(term);
      while (idx !== -1) {
        rawMatches.push({
          contract_id: contractId,
          clause_id: findClauseIdForOffset(clauses, idx),
          entity_type: item.entity_type,
          entity_text: term,
          start_offset: idx,
          end_offset: idx + term.length,
          confidence: 0.99,
          source: 'custom-dict',
        });
        idx = text.indexOf(term, idx + term.length);
      }
    }
  }

  // 2. Pattern & rule extraction
  for (const rule of ENTITY_PATTERNS) {
    const regex = new RegExp(rule.regex.source, rule.regex.flags);
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
      const matchedStr = rule.groupIndex ? m[rule.groupIndex] : m[0];
      if (!matchedStr) continue;
      let cleanedVal = matchedStr.trim();
      if (cleanedVal.length < 2) continue;

      let startOffset = rule.groupIndex
        ? text.indexOf(cleanedVal, m.index)
        : m.index;
      if (startOffset < 0) continue;

      if (rule.type === 'COURT') {
        const trimmedCourt = trimCourtEntitySpan(cleanedVal);
        cleanedVal = trimmedCourt.value;
        startOffset += trimmedCourt.delta;
        if (cleanedVal.length < 4) continue;
      }

      let normalizedValue: string | undefined;
      if (rule.type === 'MONEY') {
        const parsedUpper = parseChineseUpperAmount(cleanedVal);
        const parsedArabic = parseArabicAmount(cleanedVal);
        const numeric = parsedUpper ?? parsedArabic;
        if (numeric !== null) {
          normalizedValue = `¥${numeric.toLocaleString('zh-CN')}`;
        }
      }

      rawMatches.push({
        contract_id: contractId,
        clause_id: findClauseIdForOffset(clauses, startOffset),
        entity_type: rule.type,
        entity_text: cleanedVal,
        normalized_value: normalizedValue,
        start_offset: startOffset,
        end_offset: startOffset + cleanedVal.length,
        confidence: rule.confidence,
        source: rule.source,
      });
    }
  }

  // 3. Non-overlapping span resolution (prefer custom-dict, then longer span, then higher confidence)
  rawMatches.sort((a, b) => {
    if (a.source === 'custom-dict' && b.source !== 'custom-dict') return -1;
    if (b.source === 'custom-dict' && a.source !== 'custom-dict') return 1;
    const lenDiff = b.end_offset - b.start_offset - (a.end_offset - a.start_offset);
    if (lenDiff !== 0) return lenDiff;
    return b.confidence - a.confidence;
  });

  const accepted: ExtractedEntity[] = [];
  for (const cand of rawMatches) {
    const overlaps = accepted.some(
      (ex) => !(cand.end_offset <= ex.start_offset || cand.start_offset >= ex.end_offset)
    );
    if (!overlaps) {
      accepted.push(cand);
    }
  }
  accepted.sort((a, b) => a.start_offset - b.start_offset);

  // 4. Consistency & conflict detection (e.g., Arabic vs Uppercase RMB mismatch, missing PARTY)
  const conflicts = detectEntityConflicts(text, accepted);

  const summaryByType: Record<EntityType, number> = {
    PARTY: 0,
    MONEY: 0,
    DATE: 0,
    PENALTY: 0,
    COURT: 0,
    LAW_REF: 0,
  };
  for (const e of accepted) {
    summaryByType[e.entity_type]++;
  }

  return {
    entities: accepted,
    conflicts,
    summary_by_type: summaryByType,
  };
}

function findClauseIdForOffset(clauses: ContractClause[], offset: number): number | null {
  for (const c of clauses) {
    if (offset >= c.start_offset && offset <= c.end_offset) {
      return c.id;
    }
  }
  return null;
}

export function detectEntityConflicts(
  text: string,
  entities: ExtractedEntity[]
): EntityConflict[] {
  const conflicts: EntityConflict[] = [];

  // Check adjacent Arabic + Uppercase money pair within 25 characters (e.g. "8,500元（大写：人民币玖仟伍佰元整）")
  const moneyEntities = entities.filter((e) => e.entity_type === 'MONEY');
  for (let i = 0; i < moneyEntities.length - 1; i++) {
    const a = moneyEntities[i];
    const b = moneyEntities[i + 1];
    if (b.start_offset - a.end_offset <= 20) {
      const valA = parseArabicAmount(a.entity_text) ?? parseChineseUpperAmount(a.entity_text);
      const valB = parseChineseUpperAmount(b.entity_text) ?? parseArabicAmount(b.entity_text);
      if (valA !== null && valB !== null && valA !== valB) {
        const between = text.slice(a.end_offset, b.start_offset);
        if (between.includes('大写') || between.includes('（') || between.includes('(')) {
          conflicts.push({
            severity: 'ERROR',
            title: '合同金额大小写不一致',
            detail: `检测到相邻的小写金额「${a.entity_text}」（¥${valA.toLocaleString('zh-CN')}）与大写金额「${b.entity_text}」（¥${valB.toLocaleString('zh-CN')}）存在 ¥${Math.abs(valA - valB).toLocaleString('zh-CN')} 差额，易引发重大履行争议。`,
            related_entities: [a.entity_text, b.entity_text],
          });
        }
      }
    }
  }

  const partyCount = entities.filter((e) => e.entity_type === 'PARTY').length;
  if (partyCount < 2 && text.length >= 60) {
    conflicts.push({
      severity: 'WARNING',
      title: '合同签约主体信息不完整',
      detail: `当前仅识别出 ${partyCount} 个签约主体（甲方/乙方），建议核实合同首部是否缺失自然人姓名或企业法定全称。`,
      related_entities: entities.filter((e) => e.entity_type === 'PARTY').map((e) => e.entity_text),
    });
  }

  return conflicts;
}

/**
 * Built-in annotated Chinese legal NER benchmark set for real Precision / Recall / F1 evaluation.
 */
interface AnnotatedNerSample {
  text: string;
  gold: Array<{ entity_type: EntityType; entity_text: string }>;
}

const NER_GOLD_BENCHMARK: AnnotatedNerSample[] = [
  {
    text: '甲方：北京恒通置业有限公司\n乙方：林致远\n租赁期自2026年5月1日起，月租金人民币8,500元，争议提交北京市朝阳区人民法院解决。',
    gold: [
      { entity_type: 'PARTY', entity_text: '北京恒通置业有限公司' },
      { entity_type: 'PARTY', entity_text: '林致远' },
      { entity_type: 'DATE', entity_text: '2026年5月1日' },
      { entity_type: 'MONEY', entity_text: '人民币8,500元' },
      { entity_type: 'COURT', entity_text: '北京市朝阳区人民法院' },
    ],
  },
  {
    text: '委托方：星辰数科（上海）有限公司\n受托方：智汇云创软件技术有限公司\n合同总价款为人民币480,000元，逾期按合同总价款的2%支付违约金，适用《中华人民共和国民法典》。',
    gold: [
      { entity_type: 'PARTY', entity_text: '星辰数科（上海）有限公司' },
      { entity_type: 'PARTY', entity_text: '智汇云创软件技术有限公司' },
      { entity_type: 'MONEY', entity_text: '人民币480,000元' },
      { entity_type: 'PENALTY', entity_text: '按合同总价款的2%' },
      { entity_type: 'LAW_REF', entity_text: '《中华人民共和国民法典》' },
    ],
  },
  {
    text: '用人单位：云帆智能科技有限公司\n劳动者：陈思远\n期限自2026年7月1日至2028年6月30日，适用《中华人民共和国劳动合同法》，可向深圳市南山区劳动人事争议仲裁委员会申请仲裁。',
    gold: [
      { entity_type: 'PARTY', entity_text: '云帆智能科技有限公司' },
      { entity_type: 'PARTY', entity_text: '陈思远' },
      { entity_type: 'DATE', entity_text: '2026年7月1日' },
      { entity_type: 'DATE', entity_text: '2028年6月30日' },
      { entity_type: 'LAW_REF', entity_text: '《中华人民共和国劳动合同法》' },
      { entity_type: 'COURT', entity_text: '深圳市南山区劳动人事争议仲裁委员会' },
    ],
  },
];

export function evaluateModule2Ner() {
  let tp = 0;
  let fp = 0;
  let fn = 0;

  const perType: Record<EntityType, { tp: number; fp: number; fn: number }> = {
    PARTY: { tp: 0, fp: 0, fn: 0 },
    MONEY: { tp: 0, fp: 0, fn: 0 },
    DATE: { tp: 0, fp: 0, fn: 0 },
    PENALTY: { tp: 0, fp: 0, fn: 0 },
    COURT: { tp: 0, fp: 0, fn: 0 },
    LAW_REF: { tp: 0, fp: 0, fn: 0 },
  };

  for (const sample of NER_GOLD_BENCHMARK) {
    const pred = extractLegalEntities(0, sample.text).entities;
    const goldKeys = new Set(sample.gold.map((g) => `${g.entity_type}::${g.entity_text}`));
    const predKeys = new Set(pred.map((p) => `${p.entity_type}::${p.entity_text}`));

    for (const k of predKeys) {
      const [type] = k.split('::') as [EntityType, string];
      if (goldKeys.has(k)) {
        tp++;
        perType[type].tp++;
      } else {
        fp++;
        perType[type].fp++;
      }
    }
    for (const k of goldKeys) {
      const [type] = k.split('::') as [EntityType, string];
      if (!predKeys.has(k)) {
        fn++;
        perType[type].fn++;
      }
    }
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  // Normal + boundary + abnormal test cases
  const testCases: TestCaseResult[] = [];
  const runCase = (
    name: string,
    type: 'normal' | 'boundary' | 'abnormal',
    input: string,
    expected: string,
    check: (res: NerResult) => { ok: boolean; actual: string }
  ) => {
    const t0 = performance.now();
    const res = extractLegalEntities(0, input);
    const latency = Number((performance.now() - t0).toFixed(2));
    const outcome = check(res);
    testCases.push({
      case_name: name,
      case_type: type,
      input_preview: input.slice(0, 62) || '(空输入)',
      expected,
      actual: outcome.actual,
      passed: outcome.ok,
      latency_ms: latency,
    });
  };

  runCase(
    '正常输入 · 多类法律实体联合抽取',
    'normal',
    '甲方：华清科技有限公司\n乙方：赵明\n合同金额人民币120,000元，签订日期2026年8月1日，争议由北京市海淀区人民法院管辖。',
    '成功抽取 PARTY×2、MONEY×1、DATE×1、COURT×1',
    (r) => ({
      ok:
        r.summary_by_type.PARTY === 2 &&
        r.summary_by_type.MONEY === 1 &&
        r.summary_by_type.DATE === 1 &&
        r.summary_by_type.COURT === 1,
      actual: `抽取实体 ${r.entities.length} 个（主体${r.summary_by_type.PARTY} / 金额${r.summary_by_type.MONEY} / 日期${r.summary_by_type.DATE} / 法院${r.summary_by_type.COURT}）`,
    })
  );

  runCase(
    '边界输入 · 大小写金额不一致冲突预警',
    'boundary',
    '甲方：星河租房有限公司\n乙方：周宁\n本合同月租金为人民币8,500元（大写：人民币玖仟伍佰元整）。',
    '精准触发“合同金额大小写不一致”高危冲突告警',
    (r) => ({
      ok: r.conflicts.some((c) => c.title.includes('大小写不一致')),
      actual:
        r.conflicts.length > 0
          ? `触发冲突告警：${r.conflicts[0].title}`
          : '未触发金额冲突告警',
    })
  );

  runCase(
    '异常输入 · 无实体普通陈述句',
    'abnormal',
    '今日例会讨论了第三季度市场推广预算分配与品牌视觉升级的排期建议。',
    '返回 0 个法律实体，无误报',
    (r) => ({
      ok: r.entities.length === 0,
      actual: `实际抽取实体 ${r.entities.length} 个`,
    })
  );

  runCase(
    '异常输入 · 空字符串安全处理',
    'abnormal',
    '',
    '安全返回空数组与零统计，不抛出异常',
    (r) => ({
      ok: r.entities.length === 0 && r.conflicts.length === 0,
      actual: `实体数 ${r.entities.length}，冲突数 ${r.conflicts.length}`,
    })
  );

  return {
    metrics: {
      precision: Number((precision * 100).toFixed(2)),
      recall: Number((recall * 100).toFixed(2)),
      f1: Number((f1 * 100).toFixed(2)),
      tp,
      fp,
      fn,
      per_type: Object.entries(perType).map(([type, counts]) => {
        const p = counts.tp + counts.fp > 0 ? counts.tp / (counts.tp + counts.fp) : 0;
        const r = counts.tp + counts.fn > 0 ? counts.tp / (counts.tp + counts.fn) : 0;
        const f = p + r > 0 ? (2 * p * r) / (p + r) : 0;
        return {
          entity_type: type as EntityType,
          precision: Number((p * 100).toFixed(1)),
          recall: Number((r * 100).toFixed(1)),
          f1: Number((f * 100).toFixed(1)),
        };
      }),
    },
    test_cases: testCases,
  };
}
