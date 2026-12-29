import { memo, useState } from 'react';
import { ChevronDown, ChevronUp, History, RotateCcw } from 'lucide-react';
import {
  formatDateTime,
  formatSignedYenPlain,
  formatYenPlain,
  getMemberById,
  resolvePoolName,
} from '../lib/calc';
import type { Member, SettlementLog } from '../types';

interface SettlementHistoryListProps {
  logs: SettlementLog[];
  poolName: string;
  members: [Member, Member];
  onUndoBatch: (log: SettlementLog) => void;
}

const INITIAL_VISIBLE_LOGS = 3;

export const SettlementHistoryList = memo(function SettlementHistoryList({
  logs,
  poolName,
  members,
  onUndoBatch,
}: SettlementHistoryListProps) {
  const [expanded, setExpanded] = useState(false);

  if (logs.length === 0) return null;

  const memberA = getMemberById(members, 'a');
  const memberB = getMemberById(members, 'b');
  const hasHiddenLogs = logs.length > INITIAL_VISIBLE_LOGS;
  const visibleLogs = expanded ? logs : logs.slice(0, INITIAL_VISIBLE_LOGS);
  const hiddenCount = Math.max(0, logs.length - INITIAL_VISIBLE_LOGS);

  return (
    <div className="mb-6">
      <div className="flex items-center justify-between gap-2 text-xs font-bold text-ink-muted mb-2.5 px-1">
        <div className="flex items-center gap-1.5">
          <History className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>精算まとめ履歴（{logs.length}回）</span>
        </div>
        {hasHiddenLogs && (
          <span className="font-normal font-num text-[11px]">
            {expanded ? '全件表示中' : `直近${INITIAL_VISIBLE_LOGS}回を表示`}
          </span>
        )}
      </div>

      <div className="space-y-2.5">
        {visibleLogs.map((log, index) => {
          const from = getMemberById(members, log.fromMemberId);
          const to = getMemberById(members, log.toMemberId);
          const isLatest = index === 0;
          const hasPoolSnapshot =
            typeof log.memberABalance === 'number' && typeof log.memberBBalance === 'number';
          const logPoolName = resolvePoolName(log.poolName || poolName);

          return (
            <div
              key={log.id}
              className="rounded-2xl bg-card border border-hairline p-4 flex flex-col gap-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-ink-muted font-num flex-wrap">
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

                  {hasPoolSnapshot ? (
                    <div className="mt-1.5 space-y-0.5">
                      <p className="text-xs text-ink-muted">{logPoolName}基準の精算</p>
                      <p className="text-sm font-bold text-ink font-num">
                        <span className="text-indigo-brand">{memberA.name}</span>{' '}
                        {formatSignedYenPlain(log.memberABalance ?? 0)}
                        <span className="text-ink-muted font-medium mx-1.5">／</span>
                        <span className="text-coral-brand">{memberB.name}</span>{' '}
                        {formatSignedYenPlain(log.memberBBalance ?? 0)}
                      </p>
                    </div>
                  ) : (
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
                  )}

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

      {hasHiddenLogs && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="mt-2.5 w-full min-h-[40px] px-3 rounded-xl border border-hairline bg-paper/80 hover:bg-paper-deep text-xs font-bold text-ink-muted hover:text-ink inline-flex items-center justify-center gap-1.5 transition-colors"
        >
          {expanded ? (
            <>
              <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>古い履歴を折りたたむ</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>過去の履歴をあと{hiddenCount}回見る</span>
            </>
          )}
        </button>
      )}
    </div>
  );
});
