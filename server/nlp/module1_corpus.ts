import { tokenizeChineseLegal } from './tokenizer.ts';
import type { TestCaseResult } from '../../src/shared/types.ts';

export interface CleanStats {
  raw_length: number;
  cleaned_length: number;
  removed_chars: number;
  removed_control_chars: number;
  normalized_spaces: number;
  removed_page_markers: number;
}

export interface SegmentedClause {
  clause_index: number;
  heading: string;
  content: string;
  start_offset: number;
  end_offset: number;
  strategy: 'article' | 'window';
}

export interface SegmentOptions {
  strategy?: 'article' | 'window';
  maxChunkSize?: number;
  overlap?: number;
}

/**
 * Step 1: Clean raw contract text (normalize line endings, strip control chars,
 * strip page headers/footers like "第 1 页 共 5 页", normalize full-width spaces).
 */
export function cleanContractText(rawText: string): {
  cleanedText: string;
  stats: CleanStats;
} {
  if (!rawText || typeof rawText !== 'string') {
    return {
      cleanedText: '',
      stats: {
        raw_length: 0,
        cleaned_length: 0,
        removed_chars: 0,
        removed_control_chars: 0,
        normalized_spaces: 0,
        removed_page_markers: 0,
      },
    };
  }

  const rawLength = rawText.length;
  let text = rawText.replace(/\r\n?/g, '\n');

  // Count and strip invisible/control characters except newline and tab
  const controlMatches = text.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFEFF\u200B-\u200D]/g);
  const removedControlChars = controlMatches ? controlMatches.length : 0;
  text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFEFF\u200B-\u200D]/g, '');

  // Strip typical page markers e.g. "第 2 页 / 共 8 页" or "- 3 -"
  const pageRegex = /(?:^|\n)\s*(?:第\s*\d+\s*页(?:\s*[/／]?\s*共\s*\d+\s*页)?|[-—]{1,3}\s*\d+\s*[-—]{1,3})\s*(?=\n|$)/g;
  const pageMatches = text.match(pageRegex);
  const removedPageMarkers = pageMatches ? pageMatches.length : 0;
  text = text.replace(pageRegex, '\n');

  // Normalize full-width spaces and repeated spaces/newlines
  const spaceMatches = text.match(/[\u3000\t ]{2,}/g);
  const normalizedSpaces = spaceMatches ? spaceMatches.length : 0;
  text = text
    .replace(/\u3000/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    cleanedText: text,
    stats: {
      raw_length: rawLength,
      cleaned_length: text.length,
      removed_chars: Math.max(0, rawLength - text.length),
      removed_control_chars: removedControlChars,
      normalized_spaces: normalizedSpaces,
      removed_page_markers: removedPageMarkers,
    },
  };
}

/**
 * Step 2: Segment cleaned contract text by Chinese legal article structure ("第一条 ...")
 * or fixed sliding window with configurable overlap.
 */
export function segmentContractClauses(
  cleanedText: string,
  options: SegmentOptions = {}
): SegmentedClause[] {
  const strategy = options.strategy === 'window' ? 'window' : 'article';
  const maxChunkSize = Math.max(80, Math.min(1200, Number(options.maxChunkSize) || 350));
  const overlap = Math.max(0, Math.min(Math.floor(maxChunkSize / 2), Number(options.overlap) || 40));

  if (!cleanedText.trim()) return [];

  if (strategy === 'window') {
    return segmentByWindow(cleanedText, maxChunkSize, overlap);
  }

  // Article-based structural segmentation using Chinese legal numbering regex
  const articleRegex = /(?:^|\n)(第[一二三四五六七八九十百零\d]+条[^\n]*)/g;
  const matches: Array<{ heading: string; start: number; lineStart: number }> = [];
  let match: RegExpExecArray | null;

  while ((match = articleRegex.exec(cleanedText)) !== null) {
    const fullMatchStart = match.index;
    const heading = match[1].trim();
    const headingStart = cleanedText.indexOf(heading, fullMatchStart);
    matches.push({ heading, start: headingStart, lineStart: fullMatchStart });
  }

  if (matches.length === 0) {
    // Fallback to paragraph/window segmentation if no "第X条" markers exist
    const paragraphs = cleanedText
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (paragraphs.length > 1) {
      let cursor = 0;
      return paragraphs.map((p, idx) => {
        const start = cleanedText.indexOf(p, cursor);
        const end = start + p.length;
        cursor = end;
        return {
          clause_index: idx + 1,
          heading: idx === 0 ? '合同首部/段落 1' : `段落 ${idx + 1}`,
          content: p,
          start_offset: Math.max(0, start),
          end_offset: Math.max(0, end),
          strategy: 'article' as const,
        };
      });
    }
    return segmentByWindow(cleanedText, maxChunkSize, overlap);
  }

  const clauses: SegmentedClause[] = [];

  // Optional preamble before 第一条
  const preamble = cleanedText.slice(0, matches[0].start).trim();
  if (preamble.length >= 10) {
    const pStart = cleanedText.indexOf(preamble);
    clauses.push({
      clause_index: 0,
      heading: '合同首部与主体信息',
      content: preamble,
      start_offset: Math.max(0, pStart),
      end_offset: Math.max(0, pStart + preamble.length),
      strategy: 'article',
    });
  }

  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : cleanedText.length;
    const block = cleanedText.slice(current.start, nextStart).trim();

    if (block.length <= maxChunkSize) {
      clauses.push({
        clause_index: clauses.length + 1,
        heading: current.heading.slice(0, 48),
        content: block,
        start_offset: current.start,
        end_offset: current.start + block.length,
        strategy: 'article',
      });
    } else {
      // Split overly long article with sliding sub-windows while preserving heading
      let localPos = 0;
      let partIdx = 1;
      while (localPos < block.length) {
        const subEnd = Math.min(block.length, localPos + maxChunkSize);
        const subText = block.slice(localPos, subEnd).trim();
        clauses.push({
          clause_index: clauses.length + 1,
          heading: `${current.heading.slice(0, 36)}（分段 ${partIdx}）`,
          content: subText,
          start_offset: current.start + localPos,
          end_offset: current.start + subEnd,
          strategy: 'article',
        });
        if (subEnd >= block.length) break;
        localPos = Math.max(localPos + 1, subEnd - overlap);
        partIdx++;
      }
    }
  }

  // Re-index cleanly from 1..N
  return clauses.map((c, i) => ({ ...c, clause_index: i + 1 }));
}

function segmentByWindow(
  text: string,
  maxChunkSize: number,
  overlap: number
): SegmentedClause[] {
  const result: SegmentedClause[] = [];
  let pos = 0;
  let idx = 1;
  while (pos < text.length) {
    const end = Math.min(text.length, pos + maxChunkSize);
    const slice = text.slice(pos, end).trim();
    if (slice.length > 0) {
      result.push({
        clause_index: idx++,
        heading: `滑窗切块 #${idx - 1}（${pos}-${end}）`,
        content: slice,
        start_offset: pos,
        end_offset: end,
        strategy: 'window',
      });
    }
    if (end >= text.length) break;
    pos = Math.max(pos + 1, end - overlap);
  }
  return result;
}

/**
 * Step 3: Build lightweight corpus inverted index statistics (Top terms & DF).
 */
export function buildCorpusVocabularyStats(documents: Array<{ id: number; text: string }>) {
  const docFreq = new Map<string, number>();
  const termFreq = new Map<string, number>();
  let totalTokens = 0;

  for (const doc of documents) {
    const tokens = tokenizeChineseLegal(doc.text, { removeStopwords: true });
    totalTokens += tokens.length;
    const seenInDoc = new Set<string>();
    for (const t of tokens) {
      termFreq.set(t, (termFreq.get(t) ?? 0) + 1);
      if (!seenInDoc.has(t)) {
        seenInDoc.add(t);
        docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
      }
    }
  }

  const topTerms = Array.from(termFreq.entries())
    .filter(([term]) => term.length >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 16)
    .map(([term, tf]) => ({
      term,
      tf,
      df: docFreq.get(term) ?? 0,
    }));

  return {
    document_count: documents.length,
    vocabulary_size: termFreq.size,
    total_tokens: totalTokens,
    top_terms: topTerms,
  };
}

/**
 * Standard normal & boundary test suite for Module 1 (Corpus & Segmentation).
 */
export function runModule1Tests(): {
  results: TestCaseResult[];
  metrics: { pass_rate: number; avg_latency_ms: number };
} {
  const cases: Array<{
    name: string;
    type: 'normal' | 'boundary' | 'abnormal';
    input: string;
    options: SegmentOptions;
    expected: string;
    verify: (cleaned: string, clauses: SegmentedClause[], stats: CleanStats) => { ok: boolean; actual: string };
  }> = [
    {
      name: '正常输入 · 标准条款结构切分',
      type: 'normal',
      input:
        '租赁合同\n甲方：张三\n第一条 租金条款\n月租金5000元。\n第二条 违约责任\n逾期支付按日千分之五计息。',
      options: { strategy: 'article', maxChunkSize: 300, overlap: 30 },
      expected: '识别首部 + 第一条 + 第二条，共切分出 3 个结构块',
      verify: (_c, clauses) => ({
        ok: clauses.length === 3 && clauses[1].heading.includes('第一条'),
        actual: `实际切分 ${clauses.length} 块（标题：${clauses.map((x) => x.heading).join(' / ')}）`,
      }),
    },
    {
      name: '正常输入 · 含页码与控制符噪声清洗',
      type: 'normal',
      input: '合同正文\u200B\u0007\n第 1 页 / 共 3 页\n第一条 标的\n设备　　采购协议。\n- 2 -\n第二条 交付\n按期交付。',
      options: { strategy: 'article', maxChunkSize: 300, overlap: 30 },
      expected: '清除控制字符与页码标记，并完成条款切分',
      verify: (_c, clauses, stats) => ({
        ok: stats.removed_control_chars >= 2 && stats.removed_page_markers >= 2 && clauses.length >= 2,
        actual: `清除控制符 ${stats.removed_control_chars} 个、页码 ${stats.removed_page_markers} 处，切分 ${clauses.length} 块`,
      }),
    },
    {
      name: '边界输入 · 无条文编号长文本自动滑窗切分',
      type: 'boundary',
      input: '甲方同意向乙方采购一批高精度工业视觉检测设备用于产线质检。'.repeat(12),
      options: { strategy: 'article', maxChunkSize: 120, overlap: 20 },
      expected: '无“第X条”标记时优雅回退至滑窗切分且块长不超过120字',
      verify: (_c, clauses) => ({
        ok: clauses.length >= 3 && clauses.every((x) => x.content.length <= 120),
        actual: `自动回退滑窗生成 ${clauses.length} 块，最大块长 ${Math.max(...clauses.map((x) => x.content.length))} 字`,
      }),
    },
    {
      name: '异常输入 · 纯空白与零宽字符拦截',
      type: 'abnormal',
      input: '   \n\t\u3000\u200B\n   ',
      options: { strategy: 'article', maxChunkSize: 300, overlap: 30 },
      expected: '清洗后为空字符串，返回 0 个条款且不抛出异常',
      verify: (cleaned, clauses) => ({
        ok: cleaned.length === 0 && clauses.length === 0,
        actual: `清洗后长度 ${cleaned.length}，切分块数 ${clauses.length}（无异常崩溃）`,
      }),
    },
  ];

  const results: TestCaseResult[] = cases.map((tc) => {
    const t0 = performance.now();
    const { cleanedText, stats } = cleanContractText(tc.input);
    const clauses = segmentContractClauses(cleanedText, tc.options);
    const latency = Number((performance.now() - t0).toFixed(2));
    const check = tc.verify(cleanedText, clauses, stats);
    return {
      case_name: tc.name,
      case_type: tc.type,
      input_preview: tc.input.replace(/\s+/g, ' ').slice(0, 60) || '(纯空白字符)',
      expected: tc.expected,
      actual: check.actual,
      passed: check.ok,
      latency_ms: latency,
    };
  });

  const passed = results.filter((r) => r.passed).length;
  const avgLatency = Number(
    (results.reduce((s, r) => s + r.latency_ms, 0) / Math.max(1, results.length)).toFixed(2)
  );

  return {
    results,
    metrics: {
      pass_rate: Number(((passed / results.length) * 100).toFixed(1)),
      avg_latency_ms: avgLatency,
    },
  };
}
