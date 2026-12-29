import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger' | 'sage';
  notePlaceholder?: string;
  noteLabel?: string;
  onConfirm: (note: string) => void;
  onClose: () => void;
  children?: React.ReactNode;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'キャンセル',
  tone = 'primary',
  notePlaceholder,
  noteLabel,
  onConfirm,
  onClose,
  children,
}: ConfirmModalProps) {
  const [note, setNote] = useState('');

  useEffect(() => {
    if (open) {
      setNote('');
    }
  }, [open]);

  if (!open) return null;

  const confirmStyle =
    tone === 'danger'
      ? 'bg-coral-brand hover:bg-coral-hover text-white'
      : tone === 'sage'
        ? 'bg-sage-brand hover:opacity-90 text-white'
        : 'bg-indigo-brand hover:bg-indigo-hover text-white';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/45 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-card border border-hairline shadow-xl px-5 pt-4 pb-sheet-safe sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-10 h-1 rounded-full bg-hairline-strong mx-auto mb-3" />

        <div className="flex items-start justify-between gap-3">
          <h3 id="confirm-modal-title" className="text-lg font-bold text-ink leading-snug">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="min-h-[44px] min-w-[44px] -mt-2 -mr-2 flex items-center justify-center rounded-full text-ink-muted hover:bg-paper-deep transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="mt-2 text-sm text-ink-muted leading-relaxed whitespace-pre-line">
          {description}
        </p>

        {children && <div className="mt-4">{children}</div>}

        {noteLabel && (
          <div className="mt-4">
            <label htmlFor="confirm-note-input" className="block text-xs font-medium text-ink-muted mb-1.5">
              {noteLabel}
            </label>
            <input
              id="confirm-note-input"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={notePlaceholder}
              maxLength={120}
              className="w-full h-11 px-3.5 rounded-xl bg-paper border border-hairline text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-indigo-brand/30 focus:border-indigo-brand"
            />
          </div>
        )}

        <div className="mt-6 flex flex-col-reverse sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[46px] px-4 rounded-xl border border-hairline-strong bg-card text-ink text-sm font-medium hover:bg-paper-deep transition-colors whitespace-nowrap"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => onConfirm(note.trim())}
            className={`flex-1 min-h-[46px] px-4 rounded-xl text-sm font-bold transition-colors whitespace-nowrap ${confirmStyle}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
