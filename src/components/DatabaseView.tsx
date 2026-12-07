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
    <div className="space-y-6">
      <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-[#C25E3C]">数据存储与系统质量审计</div>
          <h1 className="font-editorial text-xl font-medium text-[#141413] mt-1">
            数据中心与评测审计记录
          </h1>
          <p className="text-xs text-[#3D3D3A] mt-1.5 leading-relaxed">
            实时查看系统本地关系型数据库（{data?.db_path ?? 'data/legal_nlp.db'}）核心数据表结构、存储记录数及各引擎历史质量基准测试日志。
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#141413] bg-[#FFFFFF] border border-[#D4D0C3] rounded-lg hover:bg-[#EFECE3] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#C25E3C] ${loading ? 'animate-spin' : ''}`} />
          刷新实时行数
        </button>
      </div>

      {error && (
        <div className="p-3.5 text-xs text-[#B42318] bg-[#FBF1F0] border border-[#ECC8C4] rounded-xl">
          {error}
        </div>
      )}

      {/* SQLite Tables Schema & Live Row Counts */}
      <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E5E2D7] flex items-center gap-2 font-editorial text-base font-semibold text-[#141413]">
          <Database className="w-4 h-4 text-[#C25E3C]" />
          关系型数据库表结构清单（共 {data?.tables.length ?? 8} 张表）
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#EFECE3]/70 border-b border-[#E5E2D7] text-xs font-semibold text-[#3D3D3A]">
                <th className="py-3 px-6 w-48">数据表名</th>
                <th className="py-3 px-5 w-48">业务用途</th>
                <th className="py-3 px-5">核心字段列表</th>
                <th className="py-3 px-6 text-right w-28">当前记录数</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2D7] text-xs">
              {(data?.tables ?? []).map((t) => (
                <tr key={t.name} className="hover:bg-[#EFECE3]/45 transition-colors">
                  <td className="py-3.5 px-6 font-mono font-semibold text-[#C25E3C]">{t.name}</td>
                  <td className="py-3.5 px-5 font-medium text-[#141413]">{t.label}</td>
                  <td className="py-3.5 px-5 font-mono text-[#5E5C55] leading-relaxed">
                    {t.columns.join(', ')}
                  </td>
                  <td className="py-3.5 px-6 text-right font-mono tabular-nums text-sm font-semibold text-[#141413]">
                    {t.row_count}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Persisted Test Runs */}
      <div className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E5E2D7] font-editorial text-base font-semibold text-[#141413]">
          最近模块评测与边界测试持久化记录（test_runs）
        </div>
        {!data || data.recent_test_runs.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#5E5C55]">
            尚未产生测试记录。请在任意核心模块中点击“运行测试/评测”按钮，系统将自动写入 SQLite。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#EFECE3]/70 border-b border-[#E5E2D7] text-[#3D3D3A]">
                  <th className="py-3 px-6 w-24">模块</th>
                  <th className="py-3 px-5 w-48">测试类型</th>
                  <th className="py-3 px-5">关键指标摘要</th>
                  <th className="py-3 px-5 text-right w-24">用例通过</th>
                  <th className="py-3 px-6 text-right w-40">执行时间</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2D7]">
                {data.recent_test_runs.map((run) => (
                  <tr key={run.id} className="hover:bg-[#EFECE3]/45 transition-colors">
                    <td className="py-3 px-6 font-mono font-semibold text-[#C25E3C]">
                      {run.module_id}
                    </td>
                    <td className="py-3 px-5 font-medium text-[#141413]">{run.run_type}</td>
                    <td className="py-3 px-5 font-mono text-[#3D3D3A]">{run.summary}</td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums font-semibold text-[#2E6A46]">
                      {run.passed_count} / {run.total_count}
                    </td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums text-[#5E5C55]">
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
