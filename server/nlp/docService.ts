import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import path from 'path';
import type { ReviewReport, RiskIndexBreakdown, RuleHit } from '../../src/shared/types.ts';

const ALLOWED_EXTENSIONS = new Set(['.txt', '.md', '.docx', '.pdf']);

/**
 * Parse uploaded contract document buffer (.docx / .pdf / .txt / .md) into plain UTF-8 text.
 */
export async function parseUploadedContractFile(
  filename: string,
  buffer: Buffer
): Promise<{ text: string; file_type: string; char_count: number }> {
  const ext = path.extname(filename || '').toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error('仅支持上传 .docx、.pdf、.txt 或 .md 格式的合同文件。');
  }
  if (!buffer || buffer.length === 0) {
    throw new Error('上传的文件内容为空，请检查后重试。');
  }

  let extracted = '';

  if (ext === '.txt' || ext === '.md') {
    extracted = buffer.toString('utf-8');
  } else if (ext === '.docx') {
    const result = await mammoth.extractRawText({ buffer });
    extracted = result.value ?? '';
  } else if (ext === '.pdf') {
    const pdfResult = await extractText(new Uint8Array(buffer), { mergePages: true });
    extracted = Array.isArray(pdfResult.text)
      ? pdfResult.text.join('\n')
      : String(pdfResult.text ?? '');
  }

  const trimmed = extracted.trim();
  if (!trimmed) {
    throw new Error(
      ext === '.pdf'
        ? '未能从该 PDF 中提取出可编辑文字（可能是纯扫描图片 PDF），请使用含文字层的 PDF 或 DOCX 文件。'
        : '文件解析结果为空，请确认文档包含有效合同正文。'
    );
  }

  return {
    text: trimmed.slice(0, 60000),
    file_type: ext.replace('.', '').toUpperCase(),
    char_count: Math.min(trimmed.length, 60000),
  };
}

/**
 * Generate a clean, professional Word (.docx) Contract Review Report buffer.
 */
export async function buildReviewReportDocx(params: {
  contractTitle: string;
  contractType: string;
  report: ReviewReport;
  riskBreakdown?: RiskIndexBreakdown;
  ruleHits?: RuleHit[];
}): Promise<Buffer> {
  const { contractTitle, contractType, report, riskBreakdown, ruleHits = [] } = params;

  const riskTextMap = {
    HIGH: '高风险',
    MEDIUM: '中风险',
    LOW: '合规 / 低风险',
  };

  const riskColorMap = {
    HIGH: 'DC2626',
    MEDIUM: 'D97706',
    LOW: '16A34A',
  };

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      text: `《${contractTitle}》智能合规审查报告`,
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 200 },
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 320 },
      children: [
        new TextRun({
          text: `合同类型：${contractType}   |   总体评级：`,
          size: 20,
          color: '475569',
        }),
        new TextRun({
          text: riskTextMap[report.overall_risk],
          bold: true,
          size: 20,
          color: riskColorMap[report.overall_risk],
        }),
        ...(riskBreakdown
          ? [
              new TextRun({
                text: `   |   综合风险指数：${riskBreakdown.score} / 100`,
                bold: true,
                size: 20,
                color: riskColorMap[riskBreakdown.level],
              }),
            ]
          : []),
        new TextRun({
          text: `   |   生成时间：${report.created_at}`,
          size: 20,
          color: '64748B',
        }),
      ],
    }),

    // Section 1: Executive Summary
    new Paragraph({
      text: '一、总体合规评估摘要',
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 240, after: 140 },
    }),
    new Paragraph({
      text: report.executive_summary,
      spacing: { after: 220, line: 340 },
    }),
  ];

  // Optional Section: Corporate Policy & Rule Hits
  if (ruleHits.length > 0) {
    children.push(
      new Paragraph({
        text: '二、规则引擎与企业内控红线命中清单',
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 240, after: 140 },
      })
    );

    const ruleRows = [
      new TableRow({
        tableHeader: true,
        children: ['规则名称', '类型与级别', '命中关键词', '整改建议'].map(
          (header) =>
            new TableCell({
              shading: { fill: 'F1F5F9', type: ShadingType.CLEAR, color: 'auto' },
              children: [
                new Paragraph({
                  children: [new TextRun({ text: header, bold: true, size: 19, color: '0F172A' })],
                }),
              ],
            })
        ),
      }),
      ...ruleHits.map(
        (hit) =>
          new TableRow({
            children: [
              new TableCell({
                children: [new Paragraph({ children: [new TextRun({ text: hit.rule_name, bold: true, size: 18 })] })],
              }),
              new TableCell({
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `${hit.is_policy ? '企业制度红线' : '业务规则'} · ${riskTextMap[hit.risk_level]}`,
                        color: riskColorMap[hit.risk_level],
                        bold: true,
                        size: 18,
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: hit.matched_keywords.join('、'), size: 18 })],
                  }),
                ],
              }),
              new TableCell({
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: hit.advice, size: 18 })],
                  }),
                ],
              }),
            ],
          })
      ),
    ];

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: ruleRows,
      })
    );
  }

  // Clause-by-Clause Findings
  children.push(
    new Paragraph({
      text: ruleHits.length > 0 ? '三、逐条风险解析与公平改写建议' : '二、逐条风险解析与公平改写建议',
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 280, after: 160 },
    })
  );

  for (const item of report.findings) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 100 },
        children: [
          new TextRun({
            text: `条款 #${item.clause_index}：${item.clause_heading}  `,
            bold: true,
            size: 23,
            color: '0F172A',
          }),
          new TextRun({
            text: `[${riskTextMap[item.risk_level]} · ${item.risk_category}]`,
            bold: true,
            size: 20,
            color: riskColorMap[item.risk_level],
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 80, line: 320 },
        children: [
          new TextRun({ text: '风险解析：', bold: true, size: 20 }),
          new TextRun({ text: item.issue_analysis, size: 20 }),
        ],
      }),
      new Paragraph({
        spacing: { after: 120 },
        children: [
          new TextRun({ text: '法条溯源：', bold: true, size: 19, color: '1E3A8A' }),
          new TextRun({
            text: item.cited_law_codes.length > 0 ? item.cited_law_codes.join('、') : '民法典公平原则',
            size: 19,
            color: '1E3A8A',
          }),
        ],
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
          left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
          right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
          insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
          insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
        },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 50, type: WidthType.PERCENTAGE },
                shading: { fill: 'FEF2F2', type: ShadingType.CLEAR, color: 'auto' },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: '原合同风险条款摘录', bold: true, size: 19, color: 'B91C1C' })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 50, type: WidthType.PERCENTAGE },
                shading: { fill: 'F0FDF4', type: ShadingType.CLEAR, color: 'auto' },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: '推荐公平改写条款', bold: true, size: 19, color: '15803D' })],
                  }),
                ],
              }),
            ],
          }),
          new TableRow({
            children: [
              new TableCell({
                width: { size: 50, type: WidthType.PERCENTAGE },
                children: [new Paragraph({ children: [new TextRun({ text: item.original_excerpt, size: 19 })] })],
              }),
              new TableCell({
                width: { size: 50, type: WidthType.PERCENTAGE },
                children: [new Paragraph({ children: [new TextRun({ text: item.suggested_rewrite, size: 19 })] })],
              }),
            ],
          }),
        ],
      }),
      new Paragraph({
        spacing: { before: 100, after: 180, line: 320 },
        children: [
          new TextRun({ text: '商务谈判建议：', bold: true, size: 19, color: '334155' }),
          new TextRun({ text: item.negotiation_tip, size: 19, color: '334155' }),
        ],
      })
    );
  }

  // Cited Laws Appendix
  children.push(
    new Paragraph({
      text: ruleHits.length > 0 ? '四、引用法律条文与企业制度依据' : '三、引用法律条文与企业制度依据',
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 280, after: 140 },
    })
  );

  for (const law of report.cited_laws) {
    children.push(
      new Paragraph({
        spacing: { after: 100, line: 320 },
        children: [
          new TextRun({ text: `[${law.code}] ${law.title}（${law.category}）：`, bold: true, size: 19, color: '1E3A8A' }),
          new TextRun({ text: law.content, size: 19, color: '334155' }),
        ],
      })
    );
  }

  const doc = new Document({
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}

/**
 * Generate a clean, formal, ready-to-sign Word (.docx) file of the revised full contract,
 * optionally appending a structured side-by-side revision log for counterparty negotiation.
 */
export async function buildRevisedContractDocx(params: {
  revision: import('../../src/shared/types.ts').RevisedContractRecord;
  contractType: string;
  includeRedlineAppendix: boolean;
}): Promise<Buffer> {
  const { revision, contractType, includeRedlineAppendix } = params;

  const lines = revision.revised_text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim());

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      text: revision.revised_title,
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 260 },
    }),
  ];

  // Skip leading duplicate title line if the model repeated the exact title on line 1
  let startIdx = 0;
  if (
    lines[0] &&
    (lines[0] === revision.revised_title ||
      lines[0].replace(/[《》\s]/g, '') === revision.revised_title.replace(/[《》\s]/g, ''))
  ) {
    startIdx = 1;
  }

  const headingPattern = /^(第[一二三四五六七八九十百零\d]+[条章节款]|[一二三四五六七八九十]+、)/;

  for (let i = startIdx; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;

    if (headingPattern.test(line)) {
      const splitMatch = line.match(/^((?:第[一二三四五六七八九十百零\d]+[条章节款]|[一二三四五六七八九十]+、)[^：:。\n]{0,20}[：:]?)(.*)$/);
      if (splitMatch && splitMatch[2].trim()) {
        children.push(
          new Paragraph({
            spacing: { before: 180, after: 100, line: 360 },
            children: [
              new TextRun({ text: splitMatch[1], bold: true, size: 22, color: '141413' }),
              new TextRun({ text: splitMatch[2], size: 22, color: '141413' }),
            ],
          })
        );
      } else {
        children.push(
          new Paragraph({
            spacing: { before: 200, after: 100, line: 360 },
            children: [new TextRun({ text: line, bold: true, size: 23, color: '141413' })],
          })
        );
      }
    } else {
      children.push(
        new Paragraph({
          spacing: { after: 120, line: 360 },
          children: [new TextRun({ text: line, size: 22, color: '141413' })],
        })
      );
    }
  }

  if (includeRedlineAppendix && revision.changes.length > 0) {
    children.push(
      new Paragraph({
        text: '附：合规修订对照说明',
        heading: HeadingLevel.HEADING_1,
        pageBreakBefore: true,
        spacing: { before: 200, after: 140 },
      }),
      new Paragraph({
        spacing: { after: 180, line: 340 },
        children: [
          new TextRun({
            text: `合同类型：${contractType}   |   修订时间：${revision.created_at}`,
            size: 19,
            color: '5E5C55',
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 200, line: 340 },
        children: [
          new TextRun({ text: '修订概要：', bold: true, size: 20, color: '141413' }),
          new TextRun({ text: revision.summary_of_changes, size: 20, color: '3D3D3A' }),
        ],
      })
    );

    const rows = [
      new TableRow({
        tableHeader: true,
        children: ['条款', '原合同内容', '修订后内容', '修改原因'].map(
          (header, idx) =>
            new TableCell({
              width: {
                size: idx === 0 ? 15 : idx === 3 ? 21 : 32,
                type: WidthType.PERCENTAGE,
              },
              shading: { fill: 'EFECE3', type: ShadingType.CLEAR, color: 'auto' },
              children: [
                new Paragraph({
                  children: [new TextRun({ text: header, bold: true, size: 19, color: '141413' })],
                }),
              ],
            })
        ),
      }),
      ...revision.changes.map(
        (c) =>
          new TableRow({
            children: [
              new TableCell({
                width: { size: 15, type: WidthType.PERCENTAGE },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: c.clause_heading, bold: true, size: 18 })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 32, type: WidthType.PERCENTAGE },
                shading: { fill: 'FBF1F0', type: ShadingType.CLEAR, color: 'auto' },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: c.original_text, size: 18, color: '7F231C' })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 32, type: WidthType.PERCENTAGE },
                shading: { fill: 'EFF7F1', type: ShadingType.CLEAR, color: 'auto' },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: c.revised_text, size: 18, color: '1E4D32' })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 21, type: WidthType.PERCENTAGE },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: c.change_reason, size: 18, color: '3D3D3A' })],
                  }),
                ],
              }),
            ],
          })
      ),
    ];

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4, color: 'D4D0C3' },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D4D0C3' },
          left: { style: BorderStyle.SINGLE, size: 4, color: 'D4D0C3' },
          right: { style: BorderStyle.SINGLE, size: 4, color: 'D4D0C3' },
          insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E5E2D7' },
          insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E5E2D7' },
        },
        rows,
      })
    );
  }

  const doc = new Document({
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}

