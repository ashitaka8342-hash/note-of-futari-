import type { Expense, Member, MemberId, SettlementLog, SplitType, StorageEnvelope } from '../types';

export const STORAGE_KEY = 'futari-note:data:v1';
export const CURRENT_SCHEMA_VERSION = 1;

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
    members,
    expenses,
    settlementLogs: [],
    activeMemberId: 'a',
    updatedAt: nowIso,
  };
}

function isMemberId(v: unknown): v is MemberId {
  return v === 'a' || v === 'b';
}

function isSplitType(v: unknown): v is SplitType {
  return v === 'equal' || v === 'full_other' || v === 'custom';
}

export function validateStorageEnvelope(raw: unknown): {
  ok: true;
  data: StorageEnvelope;
} | {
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

  if (!Array.isArray(obj.expenses)) {
    return { ok: false, error: '立替一覧（expenses）が配列ではありません。' };
  }

  const expenses: Expense[] = [];
  for (let i = 0; i < obj.expenses.length; i++) {
    const e = obj.expenses[i] as Record<string, unknown>;
    if (!e || typeof e !== 'object') {
      return { ok: false, error: `立替データ ${i + 1} 件目の形式が不正です。` };
    }
    if (
      typeof e.id !== 'string' ||
      !isMemberId(e.payerId) ||
      typeof e.amount !== 'number' ||
      !Number.isFinite(e.amount) ||
      e.amount < 0 ||
      typeof e.date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(e.date) ||
      typeof e.title !== 'string' ||
      !e.title.trim() ||
      !isSplitType(e.splitType) ||
      typeof e.otherShareAmount !== 'number' ||
      !Number.isFinite(e.otherShareAmount) ||
      (e.status !== 'unsettled' && e.status !== 'settled')
    ) {
      return { ok: false, error: `立替データ ${i + 1} 件目に必須項目の不備があります。` };
    }

    const safeAmount = Math.round(e.amount);
    const safeOther = Math.max(0, Math.min(safeAmount, Math.round(e.otherShareAmount)));
    const fallbackIso = new Date().toISOString();

    expenses.push({
      id: e.id,
      payerId: e.payerId,
      amount: safeAmount,
      date: e.date,
      title: e.title.trim().slice(0, 60),
      memo: typeof e.memo === 'string' ? e.memo.slice(0, 200) : '',
      splitType: e.splitType,
      otherShareAmount: safeOther,
      scannedFromReceipt: Boolean(e.scannedFromReceipt),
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
      });
    }
  }

  const activeMemberId: MemberId = isMemberId(obj.activeMemberId) ? obj.activeMemberId : 'a';

  return {
    ok: true,
    data: {
      version: CURRENT_SCHEMA_VERSION,
      members,
      expenses,
      settlementLogs,
      activeMemberId,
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

  save(envelope: StorageEnvelope): boolean {
    try {
      const payload: StorageEnvelope = {
        ...envelope,
        version: CURRENT_SCHEMA_VERSION,
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch (err) {
      console.error('Failed to save to localStorage:', err);
      return false;
    }
  },

  reset(): StorageEnvelope {
    const seed = createSeedData();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    } catch (err) {
      console.error('Failed to reset localStorage:', err);
    }
    return seed;
  },
};

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
