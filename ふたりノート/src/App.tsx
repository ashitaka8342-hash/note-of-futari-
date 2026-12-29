import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CheckCircle2, Plus, Settings2 } from 'lucide-react';
import { ConfirmModal } from './components/ConfirmModal';
import { ExpenseCard } from './components/ExpenseCard';
import { ExpenseFormSheet, type ExpenseFormPayload } from './components/ExpenseFormSheet';
import { OfflineBanner } from './components/OfflineBanner';
import { SettingsSheet } from './components/SettingsSheet';
import { SettlementHistoryList } from './components/SettlementHistoryList';
import { SettlementSummary } from './components/SettlementSummary';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  calculateBalance,
  formatYenPlain,
  generateLineSummaryText,
  getMemberById,
  sortExpensesChronologically,
} from './lib/calc';
import { copyTextToClipboard } from './lib/clipboard';
import { createId, storageAdapter } from './lib/storage';
import type { Expense, MemberId, SettlementLog, StorageEnvelope } from './types';

type ActiveTab = 'unsettled' | 'settled';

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
  const [showResetModal, setShowResetModal] = useState(false);

  const [justCopied, setJustCopied] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const quickCameraInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isOnline = useOnlineStatus();

  useEffect(() => {
    storageAdapter.save(envelope);
  }, [envelope]);

  const showToast = (message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const summary = useMemo(() => calculateBalance(envelope.expenses), [envelope.expenses]);

  const unsettledExpenses = useMemo(
    () => sortExpensesChronologically(envelope.expenses.filter((e) => e.status === 'unsettled')),
    [envelope.expenses],
  );

  const settledExpenses = useMemo(
    () =>
      [...envelope.expenses.filter((e) => e.status === 'settled')].sort((a, b) => {
        const sa = a.settledAt ?? a.updatedAt;
        const sb = b.settledAt ?? b.updatedAt;
        return sb.localeCompare(sa);
      }),
    [envelope.expenses],
  );

  const handleSwitchMember = (id: MemberId) => {
    if (envelope.activeMemberId === id) return;
    setEnvelope((prev) => ({ ...prev, activeMemberId: id }));
    const m = getMemberById(envelope.members, id);
    showToast(`${m.name}の視点に切り替えました`);
  };

  const handleOpenNewForm = () => {
    setEditingExpense(null);
    setQuickCameraFile(null);
    setIsFormOpen(true);
  };

  const handleEditExpense = (expense: Expense) => {
    setEditingExpense(expense);
    setQuickCameraFile(null);
    setIsFormOpen(true);
  };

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

  const handleToggleSettle = (expense: Expense) => {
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
  };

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
    const text = generateLineSummaryText(envelope.members, envelope.expenses, summary);
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setJustCopied(true);
      showToast('LINE共有用テキストをコピーしました');
      setTimeout(() => setJustCopied(false), 2000);
    } else {
      showToast('コピーに失敗しました');
    }
  };

  const handleUpdateNames = (nameA: string, nameB: string) => {
    setEnvelope((prev) => ({
      ...prev,
      members: [
        { ...prev.members[0], name: nameA },
        { ...prev.members[1], name: nameB },
      ],
    }));
    setIsSettingsOpen(false);
    showToast('表示名を更新しました');
  };

  const handleConfirmImport = () => {
    if (!importPreviewData) return;
    setEnvelope(importPreviewData);
    setImportPreviewData(null);
    setIsSettingsOpen(false);
    setActiveTab('unsettled');
    showToast('バックアップデータを復元しました');
  };

  const handleConfirmReset = () => {
    const fresh = storageAdapter.reset();
    setEnvelope(fresh);
    setShowResetModal(false);
    setIsSettingsOpen(false);
    setActiveTab('unsettled');
    showToast('初期サンプルデータに戻しました');
  };

  const fromName = summary.fromMemberId ? getMemberById(envelope.members, summary.fromMemberId).name : '';
  const toName = summary.toMemberId ? getMemberById(envelope.members, summary.toMemberId).name : '';

  const batchModalDesc =
    summary.netAmount > 0
      ? `未精算の ${summary.unsettledCount}件 をまとめて「精算済み」にします。\n\n精算額：${fromName} → ${toName} に ${formatYenPlain(summary.netAmount)}\n\n精算まとめ履歴に記録され、あとから一括で未精算に戻すこともできます。`
      : `未精算の ${summary.unsettledCount}件（差額 0円）をまとめて「精算済み」にします。\n\n精算まとめ履歴に記録されます。`;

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

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left Column (Summary & Desktop Quick Add) */}
          <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-4">
            <SettlementSummary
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
                精算済み <span className="font-num ml-1">{settledExpenses.length}</span>
              </button>
            </div>

            {activeTab === 'unsettled' ? (
              unsettledExpenses.length > 0 ? (
                <div className="space-y-3">
                  {unsettledExpenses.map((expense) => (
                    <ExpenseCard
                      key={expense.id}
                      expense={expense}
                      members={envelope.members}
                      onToggleSettle={handleToggleSettle}
                      onEdit={handleEditExpense}
                    />
                  ))}
                </div>
              ) : (
                <div className="rounded-3xl bg-card border border-hairline px-6 py-12 text-center">
                  <CheckCircle2 className="w-10 h-10 text-sage-brand mx-auto mb-3" />
                  <h3 className="text-base font-bold text-ink">未精算の立替はありません</h3>
                  <p className="mt-1.5 text-sm text-ink-muted leading-relaxed">
                    新しい買い物を記録するときは、下のボタンからレシート撮影または手入力できます。
                  </p>
                  <button
                    type="button"
                    onClick={handleOpenNewForm}
                    className="mt-5 min-h-[44px] px-5 rounded-xl bg-ink text-card text-sm font-bold inline-flex items-center gap-1.5 hover:opacity-92 transition"
                  >
                    <Plus className="w-4 h-4" />
                    <span>立替を記録する</span>
                  </button>
                </div>
              )
            ) : (
              <div>
                <SettlementHistoryList
                  logs={envelope.settlementLogs}
                  members={envelope.members}
                  onUndoBatch={(log) => setUndoBatchTarget(log)}
                />

                {settledExpenses.length > 0 ? (
                  <div>
                    <p className="text-xs font-bold text-ink-muted mb-2.5 px-1">
                      精算済みの明細（{settledExpenses.length}件）
                    </p>
                    <div className="space-y-3">
                      {settledExpenses.map((expense) => (
                        <ExpenseCard
                          key={expense.id}
                          expense={expense}
                          members={envelope.members}
                          onToggleSettle={handleToggleSettle}
                          onEdit={handleEditExpense}
                        />
                      ))}
                    </div>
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
        onUpdateNames={handleUpdateNames}
        onRequestImport={(data) => setImportPreviewData(data)}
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
            ? `現在のデータを以下のJSONデータで上書きします。\n\n・メンバー：${importPreviewData.members[0].name} / ${importPreviewData.members[1].name}\n・立替メモ：${importPreviewData.expenses.length}件\n・精算履歴：${importPreviewData.settlementLogs.length}件`
            : ''
        }
        confirmLabel="上書きして復元する"
        tone="primary"
        onConfirm={handleConfirmImport}
        onClose={() => setImportPreviewData(null)}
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
