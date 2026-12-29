import { History, RotateCcw } from 'lucide-react';
import { formatDateTime, formatYenPlain, getMemberById } from '../lib/calc';
import type { Member, SettlementLog } from '../types';

interface SettlementHistoryListProps {
  logs: SettlementLog[];
  members: [Member, Member];
  onUndoBatch: (log: SettlementLog) => void;
}

export function SettlementHistoryList({ logs, members, onUndoBatch }: SettlementHistoryListProps) {
  if (logs.length === 0) return null;

  return (
    <div className="mb-6">
      <div className="flex items-center gap-1.5 text-xs font-bold text-ink-muted mb-2.5 px-1">
        <History className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>精算まとめ履歴（{logs.length}回）</span>
      </div>

      <div className="space-y-2.5">
        {logs.map((log, index) => {
          const from = getMemberById(members, log.fromMemberId);
          const to = getMemberById(members, log.toMemberId);
          const isLatest = index === 0;

          return (
            <div
              key={log.id}
              className="rounded-2xl bg-card border border-hairline p-4 flex flex-col gap-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-ink-muted font-num">
                    <span>{formatDateTime(log.settledAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{log.expenseCount}件</span>
                    {isLatest && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-sage-brand font-bold">直近</span>
                      </>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-bold text-ink">
                    {log.netAmount > 0 ? (
                      <>
                        <span className={from.accent === 'indigo' ? 'text-indigo-brand' : 'text-coral-brand'}>
                          {from.name}
                        </span>
                        <span className="text-ink-muted font-medium"> → </span>
                        <span className={to.accent === 'indigo' ? 'text-indigo-brand' : 'text-coral-brand'}>
                          {to.name}
                        </span>
                        <span className="ml-1.5 font-num">{formatYenPlain(log.netAmount)}</span>
                      </>
                    ) : (
                      <span>相殺で差額 0円</span>
                    )}
                  </p>
                  {log.memo && (
                    <p className="mt-1 text-xs text-ink-muted leading-relaxed break-words">
                      メモ：{log.memo}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onUndoBatch(log)}
                  className="min-h-[40px] px-3 rounded-xl border border-hairline bg-paper text-ink-muted hover:text-ink hover:bg-paper-deep text-xs font-medium inline-flex items-center gap-1 shrink-0 whitespace-nowrap transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>一括で戻す</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
