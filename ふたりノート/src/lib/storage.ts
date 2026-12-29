import type {
  EntryType,
  Expense,
  ExpenseSortConfig,
  ExpenseSortField,
  Member,
  MemberId,
  SettlementLog,
  SortDirection,
  SplitType,
  StorageEnvelope,
} from '../types';
import { DEFAULT_POOL_NAME, DEFAULT_SORT_CONFIG, normalizeEntryType, resolvePoolName } from './calc';

export const STORAGE_KEY = 'futari-note:data:v1';
export const CURRENT_SCHEMA_VERSION = 1;
export const ESTIMATED_LOCAL_STORAGE_LIMIT_BYTES = 5 * 1024 * 1024;

export type SaveResult =
  | { ok: true; bytes: number }
  | { ok: false; quotaExceeded: boolean; message: string };

export interface StorageUsageStats {
  bytes: number;
  kb: number;
  percent: number;
  totalCount: number;
  unsettledCount: number;
  settledCount: number;
  logCount: number;
  limitBytes: number;
}

export type ArchiveRange = '3m' | '6m' | '1y' | 'all';

function daysAgoIso(daysAgo: number): { date: string; iso: string } {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return {
    date: `${y}-${m}-${day}`,
    iso: d.toISOString(),
  };
}

export function createSeedData(): StorageEnvelope {
  const d0 = daysAgoIso(0);
  const d2 = daysAgoIso(2);
  const d5 = daysAgoIso(5);
  const nowIso = new Date().toISOString();

  const members: [Member, Member] = [
    { id: 'a', name: 'ユーザーA', accent: 'indigo' },
    { id: 'b', name: 'ユーザーB', accent: 'coral' },
  ];

  const expenses: Expense[] = [
    {
      id: 'exp-seed-1',
      entryType: 'advance',
      payerId: 'b',
      amount: 4680,
      date: d0.date,
      title: 'スーパー買い物',
      memo: '野菜・牛乳・お米5kg',
      splitType: 'equal',
      otherShareAmount: 2340,
      scannedFromReceipt: true,
      status: 'unsettled',
      settledAt: null,
      settlementBatchId: null,
      createdAt: d0.iso,
      updatedAt: d0.iso,
    },
    {
      id: 'exp-seed-2',
      entryType: 'advance',
      payerId: 'b',
      amount: 2110,
      date: d2.date,
      title: 'ドラッグストア',
      memo: '洗剤・ティッシュ（相手分あり）',
      splitType: 'full_other',
      otherShareAmount: 2110,
      scannedFromReceipt: false,
      status: 'unsettled',
      settledAt: null,
      settlementBatchId: null,
      createdAt: d2.iso,
      updatedAt: d2.iso,
    },
    {
      id: 'exp-seed-3',
      entryType: 'advance',
      payerId: 'a',
      amount: 2000,
      date: d5.date,
      title: '週末カフェ・外食',
      memo: 'ランチ代をまとめて立替',
      splitType: 'equal',
      otherShareAmount: 1000,
      scannedFromReceipt: true,
      status: 'unsettled',
      settledAt: null,
      settlementBatchId: null,
      createdAt: d5.iso,
      updatedAt: d5.iso,
    },
  ];

  return {
    version: CURRENT_SCHEMA_VERSION,
    poolName: DEFAULT_POOL_NAME,
    members,
    expenses,
    settlementLogs: [],
    activeMemberId: 'a',
    sortConfig: DEFAULT_SORT_CONFIG,
    updatedAt: nowIso,
  };
}

function isMemberId(v: unknown): v is MemberId {
  return v === 'a' || v === 'b';
}

function isSplitType(v: unknown): v is SplitType {
  return v === 'equal' || v === 'full_other' || v === 'custom';
}

function isValidEntryTypeOrMissing(v: unknown): boolean {
  return v === undefined || v === null || v === 'advance' || v === 'pool_withdraw' || v === 'pool_deposit';
}

function isSortField(v: unknown): v is ExpenseSortField {
  return v === 'date' || v === 'title' || v === 'memo' || v === 'amount' || v === 'createdAt';
}

function isSortDirection(v: unknown): v is SortDirection {
  return v === 'asc' || v === 'desc';
}

function normalizeSortConfig(raw: unknown): ExpenseSortConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SORT_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  if (isSortField(obj.field) && obj.field !== 'relevance' && isSortDirection(obj.direction)) {
    return { field: obj.field, direction: obj.direction };
  }
  return { ...DEFAULT_SORT_CONFIG };
}

function estimateUtf8Bytes(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).byteLength;
  }
  return text.length * 2;
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014
  );
}

export function validateStorageEnvelope(raw: unknown):
  | {
      ok: true;
      data: StorageEnvelope;
    }
  | {
      ok: false;
      error: string;
    } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'JSONオブジェクト形式ではありません。' };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.version !== CURRENT_SCHEMA_VERSION) {
    return { ok: false, error: `非対応のデータバージョンです（version: ${String(obj.version ?? 'なし')}）。` };
  }

  if (!Array.isArray(obj.members) || obj.members.length !== 2) {
    return { ok: false, error: 'メンバー情報（members）は2名分の配列である必要があります。' };
  }

  const m0 = obj.members[0] as Record<string, unknown>;
  const m1 = obj.members[1] as Record<string, unknown>;
  if (
    !m0 ||
    !m1 ||
    !isMemberId(m0.id) ||
    !isMemberId(m1.id) ||
    m0.id === m1.id ||
    typeof m0.name !== 'string' ||
    typeof m1.name !== 'string' ||
    !m0.name.trim() ||
    !m1.name.trim()
  ) {
    return { ok: false, error: 'メンバーIDまたは名前が正しくありません。' };
  }

  const members: [Member, Member] = [
    {
      id: m0.id,
      name: m0.name.trim().slice(0, 20),
      accent: m0.id === 'a' ? 'indigo' : 'coral',
    },
    {
      id: m1.id,
      name: m1.name.trim().slice(0, 20),
      accent: m1.id === 'a' ? 'indigo' : 'coral',
    },
  ];
  members.sort((x, y) => (x.id === 'a' ? -1 : y.id === 'a' ? 1 : 0));

  const poolName =
    typeof obj.poolName === 'string' && obj.poolName.trim()
      ? obj.poolName.trim().slice(0, 20)
      : DEFAULT_POOL_NAME;

  if (!Array.isArray(obj.expenses)) {
    return { ok: false, error: '立替一覧（expenses）が配列ではありません。' };
  }

  const expenses: Expense[] = [];
  for (let i = 0; i < obj.expenses.length; i++) {
    const e = obj.expenses[i] as Record<string, unknown>;
    if (!e || typeof e !== 'object') {
      return { ok: false, error: `記録データ ${i + 1} 件目の形式が不正です。` };
    }
    if (
      typeof e.id !== 'string' ||
      !isValidEntryTypeOrMissing(e.entryType) ||
      !isMemberId(e.payerId) ||
      typeof e.amount !== 'number' ||
      !Number.isFinite(e.amount) ||
      e.amount < 0 ||
      typeof e.date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(e.date) ||
      typeof e.title !== 'string' ||
      !e.title.trim() ||
      (e.status !== 'unsettled' && e.status !== 'settled')
    ) {
      return { ok: false, error: `記録データ ${i + 1} 件目に必須項目の不備があります。` };
    }

    const entryType: EntryType = normalizeEntryType(e.entryType);
    const safeAmount = Math.round(e.amount);
    const splitType: SplitType = isSplitType(e.splitType) ? e.splitType : 'equal';
    const rawOther =
      typeof e.otherShareAmount === 'number' && Number.isFinite(e.otherShareAmount)
        ? e.otherShareAmount
        : 0;
    const safeOther =
      entryType === 'advance' ? Math.max(0, Math.min(safeAmount, Math.round(rawOther))) : 0;
    const fallbackIso = new Date().toISOString();

    expenses.push({
      id: e.id,
      entryType,
      payerId: e.payerId,
      amount: safeAmount,
      date: e.date,
      title: e.title.trim().slice(0, 60),
      memo: typeof e.memo === 'string' ? e.memo.slice(0, 200) : '',
      splitType: entryType === 'advance' ? splitType : 'custom',
      otherShareAmount: safeOther,
      scannedFromReceipt: entryType === 'advance' ? Boolean(e.scannedFromReceipt) : false,
      status: e.status,
      settledAt: typeof e.settledAt === 'string' ? e.settledAt : null,
      settlementBatchId: typeof e.settlementBatchId === 'string' ? e.settlementBatchId : null,
      createdAt: typeof e.createdAt === 'string' ? e.createdAt : fallbackIso,
      updatedAt: typeof e.updatedAt === 'string' ? e.updatedAt : fallbackIso,
    });
  }

  const settlementLogs: SettlementLog[] = [];
  if (obj.settlementLogs !== undefined) {
    if (!Array.isArray(obj.settlementLogs)) {
      return { ok: false, error: '精算履歴（settlementLogs）が配列ではありません。' };
    }
    for (let i = 0; i < obj.settlementLogs.length; i++) {
      const log = obj.settlementLogs[i] as Record<string, unknown>;
      if (
        !log ||
        typeof log.id !== 'string' ||
        typeof log.settledAt !== 'string' ||
        !isMemberId(log.fromMemberId) ||
        !isMemberId(log.toMemberId) ||
        typeof log.netAmount !== 'number' ||
        !Number.isFinite(log.netAmount) ||
        typeof log.expenseCount !== 'number' ||
        !Array.isArray(log.expenseIds)
      ) {
        return { ok: false, error: `精算履歴 ${i + 1} 件目の形式が不正です。` };
      }
      settlementLogs.push({
        id: log.id,
        settledAt: log.settledAt,
        fromMemberId: log.fromMemberId,
        toMemberId: log.toMemberId,
        netAmount: Math.max(0, Math.round(log.netAmount)),
        expenseCount: Math.max(0, Math.round(log.expenseCount)),
        expenseIds: log.expenseIds.filter((x): x is string => typeof x === 'string'),
        memo: typeof log.memo === 'string' ? log.memo.slice(0, 120) : '',
        ...(typeof log.poolName === 'string' && log.poolName.trim()
          ? { poolName: log.poolName.trim().slice(0, 20) }
          : {}),
        ...(typeof log.memberABalance === 'number' && Number.isFinite(log.memberABalance)
          ? { memberABalance: Math.round(log.memberABalance) }
          : {}),
        ...(typeof log.memberBBalance === 'number' && Number.isFinite(log.memberBBalance)
          ? { memberBBalance: Math.round(log.memberBBalance) }
          : {}),
        ...(typeof log.poolCashDelta === 'number' && Number.isFinite(log.poolCashDelta)
          ? { poolCashDelta: Math.round(log.poolCashDelta) }
          : {}),
      });
    }
  }

  const activeMemberId: MemberId = isMemberId(obj.activeMemberId) ? obj.activeMemberId : 'a';
  const sortConfig = normalizeSortConfig(obj.sortConfig);

  return {
    ok: true,
    data: {
      version: CURRENT_SCHEMA_VERSION,
      poolName,
      members,
      expenses,
      settlementLogs,
      activeMemberId,
      sortConfig,
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
    },
  };
}

/**
 * Storage adapter interface so localStorage can be swapped cleanly
 * for Firebase Firestore or Supabase later.
 */
export const storageAdapter = {
  load(): StorageEnvelope {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seed = createSeedData();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
        return seed;
      }
      const parsed = JSON.parse(raw) as unknown;
      const result = validateStorageEnvelope(parsed);
      if (result.ok) {
        return result.data;
      }
      console.warn('Invalid localStorage data, falling back to seed:', result.error);
      const seed = createSeedData();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    } catch {
      return createSeedData();
    }
  },

  save(envelope: StorageEnvelope): SaveResult {
    try {
      const payload: StorageEnvelope = {
        ...envelope,
        version: CURRENT_SCHEMA_VERSION,
        poolName: resolvePoolName(envelope.poolName),
        sortConfig: normalizeSortConfig(envelope.sortConfig),
        updatedAt: new Date().toISOString(),
      };
      const serialized = JSON.stringify(payload);
      localStorage.setItem(STORAGE_KEY, serialized);
      return { ok: true, bytes: estimateUtf8Bytes(serialized) };
    } catch (err) {
      const quotaExceeded = isQuotaExceededError(err);
      console.warn('Failed to save to localStorage:', err);
      return {
        ok: false,
        quotaExceeded,
        message: quotaExceeded
          ? 'ブラウザの保存容量が上限に達しました。JSONバックアップを書き出したうえで、古い精算済み記録を整理してください。'
          : 'データの保存に失敗しました。ブラウザの保存設定をご確認のうえ、JSONバックアップの保存をおすすめします。',
      };
    }
  },

  estimateUsage(envelope: StorageEnvelope): StorageUsageStats {
    const serialized = JSON.stringify(envelope);
    const bytes = estimateUtf8Bytes(serialized);
    let unsettledCount = 0;
    let settledCount = 0;
    for (const exp of envelope.expenses) {
      if (exp.status === 'settled') settledCount += 1;
      else unsettledCount += 1;
    }
    return {
      bytes,
      kb: Math.max(1, Math.round((bytes / 1024) * 10) / 10),
      percent: Math.min(100, Math.round((bytes / ESTIMATED_LOCAL_STORAGE_LIMIT_BYTES) * 1000) / 10),
      totalCount: envelope.expenses.length,
      unsettledCount,
      settledCount,
      logCount: envelope.settlementLogs.length,
      limitBytes: ESTIMATED_LOCAL_STORAGE_LIMIT_BYTES,
    };
  },

  reset(): StorageEnvelope {
    const seed = createSeedData();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    } catch (err) {
      console.warn('Failed to reset localStorage:', err);
    }
    return seed;
  },
};

export function getArchiveCutoffDate(range: ArchiveRange): string | null {
  if (range === 'all') return null;
  const d = new Date();
  if (range === '3m') d.setMonth(d.getMonth() - 3);
  else if (range === '6m') d.setMonth(d.getMonth() - 6);
  else d.setFullYear(d.getFullYear() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function previewArchiveSettled(
  envelope: StorageEnvelope,
  range: ArchiveRange,
): { targetCount: number; cutoffDate: string | null } {
  const cutoffDate = getArchiveCutoffDate(range);
  let targetCount = 0;
  for (const exp of envelope.expenses) {
    if (exp.status === 'settled' && (!cutoffDate || exp.date < cutoffDate)) {
      targetCount += 1;
    }
  }
  return { targetCount, cutoffDate };
}

export function archiveSettledExpenses(
  envelope: StorageEnvelope,
  range: ArchiveRange,
): { nextEnvelope: StorageEnvelope; removedCount: number; removedLogCount: number } {
  const cutoffDate = getArchiveCutoffDate(range);
  const removedIds = new Set<string>();
  const keptExpenses: Expense[] = [];

  for (const exp of envelope.expenses) {
    if (exp.status === 'settled' && (!cutoffDate || exp.date < cutoffDate)) {
      removedIds.add(exp.id);
    } else {
      keptExpenses.push(exp);
    }
  }

  if (removedIds.size === 0) {
    return { nextEnvelope: envelope, removedCount: 0, removedLogCount: 0 };
  }

  const keptLogs: SettlementLog[] = [];
  let removedLogCount = 0;
  for (const log of envelope.settlementLogs) {
    const remainingIds = log.expenseIds.filter((id) => !removedIds.has(id));
    if (remainingIds.length === 0) {
      removedLogCount += 1;
    } else if (remainingIds.length !== log.expenseIds.length) {
      keptLogs.push({
        ...log,
        expenseIds: remainingIds,
        expenseCount: remainingIds.length,
      });
    } else {
      keptLogs.push(log);
    }
  }

  return {
    nextEnvelope: {
      ...envelope,
      expenses: keptExpenses,
      settlementLogs: keptLogs,
    },
    removedCount: removedIds.size,
    removedLogCount,
  };
}

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
