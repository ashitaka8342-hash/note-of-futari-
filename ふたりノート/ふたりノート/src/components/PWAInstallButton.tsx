import { Download, Smartphone, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallSection() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return (
      <div className="rounded-xl bg-sage-soft border border-sage-brand/20 p-3.5 flex items-center gap-2.5 text-xs text-sage-brand font-medium">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>ホーム画面からアプリとして起動中です</span>
      </div>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="w-full min-h-[46px] px-4 rounded-xl bg-indigo-brand text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-indigo-hover transition-colors"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>ホーム画面に追加する（アプリ化）</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <div className="space-y-2.5">
        <button
          type="button"
          onClick={() => setShowIOSGuide((v) => !v)}
          className="w-full min-h-[46px] px-4 rounded-xl border border-hairline-strong bg-paper text-ink text-sm font-bold flex items-center justify-center gap-2 hover:bg-paper-deep transition-colors"
        >
          <Smartphone className="w-4 h-4 shrink-0 text-indigo-brand" />
          <span>iPhoneのホーム画面に追加する手順</span>
        </button>

        {showIOSGuide && (
          <div className="rounded-xl bg-paper border border-hairline p-3.5 text-xs text-ink leading-relaxed space-y-1.5">
            <p className="font-bold">Safariからの追加手順：</p>
            <p>1. 画面下の「共有」アイコン（四角から矢印）をタップします。</p>
            <p>2. メニューを下にスクロールし、「ホーム画面に追加」をタップします。</p>
            <p>3. 右上の「追加」をタップすると、フルスクリーンで開けます。</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <p className="text-xs text-ink-muted leading-relaxed bg-paper border border-hairline rounded-xl p-3">
      ブラウザのメニューから「ホーム画面に追加」または「アプリをインストール」を選ぶと、アプリのようにフルスクリーンで起動できます。
    </p>
  );
}
