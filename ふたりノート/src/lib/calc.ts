import type { BalanceSummary, Expense, Member, MemberId, SplitType } from '../types';

export function getOtherMemberId(memberId: MemberId): MemberId {
  return memberId === 'a' ? 'b' : 'a';
}

export function getMemberById(members: [Member, Member], id: MemberId): Member {
  return members[0].id === id ? members[0] : members[1];
}

export function formatYen(amount: number): string {
  return `¥${Math.round(amount).toLocaleString('ja-JP')}`;
}

export function formatYenPlain(amount: number): string {
  return `${Math.round(amount).toLocaleString('ja-JP')}円`;
}

export function formatShortDate(dateStr: string): string {
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateStr;
  return `${Number(match[2])}/${Number(match[3])}`;
}

export function formatFullDate(dateStr: string): string {
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateStr;
  return `${match[1]}/${match[2]}/${match[3]}`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const mm = d.getMonth() + 1;
  const dd = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${d.getFullYear()}/${mm}/${dd} ${hh}:${min}`;
}

export function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Computes how much the non-payer owes for a given split type.
 * For odd-yen equal splits, the payer absorbs the +1 yen remainder so
 * otherShareAmount = Math.floor(amount / 2).
 */
export function computeOtherShare(
  amount: number,
  splitType: SplitType,
  customOtherShare?: number,
): number {
  const safeAmount = Math.max(0, Math.round(amount || 0));
  if (splitType === 'equal') {
    return Math.floor(safeAmount / 2);
  }
  if (splitType === 'full_other') {
    return safeAmount;
  }
  const raw = Math.round(customOtherShare ?? 0);
  return Math.max(0, Math.min(safeAmount, raw));
}

export function getSplitLabel(splitType: SplitType): string {
  switch (splitType) {
    case 'equal':
      return '折半';
    case 'full_other':
      return '全額相手負担';
    case 'custom':
      return 'カスタム';
  }
}

export function calculateBalance(expenses: Expense[]): BalanceSummary {
  const unsettled = expenses.filter((e) => e.status === 'unsettled');

  let aPaidTotal = 0;
  let bPaidTotal = 0;
  let aOwesB = 0;
  let bOwesA = 0;
  let totalUnsettledAmount = 0;
  let dateRangeStart: string | null = null;
  let dateRangeEnd: string | null = null;

  for (const exp of unsettled) {
    totalUnsettledAmount += exp.amount;
    if (exp.payerId === 'a') {
      aPaidTotal += exp.amount;
      bOwesA += exp.otherShareAmount;
    } else {
      bPaidTotal += exp.amount;
      aOwesB += exp.otherShareAmount;
    }
    if (!dateRangeStart || exp.date < dateRangeStart) {
      dateRangeStart = exp.date;
    }
    if (!dateRangeEnd || exp.date > dateRangeEnd) {
      dateRangeEnd = exp.date;
    }
  }

  const diff = aOwesB - bOwesA; // >0 means A owes B, <0 means B owes A
  if (diff > 0) {
    return {
      unsettledCount: unsettled.length,
      totalUnsettledAmount,
      aPaidTotal,
      bPaidTotal,
      aOwesB,
      bOwesA,
      netAmount: diff,
      fromMemberId: 'a',
      toMemberId: 'b',
      dateRangeStart,
      dateRangeEnd,
    };
  }
  if (diff < 0) {
    return {
      unsettledCount: unsettled.length,
      totalUnsettledAmount,
      aPaidTotal,
      bPaidTotal,
      aOwesB,
      bOwesA,
      netAmount: Math.abs(diff),
      fromMemberId: 'b',
      toMemberId: 'a',
      dateRangeStart,
      dateRangeEnd,
    };
  }

  return {
    unsettledCount: unsettled.length,
    totalUnsettledAmount,
    aPaidTotal,
    bPaidTotal,
    aOwesB,
    bOwesA,
    netAmount: 0,
    fromMemberId: null,
    toMemberId: null,
    dateRangeStart,
    dateRangeEnd,
  };
}

export function sortExpensesChronologically(expenses: Expense[]): Expense[] {
  return [...expenses].sort((x, y) => {
    if (x.date !== y.date) return y.date.localeCompare(x.date);
    return y.createdAt.localeCompare(x.createdAt);
  });
}

export function generateLineSummaryText(
  members: [Member, Member],
  expenses: Expense[],
  summary: BalanceSummary,
): string {
  const unsettled = sortExpensesChronologically(expenses.filter((e) => e.status === 'unsettled'));

  if (unsettled.length === 0) {
    return '【ふたりノート 精算メモ】\n現在、未精算の立替はありません（精算完了）。';
  }

  const period =
    summary.dateRangeStart && summary.dateRangeEnd
      ? summary.dateRangeStart === summary.dateRangeEnd
        ? formatFullDate(summary.dateRangeStart)
        : `${formatFullDate(summary.dateRangeStart)}〜${formatShortDate(summary.dateRangeEnd)}`
      : '-';

  let conclusion = '差額 0円（相殺完了・支払いなし）';
  if (summary.fromMemberId && summary.toMemberId && summary.netAmount > 0) {
    const fromName = getMemberById(members, summary.fromMemberId).name;
    const toName = getMemberById(members, summary.toMemberId).name;
    conclusion = `${fromName} → ${toName} に ${formatYenPlain(summary.netAmount)}`;
  }

  const lines: string[] = [
    '【ふたりノート 精算メモ】',
    `対象期間: ${period}（${summary.unsettledCount}件）`,
    `精算額: ${conclusion}`,
    '',
    '▼ 未精算の明細',
  ];

  for (const exp of unsettled) {
    const payerName = getMemberById(members, exp.payerId).name;
    lines.push(
      `・${formatShortDate(exp.date)} ${exp.title} ${formatYen(exp.amount)}（${payerName}払 / ${getSplitLabel(exp.splitType)}・相手負担${formatYen(exp.otherShareAmount)}）`,
    );
  }

  lines.push('');
  lines.push('※1円単位計算（折半の奇数円は支払者側で+1円調整）');

  return lines.join('\n');
}

export function findPotentialDuplicate(
  expenses: Expense[],
  candidate: { date: string; amount: number; excludeId?: string },
): Expense | null {
  return (
    expenses.find(
      (e) =>
        e.id !== candidate.excludeId &&
        e.date === candidate.date &&
        e.amount === Math.round(candidate.amount),
    ) ?? null
  );
}
