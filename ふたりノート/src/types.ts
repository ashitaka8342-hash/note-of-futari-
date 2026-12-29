export type MemberId = 'a' | 'b';

export type MemberAccent = 'indigo' | 'coral';

export type EntryType = 'advance' | 'pool_withdraw' | 'pool_deposit';

export type SplitType = 'equal' | 'full_other' | 'custom';

export type ExpenseStatus = 'unsettled' | 'settled';

export type ExpenseSortField = 'date' | 'title' | 'memo' | 'amount' | 'createdAt' | 'relevance';

export type SortDirection = 'asc' | 'desc';

export interface ExpenseSortConfig {
  field: ExpenseSortField;
  direction: SortDirection;
}

export interface Member {
  id: MemberId;
  name: string;
  accent: MemberAccent;
}

export interface Expense {
  id: string;
  entryType: EntryType;
  payerId: MemberId; // advance: payer, pool_withdraw: recipient, pool_deposit: depositor
  amount: number;
  date: string; // YYYY-MM-DD
  title: string;
  memo: string;
  splitType: SplitType;
  otherShareAmount: number; // Used for 'advance': exact yen owed by the other member (0 for pool entries)
  scannedFromReceipt: boolean;
  status: ExpenseStatus;
  settledAt: string | null;
  settlementBatchId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SettlementLog {
  id: string;
  settledAt: string;
  fromMemberId: MemberId;
  toMemberId: MemberId;
  netAmount: number; // integer >= 0; 0 means offset evenly
  expenseCount: number;
  expenseIds: string[];
  memo: string;
  poolName?: string;
  memberABalance?: number;
  memberBBalance?: number;
  poolCashDelta?: number;
}

export interface StorageEnvelope {
  version: 1;
  poolName: string;
  members: [Member, Member];
  expenses: Expense[];
  settlementLogs: SettlementLog[];
  activeMemberId: MemberId;
  sortConfig?: ExpenseSortConfig;
  updatedAt: string;
}

export interface MemberPoolBreakdown {
  advancePaidTotal: number;
  advanceCredit: number; // Amount owed to this member from partner for advances
  advanceDebit: number; // Amount this member owes partner from partner's advances
  poolWithdrawTotal: number; // Cash withdrawn/received from shared pool
  poolDepositTotal: number; // Cash deposited into shared pool
  poolBalance: number; // +: receivable from pool, -: owed to pool / over-withdrawn
}

export interface BalanceSummary {
  unsettledCount: number;
  advanceCount: number;
  poolWithdrawCount: number;
  poolDepositCount: number;
  totalUnsettledAmount: number;
  totalAdvanceAmount: number;
  totalPoolWithdraw: number;
  totalPoolDeposit: number;
  poolCashDelta: number; // totalPoolDeposit - totalPoolWithdraw
  aPaidTotal: number;
  bPaidTotal: number;
  aOwesB: number;
  bOwesA: number;
  memberA: MemberPoolBreakdown;
  memberB: MemberPoolBreakdown;
  // Direct personal transfer guidance (sub/reference)
  netAmount: number; // >= 0
  fromMemberId: MemberId | null;
  toMemberId: MemberId | null;
  // Advance-only pairwise offset (for reference when pool cash flow != 0)
  advanceNetAmount: number;
  advanceFromMemberId: MemberId | null;
  advanceToMemberId: MemberId | null;
  dateRangeStart: string | null;
  dateRangeEnd: string | null;
}

export interface ParsedReceiptData {
  date: string | null;
  amount: number | null;
  title: string | null;
  suggestedNote: string | null;
}
