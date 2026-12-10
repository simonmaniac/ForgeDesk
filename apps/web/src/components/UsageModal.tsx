import { useEffect, useState } from 'react';
import { BarChart3, Loader2, X } from 'lucide-react';
import type { UsageSummaryDto } from '@forgedesk/shared';
import { api, type UsageLogRow } from '../api/client';
import { formatTokens, formatUsd } from './format';

interface UsageModalProps {
  usage: UsageSummaryDto | null;
  onClose: () => void;
}

export function UsageModal({ usage, onClose }: UsageModalProps) {
  const [logs, setLogs] = useState<UsageLogRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const res = await api.getUsageLogs();
        setLogs(res.logs);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-3xl rounded-xl bg-[#1b1a18] border border-white/[0.12] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BarChart3 className="w-4 h-4 text-[#d97757]" />
            <div>
              <h2 className="text-[15px] font-semibold text-[#f2f0ea]">
                Kosten- & Token-Aufschlüsselung ({usage?.monthKey ?? 'Monat'})
              </h2>
              <p className="text-[12px] text-[#8a867e] mt-0.5">
                Schätzung direkt aus dem Claude Agent SDK (`total_cost_usd` & `modelUsage`, inkl.
                Prompt-Cache-Writes).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#8a867e] hover:text-[#eceae4] hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary Cards */}
        {usage && (
          <div className="p-4 border-b border-white/[0.08] grid grid-cols-5 gap-2.5 bg-[#151513]">
            <div className="p-2.5 rounded-lg bg-[#1d1c1a] border border-white/[0.07]">
              <div className="text-[10.5px] text-[#8a867e]">Gesamt (Monat)</div>
              <div className="mt-0.5 text-[15px] font-mono font-semibold text-[#f4f2ec]">
                {formatUsd(usage.monthlySpentUsd)}
              </div>
              <div className="text-[10px] text-[#7c7870]">
                von {formatUsd(usage.monthlyBudgetUsd)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#1d1c1a] border border-white/[0.07]">
              <div className="text-[10.5px] text-[#8a867e]">Input (uncached)</div>
              <div className="mt-0.5 text-[14px] font-mono font-semibold text-[#eceae4]">
                {formatTokens(usage.monthlyInputTokens)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#1d1c1a] border border-white/[0.07]">
              <div className="text-[10.5px] text-[#8a867e]">Output</div>
              <div className="mt-0.5 text-[14px] font-mono font-semibold text-[#eceae4]">
                {formatTokens(usage.monthlyOutputTokens)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#1d1c1a] border border-[#e0a853]/25">
              <div className="text-[10.5px] text-[#e0a853]">Cache Write</div>
              <div className="mt-0.5 text-[14px] font-mono font-semibold text-[#f3cf8d]">
                {formatTokens(usage.monthlyCacheWriteTokens)}
              </div>
              <div className="text-[10px] text-[#8a867e]">Hauptkostentreiber</div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#1d1c1a] border border-[#5ea87d]/25">
              <div className="text-[10.5px] text-[#6bb88b]">Cache Read</div>
              <div className="mt-0.5 text-[14px] font-mono font-semibold text-[#8ed4aa]">
                {formatTokens(usage.monthlyCacheReadTokens)}
              </div>
              <div className="text-[10px] text-[#8a867e]">Hit-Rate {usage.cacheHitRate}%</div>
            </div>
          </div>
        )}

        {/* Turn-by-Turn Table */}
        <div className="flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="h-36 flex items-center justify-center gap-2 text-[12.5px] text-[#8a867e]">
              <Loader2 className="w-4 h-4 animate-spin text-[#d97757]" />
              Lade Verbrauchsprotokoll…
            </div>
          ) : logs.length === 0 ? (
            <div className="h-32 flex items-center justify-center text-[12.5px] text-[#7c7870]">
              Noch keine protokollierten Turns in diesem Monat.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-white/[0.08]">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead className="bg-white/[0.04] text-[#cfcbb8]">
                  <tr>
                    <th className="px-3 py-2 font-medium">Zeit</th>
                    <th className="px-3 py-2 font-medium">Projekt / Ziel</th>
                    <th className="px-3 py-2 font-medium">Modell</th>
                    <th className="px-3 py-2 font-medium text-right">Runden</th>
                    <th className="px-3 py-2 font-medium text-right">In</th>
                    <th className="px-3 py-2 font-medium text-right">Out</th>
                    <th className="px-3 py-2 font-medium text-right text-[#e0a853]">Cache Write</th>
                    <th className="px-3 py-2 font-medium text-right text-[#6bb88b]">Cache Read</th>
                    <th className="px-3 py-2 font-medium text-right">Kosten</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] font-mono text-[11.5px]">
                  {logs.map((row) => (
                    <tr key={row.id} className="hover:bg-white/[0.02]">
                      <td className="px-3 py-2 text-[#8a867e] whitespace-nowrap">
                        {new Date(row.createdAt).toLocaleTimeString('de-DE', {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                      <td className="px-3 py-2 font-sans text-[#eceae4] max-w-[180px] truncate">
                        {row.threadTitle ? `${row.projectName} · ${row.threadTitle}` : `${row.projectName} (Koordinator)`}
                      </td>
                      <td className="px-3 py-2 text-[#a8a49b] whitespace-nowrap">{row.model}</td>
                      <td
                        className={`px-3 py-2 text-right whitespace-nowrap ${
                          row.numTurns >= 10 ? 'text-[#e0a853] font-semibold' : 'text-[#9d988f]'
                        }`}
                      >
                        {row.numTurns}
                      </td>
                      <td className="px-3 py-2 text-right text-[#d8d5ce]">
                        {formatTokens(row.inputTokens)}
                      </td>
                      <td className="px-3 py-2 text-right text-[#d8d5ce]">
                        {formatTokens(row.outputTokens)}
                      </td>
                      <td className="px-3 py-2 text-right text-[#f3cf8d]">
                        {formatTokens(row.cacheWriteTokens)}
                      </td>
                      <td className="px-3 py-2 text-right text-[#8ed4aa]">
                        {formatTokens(row.cacheReadTokens)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-[#f4f2ec]">
                        {formatUsd(row.costUsd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
