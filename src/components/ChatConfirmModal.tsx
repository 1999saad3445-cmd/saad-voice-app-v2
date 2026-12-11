import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Loader2, Send, X } from 'lucide-react';
import type {
  GoogleChatSpace,
  GoogleChatWebhook,
  LocalChatSpace,
} from '../types/app';
import { GoogleSignInButton } from './GoogleSignInButton';

interface ChatConfirmModalProps {
  isOpen: boolean;
  initialText: string;
  spaces: GoogleChatSpace[];
  webhooks: GoogleChatWebhook[];
  localSpaces?: LocalChatSpace[];
  selectedTargetId: string;
  hasChatToken: boolean;
  isConnectingChat: boolean;
  onConnectGoogleChat: () => Promise<string | null>;
  onOpenChatSetupTab: () => void;
  onConfirmSend: (targetId: string, finalText: string) => Promise<void>;
  onClose: () => void;
}

export const ChatConfirmModal: React.FC<ChatConfirmModalProps> = ({
  isOpen,
  initialText,
  spaces,
  webhooks,
  localSpaces = [],
  selectedTargetId,
  hasChatToken,
  isConnectingChat,
  onConnectGoogleChat,
  onOpenChatSetupTab,
  onConfirmSend,
  onClose,
}) => {
  const [draftText, setDraftText] = useState(initialText);
  const [targetId, setTargetId] = useState(selectedTargetId);
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sentDone, setSentDone] = useState(false);

  const destinationOptions = useMemo(() => {
    const list: Array<{ id: string; label: string }> = [];
    if (hasChatToken) {
      for (const s of spaces) {
        list.push({
          id: s.name,
          label: `${s.displayName || s.name} (${s.spaceType || s.type || 'Workspace'})`,
        });
      }
    }
    for (const wh of webhooks) {
      list.push({
        id: `webhook:${wh.id}`,
        label: `${wh.name} (Webhook)`,
      });
    }
    for (const ls of localSpaces) {
      list.push({
        id: `local:${ls.id}`,
        label: `${ls.name} (ژووری سەعد)`,
      });
    }
    return list;
  }, [hasChatToken, spaces, webhooks, localSpaces]);

  useEffect(() => {
    if (isOpen) {
      setDraftText(initialText);
      const validSelected = destinationOptions.some((o) => o.id === selectedTargetId)
        ? selectedTargetId
        : destinationOptions[0]?.id || '';
      setTargetId(validSelected);
      setErrorMsg(null);
      setSentDone(false);
    }
  }, [isOpen, initialText, selectedTargetId, destinationOptions]);

  if (!isOpen) return null;

  const activeOption = destinationOptions.find((o) => o.id === targetId);
  const activeSpaceTitle = activeOption?.label || 'سپەیسی هەڵبژێردراو';

  const handleConfirm = async () => {
    if (!targetId || !draftText.trim()) return;
    setIsSending(true);
    setErrorMsg(null);
    try {
      await onConfirmSend(targetId, draftText.trim());
      setSentDone(true);
      window.setTimeout(() => {
        onClose();
      }, 900);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'ناردن بۆ Google Chat سەرکەوتوو نەبوو.'
      );
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-50">
              پەسەندکردنی ناردن بۆ Google Chat
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              نامەکە تەنها دوای ڕەزامەندی تۆ دەگاتە سپەیسەکە.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="داخستن"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {destinationOptions.length === 0 ? (
          <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-4 space-y-3">
            <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
              هیچ سپەیسێکی Google Chat یان Webhook نەبەستراوەتەوە. دەتوانیت بە Google Workspace بچیتە ژوورەوە یان لینکێکی Webhook زیاد بکەیت بێ بەربەستی 403.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <GoogleSignInButton
                compact
                onClick={() => void onConnectGoogleChat()}
                loading={isConnectingChat}
                label="بەستنەوەی Workspace Chat"
              />
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenChatSetupTab();
                }}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                زیادکردنی Webhook
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <label
                htmlFor="confirm-chat-space"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-400"
              >
                سپەیسی مەبەست
              </label>
              <select
                id="confirm-chat-space"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {destinationOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="confirm-chat-text"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-400"
              >
                دەقی نامەکە (دەتوانیت پێش ناردن دەستکاری بکەیت)
              </label>
              <textarea
                id="confirm-chat-text"
                dir="auto"
                rows={5}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3.5 text-sm text-slate-900 dark:text-slate-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-400">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                {targetId.startsWith('local:') ? (
                  <>
                    ئەم نامەیە لە ژووری ناوخۆیی <strong className="text-slate-900 dark:text-slate-200">{activeSpaceTitle}</strong> پاشەکەوت دەکرێت.
                  </>
                ) : (
                  <>
                    ئەم نامەیە ڕاستەوخۆ بۆ <strong className="text-slate-900 dark:text-slate-200">{activeSpaceTitle}</strong> دەنێردرێت و ئەندامانی سپەیسەکە دەیبینن.
                  </>
                )}
              </span>
            </div>
          </>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            پاشگەزبوونەوە
          </button>

          {destinationOptions.length > 0 && (
            <button
              type="button"
              disabled={isSending || sentDone || !draftText.trim() || !targetId}
              onClick={() => void handleConfirm()}
              className="min-h-[42px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-50"
            >
              {sentDone ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>نێردرا</span>
                </>
              ) : isSending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>دەنێردرێت…</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>پەسەندکردن و ناردن</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
