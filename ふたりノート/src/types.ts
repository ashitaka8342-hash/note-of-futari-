export type MemberId = 'a' | 'b';

export type MemberAccent = 'indigo' | 'coral';

export type SplitType = 'equal' | 'full_other' | 'custom';

export type ExpenseStatus = 'unsettled' | 'settled';

export interface Member {
  id: MemberId;
  name: string;
  accent: MemberAccent;
}

export interface Expense {
  id: string;
  payerId: MemberId;
  amount: number;
  date: string; // YYYY-MM-DD
  title: string;
  memo: string;
  splitType: SplitType;
  otherShareAmount: number; // Exact yen owed by the other member (integer >= 0 && <= amount)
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
}

export interface StorageEnvelope {
  version: 1;
  members: [Member, Member];
  expenses: Expense[];
  settlementLogs: SettlementLog[];
  activeMemberId: MemberId;
  updatedAt: string;
}

export interface BalanceSummary {
  unsettledCount: number;
  totalUnsettledAmount: number;
  aPaidTotal: number;
  bPaidTotal: number;
  aOwesB: number;
  bOwesA: number;
  netAmount: number; // >= 0
  fromMemberId: MemberId | null;
  toMemberId: MemberId | null;
  dateRangeStart: string | null;
  dateRangeEnd: string | null;
}

export interface ParsedReceiptData {
  date: string | null;
  amount: number | null;
  title: string | null;
  suggestedNote: string | null;
}
