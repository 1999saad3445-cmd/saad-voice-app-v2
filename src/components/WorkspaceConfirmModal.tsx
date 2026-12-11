import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Loader2, ShieldCheck, X } from 'lucide-react';

export interface WorkspaceConfirmRequest {
  title: string;
  description: string;
  detailLines?: string[];
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

interface WorkspaceConfirmModalProps {
  request: WorkspaceConfirmRequest | null;
  onClose: () => void;
}

export const WorkspaceConfirmModal: React.FC<WorkspaceConfirmModalProps> = ({
  request,
  onClose,
}) => {
  const [isWorking, setIsWorking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    setIsWorking(false);
    setErrorMsg(null);
    setDone(false);
  }, [request]);

  if (!request) return null;

  const handleConfirm = async () => {
    setIsWorking(true);
    setErrorMsg(null);
    try {
      await request.onConfirm();
      setDone(true);
      window.setTimeout(() => {
        setDone(false);
        onClose();
      }, 600);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'جێبەجێکردنی کردارەکە سەرکەوتوو نەبوو.'
      );
    } finally {
      setIsWorking(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      onClick={() => {
        if (!isWorking) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {request.danger ? (
              <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
            ) : (
              <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
            )}
            <h3 className="text-base sm:text-lg font-bold text-slate-950 dark:text-white">
              {request.title}
            </h3>
          </div>
          <button
            type="button"
            disabled={isWorking}
            onClick={onClose}
            aria-label="داخستن"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          {request.description}
        </p>

        {request.detailLines && request.detailLines.length > 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1 text-xs text-slate-700 dark:text-slate-300">
            {request.detailLines.map((line, idx) => (
              <div key={idx} className="break-words" dir="auto">
                {line}
              </div>
            ))}
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={isWorking}
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            پاشگەزبوونەوە
          </button>

          <button
            type="button"
            disabled={isWorking || done}
            onClick={() => void handleConfirm()}
            className={`min-h-[40px] px-4 rounded-xl text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-50 ${
              request.danger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {done ? (
              <>
                <Check className="w-4 h-4" />
                <span>ئەنجامدرا</span>
              </>
            ) : isWorking ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جێبەجێ دەکرێت…</span>
              </>
            ) : (
              <span>{request.confirmLabel}</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
