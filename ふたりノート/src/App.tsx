import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, CheckCircle2, Plus, Settings2, X } from 'lucide-react';
import { ConfirmModal } from './components/ConfirmModal';
import { ExpenseCard } from './components/ExpenseCard';
import { ExpenseFormSheet, type ExpenseFormPayload } from './components/ExpenseFormSheet';
import { OfflineBanner } from './components/OfflineBanner';
import { SettingsSheet } from './components/SettingsSheet';
import { SettlementHistoryList } from './components/SettlementHistoryList';
import { SettlementSummary } from './components/SettlementSummary';
import { SortBar } from './components/SortBar';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  calculateBalance,
  DEFAULT_SORT_CONFIG,
  extractAvailableMonths,
  filterAndSortExpenses,
  formatSignedYenPlain,
  formatYenPlain,
  generateLineSummaryText,
  getMemberById,
  resolvePoolName,
} from './lib/calc';
import { copyTextToClipboard, downloadJsonFile } from './lib/clipboard';
import {
  archiveSettledExpenses,
  createId,
  previewArchiveSettled,
  storageAdapter,
  type ArchiveRange,
} from './lib/storage';
import {
  isSupabaseConfigured,
  loadSyncMeta,
  normalizeRoomId,
  pullRoomData,
  pushRoomData,
  saveSyncMeta,
  type SyncMeta,
  type SyncStatus,
} from './lib/supabaseSync';
import type { Expense, ExpenseSortConfig, MemberId, SettlementLog, StorageEnvelope } from './types';

type ActiveTab = 'unsettled' | 'settled';

const SETTLED_PAGE_SIZE = 30;

function getArchiveRangeLabel(range: ArchiveRange): string {
  switch (range) {
    case '3m':
      return '3か月より前の精算済み';
    case '6m':
      return '6か月より前の精算済み';
    case '1y':
      return '1年より前の精算済み';
    case 'all':
      return 'すべての精算済み';
  }
}

export default function App() {
  const [envelope, setEnvelope] = useState<StorageEnvelope>(() => storageAdapter.load());
  const [activeTab, setActiveTab] = useState<ActiveTab>('unsettled');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [quickCameraFile, setQuickCameraFile] = useState<File | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const [showBatchSettleModal, setShowBatchSettleModal] = useState(false);
  const [undoBatchTarget, setUndoBatchTarget] = useState<SettlementLog | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [importPreviewData, setImportPreviewData] = useState<StorageEnvelope | null>(null);
  const [archiveRequest, setArchiveRequest] = useState<{
    range: ArchiveRange;
    downloadBackupFirst: boolean;
    targetCount: number;
  } | null>(null);
  const [showResetModal, setShowResetModal] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [relevanceSortDir, setRelevanceSortDir] = useState<'asc' | 'desc' | null>(null);
  const [selectedSettledMonth, setSelectedSettledMonth] = useState<string>('all');
  const [visibleSettledCount, setVisibleSettledCount] = useState<number>(SETTLED_PAGE_SIZE);
  const [storageSaveError, setStorageSaveError] = useState<{
    quotaExceeded: boolean;
    message: string;
  } | null>(null);
  const [dismissedStorageBanner, setDismissedStorageBanner] = useState(false);

  const [justCopied, setJustCopied] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const supabaseConfigured = isSupabaseConfigured();
  const [syncMeta, setSyncMeta] = useState<SyncMeta>(() => loadSyncMeta());
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    isSupabaseConfigured() ? 'idle' : 'disabled',
  );
  const [syncError, setSyncError] = useState<string | null>(null);
  const [dismissedSyncBanner, setDismissedSyncBanner] = useState(false);

  const quickCameraInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncPushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextRemotePushRef = useRef(true);
  const hasPendingLocalChangeRef = useRef(false);
  const latestEnvelopeRef = useRef<StorageEnvelope>(envelope);
  const isOnline = useOnlineStatus();

  latestEnvelopeRef.current = envelope;

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const updateSyncMetaState = useCallback((next: SyncMeta) => {
    setSyncMeta(next);
    saveSyncMeta(next);
  }, []);

  // Save to localStorage immediately; push user edits to Supabase (debounced) when configured
  useEffect(() => {
    const result = storageAdapter.save(envelope);
    if (result.ok) {
      setStorageSaveError(null);
      setDismissedStorageBanner(false);
    } else {
      setStorageSaveError({
        quotaExceeded: result.quotaExceeded,
        message: result.message,
      });
      setDismissedStorageBanner(false);
      showToast(result.quotaExceeded ? '保存容量の上限に達しました。バックアップをおすすめします' : 'データの保存に失敗しました');
    }

    if (skipNextRemotePushRef.current) {
      skipNextRemotePushRef.current = false;
      return;
    }

    hasPendingLocalChangeRef.current = true;

    if (!supabaseConfigured || !syncMeta.roomId) {
      return;
    }

    if (!isOnline) {
      setSyncStatus('error');
      setSyncError('オフラインのためクラウド同期できませんでした。端末内データに保存済みです。');
      setDismissedSyncBanner(false);
      return;
    }

    if (syncPushTimerRef.current) {
      clearTimeout(syncPushTimerRef.current);
    }

    const activeRoomId = syncMeta.roomId;
    const envelopeToPush: StorageEnvelope = {
      ...envelope,
      updatedAt: new Date().toISOString(),
    };

    syncPushTimerRef.current = setTimeout(() => {
      setSyncStatus('syncing');
      void pushRoomData(activeRoomId, envelopeToPush).then((pushRes) => {
        if (pushRes.ok) {
          hasPendingLocalChangeRef.current = false;
          setSyncStatus('synced');
          setSyncError(null);
          setDismissedSyncBanner(false);
          updateSyncMetaState({ roomId: activeRoomId, lastSyncedAt: pushRes.syncedAt });
        } else {
          setSyncStatus('error');
          setSyncError(pushRes.message);
          setDismissedSyncBanner(false);
        }
      });
    }, 350);
  }, [envelope, showToast, supabaseConfigured, syncMeta.roomId, isOnline, updateSyncMetaState]);

  // On initial mount (after instant localStorage render), pull latest from Supabase if configured
  useEffect(() => {
    if (!supabaseConfigured || !syncMeta.roomId || !isOnline) {
      return;
    }
    let cancelled = false;
    const targetRoomId = syncMeta.roomId;
    setSyncStatus('syncing');

    void pullRoomData(targetRoomId).then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        setSyncStatus('error');
        setSyncError(res.message);
        setDismissedSyncBanner(false);
        return;
      }
      if (res.found) {
        hasPendingLocalChangeRef.current = false;
        skipNextRemotePushRef.current = true;
        setEnvelope(res.envelope);
        setSyncStatus('synced');
        setSyncError(null);
        setDismissedSyncBanner(false);
        updateSyncMetaState({ roomId: targetRoomId, lastSyncedAt: res.remoteUpdatedAt });
      } else {
        setSyncStatus('idle');
        setSyncError(null);
      }
    });

    return () => {
      cancelled = true;
    };
    // Run once on startup only; explicit room changes & manual sync call pull/push directly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (syncPushTimerRef.current) clearTimeout(syncPushTimerRef.current);
    };
  }, []);

  const safePoolName = resolvePoolName(envelope.poolName);
  const hasSearchQuery = searchQuery.trim().length > 0;
  const savedSortConfig: ExpenseSortConfig =
    envelope.sortConfig && envelope.sortConfig.field !== 'relevance'
      ? envelope.sortConfig
      : DEFAULT_SORT_CONFIG;
  const activeSortConfig: ExpenseSortConfig =
    hasSearchQuery && relevanceSortDir
      ? { field: 'relevance', direction: relevanceSortDir }
      : savedSortConfig;

  // Single pass partition so tab switches/sorts don't repeatedly re-scan everything
  const { unsettledRaw, settledRaw } = useMemo(() => {
    const unsettled: Expense[] = [];
    const settled: Expense[] = [];
    for (const e of envelope.expenses) {
      if (e.status === 'settled') settled.push(e);
      else unsettled.push(e);
    }
    return { unsettledRaw: unsettled, settledRaw: settled };
  }, [envelope.expenses]);

  const summary = useMemo(() => calculateBalance(unsettledRaw), [unsettledRaw]);

  const unsettledExpenses = useMemo(
    () =>
      filterAndSortExpenses(unsettledRaw, {
        query: searchQuery,
        sortConfig: activeSortConfig,
        members: envelope.members,
        poolName: safePoolName,
      }),
    [unsettledRaw, searchQuery, activeSortConfig, envelope.members, safePoolName],
  );

  const availableSettledMonths = useMemo(
    () => extractAvailableMonths(settledRaw),
    [settledRaw],
  );

  const effectiveSettledMonth =
    selectedSettledMonth === 'all' || availableSettledMonths.includes(selectedSettledMonth)
      ? selectedSettledMonth
      : 'all';

  const filteredSettledRaw = useMemo(() => {
    if (effectiveSettledMonth === 'all') return settledRaw;
    return settledRaw.filter((e) => e.date.startsWith(effectiveSettledMonth));
  }, [settledRaw, effectiveSettledMonth]);

  const settledExpenses = useMemo(
    () =>
      filterAndSortExpenses(filteredSettledRaw, {
        query: searchQuery,
        sortConfig: activeSortConfig,
        members: envelope.members,
        poolName: safePoolName,
      }),
    [filteredSettledRaw, searchQuery, activeSortConfig, envelope.members, safePoolName],
  );

  const visibleSettledExpenses = useMemo(
    () => settledExpenses.slice(0, visibleSettledCount),
    [settledExpenses, visibleSettledCount],
  );
  const remainingSettledCount = Math.max(0, settledExpenses.length - visibleSettledExpenses.length);

  const handleChangeSearch = useCallback((query: string) => {
    setSearchQuery(query);
    if (!query.trim()) {
      setRelevanceSortDir(null);
    }
    setVisibleSettledCount(SETTLED_PAGE_SIZE);
  }, []);

  const handleChangeSort = useCallback((nextSort: ExpenseSortConfig) => {
    if (nextSort.field === 'relevance') {
      setRelevanceSortDir(nextSort.direction);
    } else {
      setRelevanceSortDir(null);
      setEnvelope((prev) => ({ ...prev, sortConfig: nextSort }));
    }
    setVisibleSettledCount(SETTLED_PAGE_SIZE);
  }, []);

  const handleChangeSettledMonth = useCallback((month: string) => {
    setSelectedSettledMonth(month);
    setVisibleSettledCount(SETTLED_PAGE_SIZE);
  }, []);

  const handleSwitchMember = (id: MemberId) => {
    if (envelope.activeMemberId === id) return;
    setEnvelope((prev) => ({ ...prev, activeMemberId: id }));
    const m = getMemberById(envelope.members, id);
    showToast(`${m.name}の視点に切り替えました`);
  };

  const handleOpenNewForm = useCallback(() => {
    setEditingExpense(null);
    setQuickCameraFile(null);
    setIsFormOpen(true);
  }, []);

  const handleEditExpense = useCallback((expense: Expense) => {
    setEditingExpense(expense);
    setQuickCameraFile(null);
    setIsFormOpen(true);
  }, []);

  const handleQuickCameraFile = (file: File | undefined) => {
    if (!file) return;
    setEditingExpense(null);
    setQuickCameraFile(file);
    setIsFormOpen(true);
  };

  const handleSaveExpense = (payload: ExpenseFormPayload, editingId?: string) => {
    const now = new Date().toISOString();
    if (editingId) {
      setEnvelope((prev) => ({
        ...prev,
        expenses: prev.expenses.map((item) =>
          item.id === editingId
            ? {
                ...item,
                ...payload,
                updatedAt: now,
              }
            : item,
        ),
      }));
      showToast('立替メモを更新しました');
    } else {
      const next: Expense = {
        id: createId('exp'),
        ...payload,
        status: 'unsettled',
        settledAt: null,
        settlementBatchId: null,
        createdAt: now,
        updatedAt: now,
      };
      setEnvelope((prev) => ({
        ...prev,
        expenses: [next, ...prev.expenses],
      }));
      setActiveTab('unsettled');
      showToast('立替を登録しました');
    }

    setIsFormOpen(false);
    setEditingExpense(null);
    setQuickCameraFile(null);
  };

  const handleToggleSettle = useCallback(
    (expense: Expense) => {
      const now = new Date().toISOString();
      const markingSettled = expense.status === 'unsettled';
      setEnvelope((prev) => ({
        ...prev,
        expenses: prev.expenses.map((item) =>
          item.id === expense.id
            ? {
                ...item,
                status: markingSettled ? 'settled' : 'unsettled',
                settledAt: markingSettled ? now : null,
                settlementBatchId: markingSettled ? item.settlementBatchId : null,
                updatedAt: now,
              }
            : item,
        ),
      }));
      showToast(markingSettled ? '精算済みにしました' : '未精算に戻しました');
    },
    [showToast],
  );

  const handleConfirmBatchSettle = (memo: string) => {
    if (unsettledExpenses.length === 0) {
      setShowBatchSettleModal(false);
      return;
    }

    const now = new Date().toISOString();
    const batchId = createId('batch');
    const targetIds = unsettledExpenses.map((e) => e.id);
    const idSet = new Set(targetIds);

    const newLog: SettlementLog = {
      id: batchId,
      settledAt: now,
      fromMemberId: summary.fromMemberId ?? 'a',
      toMemberId: summary.toMemberId ?? 'b',
      netAmount: summary.netAmount,
      expenseCount: targetIds.length,
      expenseIds: targetIds,
      memo,
      poolName: safePoolName,
      memberABalance: summary.memberA.poolBalance,
      memberBBalance: summary.memberB.poolBalance,
      poolCashDelta: summary.poolCashDelta,
    };

    setEnvelope((prev) => ({
      ...prev,
      expenses: prev.expenses.map((item) =>
        idSet.has(item.id)
          ? {
              ...item,
              status: 'settled',
              settledAt: now,
              settlementBatchId: batchId,
              updatedAt: now,
            }
          : item,
      ),
      settlementLogs: [newLog, ...prev.settlementLogs],
    }));

    setShowBatchSettleModal(false);
    showToast(`${targetIds.length}件をまとめて精算済みにしました`);
  };

  const handleConfirmUndoBatch = () => {
    if (!undoBatchTarget) return;
    const now = new Date().toISOString();
    const idSet = new Set(undoBatchTarget.expenseIds);

    setEnvelope((prev) => ({
      ...prev,
      expenses: prev.expenses.map((item) =>
        idSet.has(item.id) || item.settlementBatchId === undoBatchTarget.id
          ? {
              ...item,
              status: 'unsettled',
              settledAt: null,
              settlementBatchId: null,
              updatedAt: now,
            }
          : item,
      ),
      settlementLogs: prev.settlementLogs.filter((l) => l.id !== undoBatchTarget.id),
    }));

    setUndoBatchTarget(null);
    setActiveTab('unsettled');
    showToast('精算バッチを未精算に戻しました');
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    setEnvelope((prev) => ({
      ...prev,
      expenses: prev.expenses.filter((e) => e.id !== deleteTarget.id),
    }));
    setDeleteTarget(null);
    setIsFormOpen(false);
    setEditingExpense(null);
    showToast('立替メモを削除しました');
  };

  const handleCopySummary = async () => {
    const text = generateLineSummaryText(envelope.members, envelope.expenses, summary, safePoolName);
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setJustCopied(true);
      showToast('LINE共有用テキストをコピーしました');
      setTimeout(() => setJustCopied(false), 2000);
    } else {
      showToast('コピーに失敗しました');
    }
  };

  const handleUpdateNames = (nameA: string, nameB: string, poolName: string) => {
    setEnvelope((prev) => ({
      ...prev,
      poolName,
      members: [
        { ...prev.members[0], name: nameA },
        { ...prev.members[1], name: nameB },
      ],
    }));
    setIsSettingsOpen(false);
    showToast('表示名と口座名を更新しました');
  };

  const handleConfirmImport = () => {
    if (!importPreviewData) return;
    setEnvelope(importPreviewData);
    setImportPreviewData(null);
    setIsSettingsOpen(false);
    setActiveTab('unsettled');
    showToast('バックアップデータを復元しました');
  };

  const handleRequestArchive = useCallback(
    (range: ArchiveRange, downloadBackupFirst: boolean) => {
      const { targetCount } = previewArchiveSettled(envelope, range);
      if (targetCount === 0) {
        showToast('整理対象の精算済み記録はありません');
        return;
      }
      setArchiveRequest({ range, downloadBackupFirst, targetCount });
    },
    [envelope, showToast],
  );

  const handleConfirmArchive = () => {
    if (!archiveRequest) return;
    if (archiveRequest.downloadBackupFirst) {
      const stamp = new Date().toISOString().slice(0, 10);
      downloadJsonFile(`futari-note-backup-${stamp}.json`, JSON.stringify(envelope, null, 2));
    }
    const { nextEnvelope, removedCount } = archiveSettledExpenses(envelope, archiveRequest.range);
    setEnvelope(nextEnvelope);
    setArchiveRequest(null);
    setVisibleSettledCount(SETTLED_PAGE_SIZE);
    setSelectedSettledMonth('all');
    showToast(
      archiveRequest.downloadBackupFirst
        ? `JSONを保存し、${removedCount}件を整理しました`
        : `${removedCount}件の精算済み記録を整理しました`,
    );
  };

  const handleUndoBatchCallback = useCallback((log: SettlementLog) => {
    setUndoBatchTarget(log);
  }, []);

  const handleSaveRoomId = useCallback(
    (rawRoomId: string) => {
      const normalized = normalizeRoomId(rawRoomId);
      if (syncPushTimerRef.current) {
        clearTimeout(syncPushTimerRef.current);
      }
      if (!normalized) {
        updateSyncMetaState({ roomId: '', lastSyncedAt: null });
        setSyncStatus(supabaseConfigured ? 'idle' : 'disabled');
        setSyncError(null);
        setDismissedSyncBanner(false);
        showToast('クラウド同期を解除しました（端末内のみ）');
        return;
      }

      if (!supabaseConfigured) {
        updateSyncMetaState({ roomId: normalized, lastSyncedAt: null });
        setSyncStatus('disabled');
        showToast('ルームIDを保存しました（環境変数設定後に同期されます）');
        return;
      }

      if (!isOnline) {
        updateSyncMetaState({ roomId: normalized, lastSyncedAt: null });
        setSyncStatus('error');
        setSyncError('オフライン中のため初回同期できませんでした。オンライン復帰後に「今すぐ同期」を押してください。');
        setDismissedSyncBanner(false);
        return;
      }

      // On joining a room, always prefer pulling existing remote data so fresh local seed doesn't overwrite it
      setSyncStatus('syncing');
      setSyncError(null);
      updateSyncMetaState({ roomId: normalized, lastSyncedAt: null });

      void pullRoomData(normalized).then((pullRes) => {
        if (!pullRes.ok) {
          setSyncStatus('error');
          setSyncError(pullRes.message);
          setDismissedSyncBanner(false);
          return;
        }
        if (pullRes.found) {
          hasPendingLocalChangeRef.current = false;
          skipNextRemotePushRef.current = true;
          setEnvelope(pullRes.envelope);
          setSyncStatus('synced');
          setSyncError(null);
          setDismissedSyncBanner(false);
          updateSyncMetaState({ roomId: normalized, lastSyncedAt: pullRes.remoteUpdatedAt });
          showToast('共有ルームの最新データを読み込みました');
        } else {
          const payload = { ...latestEnvelopeRef.current, updatedAt: new Date().toISOString() };
          void pushRoomData(normalized, payload).then((pushRes) => {
            if (pushRes.ok) {
              hasPendingLocalChangeRef.current = false;
              setSyncStatus('synced');
              setSyncError(null);
              setDismissedSyncBanner(false);
              updateSyncMetaState({ roomId: normalized, lastSyncedAt: pushRes.syncedAt });
              showToast('共有ルームを新規作成して同期しました');
            } else {
              setSyncStatus('error');
              setSyncError(pushRes.message);
              setDismissedSyncBanner(false);
            }
          });
        }
      });
    },
    [supabaseConfigured, isOnline, showToast, updateSyncMetaState],
  );

  const handleSyncNow = useCallback(() => {
    if (!supabaseConfigured || !syncMeta.roomId) return;
    if (!isOnline) {
      setSyncStatus('error');
      setSyncError('オフラインのため同期できません。通信環境をご確認のうえ再試行してください。');
      setDismissedSyncBanner(false);
      return;
    }

    if (syncPushTimerRef.current) {
      clearTimeout(syncPushTimerRef.current);
    }

    const activeRoomId = syncMeta.roomId;
    setSyncStatus('syncing');
    setSyncError(null);

    if (hasPendingLocalChangeRef.current) {
      const payload = { ...latestEnvelopeRef.current, updatedAt: new Date().toISOString() };
      void pushRoomData(activeRoomId, payload).then((pushRes) => {
        if (pushRes.ok) {
          hasPendingLocalChangeRef.current = false;
          setSyncStatus('synced');
          setSyncError(null);
          setDismissedSyncBanner(false);
          updateSyncMetaState({ roomId: activeRoomId, lastSyncedAt: pushRes.syncedAt });
          showToast('この端末の未同期データを保存しました');
        } else {
          setSyncStatus('error');
          setSyncError(pushRes.message);
          setDismissedSyncBanner(false);
        }
      });
      return;
    }

    void pullRoomData(activeRoomId).then((pullRes) => {
      if (!pullRes.ok) {
        setSyncStatus('error');
        setSyncError(pullRes.message);
        setDismissedSyncBanner(false);
        return;
      }

      if (!pullRes.found) {
        const payload = { ...latestEnvelopeRef.current, updatedAt: new Date().toISOString() };
        void pushRoomData(activeRoomId, payload).then((pushRes) => {
          if (pushRes.ok) {
            hasPendingLocalChangeRef.current = false;
            setSyncStatus('synced');
            setSyncError(null);
            setDismissedSyncBanner(false);
            updateSyncMetaState({ roomId: activeRoomId, lastSyncedAt: pushRes.syncedAt });
            showToast('共有ルームにデータを保存しました');
          } else {
            setSyncStatus('error');
            setSyncError(pushRes.message);
            setDismissedSyncBanner(false);
          }
        });
        return;
      }

      hasPendingLocalChangeRef.current = false;
      skipNextRemotePushRef.current = true;
      setEnvelope(pullRes.envelope);
      setSyncStatus('synced');
      setSyncError(null);
      setDismissedSyncBanner(false);
      updateSyncMetaState({ roomId: activeRoomId, lastSyncedAt: pullRes.remoteUpdatedAt });
      showToast('最新データを同期しました');
    });
  }, [supabaseConfigured, syncMeta.roomId, isOnline, showToast, updateSyncMetaState]);

  const handleConfirmReset = () => {
    const fresh = storageAdapter.reset();
    setEnvelope(fresh);
    setShowResetModal(false);
    setIsSettingsOpen(false);
    setActiveTab('unsettled');
    setSelectedSettledMonth('all');
    setVisibleSettledCount(SETTLED_PAGE_SIZE);
    showToast('初期サンプルデータに戻しました');
  };

  const memberAName = envelope.members[0].name;
  const memberBName = envelope.members[1].name;

  const batchModalDesc = `未精算の ${summary.unsettledCount}件 をまとめて「精算済み」にします。\n\n${safePoolName}基準：\n・${memberAName}：${formatSignedYenPlain(summary.memberA.poolBalance)}\n・${memberBName}：${formatSignedYenPlain(summary.memberB.poolBalance)}\n\n精算まとめ履歴に記録され、あとから一括で未精算に戻すこともできます。`;

  return (
    <div className="min-h-[100dvh] flex flex-col">
      {/* Compact Sticky Top Header (safe-area aware, <= 56px body height) */}
      <header className="sticky top-0 z-30 bg-paper/92 backdrop-blur-md border-b border-hairline pt-safe">
        <div className="max-w-6xl mx-auto h-14 px-safe flex items-center justify-between gap-3">
          <span className="text-[17px] font-bold tracking-tight text-ink whitespace-nowrap shrink-0">
            ふたりノート
          </span>

          {/* Interactive Viewpoint Switcher (A/B color + label) */}
          <div
            className="flex items-center gap-0.5 p-0.5 rounded-xl bg-paper-deep border border-hairline min-w-0"
            role="group"
            aria-label="操作視点の切り替え"
          >
            {envelope.members.map((m) => {
              const active = envelope.activeMemberId === m.id;
              const activeStyle =
                m.accent === 'indigo'
                  ? 'bg-indigo-brand text-white shadow-xs'
                  : 'bg-coral-brand text-white shadow-xs';

              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSwitchMember(m.id)}
                  aria-pressed={active}
                  className={`min-h-[38px] px-2.5 sm:px-3.5 rounded-[10px] text-xs font-bold transition-colors max-w-[110px] sm:max-w-[140px] truncate whitespace-nowrap ${
                    active ? activeStyle : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {m.name}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            aria-label="設定・バックアップを開く"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-full text-ink-muted hover:text-ink hover:bg-paper-deep transition-colors shrink-0"
          >
            <Settings2 className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main Content: Single Column on Mobile, Open 2-Column Notebook Spread on Desktop */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-safe pt-4 sm:pt-7 pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pb-12">
        {!isOnline && (
          <div className="mb-4">
            <OfflineBanner isOnline={isOnline} />
          </div>
        )}

        {storageSaveError && !dismissedStorageBanner && (
          <div
            role="alert"
            className="mb-4 rounded-2xl bg-coral-soft border border-coral-brand/35 px-4 py-3 flex items-start gap-3"
          >
            <AlertTriangle className="w-5 h-5 text-coral-brand shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-coral-brand leading-relaxed">
                {storageSaveError.message}
              </p>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                className="mt-1.5 text-xs font-bold text-ink underline underline-offset-2"
              >
                設定からJSON保存・容量整理を開く
              </button>
            </div>
            <button
              type="button"
              onClick={() => setDismissedStorageBanner(true)}
              aria-label="警告を閉じる"
              className="min-h-[36px] min-w-[36px] -mr-2 -mt-1 flex items-center justify-center rounded-full text-coral-brand/80 hover:bg-coral-brand/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {syncError && supabaseConfigured && syncMeta.roomId && !dismissedSyncBanner && (
          <div
            role="alert"
            className="mb-4 rounded-2xl bg-coral-soft border border-coral-brand/35 px-4 py-3 flex items-start gap-3"
          >
            <AlertTriangle className="w-5 h-5 text-coral-brand shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-coral-brand leading-relaxed">
                {syncError}
              </p>
              <div className="mt-1.5 flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleSyncNow}
                  className="text-xs font-bold text-ink underline underline-offset-2"
                >
                  今すぐ再同期
                </button>
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(true)}
                  className="text-xs font-medium text-ink-muted underline underline-offset-2"
                >
                  設定を開く
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDismissedSyncBanner(true)}
              aria-label="同期警告を閉じる"
              className="min-h-[36px] min-w-[36px] -mr-2 -mt-1 flex items-center justify-center rounded-full text-coral-brand/80 hover:bg-coral-brand/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left Column (Summary & Desktop Quick Add) */}
          <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-4">
            <SettlementSummary
              poolName={safePoolName}
              members={envelope.members}
              activeMemberId={envelope.activeMemberId}
              summary={summary}
              justCopied={justCopied}
              onCopySummary={() => void handleCopySummary()}
              onBatchSettleClick={() => setShowBatchSettleModal(true)}
            />

            {/* Desktop Primary Actions (keeps thumb CTA floating on mobile only) */}
            <div className="hidden lg:grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleOpenNewForm}
                className="min-h-[48px] px-4 rounded-2xl bg-ink text-card text-sm font-bold flex items-center justify-center gap-2 hover:opacity-92 active:scale-[0.99] transition"
              >
                <Plus className="w-4 h-4" />
                <span>立替を記録</span>
              </button>
              <button
                type="button"
                onClick={() => quickCameraInputRef.current?.click()}
                className="min-h-[48px] px-4 rounded-2xl bg-indigo-brand text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-indigo-hover active:scale-[0.99] transition"
              >
                <Camera className="w-4 h-4" />
                <span>レシート撮影</span>
              </button>
            </div>
          </div>

          {/* Right Column (Tabs & Expense / History Lists) */}
          <div className="lg:col-span-7 min-w-0">
            {/* Segmented Tab Bar */}
            <div
              className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-paper-deep border border-hairline mb-4"
              role="tablist"
              aria-label="立替リストの切り替え"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'unsettled'}
                onClick={() => setActiveTab('unsettled')}
                className={`min-h-[44px] px-3 rounded-xl text-sm font-bold transition-colors whitespace-nowrap ${
                  activeTab === 'unsettled'
                    ? 'bg-card text-ink shadow-xs border border-hairline'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                未精算 <span className="font-num ml-1">{unsettledExpenses.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'settled'}
                onClick={() => setActiveTab('settled')}
                className={`min-h-[44px] px-3 rounded-xl text-sm font-bold transition-colors whitespace-nowrap ${
                  activeTab === 'settled'
                    ? 'bg-card text-ink shadow-xs border border-hairline'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                精算済み <span className="font-num ml-1">{settledRaw.length}</span>
              </button>
            </div>

            {activeTab === 'unsettled' ? (
              unsettledRaw.length > 0 ? (
                <div>
                  <SortBar
                    searchQuery={searchQuery}
                    onChangeSearch={handleChangeSearch}
                    sortConfig={activeSortConfig}
                    onChangeSort={handleChangeSort}
                    resultCount={unsettledExpenses.length}
                    totalCount={unsettledRaw.length}
                  />
                  {unsettledExpenses.length > 0 ? (
                    <div className="space-y-3">
                      {unsettledExpenses.map((expense) => (
                        <ExpenseCard
                          key={expense.id}
                          expense={expense}
                          poolName={safePoolName}
                          members={envelope.members}
                          onToggleSettle={handleToggleSettle}
                          onEdit={handleEditExpense}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-3xl bg-card border border-hairline px-6 py-10 text-center">
                      <p className="text-sm font-bold text-ink">
                        「{searchQuery.trim()}」に一致する未精算の記録はありません
                      </p>
                      <button
                        type="button"
                        onClick={() => handleChangeSearch('')}
                        className="mt-4 min-h-[40px] px-4 rounded-xl border border-hairline-strong bg-paper hover:bg-paper-deep text-xs font-bold text-ink transition-colors"
                      >
                        検索をクリア
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-3xl bg-card border border-hairline px-6 py-12 text-center">
                  <CheckCircle2 className="w-10 h-10 text-sage-brand mx-auto mb-3" />
                  <h3 className="text-base font-bold text-ink">未精算の記録はありません</h3>
                  <p className="mt-1.5 text-sm text-ink-muted leading-relaxed">
                    立替・{safePoolName}受取・入金は下のボタンからすぐ記録できます。
                  </p>
                  <button
                    type="button"
                    onClick={handleOpenNewForm}
                    className="mt-5 min-h-[44px] px-5 rounded-xl bg-ink text-card text-sm font-bold inline-flex items-center gap-1.5 hover:opacity-92 transition"
                  >
                    <Plus className="w-4 h-4" />
                    <span>記録を追加する</span>
                  </button>
                </div>
              )
            ) : (
              <div>
                <SettlementHistoryList
                  logs={envelope.settlementLogs}
                  poolName={safePoolName}
                  members={envelope.members}
                  onUndoBatch={handleUndoBatchCallback}
                />

                {settledRaw.length > 0 ? (
                  <div>
                    <p className="text-xs font-bold text-ink-muted mb-2 px-1">
                      精算済みの明細（全{settledRaw.length}件）
                    </p>
                    <SortBar
                      searchQuery={searchQuery}
                      onChangeSearch={handleChangeSearch}
                      sortConfig={activeSortConfig}
                      onChangeSort={handleChangeSort}
                      availableMonths={availableSettledMonths}
                      selectedMonth={effectiveSettledMonth}
                      onChangeMonth={handleChangeSettledMonth}
                      resultCount={settledExpenses.length}
                      totalCount={settledRaw.length}
                    />
                    {visibleSettledExpenses.length > 0 ? (
                      <>
                        <div className="space-y-3">
                          {visibleSettledExpenses.map((expense) => (
                            <ExpenseCard
                              key={expense.id}
                              expense={expense}
                              poolName={safePoolName}
                              members={envelope.members}
                              onToggleSettle={handleToggleSettle}
                              onEdit={handleEditExpense}
                            />
                          ))}
                        </div>

                        {remainingSettledCount > 0 && (
                          <div className="mt-4 flex flex-col items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setVisibleSettledCount((c) => c + SETTLED_PAGE_SIZE)}
                              className="w-full min-h-[46px] px-4 rounded-2xl border border-hairline-strong bg-card hover:bg-paper-deep text-sm font-bold text-ink transition-colors"
                            >
                              もっと見る（残り{remainingSettledCount}件）
                            </button>
                            <span className="text-[11px] font-num text-ink-muted">
                              表示中 {visibleSettledExpenses.length} / {settledExpenses.length}件
                            </span>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="rounded-3xl bg-card border border-hairline px-6 py-10 text-center">
                        <p className="text-sm font-bold text-ink">
                          条件に一致する精算済みの記録はありません
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            handleChangeSearch('');
                            handleChangeSettledMonth('all');
                          }}
                          className="mt-4 min-h-[40px] px-4 rounded-xl border border-hairline-strong bg-paper hover:bg-paper-deep text-xs font-bold text-ink transition-colors"
                        >
                          絞り込みを解除
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-3xl bg-card border border-hairline px-6 py-12 text-center">
                    <h3 className="text-base font-bold text-ink">精算済みの履歴はまだありません</h3>
                    <p className="mt-1.5 text-sm text-ink-muted leading-relaxed">
                      個別またはまとめて精算完了にすると、ここに履歴が残ります。
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Hidden quick rear-camera input (iOS & Android optimized) */}
      <input
        ref={quickCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          handleQuickCameraFile(file);
        }}
      />

      {/* Mobile Floating Thumb-Zone Actions (safe-area aware, compact height <= 56px) */}
      <div className="lg:hidden fixed right-4 bottom-safe-float z-30 flex items-center gap-2.5 pr-safe">
        <button
          type="button"
          onClick={() => quickCameraInputRef.current?.click()}
          aria-label="カメラでレシート撮影"
          className="h-13 w-13 rounded-full bg-indigo-brand text-white shadow-lg shadow-indigo-brand/25 flex items-center justify-center active:scale-95 transition-transform"
        >
          <Camera className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={handleOpenNewForm}
          className="h-13 px-5 rounded-full bg-ink text-card shadow-lg shadow-ink/20 text-sm font-bold flex items-center gap-2 active:scale-95 transition-transform whitespace-nowrap"
        >
          <Plus className="w-5 h-5" />
          <span>記録</span>
        </button>
      </div>

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 -translate-x-1/2 bottom-[calc(5rem+env(safe-area-inset-bottom))] lg:bottom-6 z-50 px-4 py-2.5 rounded-full bg-ink text-card text-xs font-bold shadow-lg whitespace-nowrap pointer-events-none"
        >
          {toast}
        </div>
      )}

      {/* Expense Add/Edit Sheet */}
      <ExpenseFormSheet
        open={isFormOpen}
        poolName={safePoolName}
        members={envelope.members}
        activeMemberId={envelope.activeMemberId}
        editingExpense={editingExpense}
        allExpenses={envelope.expenses}
        isOnline={isOnline}
        initialFile={quickCameraFile}
        onSave={handleSaveExpense}
        onRequestDelete={(exp) => setDeleteTarget(exp)}
        onClose={() => {
          setIsFormOpen(false);
          setEditingExpense(null);
          setQuickCameraFile(null);
        }}
      />

      {/* Settings & Backup Sheet */}
      <SettingsSheet
        open={isSettingsOpen}
        envelope={envelope}
        storageSaveError={storageSaveError}
        supabaseConfigured={supabaseConfigured}
        syncRoomId={syncMeta.roomId}
        syncStatus={syncStatus}
        lastSyncedAt={syncMeta.lastSyncedAt}
        syncError={syncError}
        isOnline={isOnline}
        onUpdateNames={handleUpdateNames}
        onSaveRoomId={handleSaveRoomId}
        onSyncNow={handleSyncNow}
        onRequestImport={(data) => setImportPreviewData(data)}
        onRequestArchive={handleRequestArchive}
        onRequestReset={() => setShowResetModal(true)}
        onNotify={showToast}
        onClose={() => setIsSettingsOpen(false)}
      />

      {/* Confirm: Batch Settle */}
      <ConfirmModal
        open={showBatchSettleModal}
        title="まとめて精算完了にしますか？"
        description={batchModalDesc}
        confirmLabel="精算完了にする"
        tone="sage"
        noteLabel="精算メモ（任意）"
        notePlaceholder="例：12月末分 PayPayで精算"
        onConfirm={handleConfirmBatchSettle}
        onClose={() => setShowBatchSettleModal(false)}
      />

      {/* Confirm: Undo Settlement Batch */}
      <ConfirmModal
        open={Boolean(undoBatchTarget)}
        title="この精算をまとめて戻しますか？"
        description={
          undoBatchTarget
            ? `対象 ${undoBatchTarget.expenseCount}件 を「未精算」に戻し、この精算まとめ履歴を取り消します。`
            : ''
        }
        confirmLabel="未精算に戻す"
        tone="primary"
        onConfirm={handleConfirmUndoBatch}
        onClose={() => setUndoBatchTarget(null)}
      />

      {/* Confirm: Delete Expense */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="この立替メモを削除しますか？"
        description={
          deleteTarget
            ? `「${deleteTarget.title}」（${formatYenPlain(deleteTarget.amount)}）を削除します。この操作は取り消せません。`
            : ''
        }
        confirmLabel="削除する"
        tone="danger"
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteTarget(null)}
      />

      {/* Confirm: JSON Import */}
      <ConfirmModal
        open={Boolean(importPreviewData)}
        title="バックアップから復元しますか？"
        description={
          importPreviewData
            ? `現在のデータを以下のJSONデータで上書きします。\n\n・口座名：${resolvePoolName(importPreviewData.poolName)}\n・メンバー：${importPreviewData.members[0].name} / ${importPreviewData.members[1].name}\n・立替メモ：${importPreviewData.expenses.length}件\n・精算履歴：${importPreviewData.settlementLogs.length}件`
            : ''
        }
        confirmLabel="上書きして復元する"
        tone="primary"
        onConfirm={handleConfirmImport}
        onClose={() => setImportPreviewData(null)}
      />

      {/* Confirm: Archive Old Settled Expenses */}
      <ConfirmModal
        open={Boolean(archiveRequest)}
        title="精算済みの記録を整理しますか？"
        description={
          archiveRequest
            ? `${getArchiveRangeLabel(archiveRequest.range)}（${archiveRequest.targetCount}件）をこの端末から削除します。\n${
                archiveRequest.downloadBackupFirst
                  ? '実行時に全データのJSONバックアップを先にダウンロードします。'
                  : '※先にJSONバックアップを保存しておくことをおすすめします。'
              }\n\n未精算の記録は削除されません。`
            : ''
        }
        confirmLabel={archiveRequest?.downloadBackupFirst ? '保存して整理する' : '整理を実行する'}
        tone={archiveRequest?.downloadBackupFirst ? 'primary' : 'danger'}
        onConfirm={handleConfirmArchive}
        onClose={() => setArchiveRequest(null)}
      />

      {/* Confirm: Reset */}
      <ConfirmModal
        open={showResetModal}
        title="初期サンプルデータに戻しますか？"
        description="現在保存されている立替メモ・精算履歴・表示名はすべて消去され、最初の3件のサンプルデータに戻ります。"
        confirmLabel="リセットする"
        tone="danger"
        onConfirm={handleConfirmReset}
        onClose={() => setShowResetModal(false)}
      />
    </div>
  );
}
