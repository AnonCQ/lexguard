import { CheckCircle2, XCircle } from 'lucide-react';
import type { TestCaseResult } from '../shared/types.ts';

interface TestResultsTableProps {
  results: TestCaseResult[];
  emptyMessage?: string;
}

const CASE_TYPE_LABELS: Record<TestCaseResult['case_type'], string> = {
  normal: '正常输入',
  boundary: '边界输入',
  abnormal: '异常输入',
};

export function TestResultsTable({ results, emptyMessage }: TestResultsTableProps) {
  if (results.length === 0) {
    return (
      <div className="border border-dashed border-[#CBD5E1] rounded-lg p-8 text-center text-sm text-[#475569]">
        {emptyMessage ?? '点击上方评测按钮，执行标准用例与边界场景校验并查看实时运行指标。'}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto border border-[#E2E8F0] rounded-lg bg-white">
      <table className="w-full text-left border-collapse text-sm">
        <thead>
          <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-semibold text-[#475569]">
            <th className="py-3 px-4 w-52">测试用例与类型</th>
            <th className="py-3 px-4 w-56">输入摘要</th>
            <th className="py-3 px-4">预期输出</th>
            <th className="py-3 px-4">实际输出</th>
            <th className="py-3 px-4 text-right w-24">耗时</th>
            <th className="py-3 px-4 text-right w-24">状态</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E2E8F0]">
          {results.map((item, idx) => (
            <tr key={`${item.case_name}-${idx}`} className="hover:bg-[#F8FAFC] transition-colors">
              <td className="py-3 px-4 align-top">
                <div className="font-medium text-[#0F172A]">{item.case_name}</div>
                <div className="text-xs text-[#64748B] mt-0.5">
                  {CASE_TYPE_LABELS[item.case_type]}
                </div>
              </td>
              <td className="py-3 px-4 align-top text-xs text-[#475569] font-mono break-all">
                {item.input_preview}
              </td>
              <td className="py-3 px-4 align-top text-xs text-[#334155] leading-relaxed">
                {item.expected}
              </td>
              <td className="py-3 px-4 align-top text-xs text-[#0F172A] leading-relaxed">
                {item.actual}
              </td>
              <td className="py-3 px-4 align-top text-right font-mono tabular-nums text-xs text-[#475569]">
                {item.latency_ms.toFixed(2)} ms
              </td>
              <td className="py-3 px-4 align-top text-right">
                <span
                  className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${
                    item.passed ? 'text-[#16A34A]' : 'text-[#DC2626]'
                  }`}
                >
                  {item.passed ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      通过
                    </>
                  ) : (
                    <>
                      <XCircle className="w-3.5 h-3.5" />
                      未通过
                    </>
                  )}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
