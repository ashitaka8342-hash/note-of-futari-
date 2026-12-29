import { Check, CheckCheck, Copy } from 'lucide-react';
import { formatFullDate, formatShortDate, formatYen, formatYenPlain, getMemberById } from '../lib/calc';
import type { BalanceSummary, Member, MemberId } from '../types';

interface SettlementSummaryProps {
  members: [Member, Member];
  activeMemberId: MemberId;
  summary: BalanceSummary;
  justCopied: boolean;
  onCopySummary: () => void;
  onBatchSettleClick: () => void;
}

export function SettlementSummary({
  members,
  activeMemberId,
  summary,
  justCopied,
  onCopySummary,
  onBatchSettleClick,
}: SettlementSummaryProps) {
  const memberA = getMemberById(members, 'a');
  const memberB = getMemberById(members, 'b');
  const activeMember = getMemberById(members, activeMemberId);

  const hasDebt = summary.unsettledCount > 0 && summary.netAmount > 0 && summary.fromMemberId && summary.toMemberId;
  const fromMember = summary.fromMemberId ? getMemberById(members, summary.fromMemberId) : null;
  const toMember = summary.toMemberId ? getMemberById(members, summary.toMemberId) : null;

  const periodText =
    summary.dateRangeStart && summary.dateRangeEnd
      ? summary.dateRangeStart === summary.dateRangeEnd
        ? formatFullDate(summary.dateRangeStart)
        : `${formatFullDate(summary.dateRangeStart)} 〜 ${formatShortDate(summary.dateRangeEnd)}`
      : null;

  const fromNameClass =
    fromMember?.accent === 'indigo' ? 'text-indigo-brand' : 'text-coral-brand';
  const toNameClass =
    toMember?.accent === 'indigo' ? 'text-indigo-brand' : 'text-coral-brand';

  return (
    <section
      aria-label="現在の精算ステータス"
      className="rounded-3xl bg-card border border-hairline p-5 sm:p-6 shadow-[0_1px_2px_rgba(38,35,32,0.04)]"
    >
      <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
        <span className="font-medium">現在の精算メモ</span>
        <span className="font-num whitespace-nowrap">
          {summary.unsettledCount > 0 ? `未精算 ${summary.unsettledCount}件` : 'すべて精算済み'}
          {periodText ? ` · ${periodText}` : ''}
        </span>
      </div>

      <div className="mt-4">
        {hasDebt && fromMember && toMember ? (
          <>
            <p className="text-[15px] sm:text-base text-ink leading-relaxed font-medium">
              現在、<span className={`font-bold ${fromNameClass}`}>{fromMember.name}</span> が{' '}
              <span className={`font-bold ${toNameClass}`}>{toMember.name}</span> に
            </p>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-num text-[38px] sm:text-[44px] font-bold tracking-tight text-ink leading-none">
                {summary.netAmount.toLocaleString('ja-JP')}
              </span>
              <span className="text-lg font-bold text-ink">円</span>
              <span className="text-sm text-ink-muted ml-0.5">支払えば精算完了</span>
            </div>
          </>
        ) : summary.unsettledCount > 0 ? (
          <>
            <p className="text-[15px] text-ink font-medium">お互いの立替がちょうど相殺されています</p>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-num text-[38px] sm:text-[42px] font-bold tracking-tight text-sage-brand leading-none">
                0
              </span>
              <span className="text-lg font-bold text-sage-brand">円</span>
              <span className="text-sm text-ink-muted ml-0.5">差額なし</span>
            </div>
          </>
        ) : (
          <>
            <p className="text-[15px] text-ink font-medium">未精算の立替はありません</p>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-bold text-sage-brand tracking-tight">
                精算完了しています
              </span>
            </div>
          </>
        )}
      </div>

      {summary.unsettledCount > 0 && (
        <div className="mt-5 pt-4 border-t border-hairline grid grid-cols-2 gap-3 text-sm">
          <div>
            <div className="flex items-center gap-1.5 text-xs text-ink-muted">
              <span className="w-2 h-2 rounded-full bg-indigo-brand shrink-0" aria-hidden="true" />
              <span className="truncate">{memberA.name}の立替計</span>
            </div>
            <p className="mt-1 font-num text-base font-bold text-indigo-brand">
              {formatYen(summary.aPaidTotal)}
            </p>
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-xs text-ink-muted">
              <span className="w-2 h-2 rounded-full bg-coral-brand shrink-0" aria-hidden="true" />
              <span className="truncate">{memberB.name}の立替計</span>
            </div>
            <p className="mt-1 font-num text-base font-bold text-coral-brand">
              {formatYen(summary.bPaidTotal)}
            </p>
          </div>
        </div>
      )}

      <div className="mt-5 flex flex-col sm:flex-row gap-2.5">
        <button
          type="button"
          onClick={onCopySummary}
          disabled={summary.unsettledCount === 0}
          className="flex-1 min-h-[46px] px-4 rounded-xl border border-hairline-strong bg-paper/60 text-ink text-sm font-medium flex items-center justify-center gap-2 hover:bg-paper-deep disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.99] transition whitespace-nowrap"
        >
          {justCopied ? (
            <>
              <Check className="w-4 h-4 text-sage-brand shrink-0" />
              <span className="text-sage-brand font-bold">コピーしました</span>
            </>
          ) : (
            <>
              <Copy className="w-4 h-4 text-ink-muted shrink-0" />
              <span>LINE用にコピー</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onBatchSettleClick}
          disabled={summary.unsettledCount === 0}
          className="flex-1 min-h-[46px] px-4 rounded-xl bg-sage-brand text-white text-sm font-bold flex items-center justify-center gap-2 hover:opacity-92 disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.99] transition whitespace-nowrap"
        >
          <CheckCheck className="w-4 h-4 shrink-0" />
          <span>まとめて精算完了</span>
        </button>
      </div>

      <p className="mt-3 text-xs text-ink-muted leading-relaxed">
        操作中：<span className={`font-bold ${activeMember.accent === 'indigo' ? 'text-indigo-brand' : 'text-coral-brand'}`}>{activeMember.name}の視点</span>
        <span aria-hidden="true"> · </span>
        <span>1円単位計算（折半の奇数円は支払者+1円）</span>
        {summary.unsettledCount > 0 && (
          <>
            <span aria-hidden="true"> · </span>
            <span className="font-num">総額 {formatYenPlain(summary.totalUnsettledAmount)}</span>
          </>
        )}
      </p>
    </section>
  );
}
