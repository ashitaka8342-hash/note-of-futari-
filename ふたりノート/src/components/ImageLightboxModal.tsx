import { useEffect } from 'react';
import { X } from 'lucide-react';

interface ImageLightboxModalProps {
  src: string | null;
  alt?: string;
  caption?: string;
  onClose: () => void;
}

export function ImageLightboxModal({
  src,
  alt = 'レシート画像の拡大プレビュー',
  caption = '一時プレビュー（画像は保存されません）',
  onClose,
}: ImageLightboxModalProps) {
  useEffect(() => {
    if (!src) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [src, onClose]);

  if (!src) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col bg-ink/85 backdrop-blur-xs pt-safe pb-safe"
      role="dialog"
      aria-modal="true"
      aria-label="レシート画像の拡大表示"
      onClick={onClose}
    >
      <div
        className="px-safe py-3 flex items-center justify-between gap-3 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-xs text-card/85 truncate">{caption}</p>
        <button
          type="button"
          onClick={onClose}
          aria-label="拡大表示を閉じる"
          className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-full bg-card/15 text-card hover:bg-card/25 transition-colors shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center px-4 pb-6 overflow-auto">
        <img
          src={src}
          alt={alt}
          onClick={(e) => e.stopPropagation()}
          className="max-w-full max-h-[82dvh] object-contain rounded-2xl bg-card shadow-2xl"
        />
      </div>
    </div>
  );
}
