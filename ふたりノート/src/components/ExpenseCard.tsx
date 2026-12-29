import { memo } from 'react';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Receipt, RotateCcw } from 'lucide-react';
import {
  formatShortDate,
  formatYen,
  getEntryTypeLabel,
  getMemberById,
  getSplitLabel,
  normalizeEntryType,
  resolvePoolName,
} from '../lib/calc';
import type { Expense, Member } from '../types';

interface ExpenseCardProps {
  expense: Expense;
  poolName: string;
  members: [Member, Member];
  onToggleSettle: (expense: Expense) => void;
  onEdit: (expense: Expense) => void;
}

export const ExpenseCard = memo(function ExpenseCard({
  expense,
  poolName,
  members,
  onToggleSettle,
  onEdit,
}: ExpenseCardProps) {
  const safePoolName = resolvePoolName(poolName);
  const entryType = normalizeEntryType(expense.entryType);
  const actor = getMemberById(members, expense.payerId);
  const other = getMemberById(members, expense.payerId === 'a' ? 'b' : 'a');
  const isSettled = expense.status === 'settled';
  const isPoolWithdraw = entryType === 'pool_withdraw';
  const isPoolDeposit = entryType === 'pool_deposit';

  const actorBadgeStyle =
    actor.accent === 'indigo'
      ? 'bg-indigo-soft text-indigo-brand'
      : 'bg-coral-soft text-coral-brand';

  const amountDisplay = isPoolWithdraw
    ? `-${formatYen(expense.amount)}`
    : isPoolDeposit
      ? `+${formatYen(expense.amount)}`
      : formatYen(expense.amount);

  const amountColorClass = isSettled
    ? 'text-ink-muted'
    : isPoolDeposit
      ? 'text-sage-brand'
      : isPoolWithdraw
        ? 'text-coral-brand'
        : 'text-ink';

  const subRightText = isPoolWithdraw
    ? `${safePoolName}出金`
    : isPoolDeposit
      ? `${safePoolName}入金`
      : `相手負担 ${formatYen(expense.otherShareAmount)}`;

  const editLabel = isSettled
    ? '詳細を見る'
    : isPoolWithdraw
      ? `編集（${actor.name}が受取）`
      : isPoolDeposit
        ? `編集（${actor.name}が入金）`
        : `編集（${other.name}負担 ${formatYen(expense.otherShareAmount)}）`;

  return (
    <article
      className={`rounded-2xl bg-card border border-hairline transition-colors ${
        isSettled ? 'opacity-82' : 'hover:border-hairline-strong'
      }`}
    >
      <div className="p-4 flex items-start gap-3">
        <button
          type="button"
          onClick={() => onEdit(expense)}
          className="flex-1 min-w-0 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-brand/40 rounded-lg"
        >
          <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-ink-muted">
            <span className={`px-2 py-0.5 rounded-md font-bold text-[11px] leading-tight ${actorBadgeStyle}`}>
              {actor.name}
            </span>
            <span className="font-num">{formatShortDate(expense.date)}</span>
            <span aria-hidden="true">·</span>
            {entryType === 'advance' ? (
              <span>{getSplitLabel(expense.splitType)}</span>
            ) : (
              <span className="inline-flex items-center gap-0.5 font-medium text-ink">
                {isPoolWithdraw ? (
                  <ArrowDownLeft className="w-3 h-3 text-coral-brand shrink-0" aria-hidden="true" />
                ) : (
                  <ArrowUpRight className="w-3 h-3 text-sage-brand shrink-0" aria-hidden="true" />
                )}
                {getEntryTypeLabel(entryType, safePoolName)}
              </span>
            )}
            {entryType === 'advance' && expense.scannedFromReceipt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-0.5 text-ink-muted">
                  <Receipt className="w-3 h-3 shrink-0" aria-hidden="true" />
                  AI読取
                </span>
              </>
            )}
          </div>

          <h3
            className={`mt-2 text-[15px] font-bold leading-snug break-words ${
              isSettled ? 'text-ink-muted line-through decoration-hairline-strong' : 'text-ink'
            }`}
          >
            {expense.title}
          </h3>

          {expense.memo && (
            <p className="mt-1 text-xs text-ink-muted line-clamp-2 leading-relaxed">
              {expense.memo}
            </p>
          )}
        </button>

        <button
          type="button"
          onClick={() => onEdit(expense)}
          className="text-right shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-brand/40 rounded-lg"
        >
          <p className={`font-num text-lg font-bold leading-tight ${amountColorClass}`}>
            {amountDisplay}
          </p>
          <p className="mt-1 text-xs text-ink-muted font-num whitespace-nowrap">
            {subRightText}
          </p>
        </button>
      </div>

      <div className="px-4 py-2.5 border-t border-hairline/80 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onEdit(expense)}
          className="min-h-[40px] px-2 -ml-2 text-xs text-ink-muted hover:text-ink transition-colors whitespace-nowrap"
        >
          {editLabel}
        </button>

        <button
          type="button"
          onClick={() => onToggleSettle(expense)}
          className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
            isSettled
              ? 'text-ink-muted bg-paper hover:bg-paper-deep border border-hairline'
              : 'text-sage-brand bg-sage-soft hover:bg-sage-brand hover:text-white'
          }`}
        >
          {isSettled ? (
            <>
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>未精算に戻す</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>精算済みにする</span>
            </>
          )}
        </button>
      </div>
    </article>
  );
});
