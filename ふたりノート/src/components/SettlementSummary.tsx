import { useState } from 'react';
import { Check, CheckCheck, ChevronDown, ChevronUp, Copy } from 'lucide-react';
import {
  formatFullDate,
  formatShortDate,
  formatSignedYen,
  formatSignedYenPlain,
  formatYen,
  formatYenPlain,
  getMemberById,
  getPoolBalanceStatusLabel,
  resolvePoolName,
} from '../lib/calc';
import type { BalanceSummary, Member, MemberId, MemberPoolBreakdown } from '../types';

interface SettlementSummaryProps {
  poolName: string;
  members: [Member, Member];
  activeMemberId: MemberId;
  summary: BalanceSummary;
  justCopied: boolean;
  onCopySummary: () => void;
  onBatchSettleClick: () => void;
}

function getBalanceToneClass(balance: number): string {
  if (balance > 0) return 'text-sage-brand';
  if (balance < 0) return 'text-coral-brand';
  return 'text-ink-muted';
}

function renderMemberAdjustmentLine(name: string, balance: number, breakdown: MemberPoolBreakdown): string {
  if (balance > 0) {
    return `${name}は ${formatYenPlain(balance)} 受取可`;
  }
  if (balance < 0) {
    return breakdown.poolWithdrawTotal > 0
      ? `${name}は ${formatYenPlain(Math.abs(balance))} 要調整（戻し・不足）`
      : `${name}は ${formatYenPlain(Math.abs(balance))} 入金`;
  }
  return `${name}は 0円（一致）`;
}

export function SettlementSummary({
  poolName,
  members,
  activeMemberId,
  summary,
  justCopied,
  onCopySummary,
  onBatchSettleClick,
}: SettlementSummaryProps) {
  const [showDirectTransfer, setShowDirectTransfer] = useState(false);

  const safePoolName = resolvePoolName(poolName);
  const memberA = getMemberById(members, 'a');
  const memberB = getMemberById(members, 'b');
  const activeMember = getMemberById(members, activeMemberId);

  const hasAnyBalance = summary.memberA.poolBalance !== 0 || summary.memberB.poolBalance !== 0;
  const hasPoolTx = summary.poolWithdrawCount > 0 || summary.poolDepositCount > 0;
  const directFrom = summary.fromMemberId ? getMemberById(members, summary.fromMemberId) : null;
  const directTo = summary.toMemberId ? getMemberById(members, summary.toMemberId) : null;

  const periodText =
    summary.dateRangeStart && summary.dateRangeEnd
      ? summary.dateRangeStart === summary.dateRangeEnd
        ? formatFullDate(summary.dateRangeStart)
        : `${formatFullDate(summary.dateRangeStart)} 〜 ${formatShortDate(summary.dateRangeEnd)}`
      : null;

  return (
    <section
      aria-label={`${safePoolName}ベースの精算ステータス`}
      className="rounded-3xl bg-card border border-hairline p-5 sm:p-6 shadow-[0_1px_2px_rgba(38,35,32,0.04)]"
    >
      <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
        <span className="font-bold text-ink">{safePoolName}基準の精算メモ</span>
        <span className="font-num whitespace-nowrap">
          {summary.unsettledCount > 0 ? `未精算 ${summary.unsettledCount}件` : 'すべて精算済み'}
          {periodText ? ` · ${periodText}` : ''}
        </span>
      </div>

      {/* Shared Pool Balance Primary Display */}
      <div className="mt-4">
        {summary.unsettledCount === 0 ? (
          <>
            <p className="text-[15px] text-ink font-medium">未精算の記録はありません</p>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-bold text-sage-brand tracking-tight">
                精算完了しています
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              {/* Member A Pool Balance */}
              <div className="rounded-2xl bg-paper/75 border border-hairline p-3.5 min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-brand">
                  <span className="w-2 h-2 rounded-full bg-indigo-brand shrink-0" aria-hidden="true" />
                  <span className="truncate">{memberA.name}</span>
                </div>
                <p
                  className={`mt-1.5 font-num text-[24px] sm:text-[26px] font-bold leading-none tracking-tight ${getBalanceToneClass(
                    summary.memberA.poolBalance,
                  )}`}
                >
                  {formatSignedYen(summary.memberA.poolBalance)}
                </p>
                <p className="mt-1.5 text-[11px] text-ink-muted leading-snug">
                  {getPoolBalanceStatusLabel(summary.memberA.poolBalance, summary.memberA, safePoolName)}
                </p>
              </div>

              {/* Member B Pool Balance */}
              <div className="rounded-2xl bg-paper/75 border border-hairline p-3.5 min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-bold text-coral-brand">
                  <span className="w-2 h-2 rounded-full bg-coral-brand shrink-0" aria-hidden="true" />
                  <span className="truncate">{memberB.name}</span>
                </div>
                <p
                  className={`mt-1.5 font-num text-[24px] sm:text-[26px] font-bold leading-none tracking-tight ${getBalanceToneClass(
                    summary.memberB.poolBalance,
                  )}`}
                >
                  {formatSignedYen(summary.memberB.poolBalance)}
                </p>
                <p className="mt-1.5 text-[11px] text-ink-muted leading-snug">
                  {getPoolBalanceStatusLabel(summary.memberB.poolBalance, summary.memberB, safePoolName)}
                </p>
              </div>
            </div>

            <p className="mt-3 text-sm text-ink leading-relaxed font-medium">
              {hasAnyBalance ? (
                <>
                  {renderMemberAdjustmentLine(memberA.name, summary.memberA.poolBalance, summary.memberA)}
                  <span className="text-ink-muted mx-1.5">／</span>
                  {renderMemberAdjustmentLine(memberB.name, summary.memberB.poolBalance, summary.memberB)}
                </>
              ) : (
                <span className="text-sage-brand font-bold">
                  {safePoolName}基準で過不足はありません（±0円）
                </span>
              )}
            </p>
          </>
        )}
      </div>

      {/* Breakdown Row */}
      {summary.unsettledCount > 0 && (
        <div className="mt-4 pt-3.5 border-t border-hairline space-y-2 text-xs text-ink-muted">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span>
              立替計：<span className="text-indigo-brand font-medium">{memberA.name}</span>{' '}
              <span className="font-num text-ink">{formatYen(summary.aPaidTotal)}</span>
              <span aria-hidden="true"> · </span>
              <span className="text-coral-brand font-medium">{memberB.name}</span>{' '}
              <span className="font-num text-ink">{formatYen(summary.bPaidTotal)}</span>
            </span>
          </div>

          {hasPoolTx && (
            <div className="font-num">
              {safePoolName}入出金：受取 <span className="text-ink">{formatYen(summary.totalPoolWithdraw)}</span>
              <span aria-hidden="true"> · </span>
              入金 <span className="text-ink">{formatYen(summary.totalPoolDeposit)}</span>
              <span aria-hidden="true"> · </span>
              差引 <span className="text-ink font-bold">{formatSignedYenPlain(summary.poolCashDelta)}</span>
            </div>
          )}
        </div>
      )}

      {/* Collapsible Direct Person-to-Person Transfer (Sub / Reference) */}
      {summary.unsettledCount > 0 && (
        <div className="mt-3 pt-3 border-t border-hairline/70">
          <button
            type="button"
            onClick={() => setShowDirectTransfer((v) => !v)}
            aria-expanded={showDirectTransfer}
            className="w-full min-h-[38px] flex items-center justify-between gap-2 text-xs text-ink-muted hover:text-ink transition-colors"
          >
            <span>個人間の直接送金で精算する場合（補足）</span>
            {showDirectTransfer ? (
              <ChevronUp className="w-4 h-4 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 shrink-0" />
            )}
          </button>

          {showDirectTransfer && (
            <div className="mt-2 rounded-xl bg-paper px-3.5 py-2.5 text-xs text-ink-muted leading-relaxed">
              {directFrom && directTo && summary.netAmount > 0 ? (
                <p>
                  直接送金の目安：
                  <span className={`font-bold ${directFrom.accent === 'indigo' ? 'text-indigo-brand' : 'text-coral-brand'}`}>
                    {directFrom.name}
                  </span>{' '}
                  →{' '}
                  <span className={`font-bold ${directTo.accent === 'indigo' ? 'text-indigo-brand' : 'text-coral-brand'}`}>
                    {directTo.name}
                  </span>{' '}
                  に <strong className="font-num text-ink">{formatYenPlain(summary.netAmount)}</strong>
                </p>
              ) : (
                <p>個人間の直接差額はありません（0円）。</p>
              )}
              {summary.poolCashDelta !== 0 && (
                <p className="mt-1 text-[11px]">
                  ※{safePoolName}の入出金差引（{formatSignedYenPlain(summary.poolCashDelta)}）があるため、{safePoolName}経由の調整額と組み合わせてご確認ください。
                </p>
              )}
            </div>
          )}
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
        操作中：
        <span className={`font-bold ${activeMember.accent === 'indigo' ? 'text-indigo-brand' : 'text-coral-brand'}`}>
          {activeMember.name}の視点
        </span>
        <span aria-hidden="true"> · </span>
        <span>1円単位計算（折半の奇数円は支払者+1円）</span>
      </p>
    </section>
  );
}
