import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Hash,
  Link2,
  Loader2,
  LogOut,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  GOOGLE_AUTH_AUDIENCE_URL,
  GOOGLE_CHAT_CONSOLE_URL,
  GOOGLE_OAUTH_CONSENT_URL,
} from '../lib/firebase';
import {
  GoogleChatApiError,
  isValidGoogleChatWebhookUrl,
} from '../lib/googleChat';
import type { ParsedGoogleAuthError } from '../hooks/useGoogleAuth';
import type {
  GoogleChatMember,
  GoogleChatMessage,
  GoogleChatSpace,
  GoogleChatWebhook,
  LanguageFocus,
  LocalChatSpace,
} from '../types/app';
import { GoogleSignInButton } from './GoogleSignInButton';

const GOOGLE_CHAT_WEB_URL = 'https://chat.google.com/';
const GMAIL_CHAT_SETTINGS_URL =
  'https://mail.google.com/mail/u/0/#settings/chat';

interface GoogleChatPanelProps {
  user: User | null;
  isSignedIn: boolean;
  hasChatToken: boolean;
  isSigningIn: boolean;
  isConnectingChat: boolean;
  authError: ParsedGoogleAuthError | null;
  spaces: GoogleChatSpace[];
  selectedSpace: string;
  messages: GoogleChatMessage[];
  members: GoogleChatMember[];
  webhooks: GoogleChatWebhook[];
  selectedWebhookId: string;
  webhookMessages: Record<string, GoogleChatMessage[]>;
  localSpaces: LocalChatSpace[];
  selectedLocalSpaceId: string;
  isLoadingSpaces: boolean;
  isLoadingMessages: boolean;
  chatError: GoogleChatApiError | Error | null;
  chatTurnedOffNotice: boolean;
  language: LanguageFocus;
  onConnectGoogleAccount: () => Promise<User | null>;
  onConnectGoogleChat: () => Promise<string | null>;
  onDisconnectGoogle: () => Promise<void>;
  onClearAuthError: () => void;
  onDismissChatTurnedOffNotice: () => void;
  onRefreshSpaces: () => Promise<void>;
  onSelectSpace: (spaceName: string) => void;
  onSelectWebhook: (webhookId: string) => void;
  onAddWebhook: (name: string, url: string) => void;
  onRemoveWebhook: (id: string) => void;
  onSelectLocalSpace: (localSpaceId: string) => void;
  onCreateLocalSpace: (name: string) => void;
  onDeleteLocalSpace: (localSpaceId: string) => void;
  onSendLocalMessage: (localSpaceId: string, text: string) => void;
  onRefreshMessages: () => Promise<void>;
  onRequestSendMessage: (targetId: string, text: string) => void;
  onSendSummaryToIntel: (prompt: string) => void;
}

export const GoogleChatPanel: React.FC<GoogleChatPanelProps> = ({
  user,
  isSignedIn,
  hasChatToken,
  isSigningIn,
  isConnectingChat,
  authError,
  spaces,
  selectedSpace,
  messages,
  members,
  webhooks,
  selectedWebhookId,
  webhookMessages,
  localSpaces,
  selectedLocalSpaceId,
  isLoadingSpaces,
  isLoadingMessages,
  chatError,
  chatTurnedOffNotice,
  language,
  onConnectGoogleAccount,
  onConnectGoogleChat,
  onDisconnectGoogle,
  onClearAuthError,
  onDismissChatTurnedOffNotice,
  onRefreshSpaces,
  onSelectSpace,
  onSelectWebhook,
  onAddWebhook,
  onRemoveWebhook,
  onSelectLocalSpace,
  onCreateLocalSpace,
  onDeleteLocalSpace,
  onSendLocalMessage,
  onRefreshMessages,
  onRequestSendMessage,
  onSendSummaryToIntel,
}) => {
  const [spaceFilter, setSpaceFilter] = useState('');
  const [composerText, setComposerText] = useState('');
  const [bypassHub, setBypassHub] = useState(false);

  const [webhookFormOpen, setWebhookFormOpen] = useState(false);
  const [webhookName, setWebhookName] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookFormError, setWebhookFormError] = useState<string | null>(null);

  const [localFormOpen, setLocalFormOpen] = useState(false);
  const [localRoomName, setLocalRoomName] = useState('');

  const [aiResult, setAiResult] = useState<{
    text: string;
    sources: Array<{ title: string; url: string; domain: string }>;
  } | null>(null);
  const [isAiRunning, setIsAiRunning] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const isPersonalGmail = Boolean(
    user?.email && user.email.toLowerCase().endsWith('@gmail.com')
  );

  const filteredSpaces = useMemo(() => {
    if (!spaceFilter.trim()) return spaces;
    const q = spaceFilter.toLowerCase();
    return spaces.filter((s) =>
      (s.displayName || s.name).toLowerCase().includes(q)
    );
  }, [spaces, spaceFilter]);

  const activeSpaceObj = useMemo(
    () => spaces.find((s) => s.name === selectedSpace) || null,
    [spaces, selectedSpace]
  );

  const activeWebhook = useMemo(
    () => webhooks.find((w) => w.id === selectedWebhookId) || null,
    [webhooks, selectedWebhookId]
  );

  const activeLocalSpace = useMemo(
    () =>
      localSpaces.find((s) => s.id === selectedLocalSpaceId) ||
      localSpaces[0] ||
      null,
    [localSpaces, selectedLocalSpaceId]
  );

  const isUsingWorkspace = Boolean(hasChatToken && activeSpaceObj);
  const isUsingWebhook = Boolean(!isUsingWorkspace && activeWebhook);
  const isUsingLocal = Boolean(
    !isUsingWorkspace && !isUsingWebhook && activeLocalSpace
  );

  const activeTargetId = isUsingWorkspace
    ? activeSpaceObj!.name
    : isUsingWebhook
      ? `webhook:${activeWebhook!.id}`
      : activeLocalSpace
        ? `local:${activeLocalSpace.id}`
        : '';

  const activeSpaceLabel = isUsingWorkspace
    ? activeSpaceObj?.displayName || activeSpaceObj?.name || 'سپەیس'
    : isUsingWebhook
      ? activeWebhook?.name || 'Webhook Space'
      : activeLocalSpace?.name || 'ژووری سەعد';

  const displayedMessages = useMemo(() => {
    if (isUsingWorkspace) {
      return messages;
    }
    if (isUsingWebhook && activeWebhook) {
      return webhookMessages[activeWebhook.id] || [];
    }
    if (isUsingLocal && activeLocalSpace) {
      return activeLocalSpace.messages;
    }
    return [];
  }, [
    isUsingWorkspace,
    isUsingWebhook,
    isUsingLocal,
    messages,
    activeWebhook,
    webhookMessages,
    activeLocalSpace,
  ]);

  const handleSaveWebhook = (e: React.FormEvent) => {
    e.preventDefault();
    setWebhookFormError(null);
    const trimmedName = webhookName.trim() || 'سپەیسی Google Chat';
    const trimmedUrl = webhookUrl.trim();
    if (!isValidGoogleChatWebhookUrl(trimmedUrl)) {
      setWebhookFormError(
        'تکایە لینکی دروستی Google Chat Incoming Webhook دابنێ (دەبێت بە https://chat.googleapis.com/v1/spaces/.../messages?key=...&token=... دەستپێبکات).'
      );
      return;
    }
    onAddWebhook(trimmedName, trimmedUrl);
    setWebhookName('');
    setWebhookUrl('');
    setWebhookFormOpen(false);
  };

  const handleCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = localRoomName.trim();
    if (!trimmed) return;
    onCreateLocalSpace(trimmed);
    setLocalRoomName('');
    setLocalFormOpen(false);
  };

  const runChatAiAction = async (
    action: 'summarize' | 'fact_check' | 'draft_reply'
  ) => {
    if (!activeTargetId) return;
    setIsAiRunning(true);
    setAiError(null);
    try {
      const payloadMessages = displayedMessages.map((m) => ({
        sender: m.sender?.displayName || m.sender?.name || 'ئەندام',
        text: m.text || m.formattedText || '',
        createTime: m.createTime,
      }));
      const res = await fetch('/api/intel/chat-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          spaceName: activeSpaceLabel,
          messages: payloadMessages,
          userPrompt: composerText.trim(),
          language,
        }),
      });
      const data = (await res.json()) as {
        text?: string;
        sources?: Array<{ title: string; url: string; domain: string }>;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'شیکردنەوەی AI سەرکەوتوو نەبوو.');
      }
      if (action === 'draft_reply' && data.text) {
        setComposerText(data.text.trim());
      } else {
        setAiResult({
          text: data.text || '',
          sources: data.sources || [],
        });
      }
    } catch (err: unknown) {
      setAiError(
        err instanceof Error ? err.message : 'هەڵەیەک لە یاریدەدەری AI ڕوویدا.'
      );
    } finally {
      setIsAiRunning(false);
    }
  };

  const isTurnedOffErr =
    chatTurnedOffNotice ||
    (chatError instanceof GoogleChatApiError && chatError.isChatTurnedOff);

  const visibleChatError =
    chatError &&
    !(chatError instanceof GoogleChatApiError && chatError.isChatTurnedOff)
      ? chatError
      : null;

  const isNotConfiguredError =
    visibleChatError instanceof GoogleChatApiError &&
    visibleChatError.isChatAppNotConfigured;

  const showConnectionHub =
    !isSignedIn && !hasChatToken && !activeWebhook && !bypassHub;

  if (showConnectionHub) {
    return (
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-8 flex items-start sm:items-center justify-center">
        <div className="max-w-2xl w-full space-y-5">
          {/* Step 1: Google Account Connection */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900/60 flex items-center justify-center text-blue-700 dark:text-blue-400 shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>

                <div className="min-w-0">
                  <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-slate-50 truncate">
                    بەستنەوە بە هەژماری Google
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    چوونەژوورەوەی خێرای گۆگڵ بێ بەربەستی تاقیکردنەوە و 403
                  </p>
                </div>
              </div>

              <GoogleSignInButton
                onClick={() => void onConnectGoogleAccount()}
                loading={isSigningIn}
                label="Sign in with Google"
              />
            </div>

            <div className="space-y-2.5 rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/25 p-3.5">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                زۆر گرنگ پێش کلیککردن لە Sign in with Google:
              </p>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                کاتێک شاشەی <strong>«لم يخضع هذا التطبيق لمراجعة Google»</strong> دەرکەوت:
              </p>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-semibold">
                  <span>
                    ✕ کلیک لە دوگمە شینەکە («الرجوع إلى الوضع الآمن») مەکە — دەتباتە ناو support.google.com
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-semibold">
                  <span>✓ کلیک لە وشەی «متابعة» بکە لە لای چەپ تا ببەسترێتەوە</span>
                </span>
              </div>
              <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
                <a
                  href={GOOGLE_AUTH_AUDIENCE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>لابردنی یەکجاری ئەم شاشەیە (Publish App لە Google Cloud)</span>
                </a>
                <button
                  type="button"
                  onClick={() => setBypassHub(true)}
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-400 underline"
                >
                  چوونە ناو ژوورە ئامادەکان
                </button>
              </div>
            </div>

            {authError && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-slate-800 dark:text-slate-200 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">{authError.message}</p>
                </div>
                <button
                  type="button"
                  onClick={onClearAuthError}
                  className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 shrink-0"
                >
                  داخستن
                </button>
              </div>
            )}
          </div>

          {/* Step 2: Two Ways to Connect Google Chat */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400">
                  <MessageSquare className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-bold">ڕێگای یەکەم · Google Workspace</span>
                </div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                  خوێندنەوە و ناردن لە Workspace Chat
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  تایبەت بە هەژمارەکانی Google Workspace Business/Enterprise. بۆ هەژماری کەسیی Gmail دەتوانیت ڕێگای دووەم (Webhook) یان ژووری ئامادە بەکاربهێنیت.
                </p>
              </div>

              <GoogleSignInButton
                onClick={() => void onConnectGoogleChat()}
                loading={isConnectingChat}
                label="بەستنەوەی Google Workspace Chat"
              />
            </div>

            <div className="rounded-2xl border border-blue-200/80 dark:border-blue-900/50 bg-blue-50/40 dark:bg-blue-950/20 p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400">
                  <Link2 className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-bold">ڕێگای دووەم · بێ بەربەستی 403</span>
                </div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                  پەیوەندی خێرا بە Webhookـی Google Chat
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  لینکی Incoming Webhookـی هەر سپەیسێکی Google Chat لێرە دابنێ تا ڕاستەوخۆ هەواڵ، پوختەی AI و نامە بنێریت.
                </p>
              </div>

              <form onSubmit={handleSaveWebhook} className="space-y-2.5">
                <input
                  type="text"
                  dir="auto"
                  value={webhookName}
                  onChange={(e) => setWebhookName(e.target.value)}
                  placeholder="ناوی سپەیس (بۆ نموونە: تیمی هەواڵ)"
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <input
                  type="url"
                  dir="ltr"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://chat.googleapis.com/v1/spaces/.../messages?key=...&token=..."
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {webhookFormError && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 leading-relaxed">
                    {webhookFormError}
                  </p>
                )}
                <button
                  type="submit"
                  className="w-full min-h-[42px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>بەستنەوەی سپەیسی Webhook</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Connected Account / Mode Strip */}
      <div className="shrink-0 px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {user?.photoURL ? (
            <img
              src={user.photoURL}
              alt={user.displayName || 'Google User'}
              className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 shrink-0"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
              {(user?.displayName || user?.email || 'S')[0]?.toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {user?.displayName || 'ژوورەکانی گفتوگۆی سەعد'}
              </span>
              {isSignedIn && (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate font-mono">
              {user?.email || 'ژووری سەعد و Webhook'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isSignedIn && (
            <GoogleSignInButton
              compact
              onClick={() => void onConnectGoogleAccount()}
              loading={isSigningIn}
              label="Sign in with Google"
            />
          )}

          <a
            href={GOOGLE_CHAT_WEB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>کردنەوەی Google Chat</span>
          </a>

          {!hasChatToken && !isPersonalGmail && (
            <button
              type="button"
              onClick={() => void onConnectGoogleChat()}
              disabled={isConnectingChat}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70 inline-flex items-center gap-1.5"
            >
              {isConnectingChat && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>بەستنەوەی Workspace</span>
            </button>
          )}

          {hasChatToken && !isTurnedOffErr && (
            <button
              type="button"
              onClick={() => void onRefreshSpaces()}
              disabled={isLoadingSpaces}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoadingSpaces ? 'animate-spin' : ''}`}
              />
              <span>نوێکردنەوە</span>
            </button>
          )}

          {isSignedIn && (
            <button
              type="button"
              onClick={() => void onDisconnectGoogle()}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 inline-flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>چوونەدەرەوە</span>
            </button>
          )}
        </div>
      </div>

      {/* Gentle Dismissible Tip for Consumer @gmail.com Accounts (Never a Red/Raw English Error) */}
      {isTurnedOffErr && (
        <div className="shrink-0 mx-4 sm:mx-6 mt-3 rounded-xl border border-blue-200/80 dark:border-blue-900/50 bg-blue-50/70 dark:bg-blue-950/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-medium">
              هەژماری کەسیی Gmail سپەیسەکانی Workspace API ناهێنێت؛ ژوورەکانی سەعد و Webhook لێرە بێ کێشە کاردەکەن.
            </span>
            <a
              href={GMAIL_CHAT_SETTINGS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-blue-700 dark:text-blue-400 hover:underline shrink-0"
            >
              <ExternalLink className="w-3 h-3" />
              <span>ڕێکخستنی Chat لە Gmail</span>
            </a>
          </div>
          <button
            type="button"
            onClick={onDismissChatTurnedOffNotice}
            className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-100 shrink-0"
          >
            داخستن
          </button>
        </div>
      )}

      {/* Actionable Auth / Non-Turned-Off Chat API Notice */}
      {(authError || visibleChatError) && (
        <div className="shrink-0 mx-4 sm:mx-6 mt-3 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5 text-xs sm:text-sm text-slate-800 dark:text-slate-100">
              <div className="font-semibold">
                {authError
                  ? 'ئاگاداری پەیوەندی Workspace OAuth'
                  : isNotConfiguredError
                    ? 'ئەپی Google Chat هێشتا لە Google Cloud Console ڕێکنەخراوە'
                    : 'ئاگاداری لە پەیوەندی Google Chat'}
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300 break-words">
                {authError ? authError.message : visibleChatError?.message}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a
                  href={
                    authError?.kind === 'access_denied'
                      ? GOOGLE_OAUTH_CONSENT_URL
                      : GOOGLE_CHAT_CONSOLE_URL
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>
                    {authError?.kind === 'access_denied'
                      ? 'کردنەوەی OAuth Test Users لە Cloud Console'
                      : 'کردنەوەی Google Chat API Configuration لە Cloud Console'}
                  </span>
                </a>
                {authError && (
                  <button
                    type="button"
                    onClick={onClearAuthError}
                    className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    داخستن
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Split Workspace: Rooms, Workspace Spaces & Webhooks Sidebar + Active Feed */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        <aside className="w-full md:w-72 shrink-0 border-b md:border-b-0 md:border-l border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-col max-h-60 md:max-h-none">
          {hasChatToken && spaces.length > 0 && (
            <div className="p-3 border-b border-slate-200 dark:border-slate-800">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  dir="auto"
                  value={spaceFilter}
                  onChange={(e) => setSpaceFilter(e.target.value)}
                  placeholder="گەڕان لە سپەیسەکان…"
                  className="w-full min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pr-8 pl-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-2 space-y-3">
            {/* Workspace OAuth Spaces (Only shown when Workspace API actually returns spaces or is loading) */}
            {hasChatToken && !isTurnedOffErr && (isLoadingSpaces || spaces.length > 0) && (
              <div className="space-y-1">
                <div className="px-2 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  سپەیسەکانی Workspace
                </div>
                {isLoadingSpaces ? (
                  <div className="p-3 text-xs text-slate-500 flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>بارکردنی سپەیسەکان…</span>
                  </div>
                ) : (
                  filteredSpaces.map((space) => {
                    const isSelected =
                      isUsingWorkspace && space.name === selectedSpace;
                    return (
                      <button
                        key={space.name}
                        type="button"
                        onClick={() => onSelectSpace(space.name)}
                        className={`w-full text-right px-3 py-2.5 rounded-xl flex items-center gap-2.5 transition-colors ${
                          isSelected
                            ? 'bg-blue-700 text-white dark:bg-blue-600'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Hash className="w-4 h-4 shrink-0 opacity-80" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold truncate">
                            {space.displayName || space.name}
                          </div>
                          <div
                            className={`text-[11px] truncate ${
                              isSelected
                                ? 'text-blue-100'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {space.spaceType || space.type || 'SPACE'}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}

            {/* Built-in Ready-to-Use AI Chat Rooms */}
            <div className="space-y-1">
              <div className="px-2 py-1 flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <span>ژوورەکانی سەعد</span>
                <button
                  type="button"
                  onClick={() => setLocalFormOpen((v) => !v)}
                  className="text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5"
                >
                  <Plus className="w-3 h-3" />
                  <span>ژووری نوێ</span>
                </button>
              </div>

              {localFormOpen && (
                <form
                  onSubmit={handleCreateRoom}
                  className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
                >
                  <input
                    type="text"
                    dir="auto"
                    value={localRoomName}
                    onChange={(e) => setLocalRoomName(e.target.value)}
                    placeholder="ناوی ژوور (بۆ نموونە: تێبینیەکان)"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="submit"
                    className="w-full py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
                  >
                    دروستکردن
                  </button>
                </form>
              )}

              {localSpaces.map((room) => {
                const isSelected =
                  isUsingLocal && room.id === activeLocalSpace?.id;
                return (
                  <div
                    key={room.id}
                    className={`group flex items-center gap-1 rounded-xl transition-colors ${
                      isSelected
                        ? 'bg-blue-700 text-white dark:bg-blue-600'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectLocalSpace(room.id)}
                      className="flex-1 min-w-0 text-right px-3 py-2 flex items-center gap-2"
                    >
                      <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-80" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate">
                          {room.name}
                        </div>
                        <div
                          className={`text-[10px] truncate ${
                            isSelected
                              ? 'text-blue-100'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {room.messages.length} نامە
                        </div>
                      </div>
                    </button>
                    {localSpaces.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteLocalSpace(room.id)}
                        aria-label={`سڕینەوەی ${room.name}`}
                        className={`p-1.5 ml-1 rounded-lg transition-opacity ${
                          isSelected
                            ? 'text-blue-100 hover:text-white'
                            : 'text-slate-400 hover:text-red-600'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Webhook Spaces */}
            <div className="space-y-1">
              <div className="px-2 py-1 flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <span>سپەیسەکانی Webhook</span>
                <button
                  type="button"
                  onClick={() => setWebhookFormOpen((v) => !v)}
                  className="text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5"
                >
                  <Plus className="w-3 h-3" />
                  <span>زیادکردن</span>
                </button>
              </div>

              {webhookFormOpen && (
                <form
                  onSubmit={handleSaveWebhook}
                  className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
                >
                  <input
                    type="text"
                    dir="auto"
                    value={webhookName}
                    onChange={(e) => setWebhookName(e.target.value)}
                    placeholder="ناوی سپەیس"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="url"
                    dir="ltr"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://chat.googleapis.com/v1/spaces/..."
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-[11px] font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {webhookFormError && (
                    <p className="text-[11px] text-red-600 dark:text-red-400">
                      {webhookFormError}
                    </p>
                  )}
                  <button
                    type="submit"
                    className="w-full py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
                  >
                    پاشەکەوتکردن
                  </button>
                </form>
              )}

              {webhooks.map((wh) => {
                const isSelected = isUsingWebhook && wh.id === activeWebhook?.id;
                return (
                  <div
                    key={wh.id}
                    className={`group flex items-center gap-1 rounded-xl transition-colors ${
                      isSelected
                        ? 'bg-blue-700 text-white dark:bg-blue-600'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectWebhook(wh.id)}
                      className="flex-1 min-w-0 text-right px-3 py-2 flex items-center gap-2"
                    >
                      <Link2 className="w-3.5 h-3.5 shrink-0 opacity-80" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate">{wh.name}</div>
                        <div
                          className={`text-[10px] truncate ${
                            isSelected
                              ? 'text-blue-100'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          Webhook
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveWebhook(wh.id)}
                      aria-label={`سڕینەوەی ${wh.name}`}
                      className={`p-1.5 ml-1 rounded-lg transition-opacity ${
                        isSelected
                          ? 'text-blue-100 hover:text-white'
                          : 'text-slate-400 hover:text-red-600'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Active Space Messages & AI Assistant */}
        <section className="flex-1 flex flex-col min-w-0 min-h-0 bg-white dark:bg-slate-900">
          {!activeTargetId ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2">
              <MessageSquare className="w-8 h-8 text-slate-400" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                ژوورێکی گفتوگۆ یان Webhook هەڵبژێرە بۆ کارکردن لەگەڵ AI.
              </p>
            </div>
          ) : (
            <>
              {/* Space Subheader + AI Quick Actions */}
              <div className="shrink-0 px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-50 truncate">
                    {activeSpaceLabel}
                  </h3>
                  {isUsingWebhook ? (
                    <span className="text-[11px] font-mono text-blue-700 dark:text-blue-400">
                      Webhook
                    </span>
                  ) : isUsingLocal ? (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      ژووری ئامادە
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1 font-mono tabular-nums">
                      <Users className="w-3.5 h-3.5" />
                      {members.length}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isAiRunning}
                    onClick={() => void runChatAiAction('summarize')}
                    className="min-h-[34px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-600 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>پوختەی AI</span>
                  </button>

                  <button
                    type="button"
                    disabled={isAiRunning}
                    onClick={() => void runChatAiAction('fact_check')}
                    className="min-h-[34px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-600 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <span>بەراورد بە گەڕانی گۆگڵ</span>
                  </button>

                  {isUsingWorkspace && (
                    <button
                      type="button"
                      onClick={() => void onRefreshMessages()}
                      disabled={isLoadingMessages}
                      aria-label="نوێکردنەوەی نامەکان"
                      className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isLoadingMessages ? 'animate-spin' : ''}`}
                      />
                    </button>
                  )}
                </div>
              </div>

              {/* AI Analysis Box */}
              {(isAiRunning || aiResult || aiError) && (
                <div className="shrink-0 mx-4 sm:mx-6 mt-3 rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-blue-700 dark:text-blue-400 inline-flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>شیکردنەوەی زیرەکی سەعد + گەڕانی گۆگڵ</span>
                    </span>
                    {aiResult && (
                      <button
                        type="button"
                        onClick={() =>
                          onSendSummaryToIntel(
                            `دەربارەی گفتوگۆی سپەیسی "${activeSpaceLabel}": ${aiResult.text}`
                          )
                        }
                        className="text-xs font-semibold text-blue-700 dark:text-blue-300 hover:underline"
                      >
                        گواستنەوە بۆ چاتی سەرەکی
                      </button>
                    )}
                  </div>

                  {isAiRunning ? (
                    <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>شیکردنەوەی نامەکان و دڵنیابوونەوە لە گۆگڵ…</span>
                    </div>
                  ) : aiError ? (
                    <p className="text-xs text-red-700 dark:text-red-300">{aiError}</p>
                  ) : (
                    aiResult && (
                      <>
                        <p
                          dir="auto"
                          className="text-xs sm:text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap leading-relaxed"
                        >
                          {aiResult.text}
                        </p>
                        {aiResult.sources.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {aiResult.sources.map((src) => (
                              <a
                                key={src.url}
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-[11px] text-blue-700 dark:text-blue-300"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span className="truncate max-w-[180px]">
                                  {src.title || src.domain}
                                </span>
                              </a>
                            ))}
                          </div>
                        )}
                      </>
                    )
                  )}
                </div>
              )}

              {/* Messages List */}
              <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-3">
                {isUsingWorkspace && isLoadingMessages ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2 animate-pulse"
                      >
                        <div className="h-3 w-32 bg-slate-200 dark:bg-slate-800 rounded" />
                        <div className="h-4 w-3/4 bg-slate-100 dark:bg-slate-800/70 rounded" />
                      </div>
                    ))}
                  </div>
                ) : displayedMessages.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400 space-y-1.5">
                    <p>
                      {isUsingWebhook
                        ? 'ئامادەیە بۆ ناردن بۆ ئەم سپەیسەی Google Chat لە ڕێگەی Webhook.'
                        : isUsingLocal
                          ? 'ئەم ژوورە ئامادەیە بۆ پاشەکەوتکردنی نامە، ڕەشنووس و شیکردنەوە بە AI.'
                          : 'هێشتا هیچ نامەیەک لەم سپەیسەدا نییە.'}
                    </p>
                    <p className="text-xs text-slate-400 dark:text-slate-500">
                      {isUsingWebhook
                        ? 'دەتوانیت خوارەوە نامە بنووسیت یان بە AI داڕشتن بکەیت و بە ڕەزامەندیت بینێریت.'
                        : 'لە خوارەوە بنووسە یان کلیک لە «داڕشتن بە AI» بکە.'}
                    </p>
                  </div>
                ) : (
                  displayedMessages.map((msg) => (
                    <div
                      key={msg.name}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-4 py-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {msg.sender?.displayName || msg.sender?.name || 'بەکارهێنەر'}
                        </span>
                        {msg.createTime && (
                          <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                            {new Date(msg.createTime).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        )}
                      </div>
                      <p
                        dir="auto"
                        className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed"
                      >
                        {msg.text || msg.formattedText || '(ناوەڕۆکی بێ دەق)'}
                      </p>
                    </div>
                  ))
                )}
              </div>

              {/* Composer */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = composerText.trim();
                  if (!text) return;
                  if (isUsingLocal && activeLocalSpace) {
                    onSendLocalMessage(activeLocalSpace.id, text);
                  } else {
                    onRequestSendMessage(activeTargetId, text);
                  }
                  setComposerText('');
                }}
                className="shrink-0 p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/80 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
              >
                <input
                  type="text"
                  dir="auto"
                  value={composerText}
                  onChange={(e) => setComposerText(e.target.value)}
                  placeholder={
                    isUsingLocal
                      ? 'نامە یان ڕەشنووس لێرە بنووسە (یان داواکاری بۆ AI)…'
                      : 'نامەیەک بنووسە بۆ Google Chat (یان داواکاری بۆ داڕشتن بە AI)…'
                  }
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isAiRunning}
                    onClick={() => void runChatAiAction('draft_reply')}
                    className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>داڕشتن بە AI</span>
                  </button>

                  <button
                    type="submit"
                    disabled={!composerText.trim()}
                    className="min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 whitespace-nowrap"
                  >
                    <Send className="w-4 h-4" />
                    <span>ناردن</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
