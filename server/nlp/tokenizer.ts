/**
 * Chinese Legal Domain Tokenizer (Reverse Maximum Matching + Stopwords + N-gram)
 * Shared across Modules 1, 2, 3, and 4 for transparent, inspectable classical NLP.
 */

export const DEFAULT_LEGAL_DICTIONARY: string[] = [
  // 法律主体与角色
  '甲方', '乙方', '出租方', '承租方', '出租人', '承租人', '委托方', '受托方',
  '用人单位', '劳动者', '出卖人', '买受人', '采购方', '供应方', '实习单位',
  '实习生', '用工方', '房东', '租客', '人民法院', '仲裁委员会', '物业管理', '第三方',
  // 合同核心概念与解除
  '格式条款', '霸王条款', '免责条款', '提示说明义务', '公平原则', '显失公平',
  '合同解除', '单方解除', '法定解除', '约定解除', '协商一致', '无条件搬离',
  '无责收回', '无理由单方终止', '无限期顺延', '单方', '解约', '解除合同', '提前解约',
  '违约责任', '违约金', '损失赔偿', '实际损失', '惩罚性违约金', '高额违约金',
  '定金', '押金', '退还押金', '克扣押金', '没收押金', '概不退还', '自然损耗',
  '自然折旧', '维修义务', '维修费用', '主体结构', '隐蔽管线', '买卖不破租赁',
  '房屋租赁', '租房', '提前退租', '提前收回', '断水断电', '强行换锁', '概不负责',
  // 知识产权与技术合同
  '知识产权', '背景知识产权', '著作权', '专利权', '专利技术', '源代码',
  '通用组件', '通用组件库', '底层算法', '委托开发', '独占所有', '技术合同',
  '预付款', '尾款', '增值税专用发票', '验收付款', '验收期限', '赔偿上限', '不设上限',
  // 劳动、兼职与实习场景
  '劳动合同', '劳动合同法', '劳动报酬', '试用期', '延长试用期', '试岗期', '无薪试岗',
  '暑期兼职', '暑假工', '暑期工', '兼职', '小时工', '非全日制', '结算周期',
  '实习协议', '实习津贴', '服务期', '毕业服务期', '专项培训', '提前离职',
  '扣押', '扣押证件', '扣押身份证', '扣押学生证', '身份证', '学生证', '毕业证',
  '工服押金', '岗位保证金', '入职押金', '克扣工资', '克扣报酬',
  '工伤', '人身意外', '人身损害', '烫伤', '摔伤', '财产损失',
  '加班费', '超时加班', '延长工作时间', '法定节假日',
  '竞业限制', '经济补偿', '不另行支付', '保密义务', '保密协议', '职务技术成果',
  '社会保险', '住房公积金',
  // 买卖采购与质量验收
  '买卖合同', '采购合同', '质量检验期', '检验期限', '隐蔽瑕疵', '外观瑕疵',
  '质量缺陷', '担保责任', '货款', '批次验收', '验收',
  // 管辖、法律依据与企业制度
  '争议解决', '协议管辖', '管辖法院', '诉讼解决', '放弃起诉', '起诉权利',
  '民法典', '著作权法', '民事诉讼法', '劳动法', '不可抗力', '合理期限', '书面通知',
  '实际联系', '维权成本', '过分高于', '适当减少', '双倍扣除', '逾期支付',
  '房屋占用', '年租金', '月租金', '主合同标的额', '全额退还',
  '企业规章制度', '内控红线', '制度冲突',
  '自行承担', '无权', '不得', '无需承担', '无须承担', '不承担', '不予退还',
];

export const CHINESE_STOPWORDS = new Set<string>([
  '的', '了', '和', '与', '或', '及', '等', '在', '于', '对', '为', '由', '将',
  '被', '把', '按', '向', '以', '而', '且', '并', '但', '若', '如', '则', '之',
  '其', '本', '该', '此', '应', '应当', '可以', '进行', '有关', '相关', '根据',
  '规定', '情形', '下列', '之一', '以上', '以下', '以内', '超过', '任何', '一切',
  '双方', '一方', '对方', '当事人', '合同', '协议', '条款', '内容', '方式',
  '期间', '期内', '过程', '履行', '发生', '产生', '引起', '作为', '属于',
]);

export interface TokenizeOptions {
  customWords?: string[];
  removeStopwords?: boolean;
  includeBigrams?: boolean;
}

const MAX_WORD_LEN = 10;

export function buildDictionarySet(customWords: string[] = []): Set<string> {
  const dict = new Set<string>(DEFAULT_LEGAL_DICTIONARY);
  for (const w of customWords) {
    const cleaned = w.trim();
    if (cleaned.length >= 2) {
      dict.add(cleaned);
    }
  }
  return dict;
}

/**
 * Reverse Maximum Matching (RMM) Chinese tokenizer with alphanumeric token preservation.
 */
export function tokenizeChineseLegal(
  text: string,
  options: TokenizeOptions = {}
): string[] {
  const { customWords = [], removeStopwords = true, includeBigrams = false } = options;
  if (!text || typeof text !== 'string') return [];

  const dict = buildDictionarySet(customWords);
  // Split into contiguous Chinese chunks and alphanumeric/number chunks
  const segments = text.match(/[\u4e00-\u9fff]+|[a-zA-Z0-9]+(?:[.%,-][a-zA-Z0-9]+)*/g) || [];
  const tokens: string[] = [];

  for (const seg of segments) {
    if (/^[a-zA-Z0-9]/.test(seg)) {
      const lower = seg.toLowerCase();
      if (lower.length >= 1) tokens.push(lower);
      continue;
    }

    // Reverse Maximum Matching on Chinese segment
    const segTokens: string[] = [];
    let end = seg.length;
    while (end > 0) {
      let matched = false;
      const maxLen = Math.min(MAX_WORD_LEN, end);
      for (let len = maxLen; len >= 2; len--) {
        const candidate = seg.slice(end - len, end);
        if (dict.has(candidate)) {
          segTokens.unshift(candidate);
          end -= len;
          matched = true;
          break;
        }
      }
      if (!matched) {
        // Fallback: take 2-char chunk if remaining looks like standard word, else 1-char
        segTokens.unshift(seg.slice(end - 1, end));
        end -= 1;
      }
    }

    // Merge consecutive single Chinese characters into bigrams when helpful for recall
    for (let i = 0; i < segTokens.length; i++) {
      const tok = segTokens[i];
      if (!removeStopwords || !CHINESE_STOPWORDS.has(tok)) {
        if (tok.length >= 2 || /^[0-9a-zA-Z]/.test(tok)) {
          tokens.push(tok);
        } else if (!CHINESE_STOPWORDS.has(tok)) {
          tokens.push(tok);
        }
      }
      if (includeBigrams && i + 1 < segTokens.length) {
        const bi = segTokens[i] + segTokens[i + 1];
        if (bi.length >= 2 && bi.length <= 4 && !CHINESE_STOPWORDS.has(bi)) {
          tokens.push(bi);
        }
      }
    }
  }

  return tokens;
}

/**
 * Character 2-gram + word token feature set for semantic fallback cosine similarity.
 */
export function extractCharNgrams(text: string): string[] {
  const clean = text.replace(/[^\u4e00-\u9fffa-zA-Z0-9]/g, '').toLowerCase();
  const grams: string[] = [];
  for (let i = 0; i < clean.length - 1; i++) {
    grams.push(clean.slice(i, i + 2));
  }
  return grams;
}

export function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (!vecA.length || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
