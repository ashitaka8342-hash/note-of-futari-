import type {
  BalanceSummary,
  EntryType,
  Expense,
  ExpenseSortConfig,
  ExpenseSortField,
  Member,
  MemberId,
  MemberPoolBreakdown,
  SortDirection,
  SplitType,
} from '../types';

export const DEFAULT_POOL_NAME = '共通プール';

export const DEFAULT_SORT_CONFIG: ExpenseSortConfig = {
  field: 'date',
  direction: 'desc',
};

const jaCollator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });

export function resolvePoolName(poolName?: string | null): string {
  return typeof poolName === 'string' && poolName.trim() ? poolName.trim() : DEFAULT_POOL_NAME;
}

export function getOtherMemberId(memberId: MemberId): MemberId {
  return memberId === 'a' ? 'b' : 'a';
}

export function getMemberById(members: [Member, Member], id: MemberId): Member {
  return members[0].id === id ? members[0] : members[1];
}

export function formatYen(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded).toLocaleString('ja-JP');
  return rounded < 0 ? `-¥${abs}` : `¥${abs}`;
}

export function formatSignedYen(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded).toLocaleString('ja-JP');
  if (rounded > 0) return `+¥${abs}`;
  if (rounded < 0) return `-¥${abs}`;
  return '¥0';
}

export function formatSignedYenPlain(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded).toLocaleString('ja-JP');
  if (rounded > 0) return `+${abs}円`;
  if (rounded < 0) return `-${abs}円`;
  return '0円';
}

export function formatYenPlain(amount: number): string {
  return `${Math.round(Math.abs(amount)).toLocaleString('ja-JP')}円`;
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

export function normalizeEntryType(raw: unknown): EntryType {
  if (raw === 'pool_withdraw' || raw === 'pool_deposit') {
    return raw;
  }
  return 'advance';
}

export function getEntryTypeLabel(entryType: EntryType, poolName?: string): string {
  const safePoolName = resolvePoolName(poolName);
  switch (entryType) {
    case 'pool_withdraw':
      return `${safePoolName}から受取`;
    case 'pool_deposit':
      return `${safePoolName}へ入金`;
    case 'advance':
    default:
      return '立替';
  }
}

export function getPoolBalanceStatusLabel(
  balance: number,
  breakdown: MemberPoolBreakdown,
  poolName?: string,
): string {
  const safePoolName = resolvePoolName(poolName);
  if (balance > 0) {
    return breakdown.poolDepositTotal > 0 ? '受取可・入金超過' : `${safePoolName}から受取可`;
  }
  if (balance < 0) {
    return breakdown.poolWithdrawTotal > 0 ? '要調整（不足・受取超過）' : `${safePoolName}へ入金が必要`;
  }
  return breakdown.poolWithdrawTotal > 0 ? '受取反映済み（一致）' : 'ちょうど一致';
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

export function clampPercent(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  const clamped = Math.max(0, Math.min(100, raw));
  return Math.round(clamped * 10) / 10;
}

/**
 * Uses integer-scaled math (tenths of a percent) to avoid IEEE 754 floor drift
 * (e.g. 1000 * 0.29 === 289.99999999999994).
 * At 50% on odd yen, floors the other member's share so the payer absorbs +1 yen,
 * matching computeOtherShare(..., 'equal').
 */
export function computeOtherShareFromPercent(amount: number, percent: number): number {
  const safeAmount = Math.max(0, Math.round(amount || 0));
  const scaledPercent = Math.round(clampPercent(percent) * 10); // 0..1000
  if (safeAmount === 0 || scaledPercent === 0) return 0;
  if (scaledPercent === 1000) return safeAmount;
  return Math.max(0, Math.min(safeAmount, Math.floor((safeAmount * scaledPercent) / 1000)));
}

export function computePercentFromShare(amount: number, otherShare: number): number {
  const safeAmount = Math.max(0, Math.round(amount || 0));
  if (safeAmount === 0) return 50;
  const safeShare = Math.max(0, Math.min(safeAmount, Math.round(otherShare || 0)));
  return Math.round((safeShare / safeAmount) * 1000) / 10;
}

export function formatPercentValue(percent: number): string {
  const normalized = clampPercent(percent);
  return Number.isInteger(normalized) ? String(normalized) : String(normalized);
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

function emptyBreakdown(): MemberPoolBreakdown {
  return {
    advancePaidTotal: 0,
    advanceCredit: 0,
    advanceDebit: 0,
    poolWithdrawTotal: 0,
    poolDepositTotal: 0,
    poolBalance: 0,
  };
}

/**
 * Shared pool account calculation rules:
 * - advance (by P, otherShare S):
 *     memberBalance[P] += S   (pool owes P for partner's share)
 *     memberBalance[O] -= S   (O owes pool for their share)
 * - pool_withdraw (by M, amount W):
 *     memberBalance[M] -= W   (M already received W from the pool)
 * - pool_deposit (by M, amount D):
 *     memberBalance[M] += D   (M contributed D into the pool)
 * Invariant: memberBalance[a] + memberBalance[b] === totalPoolDeposit - totalPoolWithdraw
 */
export function calculateBalance(expenses: Expense[]): BalanceSummary {
  const unsettled = expenses.filter((e) => e.status === 'unsettled');

  const memberA = emptyBreakdown();
  const memberB = emptyBreakdown();

  let advanceCount = 0;
  let poolWithdrawCount = 0;
  let poolDepositCount = 0;
  let totalUnsettledAmount = 0;
  let totalAdvanceAmount = 0;
  let totalPoolWithdraw = 0;
  let totalPoolDeposit = 0;
  let dateRangeStart: string | null = null;
  let dateRangeEnd: string | null = null;

  for (const exp of unsettled) {
    const entryType = normalizeEntryType(exp.entryType);
    const amount = Math.max(0, Math.round(exp.amount));
    const otherShare = entryType === 'advance' ? Math.max(0, Math.min(amount, Math.round(exp.otherShareAmount))) : 0;

    totalUnsettledAmount += amount;

    if (entryType === 'advance') {
      advanceCount += 1;
      totalAdvanceAmount += amount;
      if (exp.payerId === 'a') {
        memberA.advancePaidTotal += amount;
        memberA.advanceCredit += otherShare;
        memberB.advanceDebit += otherShare;
      } else {
        memberB.advancePaidTotal += amount;
        memberB.advanceCredit += otherShare;
        memberA.advanceDebit += otherShare;
      }
    } else if (entryType === 'pool_withdraw') {
      poolWithdrawCount += 1;
      totalPoolWithdraw += amount;
      if (exp.payerId === 'a') {
        memberA.poolWithdrawTotal += amount;
      } else {
        memberB.poolWithdrawTotal += amount;
      }
    } else {
      poolDepositCount += 1;
      totalPoolDeposit += amount;
      if (exp.payerId === 'a') {
        memberA.poolDepositTotal += amount;
      } else {
        memberB.poolDepositTotal += amount;
      }
    }

    if (!dateRangeStart || exp.date < dateRangeStart) {
      dateRangeStart = exp.date;
    }
    if (!dateRangeEnd || exp.date > dateRangeEnd) {
      dateRangeEnd = exp.date;
    }
  }

  memberA.poolBalance =
    memberA.advanceCredit - memberA.advanceDebit + memberA.poolDepositTotal - memberA.poolWithdrawTotal;
  memberB.poolBalance =
    memberB.advanceCredit - memberB.advanceDebit + memberB.poolDepositTotal - memberB.poolWithdrawTotal;

  const poolCashDelta = totalPoolDeposit - totalPoolWithdraw;

  // Advance-only pairwise offset (ignoring pool deposits/withdrawals)
  const advanceDiff = memberB.advanceCredit - memberA.advanceCredit; // >0 => A owes B
  const advanceNetAmount = Math.abs(advanceDiff);
  const advanceFromMemberId: MemberId | null = advanceDiff > 0 ? 'a' : advanceDiff < 0 ? 'b' : null;
  const advanceToMemberId: MemberId | null = advanceDiff > 0 ? 'b' : advanceDiff < 0 ? 'a' : null;

  // Direct personal transfer equivalent including pool flows (rounded to 1 yen)
  const directDiffRaw = (memberB.poolBalance - memberA.poolBalance) / 2;
  const directDiff = Math.trunc(directDiffRaw);
  const netAmount = Math.abs(directDiff);
  const fromMemberId: MemberId | null = directDiff > 0 ? 'a' : directDiff < 0 ? 'b' : null;
  const toMemberId: MemberId | null = directDiff > 0 ? 'b' : directDiff < 0 ? 'a' : null;

  return {
    unsettledCount: unsettled.length,
    advanceCount,
    poolWithdrawCount,
    poolDepositCount,
    totalUnsettledAmount,
    totalAdvanceAmount,
    totalPoolWithdraw,
    totalPoolDeposit,
    poolCashDelta,
    aPaidTotal: memberA.advancePaidTotal,
    bPaidTotal: memberB.advancePaidTotal,
    aOwesB: memberA.advanceDebit,
    bOwesA: memberB.advanceDebit,
    memberA,
    memberB,
    netAmount,
    fromMemberId,
    toMemberId,
    advanceNetAmount,
    advanceFromMemberId,
    advanceToMemberId,
    dateRangeStart,
    dateRangeEnd,
  };
}

export function getDefaultDirectionForField(field: ExpenseSortField): SortDirection {
  if (field === 'title' || field === 'memo') return 'asc';
  return 'desc';
}

export function getSortDirectionLabel(config: ExpenseSortConfig): string {
  switch (config.field) {
    case 'relevance':
      return config.direction === 'desc' ? '一致度が高い順' : '一致度が低い順';
    case 'date':
      return config.direction === 'desc' ? '新しい順' : '古い順';
    case 'createdAt':
      return config.direction === 'desc' ? '登録が新しい' : '登録が古い';
    case 'amount':
      return config.direction === 'desc' ? '高い順' : '安い順';
    case 'title':
    case 'memo':
      return config.direction === 'asc' ? 'あいうえお順' : '逆順';
  }
}

export function normalizeSearchText(text: string): string {
  return text.normalize('NFKC').toLowerCase().trim();
}

export function tokenizeSearchQuery(query: string): string[] {
  const normalized = normalizeSearchText(query);
  if (!normalized) return [];
  return normalized.split(/\s+/).filter(Boolean);
}

/**
 * Scores how well an expense matches ALL space-separated tokens (AND search).
 * Returns 0 if any token does not match any searchable field.
 * Priority: title prefix > title substring > memo match > other fields.
 */
export function scoreExpenseMatch(
  expense: Expense,
  tokens: string[],
  members: [Member, Member],
  poolName: string = DEFAULT_POOL_NAME,
  fullQuery?: string,
): number {
  if (tokens.length === 0) return 1;

  const safePoolName = resolvePoolName(poolName);
  const entryType = normalizeEntryType(expense.entryType);
  const actor = getMemberById(members, expense.payerId);

  const title = normalizeSearchText(expense.title || '');
  const memo = normalizeSearchText(expense.memo || '');
  const payer = normalizeSearchText(actor.name);
  const typeLabel = normalizeSearchText(
    entryType === 'advance'
      ? `${getEntryTypeLabel(entryType, safePoolName)} ${getSplitLabel(expense.splitType)}`
      : entryType === 'pool_withdraw'
        ? `${getEntryTypeLabel(entryType, safePoolName)} ${safePoolName}受取`
        : `${getEntryTypeLabel(entryType, safePoolName)} ${safePoolName}入金`,
  );
  const amountNum = String(Math.round(expense.amount));
  const amountFormatted = Math.round(expense.amount).toLocaleString('ja-JP');

  const haystack = `${title} ${memo} ${payer} ${typeLabel} ${amountNum} ${amountFormatted}`;

  let score = 0;
  for (const token of tokens) {
    if (!haystack.includes(token)) {
      return 0;
    }
    if (title.startsWith(token)) {
      score += 100;
    } else if (title.includes(token)) {
      score += 50;
    } else if (memo.includes(token)) {
      score += 20;
    } else {
      score += 5;
    }
  }

  if (fullQuery && fullQuery.length > 0 && title.startsWith(fullQuery)) {
    score += 200;
  }

  return score;
}

function compareTextEmptyLast(aRaw: string, bRaw: string, dirMultiplier: 1 | -1): number {
  const a = aRaw.trim();
  const b = bRaw.trim();
  const aEmpty = a.length === 0;
  const bEmpty = b.length === 0;
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;
  return jaCollator.compare(a, b) * dirMultiplier;
}

export function sortExpenses(expenses: Expense[], config: ExpenseSortConfig): Expense[] {
  const effectiveField = config.field === 'relevance' ? 'date' : config.field;
  const dir: 1 | -1 = config.direction === 'asc' ? 1 : -1;
  return [...expenses].sort((x, y) => {
    let primary = 0;
    if (effectiveField === 'date') {
      primary = x.date.localeCompare(y.date) * dir;
      if (primary !== 0) return primary;
      return y.createdAt.localeCompare(x.createdAt) * (config.direction === 'asc' ? -1 : 1);
    }
    if (effectiveField === 'amount') {
      primary = (x.amount - y.amount) * dir;
    } else if (effectiveField === 'title') {
      primary = compareTextEmptyLast(x.title, y.title, dir);
    } else if (effectiveField === 'memo') {
      primary = compareTextEmptyLast(x.memo, y.memo, dir);
    } else {
      primary = x.createdAt.localeCompare(y.createdAt) * dir;
    }
    if (primary !== 0) return primary;
    if (x.date !== y.date) return y.date.localeCompare(x.date);
    return y.createdAt.localeCompare(x.createdAt);
  });
}

export function filterAndSortExpenses(
  expenses: Expense[],
  options: {
    query: string;
    sortConfig: ExpenseSortConfig;
    members: [Member, Member];
    poolName?: string;
  },
): Expense[] {
  const tokens = tokenizeSearchQuery(options.query);
  if (tokens.length === 0) {
    return sortExpenses(expenses, options.sortConfig);
  }

  const fullQuery = tokens.join(' ');
  const safePoolName = resolvePoolName(options.poolName);
  const scores = new Map<string, number>();
  const matched: Expense[] = [];

  for (const exp of expenses) {
    const score = scoreExpenseMatch(exp, tokens, options.members, safePoolName, fullQuery);
    if (score > 0) {
      scores.set(exp.id, score);
      matched.push(exp);
    }
  }

  if (options.sortConfig.field !== 'relevance') {
    return sortExpenses(matched, options.sortConfig);
  }

  const dir: 1 | -1 = options.sortConfig.direction === 'asc' ? 1 : -1;
  return matched.sort((x, y) => {
    const sx = scores.get(x.id) ?? 0;
    const sy = scores.get(y.id) ?? 0;
    if (sx !== sy) return (sx - sy) * dir;
    if (x.date !== y.date) return y.date.localeCompare(x.date);
    return y.createdAt.localeCompare(x.createdAt);
  });
}

export function sortExpensesChronologically(expenses: Expense[]): Expense[] {
  return sortExpenses(expenses, DEFAULT_SORT_CONFIG);
}

export function extractAvailableMonths(expenses: Expense[]): string[] {
  const months = new Set<string>();
  for (const exp of expenses) {
    if (typeof exp.date === 'string' && /^\d{4}-\d{2}/.test(exp.date)) {
      months.add(exp.date.slice(0, 7));
    }
  }
  return Array.from(months).sort((a, b) => b.localeCompare(a));
}

export function formatMonthLabel(yearMonth: string): string {
  const match = yearMonth.match(/^(\d{4})-(\d{2})$/);
  if (!match) return yearMonth;
  return `${match[1]}年${Number(match[2])}月`;
}

export function generateLineSummaryText(
  members: [Member, Member],
  expenses: Expense[],
  summary: BalanceSummary,
  poolName: string = DEFAULT_POOL_NAME,
): string {
  const safePoolName = resolvePoolName(poolName);
  const unsettled = sortExpensesChronologically(expenses.filter((e) => e.status === 'unsettled'));

  if (unsettled.length === 0) {
    return `【ふたりノート】${safePoolName} 精算メモ\n現在、未精算の記録はありません（精算完了）。`;
  }

  const period =
    summary.dateRangeStart && summary.dateRangeEnd
      ? summary.dateRangeStart === summary.dateRangeEnd
        ? formatFullDate(summary.dateRangeStart)
        : `${formatFullDate(summary.dateRangeStart)}〜${formatShortDate(summary.dateRangeEnd)}`
      : '-';

  const memberA = getMemberById(members, 'a');
  const memberB = getMemberById(members, 'b');

  const lines: string[] = [
    `【ふたりノート】${safePoolName} 精算メモ`,
    `対象期間: ${period}（未精算 ${summary.unsettledCount}件）`,
    '',
    `▼ ${safePoolName}基準の過不足・調整額`,
    `・${memberA.name}: ${formatSignedYenPlain(summary.memberA.poolBalance)}（${getPoolBalanceStatusLabel(summary.memberA.poolBalance, summary.memberA, safePoolName)}）`,
    `・${memberB.name}: ${formatSignedYenPlain(summary.memberB.poolBalance)}（${getPoolBalanceStatusLabel(summary.memberB.poolBalance, summary.memberB, safePoolName)}）`,
  ];

  if (summary.poolWithdrawCount > 0 || summary.poolDepositCount > 0) {
    lines.push(
      `・${safePoolName}入出金: 受取 ${formatYenPlain(summary.totalPoolWithdraw)} / 入金 ${formatYenPlain(summary.totalPoolDeposit)}（差引 ${formatSignedYenPlain(summary.poolCashDelta)}）`,
    );
  }

  if (summary.fromMemberId && summary.toMemberId && summary.netAmount > 0) {
    const fromName = getMemberById(members, summary.fromMemberId).name;
    const toName = getMemberById(members, summary.toMemberId).name;
    lines.push('');
    lines.push(`（補足・直接送金する場合: ${fromName} → ${toName} に ${formatYenPlain(summary.netAmount)}）`);
  }

  lines.push('');
  lines.push('▼ 未精算の明細');

  for (const exp of unsettled) {
    const entryType = normalizeEntryType(exp.entryType);
    const actorName = getMemberById(members, exp.payerId).name;
    if (entryType === 'pool_withdraw') {
      lines.push(
        `・${formatShortDate(exp.date)} [${safePoolName}受取] ${exp.title} -${formatYen(exp.amount)}（${actorName}が受取）`,
      );
    } else if (entryType === 'pool_deposit') {
      lines.push(
        `・${formatShortDate(exp.date)} [${safePoolName}入金] ${exp.title} +${formatYen(exp.amount)}（${actorName}が入金）`,
      );
    } else {
      lines.push(
        `・${formatShortDate(exp.date)} [立替] ${exp.title} ${formatYen(exp.amount)}（${actorName}払 / ${getSplitLabel(exp.splitType)}・相手負担${formatYen(exp.otherShareAmount)}）`,
      );
    }
  }

  lines.push('');
  lines.push('※1円単位計算（折半の奇数円は支払者側で+1円調整）');

  return lines.join('\n');
}

export function findPotentialDuplicate(
  expenses: Expense[],
  candidate: { entryType: EntryType; date: string; amount: number; excludeId?: string },
): Expense | null {
  return (
    expenses.find(
      (e) =>
        e.id !== candidate.excludeId &&
        normalizeEntryType(e.entryType) === candidate.entryType &&
        e.date === candidate.date &&
        e.amount === Math.round(candidate.amount),
    ) ?? null
  );
}
