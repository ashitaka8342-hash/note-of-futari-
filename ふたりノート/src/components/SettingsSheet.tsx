import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Cloud, CloudOff, Copy, Download, RefreshCw, RotateCcw, Upload, X } from 'lucide-react';
import { formatDateTime, resolvePoolName } from '../lib/calc';
import { copyTextToClipboard, downloadJsonFile } from '../lib/clipboard';
import {
  previewArchiveSettled,
  storageAdapter,
  validateStorageEnvelope,
  type ArchiveRange,
} from '../lib/storage';
import { normalizeRoomId, type SyncStatus } from '../lib/supabaseSync';
import type { Member, StorageEnvelope } from '../types';
import { PWAInstallSection } from './PWAInstallButton';

interface SettingsSheetProps {
  open: boolean;
  envelope: StorageEnvelope;
  storageSaveError?: { quotaExceeded: boolean; message: string } | null;
  supabaseConfigured: boolean;
  syncRoomId: string;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  syncError: string | null;
  isOnline: boolean;
  onUpdateNames: (nameA: string, nameB: string, poolName: string) => void;
  onSaveRoomId: (roomId: string) => void;
  onSyncNow: () => void;
  onRequestImport: (data: StorageEnvelope) => void;
  onRequestArchive: (range: ArchiveRange, downloadBackupFirst: boolean) => void;
  onRequestReset: () => void;
  onNotify: (message: string) => void;
  onClose: () => void;
}

export function SettingsSheet({
  open,
  envelope,
  storageSaveError,
  supabaseConfigured,
  syncRoomId,
  syncStatus,
  lastSyncedAt,
  syncError,
  isOnline,
  onUpdateNames,
  onSaveRoomId,
  onSyncNow,
  onRequestImport,
  onRequestArchive,
  onRequestReset,
  onNotify,
  onClose,
}: SettingsSheetProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const memberA: Member = envelope.members[0];
  const memberB: Member = envelope.members[1];

  const [nameA, setNameA] = useState(memberA.name);
  const [nameB, setNameB] = useState(memberB.name);
  const [poolName, setPoolName] = useState(envelope.poolName);
  const [roomIdInput, setRoomIdInput] = useState(syncRoomId);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [archiveRange, setArchiveRange] = useState<ArchiveRange>('6m');

  const usageStats = useMemo(
    () => (open ? storageAdapter.estimateUsage(envelope) : null),
    [open, envelope],
  );
  const archivePreview = useMemo(
    () => (open ? previewArchiveSettled(envelope, archiveRange) : { targetCount: 0, cutoffDate: null }),
    [open, envelope, archiveRange],
  );

  useEffect(() => {
    if (open) {
      setNameA(envelope.members[0].name);
      setNameB(envelope.members[1].name);
      setPoolName(envelope.poolName);
      setRoomIdInput(syncRoomId);
      setImportError(null);
      setPasteText('');
      setShowPasteBox(false);
    }
  }, [open, envelope.members, envelope.poolName, syncRoomId]);

  if (!open) return null;

  const handleSaveNames = (e: React.FormEvent) => {
    e.preventDefault();
    const a = nameA.trim() || 'ユーザーA';
    const b = nameB.trim() || 'ユーザーB';
    const pool = resolvePoolName(poolName);
    onUpdateNames(a.slice(0, 20), b.slice(0, 20), pool.slice(0, 20));
  };

  const handleRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeRoomId(roomIdInput);
    setRoomIdInput(normalized);
    onSaveRoomId(normalized);
  };

  const syncStatusText = !supabaseConfigured
    ? '未設定（端末内のみ）'
    : !syncRoomId
      ? 'ルームID未設定'
      : syncStatus === 'syncing'
        ? '同期中…'
        : syncStatus === 'error'
          ? '同期エラー'
          : syncStatus === 'synced'
            ? '同期済み'
            : '待機中';

  const syncStatusTone =
    syncStatus === 'error'
      ? 'text-coral-brand'
      : syncStatus === 'synced'
        ? 'text-sage-brand'
        : syncStatus === 'syncing'
          ? 'text-indigo-brand'
          : 'text-ink-muted';

  const handleExportDownload = () => {
    const json = JSON.stringify(envelope, null, 2);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadJsonFile(`futari-note-backup-${stamp}.json`, json);
    onNotify('JSONファイルを書き出しました');
  };

  const handleExportCopy = async () => {
    const json = JSON.stringify(envelope, null, 2);
    const ok = await copyTextToClipboard(json);
    onNotify(ok ? 'JSONデータをコピーしました' : 'コピーできませんでした');
  };

  const validateAndRequestImport = (rawText: string) => {
    setImportError(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      setImportError('JSONの形式が正しくありません。書き出したファイルをそのまま指定してください。');
      return;
    }

    const result = validateStorageEnvelope(parsed);
    if (!result.ok) {
      setImportError(result.error);
      return;
    }
    onRequestImport(result.data);
  };

  const handleFileImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      validateAndRequestImport(text);
    } catch {
      setImportError('ファイルを読み込めませんでした。');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-sheet-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-card border border-hairline shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-3 pb-3 border-b border-hairline shrink-0">
          <div className="sm:hidden w-10 h-1 rounded-full bg-hairline-strong mx-auto mb-2.5" />
          <div className="flex items-center justify-between gap-2">
            <h2 id="settings-sheet-title" className="text-lg font-bold text-ink">
              設定・バックアップ
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-ink-muted hover:bg-paper-deep transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 pb-sheet-safe space-y-6">
          {/* Member Names & Pool Name */}
          <form onSubmit={handleSaveNames} className="space-y-3">
            <h3 className="text-sm font-bold text-ink">ふたりの表示名・共通プール名</h3>
            <div>
              <label htmlFor="pool-account-name" className="block text-xs font-medium text-ink-muted mb-1">
                共通プール口座名
              </label>
              <input
                id="pool-account-name"
                type="text"
                value={poolName}
                maxLength={20}
                placeholder="例：共通プール、ふたり口座"
                onChange={(e) => setPoolName(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-paper border border-hairline text-ink focus:outline-none focus:ring-2 focus:ring-indigo-brand/30"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="member-a-name" className="flex items-center gap-1.5 text-xs font-medium text-indigo-brand mb-1">
                  <span className="w-2 h-2 rounded-full bg-indigo-brand" aria-hidden="true" />
                  1人目（藍）
                </label>
                <input
                  id="member-a-name"
                  type="text"
                  value={nameA}
                  maxLength={20}
                  onChange={(e) => setNameA(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-paper border border-hairline text-ink focus:outline-none focus:ring-2 focus:ring-indigo-brand/30"
                />
              </div>
              <div>
                <label htmlFor="member-b-name" className="flex items-center gap-1.5 text-xs font-medium text-coral-brand mb-1">
                  <span className="w-2 h-2 rounded-full bg-coral-brand" aria-hidden="true" />
                  2人目（コーラル）
                </label>
                <input
                  id="member-b-name"
                  type="text"
                  value={nameB}
                  maxLength={20}
                  onChange={(e) => setNameB(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-paper border border-hairline text-ink focus:outline-none focus:ring-2 focus:ring-coral-brand/30"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-ink text-card text-sm font-bold hover:opacity-92 transition-opacity"
            >
              名前を保存する
            </button>
          </form>

          {/* Supabase Shared Room Sync */}
          <form onSubmit={handleRoomSubmit} className="pt-5 border-t border-hairline space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-ink inline-flex items-center gap-1.5">
                {supabaseConfigured ? (
                  <Cloud className="w-4 h-4 text-indigo-brand shrink-0" aria-hidden="true" />
                ) : (
                  <CloudOff className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                )}
                <span>クラウド同期（共有ルーム）</span>
              </h3>
              <span className={`text-xs font-bold whitespace-nowrap ${syncStatusTone}`}>
                {syncStatusText}
              </span>
            </div>

            {!supabaseConfigured ? (
              <p className="text-xs text-ink-muted leading-relaxed bg-paper border border-hairline rounded-xl px-3.5 py-2.5">
                Supabase環境変数（VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY）が未設定のため、現在は端末内（localStorage）のみで動作しています。
              </p>
            ) : (
              <>
                <p className="text-xs text-ink-muted leading-relaxed">
                  2人で同じ合言葉（共有ルームID）を設定すると、別端末でも同じメモを閲覧・更新できます。
                </p>

                <div>
                  <label htmlFor="sync-room-id" className="block text-xs font-medium text-ink-muted mb-1">
                    共有ルームID（合言葉）
                  </label>
                  <input
                    id="sync-room-id"
                    type="text"
                    value={roomIdInput}
                    maxLength={64}
                    placeholder="例：futari-note-2026"
                    onChange={(e) => setRoomIdInput(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-paper border border-hairline text-ink focus:outline-none focus:ring-2 focus:ring-indigo-brand/30"
                  />
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="submit"
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-indigo-brand text-white text-xs font-bold hover:bg-indigo-hover transition-colors"
                  >
                    {normalizeRoomId(roomIdInput) ? 'ルームIDを保存して接続' : '同期を解除（端末内のみ）'}
                  </button>
                  <button
                    type="button"
                    onClick={onSyncNow}
                    disabled={!syncRoomId || syncStatus === 'syncing' || !isOnline}
                    className="min-h-[44px] px-4 rounded-xl border border-hairline-strong bg-paper text-ink text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-paper-deep disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 shrink-0 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>今すぐ同期</span>
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted px-0.5">
                  <span className="truncate">
                    接続中：{syncRoomId || '未設定'}
                  </span>
                  <span className="font-num whitespace-nowrap shrink-0">
                    最終同期：{lastSyncedAt ? formatDateTime(lastSyncedAt) : '未同期'}
                  </span>
                </div>

                {syncError && (
                  <p className="text-xs text-coral-brand bg-coral-soft border border-coral-brand/25 rounded-xl px-3 py-2 leading-relaxed">
                    {syncError}
                  </p>
                )}

                {!isOnline && syncRoomId && (
                  <p className="text-xs text-ink-muted leading-relaxed">
                    オフライン中の変更は端末内に保存され、オンライン復帰後に同期できます。
                  </p>
                )}
              </>
            )}
          </form>

          {/* PWA Install */}
          <div className="pt-5 border-t border-hairline space-y-2.5">
            <h3 className="text-sm font-bold text-ink">ホーム画面に追加（アプリ化）</h3>
            <PWAInstallSection />
          </div>

          {/* JSON Export / Import */}
          <div className="pt-5 border-t border-hairline space-y-3">
            <div>
              <h3 className="text-sm font-bold text-ink">データバックアップ（JSON）</h3>
              <p className="mt-1 text-xs text-ink-muted leading-relaxed">
                端末のブラウザ保存データ（立替 {envelope.expenses.length}件 · 精算履歴{' '}
                {envelope.settlementLogs.length}件）を書き出し・復元できます。
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleExportDownload}
                className="min-h-[44px] px-3 rounded-xl border border-hairline-strong bg-paper text-ink text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-paper-deep transition-colors"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>JSON書き出し</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExportCopy()}
                className="min-h-[44px] px-3 rounded-xl border border-hairline-strong bg-paper text-ink text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-paper-deep transition-colors"
              >
                <Copy className="w-4 h-4 shrink-0" />
                <span>JSONをコピー</span>
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void handleFileImport(file);
              }}
            />

            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 min-h-[44px] px-3 rounded-xl border border-indigo-brand/30 bg-indigo-soft text-indigo-brand text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-indigo-brand hover:text-white transition-colors"
              >
                <Upload className="w-4 h-4 shrink-0" />
                <span>JSONファイルから復元</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPasteBox((v) => !v);
                  setImportError(null);
                }}
                className="min-h-[44px] px-3 rounded-xl border border-hairline bg-card text-ink-muted text-xs font-medium hover:text-ink transition-colors whitespace-nowrap"
              >
                テキスト貼付
              </button>
            </div>

            {showPasteBox && (
              <div className="space-y-2">
                <textarea
                  rows={4}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder='{"version": 1, "members": [...], ...}'
                  className="w-full p-3 rounded-xl bg-paper border border-hairline font-mono text-xs text-ink focus:outline-none focus:ring-2 focus:ring-indigo-brand/30"
                />
                <button
                  type="button"
                  onClick={() => validateAndRequestImport(pasteText)}
                  disabled={!pasteText.trim()}
                  className="w-full min-h-[42px] rounded-xl bg-indigo-brand text-white text-xs font-bold disabled:opacity-45"
                >
                  内容を検証して復元へ進む
                </button>
              </div>
            )}

            {importError && (
              <p className="text-xs text-coral-brand bg-coral-soft border border-coral-brand/25 rounded-xl px-3 py-2">
                {importError}
              </p>
            )}
          </div>

          {/* Storage Usage & Archive Cleanup */}
          {usageStats && (
            <div className="pt-5 border-t border-hairline space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-bold text-ink">保存容量・データ整理</h3>
                <span
                  className={`text-xs font-num font-bold ${
                    usageStats.percent >= 80 || storageSaveError?.quotaExceeded
                      ? 'text-coral-brand'
                      : 'text-ink-muted'
                  }`}
                >
                  約 {usageStats.kb.toLocaleString('ja-JP')} KB / 5,120 KB目安
                </span>
              </div>

              <div className="h-2 rounded-full bg-paper-deep border border-hairline overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    usageStats.percent >= 80 || storageSaveError?.quotaExceeded
                      ? 'bg-coral-brand'
                      : 'bg-sage-brand'
                  }`}
                  style={{ width: `${Math.max(2, Math.min(100, usageStats.percent))}%` }}
                />
              </div>

              <p className="text-xs text-ink-muted font-num">
                未精算 {usageStats.unsettledCount}件 · 精算済み {usageStats.settledCount}件 · 精算履歴 {usageStats.logCount}件
              </p>

              {storageSaveError && (
                <p className="text-xs text-coral-brand bg-coral-soft border border-coral-brand/25 rounded-xl px-3 py-2 leading-relaxed">
                  {storageSaveError.message}
                </p>
              )}

              <div className="rounded-2xl bg-paper border border-hairline p-3.5 space-y-2.5">
                <label htmlFor="archive-range-select" className="block text-xs font-bold text-ink">
                  古い「精算済み」の整理（未精算は残ります）
                </label>
                <div className="flex items-center gap-2">
                  <select
                    id="archive-range-select"
                    value={archiveRange}
                    onChange={(e) => setArchiveRange(e.target.value as ArchiveRange)}
                    className="flex-1 h-10 px-3 rounded-xl bg-card border border-hairline text-[16px] sm:text-xs font-bold text-ink focus:outline-none focus:ring-2 focus:ring-indigo-brand/30"
                  >
                    <option value="3m">3か月より前の精算済み</option>
                    <option value="6m">6か月より前の精算済み</option>
                    <option value="1y">1年より前の精算済み</option>
                    <option value="all">すべての精算済み</option>
                  </select>
                  <span className="text-xs font-num font-bold text-ink-muted whitespace-nowrap">
                    対象 {archivePreview.targetCount}件
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    disabled={archivePreview.targetCount === 0}
                    onClick={() => onRequestArchive(archiveRange, true)}
                    className="flex-1 min-h-[42px] px-3 rounded-xl bg-indigo-brand text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-indigo-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span>JSON保存して整理</span>
                  </button>
                  <button
                    type="button"
                    disabled={archivePreview.targetCount === 0}
                    onClick={() => onRequestArchive(archiveRange, false)}
                    className="min-h-[42px] px-3 rounded-xl border border-hairline-strong bg-card text-ink text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-paper-deep disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                  >
                    <Archive className="w-3.5 h-3.5 shrink-0" />
                    <span>整理のみ</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Reset */}
          <div className="pt-5 border-t border-hairline">
            <button
              type="button"
              onClick={onRequestReset}
              className="w-full min-h-[44px] px-4 rounded-xl border border-coral-brand/30 bg-card text-coral-brand text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-coral-soft transition-colors"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>初期サンプルデータに戻す</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
