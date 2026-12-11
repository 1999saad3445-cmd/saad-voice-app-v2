import React, { useState } from 'react';
import { Download, ExternalLink, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
}) => {
  const { isInstallable, isInstalled, isIOS, isInsideIframe, install } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  // Native Chromium / Android / Desktop WebAPK install dialog
  if (isInstallable && !isInsideIframe) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1f4bb0] hover:bg-[#193d94] font-semibold text-white transition-colors whitespace-nowrap shrink-0 ${
          compact
            ? 'px-3 py-2 min-h-[38px] text-xs'
            : 'w-full px-3.5 py-2 min-h-[40px] text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>دامەزراندنی ئەپ</span>
      </button>
    );
  }

  // Inside AI Studio iframe: Chrome blocks PWA install inside iframes and falls back to "Add to Home Screen by Google".
  // Provide direct full-tab link so Chrome offers real standalone WebAPK install!
  if (isInsideIframe) {
    return (
      <a
        href={typeof window !== 'undefined' ? window.location.href : '/'}
        target="_blank"
        rel="noopener noreferrer"
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1f4bb0] hover:bg-[#193d94] font-semibold text-white transition-colors whitespace-nowrap shrink-0 ${
          compact
            ? 'px-3 py-2 min-h-[38px] text-xs'
            : 'w-full px-3.5 py-2 min-h-[40px] text-xs'
        }`}
      >
        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
        <span>کردنەوە و دامەزراندن</span>
      </a>
    );
  }

  // Standalone tab on iOS or Chromium before/after prompt dismissal: show guided native install modal
  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 ${
          compact
            ? 'px-3 py-2 min-h-[38px] text-xs'
            : 'w-full px-3.5 py-2 min-h-[40px] text-xs'
        }`}
      >
        {isIOS ? (
          <Share className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
        ) : (
          <Smartphone className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
        )}
        <span>دامەزراندن وەک ئەپ</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-4 text-right"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {isIOS
                  ? 'دامەزراندن لەسەر ئایفۆن و ئایپاد'
                  : 'دامەزراندن وەک ئەپی سەربەخۆ'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="داخستن"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed list-decimal list-inside">
                <li>
                  لە Safari دوگمەی <strong>Share</strong> دابگرە.
                </li>
                <li>
                  <strong>Add to Home Screen</strong> هەڵبژێرە.
                </li>
                <li>
                  <strong>Add</strong> دابگرە بۆ دامەزراندن وەک ئەپی تەواو.
                </li>
              </ol>
            ) : (
              <ol className="space-y-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed list-decimal list-inside">
                <li>
                  دڵنیابە پەڕەکە لە تابێکی سەربەخۆی Chrome کراوەتەوە (نەک لە ناو پەڕەی Google AI Studio).
                </li>
                <li>
                  لە سەرەوەی Chrome سێ خاڵەکە (<strong>⋮</strong>) بکەرەوە و کلیک لە{' '}
                  <strong>تثبيت التطبيق / Install app</strong> بکە (نەک کورتبڕ / Shortcut).
                </li>
                <li>
                  دواتر ئایکۆنی <strong>Saad</strong> وەک ئەپێکی سەربەخۆ بێ نیشاندانی ئەدرێسی وێبگەڕ کاردەکات.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              تێگەیشتم
            </button>
          </div>
        </div>
      )}
    </>
  );
};
