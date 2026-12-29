import { WifiOff } from 'lucide-react';

interface OfflineBannerProps {
  isOnline: boolean;
}

export function OfflineBanner({ isOnline }: OfflineBannerProps) {
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="rounded-xl bg-paper-deep border border-hairline-strong px-3.5 py-2.5 flex items-center gap-2 text-xs text-ink"
    >
      <WifiOff className="w-4 h-4 text-coral-brand shrink-0" aria-hidden="true" />
      <span className="leading-snug">
        <strong>オフライン中</strong>：記録・閲覧・精算・コピーは継続可、AI読取のみ要通信です。
      </span>
    </div>
  );
}
