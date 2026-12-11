import React, { useMemo, useState } from 'react';
import { Check, Download, Image as ImageIcon } from 'lucide-react';
import type { GeneratedVisual } from '../types/app';

function sanitizeSvgMarkup(rawSvg: string): string {
  const trimmed = rawSvg.trim();
  if (!trimmed.toLowerCase().includes('<svg')) return '';
  return trimmed
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/data:text\/html/gi, '');
}

interface GeneratedVisualCardProps {
  visual: GeneratedVisual;
}

export const GeneratedVisualCard: React.FC<GeneratedVisualCardProps> = ({
  visual,
}) => {
  const [downloadedType, setDownloadedType] = useState<'svg' | 'png' | null>(
    null
  );

  const safeSvg = useMemo(() => sanitizeSvgMarkup(visual.svg), [visual.svg]);
  if (!safeSvg) return null;

  const safeFilenameBase =
    visual.title
      .trim()
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'saad-visual';

  const handleDownloadSvg = () => {
    const blob = new Blob([safeSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeFilenameBase}.svg`;
    a.click();
    URL.revokeObjectURL(url);
    setDownloadedType('svg');
    window.setTimeout(() => setDownloadedType(null), 1600);
  };

  const handleDownloadPng = () => {
    const svgBlob = new Blob([safeSvg], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const targetWidth = Math.max(img.naturalWidth || 1200, 1200);
      const ratio =
        img.naturalWidth && img.naturalHeight
          ? img.naturalHeight / img.naturalWidth
          : 9 / 16;
      canvas.width = targetWidth;
      canvas.height = Math.round(targetWidth * ratio);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((pngBlob) => {
          if (!pngBlob) return;
          const pngUrl = URL.createObjectURL(pngBlob);
          const a = document.createElement('a');
          a.href = pngUrl;
          a.download = `${safeFilenameBase}.png`;
          a.click();
          URL.revokeObjectURL(pngUrl);
          setDownloadedType('png');
          window.setTimeout(() => setDownloadedType(null), 1600);
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };

  return (
    <div className="my-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 overflow-hidden">
      <div className="px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-900/70">
        <div className="flex items-center gap-2 min-w-0">
          <ImageIcon className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {visual.title}
          </span>
          {visual.aspectRatio && (
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {visual.aspectRatio}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 no-print">
          <button
            type="button"
            onClick={handleDownloadSvg}
            className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-600 inline-flex items-center gap-1"
          >
            {downloadedType === 'svg' ? (
              <Check className="w-3 h-3 text-emerald-600" />
            ) : (
              <Download className="w-3 h-3" />
            )}
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-600 inline-flex items-center gap-1"
          >
            {downloadedType === 'png' ? (
              <Check className="w-3 h-3 text-emerald-600" />
            ) : (
              <Download className="w-3 h-3" />
            )}
            <span>PNG</span>
          </button>
        </div>
      </div>

      <div
        dir="ltr"
        className="p-4 flex items-center justify-center bg-white dark:bg-slate-900/40 [&>svg]:w-full [&>svg]:max-h-[420px] [&>svg]:h-auto [&>svg]:rounded-lg"
        dangerouslySetInnerHTML={{ __html: safeSvg }}
      />

      {visual.caption && (
        <div
          dir="auto"
          className="px-4 py-2.5 border-t border-slate-200/80 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400"
        >
          {visual.caption}
        </div>
      )}
    </div>
  );
};
