import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  ImagePlus,
  Loader2,
  RefreshCw,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  clampPercent,
  computeOtherShare,
  computeOtherShareFromPercent,
  computePercentFromShare,
  findPotentialDuplicate,
  formatPercentValue,
  formatShortDate,
  formatYen,
  getMemberById,
  getOtherMemberId,
  getTodayDateString,
  normalizeEntryType,
  resolvePoolName,
} from '../lib/calc';
import {
  parseReceiptWithAI,
  prepareReceiptImage,
  ReceiptParseError,
  type PreparedReceiptImage,
} from '../lib/image';
import type { EntryType, Expense, Member, MemberId, SplitType } from '../types';
import { ImageLightboxModal } from './ImageLightboxModal';

export interface ExpenseFormPayload {
  entryType: EntryType;
  payerId: MemberId;
  amount: number;
  date: string;
  title: string;
  memo: string;
  splitType: SplitType;
  otherShareAmount: number;
  scannedFromReceipt: boolean;
}

interface ExpenseFormSheetProps {
  open: boolean;
  poolName: string;
  members: [Member, Member];
  activeMemberId: MemberId;
  editingExpense: Expense | null;
  allExpenses: Expense[];
  isOnline: boolean;
  initialFile?: File | null;
  onSave: (payload: ExpenseFormPayload, editingId?: string) => void;
  onRequestDelete?: (expense: Expense) => void;
  onClose: () => void;
}

export function ExpenseFormSheet({
  open,
  poolName,
  members,
  activeMemberId,
  editingExpense,
  allExpenses,
  isOnline,
  initialFile,
  onSave,
  onRequestDelete,
  onClose,
}: ExpenseFormSheetProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const libraryInputRef = useRef<HTMLInputElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);
  const processedInitialFileRef = useRef<File | null>(null);

  const [entryType, setEntryType] = useState<EntryType>('advance');
  const [payerId, setPayerId] = useState<MemberId>(activeMemberId);
  const [amountInput, setAmountInput] = useState('');
  const [date, setDate] = useState(getTodayDateString());
  const [title, setTitle] = useState('');
  const [memo, setMemo] = useState('');
  const [splitType, setSplitType] = useState<SplitType>('equal');
  const [customOtherInput, setCustomOtherInput] = useState('');
  const [customPercentInput, setCustomPercentInput] = useState('50');
  const [customSyncMode, setCustomSyncMode] = useState<'percent' | 'yen'>('percent');
  const [scannedFromReceipt, setScannedFromReceipt] = useState(false);

  // Ephemeral receipt image state (never persisted to localStorage)
  const [tempImage, setTempImage] = useState<PreparedReceiptImage | null>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanSuccessFields, setScanSuccessFields] = useState<string[]>([]);
  const [scanError, setScanError] = useState<{ label: string; message: string; retryable: boolean } | null>(null);
  const [compressionFallbackNote, setCompressionFallbackNote] = useState<string | null>(null);

  const [validationError, setValidationError] = useState<string | null>(null);
  const [duplicateCandidate, setDuplicateCandidate] = useState<Expense | null>(null);

  useEffect(() => {
    if (!open) {
      // Explicitly discard ephemeral receipt image data on close
      setTempImage(null);
      setLightboxSrc(null);
      setIsScanning(false);
      setScanError(null);
      setScanSuccessFields([]);
      setCompressionFallbackNote(null);
      setValidationError(null);
      setDuplicateCandidate(null);
      processedInitialFileRef.current = null;
      return;
    }

    if (editingExpense) {
      const normalized = normalizeEntryType(editingExpense.entryType);
      setEntryType(normalized);
      setPayerId(editingExpense.payerId);
      setAmountInput(String(editingExpense.amount));
      setDate(editingExpense.date);
      setTitle(editingExpense.title);
      setMemo(editingExpense.memo);
      setSplitType(editingExpense.splitType);
      setCustomOtherInput(String(editingExpense.otherShareAmount));
      if (editingExpense.splitType === 'custom' && editingExpense.amount > 0) {
        setCustomPercentInput(
          formatPercentValue(computePercentFromShare(editingExpense.amount, editingExpense.otherShareAmount)),
        );
        setCustomSyncMode('yen');
      } else {
        setCustomPercentInput('50');
        setCustomSyncMode('percent');
      }
      setScannedFromReceipt(editingExpense.scannedFromReceipt);
    } else {
      setEntryType('advance');
      setPayerId(activeMemberId);
      setAmountInput('');
      setDate(getTodayDateString());
      setTitle('');
      setMemo('');
      setSplitType('equal');
      setCustomOtherInput('');
      setCustomPercentInput('50');
      setCustomSyncMode('percent');
      setScannedFromReceipt(false);
    }

    setValidationError(null);
    setDuplicateCandidate(null);
  }, [open, editingExpense, activeMemberId]);

  // If user launched directly from the floating camera button
  useEffect(() => {
    if (open && initialFile && processedInitialFileRef.current !== initialFile) {
      processedInitialFileRef.current = initialFile;
      setEntryType('advance');
      void handleFileSelected(initialFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFile]);

  if (!open) return null;

  const safePoolName = resolvePoolName(poolName);
  const isAdvance = entryType === 'advance';
  const isPoolWithdraw = entryType === 'pool_withdraw';
  const isPoolDeposit = entryType === 'pool_deposit';

  const parsedAmount = Math.max(0, Math.round(Number(amountInput.replace(/[^0-9]/g, '')) || 0));
  const parsedCustomOther = Math.max(0, Math.round(Number(customOtherInput.replace(/[^0-9]/g, '')) || 0));
  const parsedCustomPercent = clampPercent(
    customPercentInput.trim() === '' ? 0 : Number(customPercentInput),
  );
  const payerCustomPercent = Math.round((100 - parsedCustomPercent) * 10) / 10;
  const otherShareAmount = isAdvance ? computeOtherShare(parsedAmount, splitType, parsedCustomOther) : 0;
  const payerShareAmount = Math.max(0, parsedAmount - otherShareAmount);
  const otherMember = getMemberById(members, getOtherMemberId(payerId));
  const payerMember = getMemberById(members, payerId);
  const isOddEqual = isAdvance && splitType === 'equal' && parsedAmount % 2 === 1;
  const isOddPercentCustom =
    isAdvance &&
    splitType === 'custom' &&
    customSyncMode === 'percent' &&
    parsedAmount > 0 &&
    parsedCustomPercent === 50 &&
    parsedAmount % 2 === 1;

  const applyParsedData = (data: {
    date: string | null;
    amount: number | null;
    title: string | null;
    suggestedNote: string | null;
  }) => {
    const filled: string[] = [];
    if (data.amount && data.amount > 0) {
      const nextAmt = Math.round(data.amount);
      setAmountInput(String(nextAmt));
      if (splitType === 'custom' && customSyncMode === 'percent') {
        setCustomOtherInput(String(computeOtherShareFromPercent(nextAmt, parsedCustomPercent)));
      }
      filled.push('金額');
    }
    if (data.date) {
      setDate(data.date);
      filled.push('日付');
    }
    if (data.title) {
      setTitle(data.title);
      filled.push('店名・用途');
    }
    if (data.suggestedNote && !memo.trim()) {
      setMemo(data.suggestedNote);
      filled.push('メモ');
    }
    setScanSuccessFields(filled);
    if (filled.length > 0) {
      setScannedFromReceipt(true);
    }
  };

  const runReceiptParse = async (prepared: PreparedReceiptImage) => {
    if (!isOnline) {
      setScanError({
        label: 'オフライン',
        message: 'オフライン中のためAI読取はできません。手入力で記録を続けてください。',
        retryable: true,
      });
      return;
    }
    if (!prepared.mimeType || !prepared.base64) {
      setScanError({
        label: '非対応形式',
        message: 'この画像形式は自動読取できません。プレビューを見ながら手入力で記録してください。',
        retryable: false,
      });
      return;
    }

    setIsScanning(true);
    setScanError(null);
    setScanSuccessFields([]);

    try {
      const result = await parseReceiptWithAI(prepared.base64, prepared.mimeType);
      applyParsedData(result);
    } catch (err) {
      if (err instanceof ReceiptParseError) {
        setScanError({
          label: err.label,
          message: err.message,
          retryable: err.retryable,
        });
      } else {
        setScanError({
          label: '読み取り失敗',
          message: '読み取りに失敗しました。再試行するか、手入力で記録してください。',
          retryable: true,
        });
      }
    } finally {
      setIsScanning(false);
    }
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setScanError(null);
    setScanSuccessFields([]);
    setCompressionFallbackNote(null);

    try {
      const prepared = await prepareReceiptImage(file);
      setTempImage(prepared);

      if (prepared.compressionFailed) {
        setCompressionFallbackNote(
          '画像の自動圧縮ができなかったため、プレビューを表示したまま手入力へ進めます。',
        );
        return;
      }

      await runReceiptParse(prepared);
    } catch {
      setCompressionFallbackNote(
        '画像の読み込みに失敗しました。このまま手入力で記録を続けてください。',
      );
    }
  };

  const handleAmountChange = (value: string) => {
    const digits = value.replace(/[^0-9]/g, '');
    setAmountInput(digits);
    setValidationError(null);
    setDuplicateCandidate(null);
    const nextAmount = Number(digits) || 0;
    if (splitType === 'custom') {
      if (customSyncMode === 'percent') {
        // Keep the user's percentage even when amount is 0/empty; recompute yen share cleanly
        setCustomOtherInput(
          nextAmount > 0 ? String(computeOtherShareFromPercent(nextAmount, parsedCustomPercent)) : '',
        );
      } else if (digits) {
        const clampedShare = Math.min(nextAmount, parsedCustomOther);
        if (clampedShare !== parsedCustomOther) {
          setCustomOtherInput(String(clampedShare));
        }
        if (nextAmount > 0) {
          setCustomPercentInput(formatPercentValue(computePercentFromShare(nextAmount, clampedShare)));
        }
      } else {
        setCustomOtherInput('');
      }
    }
  };

  const applyCustomPercent = (percent: number, nextInputText?: string) => {
    const normalized = clampPercent(percent);
    setSplitType('custom');
    setCustomSyncMode('percent');
    setCustomPercentInput(nextInputText ?? formatPercentValue(normalized));
    setCustomOtherInput(
      parsedAmount > 0 ? String(computeOtherShareFromPercent(parsedAmount, normalized)) : '',
    );
  };

  const handleCustomPercentTextChange = (rawValue: string) => {
    // Allow digits and a single decimal point (up to 1 decimal place)
    const cleaned = rawValue.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    const formatted =
      parts.length > 1 ? `${parts[0]}.${parts.slice(1).join('').slice(0, 1)}` : parts[0];

    setCustomSyncMode('percent');
    if (formatted === '') {
      setCustomPercentInput('');
      setCustomOtherInput(parsedAmount > 0 ? '0' : '');
      return;
    }

    const numeric = Number(formatted);
    if (!Number.isFinite(numeric)) return;

    if (numeric > 100) {
      applyCustomPercent(100, '100');
      return;
    }

    // Preserve in-progress decimal typing like "33."
    setCustomPercentInput(formatted);
    setCustomOtherInput(
      parsedAmount > 0 ? String(computeOtherShareFromPercent(parsedAmount, numeric)) : '',
    );
  };

  const handleCustomPercentBlur = () => {
    if (customPercentInput.trim() === '') {
      applyCustomPercent(0, '0');
      return;
    }
    const normalized = clampPercent(Number(customPercentInput));
    setCustomPercentInput(formatPercentValue(normalized));
  };

  const handleCustomYenChange = (rawValue: string) => {
    const raw = rawValue.replace(/[^0-9]/g, '');
    setCustomSyncMode('yen');
    if (!raw) {
      setCustomOtherInput('');
      if (parsedAmount > 0) {
        setCustomPercentInput('0');
      }
      return;
    }
    const num = Math.min(parsedAmount || Number.MAX_SAFE_INTEGER, Number(raw) || 0);
    setCustomOtherInput(String(num));
    if (parsedAmount > 0) {
      setCustomPercentInput(formatPercentValue(computePercentFromShare(parsedAmount, num)));
    }
  };

  const handleQuickCustomRatio = (percent: number) => {
    applyCustomPercent(percent);
  };

  const defaultTitleForPool = () => {
    if (isPoolWithdraw) return `${safePoolName}から受取`;
    if (isPoolDeposit) return `${safePoolName}へ入金`;
    return '';
  };

  const submitFinal = () => {
    const resolvedTitle = title.trim() || defaultTitleForPool();
    onSave(
      {
        entryType,
        payerId,
        amount: parsedAmount,
        date: date || getTodayDateString(),
        title: resolvedTitle,
        memo: memo.trim(),
        splitType: isAdvance ? splitType : 'custom',
        otherShareAmount,
        scannedFromReceipt: isAdvance ? scannedFromReceipt : false,
      },
      editingExpense?.id,
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedAmount <= 0) {
      setValidationError('1円以上の金額を入力してください。');
      amountInputRef.current?.focus();
      return;
    }
    if (isAdvance && !title.trim()) {
      setValidationError('店名または用途を入力してください。');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setValidationError('日付を正しく選択してください。');
      return;
    }

    if (!duplicateCandidate) {
      const dup = findPotentialDuplicate(allExpenses, {
        entryType,
        date,
        amount: parsedAmount,
        excludeId: editingExpense?.id,
      });
      if (dup) {
        setDuplicateCandidate(dup);
        return;
      }
    }

    submitFinal();
  };

  const focusManualEntry = () => {
    setScanError(null);
    amountInputRef.current?.focus();
  };

  const actorLabel = isPoolWithdraw
    ? `${safePoolName}から受け取った人`
    : isPoolDeposit
      ? `${safePoolName}へ入金した人`
      : '支払った人';

  const titleLabel = isAdvance ? '店名・用途' : '内容（空欄でも可）';
  const titlePlaceholder = isPoolWithdraw
    ? `例：精算分の引き出し（空欄時は「${safePoolName}から受取」）`
    : isPoolDeposit
      ? `例：今月分の入金・不足補充（空欄時は「${safePoolName}へ入金」）`
      : '例：スーパー買い物、外食、日用品';

  const saveButtonLabel = editingExpense
    ? '変更を保存する'
    : isPoolWithdraw
      ? `${safePoolName}受取を記録する`
      : isPoolDeposit
        ? `${safePoolName}入金を記録する`
        : '立替を登録する';

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/45 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="expense-sheet-title"
        onClick={onClose}
      >
        <div
          className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-card border border-hairline shadow-2xl overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Sheet Header */}
          <div className="px-5 pt-3 pb-3 border-b border-hairline shrink-0 bg-card">
            <div className="sm:hidden w-10 h-1 rounded-full bg-hairline-strong mx-auto mb-2.5" />
            <div className="flex items-center justify-between gap-2">
              <h2 id="expense-sheet-title" className="text-lg font-bold text-ink">
                {editingExpense ? '記録を編集' : '記録を追加する'}
              </h2>
              <div className="flex items-center gap-1">
                {editingExpense && onRequestDelete && (
                  <button
                    type="button"
                    onClick={() => onRequestDelete(editingExpense)}
                    aria-label="削除"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-coral-brand hover:bg-coral-soft transition-colors"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>
                )}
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
          </div>

          {/* Scrollable Form */}
          <form id="expense-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            {/* Entry Type Switcher */}
            <div>
              <label className="block text-xs font-bold text-ink-muted mb-2">記録の種別</label>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-paper border border-hairline">
                {(
                  [
                    { id: 'advance', label: '立替' },
                    { id: 'pool_withdraw', label: `${safePoolName}受取` },
                    { id: 'pool_deposit', label: `${safePoolName}入金` },
                  ] as const
                ).map((opt) => {
                  const active = entryType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.label}
                      onClick={() => {
                        setEntryType(opt.id);
                        setValidationError(null);
                        setDuplicateCandidate(null);
                      }}
                      className={`min-h-[42px] px-1.5 rounded-lg text-xs font-bold transition-colors truncate ${
                        active ? 'bg-card text-ink shadow-xs border border-hairline' : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {!isAdvance && (
                <p className="mt-2 text-xs text-ink-muted leading-relaxed px-1">
                  {isPoolWithdraw
                    ? `「${safePoolName}」から受け取った金額を記録します。選択した人の精算残高にマイナス反映されます。`
                    : `「${safePoolName}」へ入金した金額を記録します。選択した人の精算残高にプラス反映されます。`}
                </p>
              )}
            </div>

            {/* Receipt Capture / Scan Area (Advance only) */}
            {isAdvance && !editingExpense && (
              <div className="rounded-2xl bg-paper border border-hairline p-3.5">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="text-xs font-bold text-ink">レシートAI読み取り</span>
                  <span className="text-[11px] text-ink-muted">画像は保存されません</span>
                </div>

                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handleFileSelected(file);
                  }}
                />
                <input
                  ref={libraryInputRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handleFileSelected(file);
                  }}
                />

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    disabled={isScanning}
                    className="min-h-[46px] px-3 rounded-xl bg-indigo-brand text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-indigo-hover disabled:opacity-50 active:scale-[0.98] transition whitespace-nowrap"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    <span>カメラ撮影</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => libraryInputRef.current?.click()}
                    disabled={isScanning}
                    className="min-h-[46px] px-3 rounded-xl border border-hairline-strong bg-card text-ink text-sm font-medium flex items-center justify-center gap-2 hover:bg-paper-deep disabled:opacity-50 active:scale-[0.98] transition whitespace-nowrap"
                  >
                    <ImagePlus className="w-4 h-4 shrink-0 text-ink-muted" />
                    <span>写真から選ぶ</span>
                  </button>
                </div>

                {!isOnline && (
                  <p className="mt-2.5 text-xs text-coral-brand leading-relaxed">
                    オフライン中のためAI読取は利用できません（下のフォームから手入力で保存できます）。
                  </p>
                )}

                {tempImage && (
                  <div className="mt-3 pt-3 border-t border-hairline flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => setLightboxSrc(tempImage.previewDataUrl)}
                      aria-label="レシート画像を拡大表示"
                      className="relative group w-16 h-20 rounded-lg border border-hairline bg-card shrink-0 overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-brand/50"
                    >
                      <img
                        src={tempImage.previewDataUrl}
                        alt="読み取り中のレシート一時プレビュー（タップで拡大）"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute right-1 bottom-1 w-5 h-5 rounded-full bg-ink/65 text-card flex items-center justify-center group-hover:bg-ink/85 transition-colors">
                        <ZoomIn className="w-3 h-3" aria-hidden="true" />
                      </span>
                    </button>

                    <div className="flex-1 min-w-0">
                      {isScanning ? (
                        <div className="flex items-center gap-2 text-sm text-indigo-brand font-medium">
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          <span>レシートを読み取っています…</span>
                        </div>
                      ) : scanSuccessFields.length > 0 ? (
                        <div className="text-xs text-sage-brand font-medium leading-relaxed flex items-start gap-1.5">
                          <Check className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{scanSuccessFields.join('・')}を自動入力しました。内容を確認してください。</span>
                        </div>
                      ) : compressionFallbackNote ? (
                        <div className="space-y-2">
                          <p className="text-xs text-coral-brand leading-relaxed flex items-start gap-1.5">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{compressionFallbackNote}</span>
                          </p>
                          <button
                            type="button"
                            onClick={focusManualEntry}
                            className="text-xs font-bold text-indigo-brand underline underline-offset-2"
                          >
                            このまま手入力へ進む
                          </button>
                        </div>
                      ) : null}

                      {scanError && (
                        <div className="space-y-2">
                          <div className="flex items-start gap-1.5 text-xs text-coral-brand leading-relaxed">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <span className="font-bold mr-1.5">{scanError.label}:</span>
                              <span>{scanError.message}</span>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {scanError.retryable && tempImage.mimeType && tempImage.base64 && isOnline && (
                              <button
                                type="button"
                                onClick={() => void runReceiptParse(tempImage)}
                                className="min-h-[36px] px-3 rounded-lg bg-card border border-hairline-strong text-xs font-bold text-ink inline-flex items-center gap-1 hover:bg-paper-deep"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                再試行
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={focusManualEntry}
                              className="min-h-[36px] px-2.5 text-xs font-bold text-indigo-brand hover:underline"
                            >
                              手入力で続ける
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="mt-2 flex items-center gap-3 text-[11px] text-ink-muted">
                        <button
                          type="button"
                          onClick={() => setLightboxSrc(tempImage.previewDataUrl)}
                          className="hover:text-ink underline underline-offset-2"
                        >
                          拡大表示
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTempImage(null);
                            setLightboxSrc(null);
                            setScanError(null);
                            setCompressionFallbackNote(null);
                            setScanSuccessFields([]);
                          }}
                          className="hover:text-ink underline underline-offset-2"
                        >
                          一時プレビューを消す
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {!tempImage && compressionFallbackNote && (
                  <p className="mt-2.5 text-xs text-coral-brand leading-relaxed">
                    {compressionFallbackNote}
                  </p>
                )}
              </div>
            )}

            {/* Actor selector */}
            <div>
              <label className="block text-xs font-bold text-ink-muted mb-2">{actorLabel}</label>
              <div className="grid grid-cols-2 gap-2.5">
                {members.map((m) => {
                  const selected = payerId === m.id;
                  const activeClass =
                    m.accent === 'indigo'
                      ? 'bg-indigo-brand text-white border-indigo-brand'
                      : 'bg-coral-brand text-white border-coral-brand';
                  const inactiveClass =
                    m.accent === 'indigo'
                      ? 'bg-paper text-indigo-brand border-hairline hover:bg-indigo-soft'
                      : 'bg-paper text-coral-brand border-hairline hover:bg-coral-soft';

                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPayerId(m.id)}
                      className={`min-h-[46px] px-3 rounded-xl border text-sm font-bold transition-colors truncate ${
                        selected ? activeClass : inactiveClass
                      }`}
                    >
                      {m.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Amount & Date */}
            <div className="grid grid-cols-5 gap-3">
              <div className="col-span-3">
                <label htmlFor="expense-amount" className="block text-xs font-bold text-ink-muted mb-1.5">
                  金額（税込・円）
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted font-num font-bold">
                    ¥
                  </span>
                  <input
                    ref={amountInputRef}
                    id="expense-amount"
                    type="text"
                    inputMode="numeric"
                    placeholder="3450"
                    value={amountInput}
                    onChange={(e) => handleAmountChange(e.target.value)}
                    className="w-full h-12 pl-8 pr-3 rounded-xl bg-paper border border-hairline font-num font-bold text-ink focus:outline-none focus:ring-2 focus:ring-indigo-brand/30 focus:border-indigo-brand"
                  />
                </div>
              </div>

              <div className="col-span-2">
                <label htmlFor="expense-date" className="block text-xs font-bold text-ink-muted mb-1.5">
                  日付
                </label>
                <input
                  id="expense-date"
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setValidationError(null);
                    setDuplicateCandidate(null);
                  }}
                  className="w-full h-12 px-2.5 rounded-xl bg-paper border border-hairline font-num text-ink focus:outline-none focus:ring-2 focus:ring-indigo-brand/30 focus:border-indigo-brand"
                />
              </div>
            </div>

            {/* Title */}
            <div>
              <label htmlFor="expense-title" className="block text-xs font-bold text-ink-muted mb-1.5">
                {titleLabel}
              </label>
              <input
                id="expense-title"
                type="text"
                placeholder={titlePlaceholder}
                value={title}
                maxLength={60}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setValidationError(null);
                }}
                className="w-full h-12 px-3.5 rounded-xl bg-paper border border-hairline text-ink placeholder:text-ink-muted/65 focus:outline-none focus:ring-2 focus:ring-indigo-brand/30 focus:border-indigo-brand"
              />
            </div>

            {/* Split Type (Advance only) */}
            {isAdvance && (
              <div>
                <label className="block text-xs font-bold text-ink-muted mb-2">精算割合（1円単位）</label>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-paper border border-hairline">
                  {(
                    [
                      { id: 'equal', label: '折半' },
                      { id: 'full_other', label: '全額相手' },
                      { id: 'custom', label: 'カスタム' },
                    ] as const
                  ).map((opt) => {
                    const active = splitType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSplitType(opt.id);
                          if (opt.id === 'custom') {
                            if (customSyncMode === 'percent') {
                              setCustomOtherInput(
                                parsedAmount > 0
                                  ? String(computeOtherShareFromPercent(parsedAmount, parsedCustomPercent))
                                  : '',
                              );
                            } else if (!customOtherInput && parsedAmount > 0) {
                              const half = Math.floor(parsedAmount / 2);
                              setCustomOtherInput(String(half));
                              setCustomPercentInput('50');
                              setCustomSyncMode('percent');
                            }
                          }
                        }}
                        className={`min-h-[42px] px-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                          active ? 'bg-card text-ink shadow-xs border border-hairline' : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {splitType === 'custom' && (
                  <div className="mt-3 p-3.5 rounded-xl bg-paper border border-hairline space-y-3">
                    {/* Percentage Input + Slider */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="custom-other-percent" className="text-xs font-bold text-ink min-w-0 truncate">
                          {otherMember.name}の負担割合（%）
                        </label>
                        <div className="relative w-28 shrink-0">
                          <input
                            id="custom-other-percent"
                            type="text"
                            inputMode="decimal"
                            placeholder="50"
                            value={customPercentInput}
                            onChange={(e) => handleCustomPercentTextChange(e.target.value)}
                            onBlur={handleCustomPercentBlur}
                            aria-describedby="custom-percent-pair"
                            className="w-full h-10 pl-2.5 pr-7 rounded-lg bg-card border border-hairline font-num font-bold text-right text-ink focus:outline-none focus:ring-2 focus:ring-indigo-brand/30"
                          />
                          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted font-num text-xs font-bold">
                            %
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={Math.round(parsedCustomPercent)}
                          onChange={(e) => applyCustomPercent(Number(e.target.value))}
                          aria-label={`${otherMember.name}の負担割合スライダー`}
                          className={`w-full h-2 rounded-full cursor-pointer ${
                            otherMember.accent === 'indigo' ? 'accent-indigo-brand' : 'accent-coral-brand'
                          }`}
                        />
                        <div id="custom-percent-pair" className="flex items-center justify-between text-[11px] text-ink-muted font-num">
                          <span>
                            {payerMember.name} {formatPercentValue(payerCustomPercent)}%
                          </span>
                          <span>
                            {otherMember.name} {formatPercentValue(parsedCustomPercent)}%
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] text-ink-muted mr-0.5">相手比率:</span>
                        {[30, 40, 50, 60, 70].map((pct) => {
                          const isActive = Math.abs(parsedCustomPercent - pct) < 0.05;
                          return (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => handleQuickCustomRatio(pct)}
                              aria-pressed={isActive}
                              className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-num transition-colors ${
                                isActive
                                  ? 'bg-ink text-card border-ink font-bold'
                                  : 'bg-card border-hairline text-ink hover:bg-paper-deep'
                              }`}
                            >
                              {pct}%
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Direct Yen Input (bidirectional sync) */}
                    <div className="pt-2.5 border-t border-hairline flex items-center justify-between gap-2">
                      <label htmlFor="custom-other-share" className="text-xs font-medium text-ink min-w-0 truncate">
                        {otherMember.name}の負担額（円）
                      </label>
                      <div className="relative w-32 shrink-0">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted font-num text-sm">
                          ¥
                        </span>
                        <input
                          id="custom-other-share"
                          type="text"
                          inputMode="numeric"
                          placeholder={parsedAmount > 0 ? String(otherShareAmount) : '0'}
                          value={customOtherInput}
                          onChange={(e) => handleCustomYenChange(e.target.value)}
                          className="w-full h-10 pl-7 pr-2.5 rounded-lg bg-card border border-hairline font-num font-bold text-right text-ink focus:outline-none focus:ring-2 focus:ring-indigo-brand/30"
                        />
                      </div>
                    </div>

                    {parsedAmount <= 0 && (
                      <p className="text-[11px] text-ink-muted leading-relaxed">
                        ※金額を入力すると、{otherMember.name} {formatPercentValue(parsedCustomPercent)}% で自動計算されます。
                      </p>
                    )}
                  </div>
                )}

                {parsedAmount > 0 && (
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-ink-muted px-1">
                    <span>
                      {payerMember.name}負担 <strong className="font-num text-ink">{formatYen(payerShareAmount)}</strong>
                    </span>
                    <span>
                      {otherMember.name}負担 <strong className="font-num text-ink">{formatYen(otherShareAmount)}</strong>
                    </span>
                  </div>
                )}
                {(isOddEqual || isOddPercentCustom) && (
                  <p className="mt-1 text-[11px] text-ink-muted px-1">
                    ※奇数円のため、端数1円は支払った{payerMember.name}側で調整しています。
                  </p>
                )}
              </div>
            )}

            {/* Memo */}
            <div>
              <label htmlFor="expense-memo" className="block text-xs font-bold text-ink-muted mb-1.5">
                メモ（任意）
              </label>
              <textarea
                id="expense-memo"
                rows={2}
                placeholder="補足があれば入力できます"
                value={memo}
                maxLength={200}
                onChange={(e) => setMemo(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-paper border border-hairline text-ink placeholder:text-ink-muted/65 focus:outline-none focus:ring-2 focus:ring-indigo-brand/30 focus:border-indigo-brand resize-none"
              />
            </div>

            {validationError && (
              <p className="text-xs font-medium text-coral-brand bg-coral-soft border border-coral-brand/25 rounded-xl px-3.5 py-2.5">
                {validationError}
              </p>
            )}

            {duplicateCandidate && (
              <div className="rounded-xl bg-paper-deep border border-hairline-strong p-3.5 space-y-2.5">
                <p className="text-xs font-bold text-ink leading-relaxed">
                  同じ種別・日付・金額の記録があります
                </p>
                <p className="text-xs text-ink-muted">
                  {formatShortDate(duplicateCandidate.date)} · {duplicateCandidate.title} ·{' '}
                  <span className="font-num">{formatYen(duplicateCandidate.amount)}</span>
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDuplicateCandidate(null)}
                    className="flex-1 min-h-[40px] px-3 rounded-lg border border-hairline-strong bg-card text-xs font-medium text-ink"
                  >
                    修正に戻る
                  </button>
                  <button
                    type="button"
                    onClick={submitFinal}
                    className="flex-1 min-h-[40px] px-3 rounded-lg bg-indigo-brand text-xs font-bold text-white"
                  >
                    このまま登録
                  </button>
                </div>
              </div>
            )}
          </form>

          {/* Fixed Action Footer */}
          <div className="px-5 pt-3 pb-sheet-safe border-t border-hairline bg-card shrink-0">
            <button
              type="submit"
              form="expense-form"
              disabled={isScanning}
              className="w-full min-h-[48px] rounded-xl bg-ink text-card text-sm font-bold hover:opacity-92 disabled:opacity-50 active:scale-[0.99] transition"
            >
              {saveButtonLabel}
            </button>
          </div>
        </div>
      </div>

      <ImageLightboxModal
        src={lightboxSrc}
        onClose={() => setLightboxSrc(null)}
      />
    </>
  );
}
