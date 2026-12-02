import { useEffect, useState } from 'react';
import { Database, RefreshCw } from 'lucide-react';
import { api } from '../lib/api.ts';
import type { DatabaseOverview } from '../shared/types.ts';

export function DatabaseView() {
  const [data, setData] = useState<DatabaseOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDatabaseOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载数据库信息失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs text-[#64748B]">数据存储与系统质量审计</div>
          <h1 className="text-lg font-semibold text-[#0F172A] mt-0.5">
            数据中心与评测审计记录
          </h1>
          <p className="text-xs text-[#475569] mt-1">
            实时查看系统本地关系型数据库（{data?.db_path ?? 'data/legal_nlp.db'}）核心数据表结构、存储记录数及各引擎历史质量基准测试日志。
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#334155] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新实时行数
        </button>
      </div>

      {error && (
        <div className="p-3 text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
          {error}
        </div>
      )}

      {/* 7 SQLite Tables Schema & Live Row Counts */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
          <Database className="w-4 h-4 text-[#1E3A8A]" />
          关系型数据库表结构清单（共 {data?.tables.length ?? 7} 张表）
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-semibold text-[#475569]">
                <th className="py-3 px-5 w-48">数据表名</th>
                <th className="py-3 px-5 w-48">业务用途</th>
                <th className="py-3 px-5">核心字段列表</th>
                <th className="py-3 px-5 text-right w-28">当前记录数</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-xs">
              {(data?.tables ?? []).map((t) => (
                <tr key={t.name} className="hover:bg-[#F8FAFC]">
                  <td className="py-3 px-5 font-mono font-semibold text-[#1E3A8A]">{t.name}</td>
                  <td className="py-3 px-5 font-medium text-[#0F172A]">{t.label}</td>
                  <td className="py-3 px-5 font-mono text-[#475569] leading-relaxed">
                    {t.columns.join(', ')}
                  </td>
                  <td className="py-3 px-5 text-right font-mono tabular-nums text-sm font-semibold text-[#0F172A]">
                    {t.row_count}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Persisted Test Runs */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] text-sm font-semibold text-[#0F172A]">
          最近模块评测与边界测试持久化记录（test_runs）
        </div>
        {!data || data.recent_test_runs.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            尚未产生测试记录。请在任意核心模块中点击“运行测试/评测”按钮，系统将自动写入 SQLite。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569]">
                  <th className="py-2.5 px-5 w-24">模块</th>
                  <th className="py-2.5 px-5 w-48">测试类型</th>
                  <th className="py-2.5 px-5">关键指标摘要</th>
                  <th className="py-2.5 px-5 text-right w-24">用例通过</th>
                  <th className="py-2.5 px-5 text-right w-40">执行时间</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {data.recent_test_runs.map((run) => (
                  <tr key={run.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-2.5 px-5 font-mono font-semibold text-[#1E3A8A]">
                      {run.module_id}
                    </td>
                    <td className="py-2.5 px-5 font-medium text-[#0F172A]">{run.run_type}</td>
                    <td className="py-2.5 px-5 font-mono text-[#334155]">{run.summary}</td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums font-semibold text-[#16A34A]">
                      {run.passed_count} / {run.total_count}
                    </td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums text-[#64748B]">
                      {run.created_at}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
