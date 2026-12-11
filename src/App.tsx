import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AudioLines,
  Briefcase,
  Camera,
  Check,
  CheckCircle2,
  CheckSquare,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  ImagePlus,
  Link2,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  MessageSquareShare,
  Mic,
  Moon,
  Paperclip,
  Pause,
  Play,
  Plus,
  Printer,
  Radio,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  StickyNote,
  Sun,
  Trash2,
  Video,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import {
  decodePcm24kToBuffer,
  downsampleTo16k,
  floatToPcm16Base64,
} from './lib/audio';
import {
  fetchChatMembers,
  fetchChatMessages,
  fetchChatSpaces,
  GoogleChatApiError,
  sendChatMessage,
  sendChatWebhookMessage,
} from './lib/googleChat';
import {
  createGoogleMeetSpace,
  createGoogleTask,
  deleteGoogleTask,
  GoogleWorkspaceApiError,
  listGoogleTaskLists,
  sendGmailMessage,
  toggleGoogleTaskStatus,
  trashGmailMessage,
} from './lib/googleWorkspace';
import { useGoogleAuth } from './hooks/useGoogleAuth';
import { useVoiceToText } from './hooks/useVoiceToText';
import { useTextToSpeech } from './hooks/useTextToSpeech';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { LivePulsePanel } from './components/LivePulsePanel';
import {
  type ExternalMapSearchTrigger,
  GoogleMapsPanel,
} from './components/GoogleMapsPanel';
import { GoogleWorkspacePanel } from './components/GoogleWorkspacePanel';
import { ChatConfirmModal } from './components/ChatConfirmModal';
import { MarkdownText } from './components/MarkdownText';
import { GeneratedVisualCard } from './components/GeneratedVisualCard';
import type {
  AgentActionProposal,
  ChatThread,
  GeneratedImage,
  GeneratedVisual,
  GoogleChatMember,
  GoogleChatMessage,
  GoogleChatSpace,
  GoogleChatWebhook,
  GoogleMeetSpace,
  GroundingSource,
  IntelAttachment,
  IntelDepth,
  IntelMessage,
  LanguageFocus,
  LocalChatSpace,
  LocalQuickNote,
  SavedPrefs,
  VoiceOption,
  WorkspaceTab,
} from './types/app';

const VOICES: Array<{ id: VoiceOption; label: string; hint: string }> = [
  { id: 'Kore', label: 'Kore', hint: 'گەرم و ڕوون' },
  { id: 'Zephyr', label: 'Zephyr', hint: 'نەرم و هاوسەنگ' },
  { id: 'Puck', label: 'Puck', hint: 'چالاک و خێرا' },
  { id: 'Charon', label: 'Charon', hint: 'قووڵ و ئارام' },
  { id: 'Fenrir', label: 'Fenrir', hint: 'بەهێز و ئاشکرا' },
];

const QUICK_PROMPTS: Array<{
  title: string;
  prompt: string;
  action?: 'upload';
}> = [
  {
    title: 'توێژینەوە و بەراوردکاری',
    prompt:
      'جیاوازی نێوان Next.js و Vite + React چییە بۆ پڕۆژەیەکی ٢٠٢٦؟ خاڵە بەهێز و لاوازەکان بە خشتە و دەرەنجامی کردەیی ڕوون بکەرەوە.',
  },
  {
    title: 'شیکردنەوەی PDF و وێنە',
    prompt:
      'ئەم فایل یان وێنە هاوپێچکراوە بخوێنەرەوە، زانیارییە ڕاستەوخۆکان لە شیکاریی دەرەکی جیا بکەرەوە و خاڵە گرنگەکان پوخت بکە.',
    action: 'upload',
  },
  {
    title: 'ڕاپۆرت و پلانی ئامادەی PDF',
    prompt:
      'ڕاپۆرتێکی ڕێکخراو و ئامادە بۆ چاپ/PDF بنووسە لەسەر پلانی ٣٠ ڕۆژەی فێربوونی AI بە خشتەی کات و لیستی پشکنین.',
  },
  {
    title: 'سمینار و سلاید-بە-سلاید',
    prompt:
      'سمینارێکی ٧ سلایدی دروست بکە لەسەر «داهاتووی زیرەکی دەستکرد لە خوێندن» لەگەڵ ئامانج، خشتە، تێبینی وتەبێژ و پێشنیاری وێنە.',
  },
  {
    title: 'پڕۆمپتی وێنە و هێڵکاری',
    prompt:
      'هێڵکارییەکی پاک (Diagram) بکێشە کە چۆنیەتی کارکردنی RAG و گەڕانی زانیاری ڕوون بکاتەوە، و پڕۆمپتێکی وردی وێنەشی بۆ دابنێ.',
  },
  {
    title: 'کۆد، دیباگ و تەکنیکی',
    prompt:
      'کۆدێکی پاک و تەندروستی TypeScript بنووسە بۆ Retry بە Exponential Backoff لەگەڵ ڕوونکردنەوەی هەنگاوەکانی تاقیکردنەوە.',
  },
];

const STORAGE_THREADS_KEY = 'saad_intel_threads_v1';
const STORAGE_LEGACY_MESSAGES_KEY = 'saad_intel_messages_v2';
const STORAGE_THEME_KEY = 'saad_theme_v1';
const STORAGE_PREFS_KEY = 'saad_prefs_v3';
const STORAGE_WEBHOOKS_KEY = 'saad_gchat_webhooks_v1';
const STORAGE_LOCAL_CHAT_SPACES_KEY = 'saad_local_chat_spaces_v1';
const STORAGE_QUICK_NOTES_KEY = 'saad_workspace_quick_notes_v1';
const STORAGE_MEET_HISTORY_KEY = 'saad_workspace_meet_rooms_v1';

const SAAD_AGENT_SHORTCUTS: Array<{
  id: string;
  label: string;
  prompt: string;
}> = [
  {
    id: 'gmail',
    label: 'ئیمەیڵەکانی Gmail',
    prompt: 'دوایین ئیمەیڵە گرنگەکانم لە Gmail بهێنە و بە کوردی بۆم پوخت بکە.',
  },
  {
    id: 'tasks',
    label: 'ئەرکەکانی Tasks',
    prompt: 'ئەرکە تەواونەکراوەکانم لە Google Tasks نیشان بدە و پلانێکی خێرام بۆ دابنێ.',
  },
  {
    id: 'meet',
    label: 'ژووری Google Meet',
    prompt: 'ژوورێکی نوێی Google Meet بە ناومەوە ئامادە بکە بۆ کۆبوونەوەی خێرا.',
  },
  {
    id: 'maps',
    label: 'نەخشە لە هەولێر',
    prompt: 'نەخشەی گۆگڵ بکەرەوە و نەخۆشخانە و شوێنە گرنگەکانی هەولێر بدۆزەرەوە.',
  },
];

const DEFAULT_WATCHLIST = ['Kurdistan Tech', 'AI 2026', 'Bitcoin'];

function createDefaultLocalSpaces(): LocalChatSpace[] {
  return [
    {
      id: 'local-main',
      name: 'ژووری سەرەکی · سەعد',
      createdAt: Date.now(),
      messages: [],
    },
  ];
}

function createEmptyThread(): ChatThread {
  const now = Date.now();
  return {
    id: `thread-${now}-${Math.random().toString(36).slice(2, 7)}`,
    title: 'گفتوگۆی نوێ',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

function buildThreadTitle(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'گفتوگۆی نوێ';
  return cleaned.length > 48 ? `${cleaned.slice(0, 48)}…` : cleaned;
}

function loadInitialThreads(): ChatThread[] {
  try {
    const raw = localStorage.getItem(STORAGE_THREADS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ChatThread[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((t) => ({
          ...t,
          messages: Array.isArray(t.messages)
            ? t.messages.map((m) => ({ ...m, isStreaming: false }))
            : [],
        }));
      }
    }
    const legacyRaw =
      localStorage.getItem(STORAGE_LEGACY_MESSAGES_KEY) ||
      localStorage.getItem('saad_chat_messages_v1');
    if (legacyRaw) {
      const legacyMsgs = JSON.parse(legacyRaw) as IntelMessage[];
      if (Array.isArray(legacyMsgs) && legacyMsgs.length > 0) {
        const firstUser = legacyMsgs.find((m) => m.role === 'user');
        const now = Date.now();
        return [
          {
            id: `thread-${now}`,
            title: firstUser ? buildThreadTitle(firstUser.text) : 'گفتوگۆی پێشوو',
            createdAt: legacyMsgs[0]?.timestamp || now,
            updatedAt: legacyMsgs[legacyMsgs.length - 1]?.timestamp || now,
            messages: legacyMsgs.map((m) => ({ ...m, isStreaming: false })),
          },
        ];
      }
    }
  } catch {
    // fallback below
  }
  return [createEmptyThread()];
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('intel');

  const [threads, setThreads] = useState<ChatThread[]>(loadInitialThreads);
  const [activeThreadId, setActiveThreadId] = useState<string>(
    () => threads[0]?.id || ''
  );

  const activeThread = useMemo(() => {
    return threads.find((t) => t.id === activeThreadId) || threads[0];
  }, [threads, activeThreadId]);

  const messages = useMemo(
    () => activeThread?.messages ?? [],
    [activeThread]
  );

  const [prefs, setPrefs] = useState<SavedPrefs>(() => {
    try {
      const v3Raw = localStorage.getItem(STORAGE_PREFS_KEY);
      if (v3Raw) {
        const parsed = JSON.parse(v3Raw) as Partial<SavedPrefs>;
        return {
          voice: parsed.voice || 'Kore',
          mode: parsed.mode || 'fast',
          language: parsed.language || 'auto',
          intelDepth: parsed.intelDepth || 'fast',
          watchlist:
            Array.isArray(parsed.watchlist) && parsed.watchlist.length > 0
              ? parsed.watchlist
              : DEFAULT_WATCHLIST,
        };
      }
      const v2Raw = localStorage.getItem('saad_prefs_v2');
      if (v2Raw) {
        const parsed = JSON.parse(v2Raw) as Partial<SavedPrefs>;
        return {
          voice: parsed.voice || 'Kore',
          mode: parsed.mode || 'fast',
          language: parsed.language || 'auto',
          intelDepth: 'fast',
          watchlist:
            Array.isArray(parsed.watchlist) && parsed.watchlist.length > 0
              ? parsed.watchlist
              : DEFAULT_WATCHLIST,
        };
      }
    } catch {
      // fallback below
    }
    return {
      voice: 'Kore',
      mode: 'fast',
      language: 'auto',
      intelDepth: 'fast',
      watchlist: DEFAULT_WATCHLIST,
    };
  });

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_THEME_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  });

  // Text / Search Intelligence State
  const [inputText, setInputText] = useState('');
  const [urlInputOpen, setUrlInputOpen] = useState(false);
  const [urlInputText, setUrlInputText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<IntelAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [includeChatContext, setIncludeChatContext] = useState(false);
  const [useLiveSearch, setUseLiveSearch] = useState(true);
  const [isSearching, setIsSearching] = useState(false);

  // Live 24kHz Voice State
  const [connectionState, setConnectionState] = useState<
    'idle' | 'connecting' | 'ready' | 'live'
  >('idle');
  const [statusText, setStatusText] = useState('ئامادەیە بۆ گفتوگۆی خێرا و سێرچی ڕاستەوخۆ');
  const [isMuted, setIsMuted] = useState(false);
  const [isModelThinking, setIsModelThinking] = useState(false);

  // Navigation & UI State
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [printingMessageId, setPrintingMessageId] = useState<string | null>(null);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [externalMapTrigger, setExternalMapTrigger] =
    useState<ExternalMapSearchTrigger | null>(null);
  const handledAutoActionIdsRef = useRef<Set<string>>(new Set());

  // Bilingual Dictation (STT) & Read-Aloud (TTS) State
  const [autoSendDictation, setAutoSendDictation] = useState(false);
  const [lastTtsMessageId, setLastTtsMessageId] = useState<string | null>(null);
  const autoSendDictationRef = useRef(false);
  const sendIntelQueryRef = useRef<
    ((overrideText?: string, options?: { useSearchOverride?: boolean }) => Promise<void>) | null
  >(null);

  useEffect(() => {
    autoSendDictationRef.current = autoSendDictation;
  }, [autoSendDictation]);

  const stt = useVoiceToText({
    language: prefs.language,
    onTranscribed: (transcript) => {
      if (autoSendDictationRef.current) {
        void sendIntelQueryRef.current?.(transcript);
        return;
      }
      setInputText((prev) => {
        const trimmedPrev = prev.trimEnd();
        return trimmedPrev ? `${trimmedPrev} ${transcript}` : transcript;
      });
      requestAnimationFrame(() => composerRef.current?.focus());
    },
  });

  const tts = useTextToSpeech();

  const handleSpeakText = useCallback(
    (targetId: string, text: string) => {
      setLastTtsMessageId(targetId);
      void tts.toggleSpeakMessage(targetId, text, prefs.voice, prefs.language);
    },
    [prefs.language, prefs.voice, tts]
  );

  const formatDictationTime = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Google Auth & Google Chat State
  const {
    user,
    accessToken,
    isSigningIn,
    isConnectingChat,
    authError,
    isSignedIn,
    hasChatToken,
    connectGoogleAccount,
    connectGoogleChat,
    disconnectGoogle,
    clearAuthError,
    invalidateToken,
  } = useGoogleAuth();

  const [chatSpaces, setChatSpaces] = useState<GoogleChatSpace[]>([]);
  const [selectedSpace, setSelectedSpace] = useState('');
  const [chatMessages, setChatMessages] = useState<GoogleChatMessage[]>([]);
  const [chatMembers, setChatMembers] = useState<GoogleChatMember[]>([]);
  const [isLoadingSpaces, setIsLoadingSpaces] = useState(false);
  const [isLoadingChatMessages, setIsLoadingChatMessages] = useState(false);
  const [chatError, setChatError] = useState<GoogleChatApiError | Error | null>(null);
  const [chatTurnedOffNotice, setChatTurnedOffNotice] = useState(false);

  const [webhooks, setWebhooks] = useState<GoogleChatWebhook[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_WEBHOOKS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as GoogleChatWebhook[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [selectedWebhookId, setSelectedWebhookId] = useState<string>(
    () => webhooks[0]?.id || ''
  );
  const [webhookMessages, setWebhookMessages] = useState<
    Record<string, GoogleChatMessage[]>
  >({});

  const [localChatSpaces, setLocalChatSpaces] = useState<LocalChatSpace[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_LOCAL_CHAT_SPACES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as LocalChatSpace[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return createDefaultLocalSpaces();
  });
  const [selectedLocalSpaceId, setSelectedLocalSpaceId] = useState<string>(
    () => localChatSpaces[0]?.id || 'local-main'
  );

  // Confirmation Modal State for Google Chat Writes
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [confirmModalText, setConfirmModalText] = useState('');
  const [confirmTargetSpace, setConfirmTargetSpace] = useState('');

  // Audio, Scroll & Stream Refs
  const wsRef = useRef<WebSocket | null>(null);
  const readyRef = useRef(false);
  const connectingRef = useRef(false);
  const isMutedRef = useRef(false);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micProcRef = useRef<ScriptProcessorNode | null>(null);
  const micGainRef = useRef<GainNode | null>(null);
  const playCtxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const curUserMsgIdRef = useRef<string | null>(null);
  const curBotMsgIdRef = useRef<string | null>(null);
  const prefsRef = useRef(prefs);
  const activeThreadIdRef = useRef(activeThreadId);
  const abortControllerRef = useRef<AbortController | null>(null);
  const manualStopRef = useRef(false);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const wsPingTimerRef = useRef<number | null>(null);
  const connectSessionRef = useRef<((withMic: boolean) => Promise<boolean>) | null>(null);

  useEffect(() => {
    activeThreadIdRef.current = activeThread?.id || activeThreadId;
  }, [activeThread, activeThreadId]);

  useEffect(() => {
    prefsRef.current = prefs;
    try {
      localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage errors
    }
  }, [prefs]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  // Persist unlimited threads & messages cleanly (omit large binary attachment payloads from localStorage)
  useEffect(() => {
    try {
      const serializable = threads.map((t) => ({
        ...t,
        messages: t.messages.map((m) => ({
          ...m,
          isStreaming: false,
          generatedImages: undefined,
          attachments: m.attachments?.map((att) => ({
            id: att.id,
            name: att.name,
            mimeType: att.mimeType,
            size: att.size,
            kind: att.kind,
          })),
        })),
      }));
      localStorage.setItem(STORAGE_THREADS_KEY, JSON.stringify(serializable));
    } catch {
      // ignore quota edge case
    }
  }, [threads]);

  const lastMessageText = messages[messages.length - 1]?.text ?? '';

  // Scroll smoothly only when active thread messages update
  useEffect(() => {
    if (messages.length > 0) {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, lastMessageText]);

  // Auto-resize composer textarea cleanly
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 148)}px`;
  }, [inputText]);

  // ---------------------------------------------------------------------------
  // Thread Update Helpers
  // ---------------------------------------------------------------------------
  const updateThreadMessages = useCallback(
    (
      targetThreadId: string,
      updater: (prev: IntelMessage[]) => IntelMessage[]
    ) => {
      setThreads((prev) =>
        prev.map((t) => {
          if (t.id !== targetThreadId) return t;
          const nextMessages = updater(t.messages);
          const firstUser = nextMessages.find((m) => m.role === 'user');
          const nextTitle =
            t.title === 'گفتوگۆی نوێ' && firstUser
              ? buildThreadTitle(firstUser.text)
              : t.title;
          return {
            ...t,
            title: nextTitle,
            updatedAt: Date.now(),
            messages: nextMessages,
          };
        })
      );
    },
    []
  );

  const appendMessageToThread = useCallback(
    (
      role: IntelMessage['role'],
      text: string,
      extra?: Partial<IntelMessage>,
      threadOverride?: string
    ): string => {
      const targetId = threadOverride || activeThreadIdRef.current;
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      updateThreadMessages(targetId, (prev) => [
        ...prev,
        { id, role, text, timestamp: Date.now(), ...extra },
      ]);
      return id;
    },
    [updateThreadMessages]
  );

  const appendDeltaToMessage = useCallback(
    (
      ref: React.MutableRefObject<string | null>,
      role: 'user' | 'bot',
      delta: string,
      mode: 'search' | 'voice'
    ) => {
      const targetThreadId = activeThreadIdRef.current;
      if (!ref.current) {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        ref.current = id;
        updateThreadMessages(targetThreadId, (prev) => [
          ...prev,
          { id, role, text: delta, timestamp: Date.now(), mode },
        ]);
        return;
      }
      const targetMsgId = ref.current;
      updateThreadMessages(targetThreadId, (prev) =>
        prev.map((m) =>
          m.id === targetMsgId ? { ...m, text: m.text + delta } : m
        )
      );
    },
    [updateThreadMessages]
  );

  // ---------------------------------------------------------------------------
  // Google Chat Sync Handlers
  // ---------------------------------------------------------------------------
  const loadSpaces = useCallback(
    async (tokenOverride?: string | null) => {
      const token = tokenOverride ?? accessToken;
      if (!token) return;
      setIsLoadingSpaces(true);
      setChatError(null);
      setChatTurnedOffNotice(false);
      try {
        const list = await fetchChatSpaces(token);
        setChatSpaces(list);
        setSelectedSpace((prev) =>
          prev && list.some((s) => s.name === prev) ? prev : list[0]?.name || ''
        );
      } catch (err: unknown) {
        if (err instanceof GoogleChatApiError && err.isUnauthorized) {
          invalidateToken();
        }
        if (err instanceof GoogleChatApiError && err.isChatTurnedOff) {
          setChatSpaces([]);
          setSelectedSpace('');
          setChatTurnedOffNotice(true);
          setChatError(null);
          return;
        }
        setChatError(
          err instanceof Error
            ? err
            : new Error('نەتوانرا سپەیسەکانی Google Chat بهێنرێت.')
        );
      } finally {
        setIsLoadingSpaces(false);
      }
    },
    [accessToken, invalidateToken]
  );

  const loadSpaceDetails = useCallback(
    async (spaceName: string) => {
      if (!accessToken || !spaceName) return;
      setIsLoadingChatMessages(true);
      setChatError(null);
      try {
        const [msgs, members] = await Promise.all([
          fetchChatMessages(accessToken, spaceName),
          fetchChatMembers(accessToken, spaceName).catch(() => []),
        ]);
        setChatMessages(msgs);
        setChatMembers(members);
      } catch (err: unknown) {
        if (err instanceof GoogleChatApiError && err.isUnauthorized) {
          invalidateToken();
        }
        if (err instanceof GoogleChatApiError && err.isChatTurnedOff) {
          setChatTurnedOffNotice(true);
          setChatError(null);
          return;
        }
        setChatError(
          err instanceof Error
            ? err
            : new Error('نەتوانرا نامەکانی Google Chat بهێنرێت.')
        );
      } finally {
        setIsLoadingChatMessages(false);
      }
    },
    [accessToken, invalidateToken]
  );

  useEffect(() => {
    if (accessToken) {
      void loadSpaces(accessToken);
    } else {
      setChatSpaces([]);
      setChatMessages([]);
      setChatMembers([]);
      setSelectedSpace('');
      setChatTurnedOffNotice(false);
    }
  }, [accessToken, loadSpaces]);

  useEffect(() => {
    if (accessToken && selectedSpace) {
      void loadSpaceDetails(selectedSpace);
    }
  }, [accessToken, selectedSpace, loadSpaceDetails]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_WEBHOOKS_KEY, JSON.stringify(webhooks));
    } catch {
      // ignore storage errors
    }
  }, [webhooks]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_LOCAL_CHAT_SPACES_KEY,
        JSON.stringify(localChatSpaces)
      );
    } catch {
      // ignore storage errors
    }
  }, [localChatSpaces]);

  const handleAddWebhook = useCallback((name: string, url: string) => {
    const newItem: GoogleChatWebhook = {
      id: `wh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      url,
      createdAt: Date.now(),
    };
    setWebhooks((prev) => [newItem, ...prev]);
    setSelectedWebhookId(newItem.id);
    setSelectedSpace('');
    setSelectedLocalSpaceId('');
  }, []);

  const handleRemoveWebhook = useCallback(
    (id: string) => {
      setWebhooks((prev) => {
        const next = prev.filter((w) => w.id !== id);
        if (id === selectedWebhookId) {
          setSelectedWebhookId(next[0]?.id || '');
        }
        return next;
      });
    },
    [selectedWebhookId]
  );

  const handleSelectSpace = useCallback((spaceName: string) => {
    setSelectedSpace(spaceName);
    setSelectedWebhookId('');
    setSelectedLocalSpaceId('');
  }, []);

  const handleSelectWebhook = useCallback((webhookId: string) => {
    setSelectedWebhookId(webhookId);
    setSelectedSpace('');
    setSelectedLocalSpaceId('');
  }, []);

  const handleSelectLocalSpace = useCallback((localId: string) => {
    setSelectedLocalSpaceId(localId);
    setSelectedSpace('');
    setSelectedWebhookId('');
  }, []);

  const handleCreateLocalSpace = useCallback((name: string) => {
    const newRoom: LocalChatSpace = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      createdAt: Date.now(),
      messages: [],
    };
    setLocalChatSpaces((prev) => [newRoom, ...prev]);
    setSelectedLocalSpaceId(newRoom.id);
    setSelectedSpace('');
    setSelectedWebhookId('');
  }, []);

  const handleDeleteLocalSpace = useCallback(
    (localId: string) => {
      setLocalChatSpaces((prev) => {
        const filtered = prev.filter((r) => r.id !== localId);
        const next = filtered.length > 0 ? filtered : createDefaultLocalSpaces();
        if (localId === selectedLocalSpaceId) {
          setSelectedLocalSpaceId(next[0]?.id || '');
        }
        return next;
      });
    },
    [selectedLocalSpaceId]
  );

  const handleSendLocalMessage = useCallback(
    (localId: string, text: string) => {
      const entry: GoogleChatMessage = {
        name: `local-msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sender: {
          displayName: user?.displayName || user?.email || 'Saad',
        },
        createTime: new Date().toISOString(),
        text,
      };
      setLocalChatSpaces((prev) =>
        prev.map((room) =>
          room.id === localId
            ? { ...room, messages: [...room.messages, entry] }
            : room
        )
      );
    },
    [user]
  );

  const handleOpenChatShareModal = (text: string, targetOverride?: string) => {
    setConfirmModalText(text);
    const defaultTarget =
      targetOverride ||
      (hasChatToken && selectedSpace
        ? selectedSpace
        : selectedWebhookId
          ? `webhook:${selectedWebhookId}`
          : hasChatToken && chatSpaces[0]?.name
            ? chatSpaces[0].name
            : webhooks[0]
              ? `webhook:${webhooks[0].id}`
              : localChatSpaces[0]
                ? `local:${selectedLocalSpaceId || localChatSpaces[0].id}`
                : '');
    setConfirmTargetSpace(defaultTarget);
    setConfirmModalOpen(true);
  };

  const handleConfirmedSendToChat = async (
    targetId: string,
    finalText: string
  ) => {
    if (targetId.startsWith('local:')) {
      const localId = targetId.slice('local:'.length);
      handleSendLocalMessage(localId, finalText);
      return;
    }

    if (targetId.startsWith('webhook:')) {
      const whId = targetId.slice('webhook:'.length);
      const wh = webhooks.find((w) => w.id === whId);
      if (!wh) {
        throw new Error('سپەیسی Webhook نەدۆزرایەوە.');
      }
      const created = await sendChatWebhookMessage(wh.url, finalText);
      const localEntry: GoogleChatMessage = {
        name: created.name || `webhook-msg-${Date.now()}`,
        sender: {
          displayName: user?.displayName || user?.email || 'Saad',
        },
        createTime: created.createTime || new Date().toISOString(),
        text: finalText,
      };
      setWebhookMessages((prev) => ({
        ...prev,
        [wh.id]: [...(prev[wh.id] || []), localEntry],
      }));
      return;
    }

    if (!accessToken) {
      throw new Error('پێویستە سەرەتا بە Google Workspace بچیتە ژوورەوە.');
    }
    await sendChatMessage(accessToken, targetId, finalText);
    if (targetId === selectedSpace) {
      await loadSpaceDetails(targetId);
    }
  };

  // ---------------------------------------------------------------------------
  // Live 24kHz Audio Playback & WebSocket Helpers
  // ---------------------------------------------------------------------------
  const ensurePlayCtx = useCallback((): AudioContext => {
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!playCtxRef.current) {
      playCtxRef.current = new AC({ sampleRate: 24000 });
    }
    if (playCtxRef.current.state === 'suspended') {
      void playCtxRef.current.resume();
    }
    return playCtxRef.current;
  }, []);

  const stopPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore already stopped
      }
    }
    activeSourcesRef.current = [];
    nextPlayTimeRef.current = 0;
  }, []);

  const playPcm24k = useCallback(
    (b64: string) => {
      if (isMutedRef.current) return;
      const ctx = ensurePlayCtx();
      const buffer = decodePcm24kToBuffer(ctx, b64);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);
      const startAt = Math.max(ctx.currentTime + 0.02, nextPlayTimeRef.current);
      src.start(startAt);
      nextPlayTimeRef.current = startAt + buffer.duration;
      activeSourcesRef.current.push(src);
      src.onended = () => {
        activeSourcesRef.current = activeSourcesRef.current.filter(
          (item) => item !== src
        );
      };
    },
    [ensurePlayCtx]
  );

  const stopLive = useCallback(
    (fromClose = false) => {
      if (!fromClose) {
        manualStopRef.current = true;
      }
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsPingTimerRef.current !== null) {
        window.clearInterval(wsPingTimerRef.current);
        wsPingTimerRef.current = null;
      }
      reconnectAttemptRef.current = 0;
      readyRef.current = false;
      connectingRef.current = false;
      setIsModelThinking(false);

      if (micProcRef.current) {
        micProcRef.current.disconnect();
        micProcRef.current = null;
      }
      if (micGainRef.current) {
        micGainRef.current.disconnect();
        micGainRef.current = null;
      }
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
      }
      if (micCtxRef.current) {
        micCtxRef.current.close().catch(() => {});
        micCtxRef.current = null;
      }

      if (!fromClose && wsRef.current) {
        try {
          wsRef.current.close(1000);
        } catch {
          // ignore
        }
      }
      wsRef.current = null;

      stopPlayback();
      if (ringRef.current) {
        ringRef.current.style.transform = 'scale(1)';
      }

      setConnectionState('idle');
      setStatusText('ئامادەیە بۆ گفتوگۆی خێرا و سێرچی ڕاستەوخۆ');
      curUserMsgIdRef.current = null;
      curBotMsgIdRef.current = null;
    },
    [stopPlayback]
  );

  useEffect(() => {
    return () => {
      stopLive();
      abortControllerRef.current?.abort();
    };
  }, [stopLive]);

  const connectSession = useCallback(
    (withMic: boolean): Promise<boolean> => {
      if (wsRef.current && readyRef.current) {
        return Promise.resolve(true);
      }

      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }

      connectingRef.current = true;
      setConnectionState('connecting');
      setStatusText('پەیوەندی دەنگی دەبەسترێت…');

      return new Promise((resolve) => {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = `${protocol}//${window.location.host}/api/live`;
        const ws = new WebSocket(url);
        wsRef.current = ws;

        let resolved = false;
        const finish = (ok: boolean) => {
          if (!resolved) {
            resolved = true;
            resolve(ok);
          }
        };

        ws.onopen = () => {
          if (wsPingTimerRef.current !== null) {
            window.clearInterval(wsPingTimerRef.current);
          }
          wsPingTimerRef.current = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              try {
                ws.send(JSON.stringify({ type: 'ping' }));
              } catch {
                // ignore
              }
            }
          }, 25_000);

          const currentPrefs = prefsRef.current;
          ws.send(
            JSON.stringify({
              type: 'setup',
              voice: currentPrefs.voice,
              mode: currentPrefs.mode,
              language: currentPrefs.language,
            })
          );
        };

        ws.onmessage = (ev) => {
          let payload: {
            type: string;
            data?: string;
            text?: string;
            message?: string;
            status?: string;
          };
          try {
            payload = JSON.parse(String(ev.data));
          } catch {
            return;
          }

          if (payload.type === 'pong') {
            return;
          }

          if (payload.type === 'reconnecting') {
            readyRef.current = false;
            setConnectionState('connecting');
            setStatusText('پەیوەندی دەنگی نوێ دەکرێتەوە…');
            return;
          }

          if (payload.type === 'ready') {
            reconnectAttemptRef.current = 0;
            readyRef.current = true;
            connectingRef.current = false;
            const micActive = withMic || Boolean(micStreamRef.current);
            if (micActive) {
              setConnectionState('live');
              setStatusText('ڕاستەوخۆ گوێم لێتە… قسە بکە');
            } else {
              setConnectionState('ready');
              setStatusText('گفتوگۆی دەنگی ئامادەیە');
            }
            finish(true);
            return;
          }

          if (payload.type === 'interrupted') {
            stopPlayback();
            curBotMsgIdRef.current = null;
            return;
          }

          if (payload.type === 'inputTranscript' && payload.text) {
            appendDeltaToMessage(curUserMsgIdRef, 'user', payload.text, 'voice');
            return;
          }

          if (payload.type === 'outputTranscript' && payload.text) {
            appendDeltaToMessage(curBotMsgIdRef, 'bot', payload.text, 'voice');
            return;
          }

          if (payload.type === 'audio' && payload.data) {
            playPcm24k(payload.data);
            return;
          }

          if (payload.type === 'interactionStatus') {
            setIsModelThinking(payload.status === 'IN_PROGRESS');
            return;
          }

          if (payload.type === 'turnComplete') {
            curUserMsgIdRef.current = null;
            curBotMsgIdRef.current = null;
            setIsModelThinking(false);
            return;
          }

          if (payload.type === 'error') {
            appendMessageToThread(
              'err',
              payload.message || 'هەڵەیەک لە پەیوەندیدا ڕوویدا.'
            );
            manualStopRef.current = true;
            stopLive(true);
            finish(false);
            return;
          }

          if (payload.type === 'closed') {
            if (!manualStopRef.current && micStreamRef.current) {
              try {
                ws.close(4000, 'reconnecting');
              } catch {
                // ignore
              }
              finish(false);
              return;
            }
            stopLive(true);
            finish(false);
          }
        };

        ws.onerror = () => {
          connectingRef.current = false;
          if (!manualStopRef.current && micStreamRef.current && reconnectAttemptRef.current < 6) {
            return;
          }
          appendMessageToThread(
            'err',
            'پەیوەندی بە سێرڤەرەوە سەرکەوتوو نەبوو. ئینتەرنێتەکەت بپشکنە و دووبارە هەوڵبدەرەوە.'
          );
          manualStopRef.current = true;
          stopLive(true);
          finish(false);
        };

        ws.onclose = (e) => {
          if (wsPingTimerRef.current !== null) {
            window.clearInterval(wsPingTimerRef.current);
            wsPingTimerRef.current = null;
          }
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          readyRef.current = false;
          connectingRef.current = false;

          if (
            !manualStopRef.current &&
            micStreamRef.current &&
            e.code !== 1000 &&
            reconnectAttemptRef.current < 6
          ) {
            reconnectAttemptRef.current += 1;
            const delayMs = Math.min(500 * reconnectAttemptRef.current, 2500);
            setConnectionState('connecting');
            setStatusText('پەیوەندی دەنگی نوێ دەکرێتەوە…');
            reconnectTimerRef.current = window.setTimeout(() => {
              reconnectTimerRef.current = null;
              if (!manualStopRef.current && micStreamRef.current) {
                void connectSessionRef.current?.(true);
              }
            }, delayMs);
            finish(false);
            return;
          }

          if (e.code !== 1000 && !resolved && !manualStopRef.current) {
            appendMessageToThread(
              'err',
              `پەیوەندی داخرا (${e.code}${e.reason ? `: ${e.reason}` : ''})`
            );
          }
          manualStopRef.current = true;
          stopLive(true);
          finish(false);
        };
      });
    },
    [appendDeltaToMessage, appendMessageToThread, playPcm24k, stopLive]
  );

  useEffect(() => {
    connectSessionRef.current = connectSession;
  }, [connectSession]);

  const handleToggleMic = async () => {
    tts.stopSpeech();
    if (stt.status === 'recording') {
      stt.cancelRecording();
    }
    if (
      wsRef.current ||
      micStreamRef.current ||
      connectingRef.current ||
      connectionState === 'live'
    ) {
      stopLive();
      return;
    }

    manualStopRef.current = false;
    reconnectAttemptRef.current = 0;

    if (!navigator.mediaDevices?.getUserMedia) {
      appendMessageToThread(
        'err',
        'مایکرۆفۆن لەم وێبگەڕەدا بەردەست نییە. دڵنیابە پەڕەکە بە HTTPS کراوەتەوە.'
      );
      return;
    }

    ensurePlayCtx();
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const micCtx = new AC();
    micCtxRef.current = micCtx;
    if (micCtx.state === 'suspended') {
      await micCtx.resume();
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err: unknown) {
      stopLive();
      const errName = err instanceof Error ? err.name : 'PermissionDenied';
      appendMessageToThread(
        'err',
        `ڕێگە بە مایکرۆفۆن نەدرا (${errName}). لە ڕێکخستنی وێبگەڕەکەت ڕێگە بە مایک بدە.`
      );
      return;
    }

    micStreamRef.current = stream;
    const src = micCtx.createMediaStreamSource(stream);
    const proc = micCtx.createScriptProcessor(4096, 1, 1);
    const gain = micCtx.createGain();
    gain.gain.value = 0;

    micProcRef.current = proc;
    micGainRef.current = gain;

    proc.onaudioprocess = (e) => {
      const input = e.inputBuffer.getChannelData(0);
      let sum = 0;
      for (let i = 0; i < input.length; i++) {
        sum += input[i] * input[i];
      }
      const level = Math.min(Math.sqrt(sum / input.length) * 6, 1);
      if (ringRef.current) {
        ringRef.current.style.transform = `scale(${1 + level * 0.48})`;
      }

      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || !readyRef.current) return;

      const pcm16k = downsampleTo16k(input, micCtx.sampleRate);
      ws.send(
        JSON.stringify({
          type: 'audio',
          data: floatToPcm16Base64(pcm16k),
        })
      );
    };

    src.connect(proc);
    proc.connect(gain);
    gain.connect(micCtx.destination);

    await connectSession(true);
  };

  // ---------------------------------------------------------------------------
  // Multimodal File & Image Attachments + Streaming Ask
  // ---------------------------------------------------------------------------
  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('نەتوانرا فایلەکە بخوێنرێتەوە.'));
      reader.readAsDataURL(file);
    });

  const handleFilesSelected = useCallback(
    async (fileList: FileList | File[]) => {
      setAttachmentError(null);
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const remainingSlots = Math.max(0, 4 - pendingAttachments.length);
      if (remainingSlots === 0) {
        setAttachmentError('لە یەک کاتدا زۆرترین ڕێژە ٤ فایل یان وێنەیە.');
        return;
      }

      const added: IntelAttachment[] = [];
      for (const file of files.slice(0, remainingSlots)) {
        if (file.size > 15 * 1024 * 1024) {
          setAttachmentError(`قەبارەی «${file.name}» لە 15MB گەورەترە.`);
          continue;
        }
        const mime = (file.type || '').toLowerCase();
        const isImage =
          mime === 'image/png' ||
          mime === 'image/jpeg' ||
          mime === 'image/jpg' ||
          mime === 'image/webp' ||
          mime.startsWith('image/');
        const isPdf =
          mime === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        const isTextLike =
          mime.startsWith('text/') ||
          mime === 'application/json' ||
          /\.(txt|md|csv|json|ts|tsx|js|jsx|py|html|css|xml|yaml|yml)$/i.test(
            file.name
          );

        if (!isImage && !isPdf && !isTextLike) {
          setAttachmentError(
            `فۆرماتی «${file.name}» پشتگیری ناکرێت. (تەنها PNG، JPG، WEBP، PDF یان فایلی دەق)`
          );
          continue;
        }

        try {
          if (isTextLike && !isPdf && !isImage) {
            const textContent = await file.text();
            added.push({
              id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: file.name,
              mimeType: mime || 'text/plain',
              size: file.size,
              kind: 'text',
              textContent: textContent.slice(0, 80_000),
            });
          } else {
            const dataUrl = await readFileAsDataUrl(file);
            const commaIdx = dataUrl.indexOf(',');
            const base64 = commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : '';
            if (!base64) continue;
            added.push({
              id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: file.name,
              mimeType: isPdf ? 'application/pdf' : mime || 'image/png',
              size: file.size,
              kind: isPdf ? 'pdf' : 'image',
              data: base64,
              previewUrl: isImage ? dataUrl : undefined,
            });
          }
        } catch {
          setAttachmentError(`نەتوانرا فایلی «${file.name}» بخوێنرێتەوە.`);
        }
      }

      if (added.length > 0) {
        setPendingAttachments((prev) => [...prev, ...added].slice(0, 4));
      }
    },
    [pendingAttachments.length]
  );

  const handleRemovePendingAttachment = useCallback((id: string) => {
    setPendingAttachments((prev) => prev.filter((a) => a.id !== id));
    setAttachmentError(null);
  }, []);

  const handleDownloadGeneratedImage = (img: GeneratedImage) => {
    const ext = img.mimeType?.includes('jpeg')
      ? 'jpg'
      : img.mimeType?.includes('webp')
        ? 'webp'
        : 'png';
    const a = document.createElement('a');
    a.href = img.url;
    a.download = `saad-image-${Date.now()}.${ext}`;
    a.click();
  };

  const handleGenerateImage = async (overridePrompt?: string) => {
    if (isSearching) return;
    const rawPrompt = (overridePrompt ?? inputText).trim();
    const attachedImage = overridePrompt
      ? undefined
      : pendingAttachments.find((a) => a.kind === 'image' && a.data);

    if (!rawPrompt && !attachedImage) {
      setAttachmentError(
        'تکایە وەسفی ئەو وێنەیە بنووسە کە دەتەوێت دروستی بکەیت، یان وێنەیەک هاوپێچ بکە بۆ دەستکاریکردن.'
      );
      composerRef.current?.focus();
      return;
    }

    const effectivePrompt =
      rawPrompt || 'ئەم وێنەیە بە جوانی و وردەکاریی زیاتر ڕێک بخەرەوە و باشتر بکە.';
    const targetThreadId = activeThread?.id || activeThreadId;

    if (!overridePrompt) {
      setInputText('');
      setPendingAttachments([]);
      setAttachmentError(null);
    }

    appendMessageToThread(
      'user',
      attachedImage
        ? rawPrompt || 'دەستکاریکردنی ئەم وێنەیە'
        : effectivePrompt,
      {
        mode: 'image',
        attachments: attachedImage ? [attachedImage] : undefined,
      },
      targetThreadId
    );

    const botMsgId = appendMessageToThread(
      'bot',
      '',
      {
        mode: 'image',
        isStreaming: true,
      },
      targetThreadId
    );

    setIsSearching(true);
    setStatusText(
      attachedImage ? 'دەستکاریکردنی وێنەکە…' : 'دروستکردنی وێنە…'
    );

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await fetch('/api/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          prompt: effectivePrompt,
          image: attachedImage
            ? {
                name: attachedImage.name,
                mimeType: attachedImage.mimeType,
                data: attachedImage.data,
              }
            : undefined,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        imageUrl?: string;
        mimeType?: string;
        images?: Array<{ url: string; mimeType?: string }>;
        text?: string;
        error?: string;
        detail?: string;
        isRateLimit?: boolean;
        isUnavailable?: boolean;
      };

      if (!response.ok || (!payload.imageUrl && (!payload.images || payload.images.length === 0))) {
        const errObj = new Error(
          payload.error || 'نەتوانرا وێنەکە دروست بکرێت. تکایە دووبارە هەوڵبدەرەوە.'
        ) as Error & {
          detail?: string;
          isRateLimit?: boolean;
          isUnavailable?: boolean;
        };
        errObj.detail = payload.detail;
        errObj.isRateLimit = Boolean(payload.isRateLimit || response.status === 429);
        errObj.isUnavailable = Boolean(payload.isUnavailable || response.status === 503);
        throw errObj;
      }

      const imgs: GeneratedImage[] =
        payload.images && payload.images.length > 0
          ? payload.images.map((item, idx) => ({
              id: `gimg-${Date.now()}-${idx}`,
              url: item.url,
              mimeType: item.mimeType || 'image/png',
              prompt: effectivePrompt,
            }))
          : [
              {
                id: `gimg-${Date.now()}`,
                url: payload.imageUrl || '',
                mimeType: payload.mimeType || 'image/png',
                prompt: effectivePrompt,
              },
            ];

      updateThreadMessages(targetThreadId, (prev) =>
        prev.map((m) =>
          m.id === botMsgId
            ? {
                ...m,
                text: payload.text || 'وێنەکە بە سەرکەوتوویی ئامادە کرا.',
                generatedImages: imgs,
                isStreaming: false,
              }
            : m
        )
      );
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError') {
        updateThreadMessages(targetThreadId, (prev) =>
          prev.map((m) =>
            m.id === botMsgId
              ? {
                  ...m,
                  isStreaming: false,
                  text: m.text || 'دروستکردنی وێنەکە وەستێنرا.',
                }
              : m
          )
        );
        return;
      }
      const typedErr = err as Error & {
        detail?: string;
        isRateLimit?: boolean;
        isUnavailable?: boolean;
      };
      updateThreadMessages(targetThreadId, (prev) =>
        prev.map((m) =>
          m.id === botMsgId
            ? {
                ...m,
                role: 'err',
                text:
                  typedErr.message ||
                  'هەڵەیەک لە دروستکردنی وێنەدا ڕوویدا.',
                errorDetail: typedErr.detail,
                isRateLimit: Boolean(typedErr.isRateLimit),
                isUnavailable: Boolean(typedErr.isUnavailable),
                isStreaming: false,
                retryQuery: attachedImage ? undefined : effectivePrompt,
                retryAction: attachedImage ? undefined : 'image',
              }
            : m
        )
      );
    } finally {
      setIsSearching(false);
      abortControllerRef.current = null;
      setStatusText('ئامادەیە بۆ گفتوگۆی خێرا و سێرچی ڕاستەوخۆ');
    }
  };

  const sendIntelQuery = async (
    overrideText?: string,
    options?: { useSearchOverride?: boolean }
  ) => {
    const rawQuery = (overrideText ?? inputText).trim();
    const attachmentsToSend = overrideText ? [] : pendingAttachments;
    if ((!rawQuery && attachmentsToSend.length === 0) || isSearching) return;

    const query =
      rawQuery ||
      'ئەم فایل یان وێنە هاوپێچکراوە بە وردی شیکار بکە و خاڵە گرنگەکان بە کوردی سۆرانی ڕوون بکەرەوە.';

    const targetThreadId = activeThread?.id || activeThreadId;
    const effectiveUseSearch =
      options?.useSearchOverride !== undefined
        ? options.useSearchOverride
        : useLiveSearch;

    if (
      connectionState === 'live' &&
      wsRef.current &&
      readyRef.current &&
      attachmentsToSend.length === 0
    ) {
      if (!overrideText) setInputText('');
      curUserMsgIdRef.current = null;
      curBotMsgIdRef.current = null;
      appendMessageToThread('user', query, { mode: 'voice' }, targetThreadId);
      wsRef.current.send(JSON.stringify({ type: 'text', text: query }));
      return;
    }

    const parsedUrls = urlInputText
      .split(/[\s,]+/)
      .map((u) => u.trim())
      .filter((u) => /^https?:\/\//i.test(u));

    if (!overrideText) {
      setInputText('');
      setPendingAttachments([]);
      setAttachmentError(null);
    }
    setUrlInputText('');
    setUrlInputOpen(false);

    // Send up to 48 recent turns so long unlimited chats keep sharp memory
    const historyForModel = messages
      .filter((m) => m.role === 'user' || m.role === 'bot')
      .slice(-48)
      .map((m) => ({
        role: m.role === 'user' ? ('user' as const) : ('model' as const),
        text: m.text,
      }));

    appendMessageToThread(
      'user',
      query,
      {
        mode: 'search',
        attachedUrls: parsedUrls.length > 0 ? parsedUrls : undefined,
        attachments: attachmentsToSend.length > 0 ? attachmentsToSend : undefined,
      },
      targetThreadId
    );

    const chatContextSummary =
      includeChatContext && chatMessages.length > 0
        ? chatMessages
            .slice(-15)
            .map(
              (m) =>
                `[${m.sender?.displayName || 'User'}]: ${m.text || m.formattedText || ''}`
            )
            .join('\n')
        : '';

    const isSingleBinaryFile =
      attachmentsToSend.length === 1 &&
      (attachmentsToSend[0].kind === 'image' || attachmentsToSend[0].kind === 'pdf') &&
      Boolean(attachmentsToSend[0].data) &&
      parsedUrls.length === 0 &&
      !chatContextSummary;

    const botMsgId = appendMessageToThread(
      'bot',
      '',
      {
        mode: isSingleBinaryFile ? 'file' : 'search',
        isStreaming: true,
      },
      targetThreadId
    );

    setIsSearching(true);
    setStatusText(
      attachmentsToSend.length > 0
        ? 'شیکردنەوەی فایل/وێنە و ئامادەکردنی وەڵام…'
        : effectiveUseSearch
          ? 'گەڕانی خێرا و ئامادەکردنی وەڵام…'
          : 'ئامادەکردنی وەڵامی خێرا…'
    );

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let capturedDetail: string | undefined;
    let capturedIsRateLimit = false;
    let capturedIsUnavailable = false;

    try {
      if (isSingleBinaryFile) {
        const singleFile = attachmentsToSend[0];
        const fileRes = await fetch('/api/ask-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            question: rawQuery,
            language: prefs.language,
            file: {
              name: singleFile.name,
              mimeType: singleFile.mimeType,
              data: singleFile.data,
            },
          }),
        });

        const filePayload = (await fileRes.json().catch(() => ({}))) as {
          text?: string;
          error?: string;
          detail?: string;
          isRateLimit?: boolean;
          isUnavailable?: boolean;
        };

        if (!fileRes.ok || !filePayload.text) {
          capturedDetail = filePayload.detail;
          capturedIsRateLimit = Boolean(
            filePayload.isRateLimit || fileRes.status === 429
          );
          capturedIsUnavailable = Boolean(
            filePayload.isUnavailable || fileRes.status === 503
          );
          throw new Error(
            filePayload.error || 'نەتوانرا فایلەکە شیکار بکرێت. تکایە دووبارە هەوڵبدەرەوە.'
          );
        }

        updateThreadMessages(targetThreadId, (prev) =>
          prev.map((m) =>
            m.id === botMsgId
              ? {
                  ...m,
                  text: filePayload.text || '',
                  isStreaming: false,
                }
              : m
          )
        );
        return;
      }

      const readQuickNotesSnapshot = (): LocalQuickNote[] => {
        try {
          const raw = localStorage.getItem(STORAGE_QUICK_NOTES_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as LocalQuickNote[];
            if (Array.isArray(parsed)) return parsed.slice(0, 30);
          }
        } catch {
          // ignore storage error
        }
        return [];
      };

      const response = await fetch('/api/intel/ask', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        signal: controller.signal,
        body: JSON.stringify({
          query,
          history: historyForModel,
          language: prefs.language,
          depth: prefs.intelDepth,
          urls: parsedUrls,
          attachments: attachmentsToSend.map((att) => ({
            name: att.name,
            mimeType: att.mimeType,
            kind: att.kind,
            data: att.data,
            textContent: att.textContent,
          })),
          chatContext: chatContextSummary,
          useSearch: effectiveUseSearch,
          userProfile: {
            name: user?.displayName || 'سعد (Saad)',
            email: user?.email || '1999saad3445@gmail.com',
          },
          workspaceSnapshot: {
            connected: Boolean(accessToken),
            spaces: chatSpaces.map((s) => ({
              name: s.name,
              displayName: s.displayName || s.name,
            })),
            webhooks: webhooks.map((w) => ({ id: w.id, name: w.name })),
            localSpaces: localChatSpaces.map((l) => ({ id: l.id, name: l.name })),
            quickNotes: readQuickNotesSnapshot(),
          },
        }),
      });

      if (!response.ok || !response.body) {
        const errPayload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errPayload.error || 'پەیوەندی بە خزمەتگوزاری زیرەکی ڕاستەوخۆ سەرکەوتوو نەبوو.'
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventType = 'message';
          let dataStr = '';

          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventType = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataStr += line.slice(5).trim();
            }
          }

          if (!dataStr) continue;
          const payload = JSON.parse(dataStr) as {
            id?: string;
            title?: string;
            svg?: string;
            aspectRatio?: string;
            caption?: string;
            text?: string;
            message?: string;
            detail?: string;
            status?: number | AgentActionProposal['status'];
            isRateLimit?: boolean;
            isUnavailable?: boolean;
            sources?: GroundingSource[];
            searchQueries?: string[];
            kind?: AgentActionProposal['kind'];
            summary?: string;
            requiresApproval?: boolean;
            requiresWorkspaceAuth?: boolean;
            payload?: Record<string, string>;
          };

          if (eventType === 'visual' && payload.svg) {
            const newVisual: GeneratedVisual = {
              id: payload.id || `vis-${Date.now()}`,
              title: payload.title || 'هێڵکاری',
              svg: payload.svg,
              aspectRatio: payload.aspectRatio,
              caption: payload.caption,
            };
            updateThreadMessages(targetThreadId, (prev) =>
              prev.map((m) =>
                m.id === botMsgId
                  ? { ...m, visuals: [...(m.visuals || []), newVisual] }
                  : m
              )
            );
          } else if (eventType === 'agent_action' && payload.kind) {
            const incomingAction: AgentActionProposal = {
              id: payload.id || `act-${Date.now()}`,
              kind: payload.kind,
              title: payload.title || 'کرداری یاریدەدەر',
              summary: payload.summary || '',
              requiresApproval: Boolean(payload.requiresApproval),
              requiresWorkspaceAuth: Boolean(payload.requiresWorkspaceAuth),
              payload: payload.payload || {},
              status: 'pending',
            };
            updateThreadMessages(targetThreadId, (prev) =>
              prev.map((m) => {
                if (m.id !== botMsgId) return m;
                const existing = m.agentActions || [];
                if (existing.some((a) => a.id === incomingAction.id)) return m;
                return { ...m, agentActions: [...existing, incomingAction] };
              })
            );
            if (
              incomingAction.kind === 'note_save' ||
              incomingAction.kind === 'image_generate'
            ) {
              void handleAutoLocalAction(targetThreadId, botMsgId, incomingAction);
            }
          } else if (eventType === 'auth_required') {
            updateThreadMessages(targetThreadId, (prev) =>
              prev.map((m) =>
                m.id === botMsgId ? { ...m, authPromptRequired: true } : m
              )
            );
          } else if (eventType === 'delta' && payload.text) {
            updateThreadMessages(targetThreadId, (prev) =>
              prev.map((m) =>
                m.id === botMsgId ? { ...m, text: m.text + payload.text } : m
              )
            );
          } else if (eventType === 'done') {
            updateThreadMessages(targetThreadId, (prev) =>
              prev.map((m) =>
                m.id === botMsgId
                  ? {
                      ...m,
                      isStreaming: false,
                      sources: payload.sources ?? [],
                      searchQueries: payload.searchQueries ?? [],
                    }
                  : m
              )
            );
          } else if (eventType === 'error') {
            capturedDetail = payload.detail;
            capturedIsRateLimit = Boolean(
              payload.isRateLimit || payload.status === 429
            );
            capturedIsUnavailable = Boolean(
              payload.isUnavailable || payload.status === 503
            );
            throw new Error(payload.message || 'هەڵەیەک ڕوویدا.');
          }
        }
      }

      updateThreadMessages(targetThreadId, (prev) =>
        prev.map((m) => (m.id === botMsgId ? { ...m, isStreaming: false } : m))
      );
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError') {
        updateThreadMessages(targetThreadId, (prev) =>
          prev.map((m) =>
            m.id === botMsgId
              ? {
                  ...m,
                  isStreaming: false,
                  text: m.text || 'وەڵامدانەوە وەستێنرا.',
                }
              : m
          )
        );
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'هەڵەیەک لە گەڕانی ڕاستەوخۆدا ڕوویدا.';
      updateThreadMessages(targetThreadId, (prev) =>
        prev.map((m) =>
          m.id === botMsgId
            ? {
                ...m,
                role: 'err',
                text: msg,
                isStreaming: false,
                isRateLimit: capturedIsRateLimit || msg.includes('429'),
                isUnavailable: capturedIsUnavailable || msg.includes('503'),
                retryQuery: query,
                errorDetail: capturedDetail,
                usedSearch: effectiveUseSearch,
              }
            : m
        )
      );
    } finally {
      setIsSearching(false);
      abortControllerRef.current = null;
      setStatusText('ئامادەیە بۆ گفتوگۆی خێرا و سێرچی ڕاستەوخۆ');
    }
  };

  const handleStopGenerating = () => {
    abortControllerRef.current?.abort();
  };

  // ---------------------------------------------------------------------------
  // Gemini Direct Agent Execution & Approval Card Helpers
  // ---------------------------------------------------------------------------
  const updateAgentActionState = useCallback(
    (
      targetThreadId: string,
      msgId: string,
      actionId: string,
      patch: Partial<AgentActionProposal>
    ) => {
      updateThreadMessages(targetThreadId, (prev) =>
        prev.map((m) => {
          if (m.id !== msgId || !m.agentActions) return m;
          return {
            ...m,
            agentActions: m.agentActions.map((act) =>
              act.id === actionId ? { ...act, ...patch } : act
            ),
          };
        })
      );
    },
    [updateThreadMessages]
  );

  const saveQuickNoteToStorage = (title: string, content: string) => {
    const newNote: LocalQuickNote = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim() || 'تێبینیی سەعد',
      content: content.trim(),
      updatedAt: Date.now(),
    };
    try {
      const raw = localStorage.getItem(STORAGE_QUICK_NOTES_KEY);
      const existing = raw ? (JSON.parse(raw) as LocalQuickNote[]) : [];
      const next = [newNote, ...(Array.isArray(existing) ? existing : [])];
      localStorage.setItem(STORAGE_QUICK_NOTES_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    return newNote;
  };

  const appendMeetHistoryToStorage = (space: GoogleMeetSpace) => {
    try {
      const raw = localStorage.getItem(STORAGE_MEET_HISTORY_KEY);
      const existing = raw ? (JSON.parse(raw) as GoogleMeetSpace[]) : [];
      const next = [space, ...(Array.isArray(existing) ? existing : [])].slice(0, 20);
      localStorage.setItem(STORAGE_MEET_HISTORY_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const generateAgentImageIntoMessage = async (
    targetThreadId: string,
    msgId: string,
    actionId: string,
    prompt: string
  ) => {
    updateAgentActionState(targetThreadId, msgId, actionId, {
      status: 'running',
      errorText: undefined,
    });
    try {
      const res = await fetch('/api/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        imageUrl?: string;
        mimeType?: string;
        images?: Array<{ url: string; mimeType?: string }>;
        error?: string;
      };
      if (
        !res.ok ||
        (!payload.imageUrl && (!payload.images || payload.images.length === 0))
      ) {
        throw new Error(payload.error || 'دروستکردنی وێنە سەرکەوتوو نەبوو.');
      }
      const imgs: GeneratedImage[] =
        payload.images && payload.images.length > 0
          ? payload.images.map((item, idx) => ({
              id: `gimg-${Date.now()}-${idx}`,
              url: item.url,
              mimeType: item.mimeType || 'image/png',
              prompt,
            }))
          : [
              {
                id: `gimg-${Date.now()}`,
                url: payload.imageUrl || '',
                mimeType: payload.mimeType || 'image/png',
                prompt,
              },
            ];

      updateThreadMessages(targetThreadId, (prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                generatedImages: [...(m.generatedImages || []), ...imgs],
              }
            : m
        )
      );
      updateAgentActionState(targetThreadId, msgId, actionId, {
        status: 'done',
        resultText: 'وێنەکە دروست کرا و لە وەڵامەکەدا دانرا.',
      });
    } catch (err: unknown) {
      updateAgentActionState(targetThreadId, msgId, actionId, {
        status: 'error',
        errorText:
          err instanceof Error ? err.message : 'هەڵە لە دروستکردنی وێنەدا.',
      });
    }
  };

  const handleAutoLocalAction = async (
    targetThreadId: string,
    msgId: string,
    action: AgentActionProposal
  ) => {
    if (handledAutoActionIdsRef.current.has(action.id)) return;
    handledAutoActionIdsRef.current.add(action.id);

    if (action.kind === 'note_save') {
      saveQuickNoteToStorage(
        action.payload.title || 'تێبینیی سەعد',
        action.payload.content || action.summary
      );
      updateAgentActionState(targetThreadId, msgId, action.id, {
        status: 'done',
        resultText: 'لە تێبینییە خێراکانی سەعد پاشەکەوت کرا.',
      });
      return;
    }

    if (action.kind === 'image_generate') {
      await generateAgentImageIntoMessage(
        targetThreadId,
        msgId,
        action.id,
        action.payload.prompt || action.summary
      );
    }
  };

  const handleExecuteAgentAction = async (
    targetThreadId: string,
    msgId: string,
    action: AgentActionProposal
  ) => {
    if (action.kind === 'maps_open') {
      const q = (action.payload.query || action.summary).trim();
      setExternalMapTrigger({ id: `${action.id}-${Date.now()}`, query: q });
      setActiveTab('maps');
      updateAgentActionState(targetThreadId, msgId, action.id, {
        status: 'done',
        resultText: `نەخشەی گۆگڵ کرایەوە بۆ: ${q}`,
      });
      return;
    }

    if (action.kind === 'note_save') {
      saveQuickNoteToStorage(
        action.payload.title || 'تێبینیی سەعد',
        action.payload.content || action.summary
      );
      updateAgentActionState(targetThreadId, msgId, action.id, {
        status: 'done',
        resultText: 'لە تێبینییە خێراکان پاشەکەوت کرا.',
      });
      return;
    }

    if (action.kind === 'image_generate') {
      await generateAgentImageIntoMessage(
        targetThreadId,
        msgId,
        action.id,
        action.payload.prompt || action.summary
      );
      return;
    }

    if (action.requiresWorkspaceAuth !== false && !accessToken) {
      updateThreadMessages(targetThreadId, (prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, authPromptRequired: true } : m
        )
      );
      updateAgentActionState(targetThreadId, msgId, action.id, {
        status: 'error',
        errorText:
          'تکایە سەرەتا هەژماری Google (سعد) ببەستەرەوە بۆ جێبەجێکردنی ئەم کردارە.',
      });
      return;
    }

    updateAgentActionState(targetThreadId, msgId, action.id, {
      status: 'running',
      errorText: undefined,
    });

    try {
      if (action.kind === 'gmail_send') {
        await sendGmailMessage(
          accessToken!,
          action.payload.to || '',
          action.payload.subject || 'پەیام لە سعد',
          action.payload.body || ''
        );
        updateAgentActionState(targetThreadId, msgId, action.id, {
          status: 'done',
          resultText: `ئیمەیڵەکە بە ناوی سعد بۆ ${action.payload.to} نێردرا.`,
        });
        return;
      }

      if (action.kind === 'gmail_trash') {
        await trashGmailMessage(accessToken!, action.payload.messageId || '');
        updateAgentActionState(targetThreadId, msgId, action.id, {
          status: 'done',
          resultText: 'ئیمەیڵەکە گواسترایەوە بۆ سەتڵی خاشاک.',
        });
        return;
      }

      if (action.kind === 'meet_create') {
        const space = await createGoogleMeetSpace(accessToken!);
        appendMeetHistoryToStorage(space);
        updateAgentActionState(targetThreadId, msgId, action.id, {
          status: 'done',
          resultText: space.meetingCode
            ? `ژووری کۆبوونەوەی Google Meet دروست کرا (کۆد: ${space.meetingCode})`
            : 'ژووری Google Meet دروست کرا.',
          resultUrl: space.meetingUri,
        });
        return;
      }

      if (action.kind === 'task_create') {
        let listId = action.payload.taskListId || '';
        if (!listId) {
          const lists = await listGoogleTaskLists(accessToken!);
          listId = lists[0]?.id || '@default';
        }
        await createGoogleTask(
          accessToken!,
          listId,
          action.payload.title || action.summary,
          action.payload.notes
        );
        updateAgentActionState(targetThreadId, msgId, action.id, {
          status: 'done',
          resultText: `ئەرکی «${action.payload.title || action.summary}» بۆ Google Tasks زیاد کرا.`,
        });
        return;
      }

      if (action.kind === 'task_toggle') {
        let listId = action.payload.taskListId || '';
        if (!listId) {
          const lists = await listGoogleTaskLists(accessToken!);
          listId = lists[0]?.id || '@default';
        }
        const nextStatus =
          action.payload.nextStatus === 'needsAction'
            ? 'needsAction'
            : 'completed';
        await toggleGoogleTaskStatus(
          accessToken!,
          listId,
          action.payload.taskId || '',
          nextStatus
        );
        updateAgentActionState(targetThreadId, msgId, action.id, {
          status: 'done',
          resultText:
            nextStatus === 'completed'
              ? `ئەرکی «${action.payload.taskTitle || ''}» تەواو کرا.`
              : `ئەرکی «${action.payload.taskTitle || ''}» کرایەوە.`,
        });
        return;
      }

      if (action.kind === 'task_delete') {
        let listId = action.payload.taskListId || '';
        if (!listId) {
          const lists = await listGoogleTaskLists(accessToken!);
          listId = lists[0]?.id || '@default';
        }
        await deleteGoogleTask(
          accessToken!,
          listId,
          action.payload.taskId || ''
        );
        updateAgentActionState(targetThreadId, msgId, action.id, {
          status: 'done',
          resultText: `ئەرکی «${action.payload.taskTitle || ''}» لە Google Tasks سڕایەوە.`,
        });
        return;
      }

      if (action.kind === 'chat_send') {
        const fallbackTarget =
          action.payload.targetId ||
          (hasChatToken && selectedSpace
            ? selectedSpace
            : webhooks[0]
              ? `webhook:${webhooks[0].id}`
              : `local:${selectedLocalSpaceId || localChatSpaces[0]?.id || 'local-main'}`);
        await handleConfirmedSendToChat(
          fallbackTarget,
          action.payload.text || action.summary
        );
        updateAgentActionState(targetThreadId, msgId, action.id, {
          status: 'done',
          resultText: 'پەیامەکە بە سەرکەوتوویی نێردرا.',
        });
      }
    } catch (err: unknown) {
      if (
        (err instanceof GoogleWorkspaceApiError && err.status === 401) ||
        (err instanceof GoogleChatApiError && err.isUnauthorized)
      ) {
        invalidateToken();
        updateThreadMessages(targetThreadId, (prev) =>
          prev.map((m) =>
            m.id === msgId ? { ...m, authPromptRequired: true } : m
          )
        );
      }
      updateAgentActionState(targetThreadId, msgId, action.id, {
        status: 'error',
        errorText:
          err instanceof Error
            ? err.message
            : 'جێبەجێکردنی کردارەکە سەرکەوتوو نەبوو.',
      });
    }
  };

  const handleCancelAgentAction = (
    targetThreadId: string,
    msgId: string,
    actionId: string
  ) => {
    updateAgentActionState(targetThreadId, msgId, actionId, {
      status: 'cancelled',
      errorText: undefined,
    });
  };

  sendIntelQueryRef.current = sendIntelQuery;

  const handleToggleDictation = () => {
    if (stt.status === 'recording') {
      stt.stopAndTranscribe();
      return;
    }
    if (stt.status === 'transcribing') return;
    if (tts.status !== 'idle') {
      tts.stopSpeech();
    }
    if (connectionState === 'live' || connectionState === 'connecting') {
      stopLive();
    }
    void stt.startRecording();
  };

  const handleNewChat = () => {
    abortControllerRef.current?.abort();
    stopLive();
    tts.stopSpeech();
    setActiveTab('intel');

    const emptyExisting = threads.find((t) => t.messages.length === 0);
    if (emptyExisting) {
      setActiveThreadId(emptyExisting.id);
      return;
    }
    const fresh = createEmptyThread();
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
  };

  const handleSelectThread = (id: string) => {
    if (isSearching) {
      abortControllerRef.current?.abort();
    }
    stopLive();
    tts.stopSpeech();
    setActiveThreadId(id);
    setActiveTab('intel');
    setDrawerOpen(false);
  };

  const handleDeleteThread = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (id === activeThreadId && isSearching) {
      abortControllerRef.current?.abort();
    }
    setThreads((prev) => {
      const remaining = prev.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        const fresh = createEmptyThread();
        setActiveThreadId(fresh.id);
        return [fresh];
      }
      if (id === activeThreadId) {
        setActiveThreadId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleRegenerateLast = (botIndex: number) => {
    for (let idx = botIndex - 1; idx >= 0; idx--) {
      if (messages[idx]?.role === 'user') {
        void sendIntelQuery(messages[idx].text);
        return;
      }
    }
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadMarkdown = (msg: IntelMessage) => {
    const sourcesSection =
      msg.sources && msg.sources.length > 0
        ? `\n\n---\n### سەرچاوەکان\n${msg.sources
            .map((s) => `- [${s.title || s.domain}](${s.url})`)
            .join('\n')}`
        : '';
    const mdContent = `${msg.text}${sourcesSection}\n`;
    const blob = new Blob([mdContent], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `saad-report-${new Date(msg.timestamp).toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintMessage = (id: string) => {
    setPrintingMessageId(id);
    window.setTimeout(() => {
      const cleanup = () => {
        setPrintingMessageId(null);
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup);
      window.print();
      window.setTimeout(cleanup, 1500);
    }, 60);
  };

  const handlePreferenceChange = <K extends keyof SavedPrefs>(
    key: K,
    value: SavedPrefs[K]
  ) => {
    setPrefs((prev) => ({ ...prev, [key]: value }));
    if (wsRef.current && (key === 'voice' || key === 'mode' || key === 'language')) {
      stopLive();
    }
  };

  const handleAddWatchTopic = (topic: string) => {
    setPrefs((prev) => {
      if (prev.watchlist.some((w) => w.toLowerCase() === topic.toLowerCase())) {
        return prev;
      }
      return { ...prev, watchlist: [topic, ...prev.watchlist].slice(0, 12) };
    });
  };

  const handleRemoveWatchTopic = (topic: string) => {
    setPrefs((prev) => ({
      ...prev,
      watchlist: prev.watchlist.filter((w) => w !== topic),
    }));
  };

  const activeSpaceObj = chatSpaces.find((s) => s.name === selectedSpace);

  const tabMeta: Record<WorkspaceTab, { title: string; subtitle: string }> = {
    intel: {
      title: activeThread?.title || 'گفتوگۆی نوێ',
      subtitle: 'دەستڕاگەیشتنی ڕاستەخۆی سعد · Gmail · Tasks · Meet · نەخشە',
    },
    radar: {
      title: 'ڕاداری هەواڵ و سۆشیاڵ میدیا',
      subtitle: 'گۆڕانکارییە خێراکان و ترێندەکانی ئێستای ٢٠٢٦',
    },
    maps: {
      title: 'نەخشەی گۆگڵ و گەڕان',
      subtitle: 'دۆزینەوەی شوێن، ڕێگا، ئاراستە و شیکردنەوە بە AI',
    },
    chat: {
      title: 'Google Workspace',
      subtitle: 'Gmail · Google Meet · Tasks · Forms · Chat',
    },
  };

  const renderSidebarControls = () => (
    <div className="flex flex-col h-full">
      {/* Top Primary Action: New Unlimited Chat */}
      <div className="p-4 pb-3">
        <button
          type="button"
          onClick={() => {
            handleNewChat();
            setDrawerOpen(false);
          }}
          className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>گفتوگۆی نوێ</span>
        </button>
      </div>

      {/* Primary Workspace Navigation */}
      <nav aria-label="بەشەکانی ئەپ" className="px-3 pb-3 space-y-1 border-b border-slate-200/80 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            setActiveTab('intel');
            setDrawerOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
            activeTab === 'intel'
              ? 'bg-slate-100 dark:bg-slate-800/90 text-slate-950 dark:text-white font-semibold'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <span className="flex items-center gap-2.5 truncate">
            <Sparkles className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <span>چات و گەڕانی زیرەک</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('radar');
            setDrawerOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
            activeTab === 'radar'
              ? 'bg-slate-100 dark:bg-slate-800/90 text-slate-950 dark:text-white font-semibold'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <span className="flex items-center gap-2.5 truncate">
            <Radio className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <span>ڕاداری هەواڵ و سۆشیاڵ</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('maps');
            setDrawerOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
            activeTab === 'maps'
              ? 'bg-slate-100 dark:bg-slate-800/90 text-slate-950 dark:text-white font-semibold'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <span className="flex items-center gap-2.5 truncate">
            <MapPin className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <span>نەخشە (Maps)</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('chat');
            setDrawerOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
            activeTab === 'chat'
              ? 'bg-slate-100 dark:bg-slate-800/90 text-slate-950 dark:text-white font-semibold'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <span className="flex items-center gap-2.5 truncate">
            <Briefcase className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <span>Google Workspace</span>
          </span>
          <span
            className={`text-xs font-mono tabular-nums ${
              hasChatToken || webhooks.length > 0 || isSignedIn
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {hasChatToken
              ? 'چالاکە'
              : webhooks.length > 0
                ? webhooks.length
                : isSignedIn
                  ? 'بەستراوە'
                  : 'بەستنەوە'}
          </span>
        </button>
      </nav>

      {/* Unlimited Conversation Threads History */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-1">
        <div className="px-2 pb-1 flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
          <span>گفتوگۆ پاشەکەوتکراوەکان</span>
          <span className="font-mono tabular-nums">{threads.length}</span>
        </div>

        {threads.map((thread) => {
          const isActive = thread.id === activeThread?.id && activeTab === 'intel';
          return (
            <div
              key={thread.id}
              className={`group flex items-center gap-1 rounded-xl transition-colors ${
                isActive
                  ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/60'
              }`}
            >
              <button
                type="button"
                onClick={() => handleSelectThread(thread.id)}
                className="flex-1 min-w-0 text-right px-2.5 py-2 text-xs font-medium flex items-center justify-between gap-2"
              >
                <span className="truncate" dir="auto">
                  {thread.title}
                </span>
                {thread.messages.length > 0 && (
                  <span className="font-mono tabular-nums text-[11px] opacity-60 shrink-0">
                    {thread.messages.length}
                  </span>
                )}
              </button>
              {threads.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => handleDeleteThread(thread.id, e)}
                  aria-label={`سڕینەوەی ${thread.title}`}
                  className="p-1.5 ml-1 rounded-lg opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-opacity"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom Settings & Preferences */}
      <div className="shrink-0 p-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3 bg-slate-50/60 dark:bg-slate-950/40">
        {/* Google Account & Chat Status */}
        {!isSignedIn ? (
          <div className="space-y-1.5">
            <GoogleSignInButton
              compact
              onClick={() => void connectGoogleAccount()}
              loading={isSigningIn}
              label="Sign in with Google"
            />
            {authError && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400 leading-relaxed px-0.5">
                {authError.message}
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 text-xs px-1">
            <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
              {user?.displayName || user?.email}
            </span>
            <span className="text-emerald-600 dark:text-emerald-400 font-mono tabular-nums shrink-0">
              {hasChatToken && chatSpaces.length > 0
                ? `${chatSpaces.length} سپەیس`
                : webhooks.length > 0
                  ? `${webhooks.length} Webhook`
                  : 'بەستراوە'}
            </span>
          </div>
        )}

        {/* Speed / Depth Control */}
        <div className="space-y-1">
          <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            خێرایی و وردی وەڵام
          </span>
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl">
            {(
              [
                { id: 'fast', label: 'خێرا' },
                { id: 'balanced', label: 'هاوسەنگ' },
                { id: 'deep', label: 'قووڵ' },
              ] as Array<{ id: IntelDepth; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handlePreferenceChange('intelDepth', opt.id)}
                className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition-colors ${
                  prefs.intelDepth === opt.id
                    ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Language & Voice Selectors */}
        <div className="grid grid-cols-2 gap-2">
          <select
            aria-label="زمانی وەڵامدانەوە"
            value={prefs.language}
            onChange={(e) =>
              handlePreferenceChange('language', e.target.value as LanguageFocus)
            }
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="auto">زمان: خۆکار</option>
            <option value="ckb">کوردی سۆرانی</option>
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </select>

          <select
            aria-label="دەنگی گفتوگۆ"
            value={prefs.voice}
            onChange={(e) =>
              handlePreferenceChange('voice', e.target.value as VoiceOption)
            }
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {VOICES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label} · {v.hint}
              </option>
            ))}
          </select>
        </div>

        {/* Audio Mute & Theme */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              const nextMuted = !isMuted;
              setIsMuted(nextMuted);
              if (nextMuted) stopPlayback();
            }}
            className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            {isMuted ? (
              <VolumeX className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            )}
            <span>{isMuted ? 'بێدەنگ' : 'دەنگ کراوە'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            {isDark ? (
              <Sun className="w-3.5 h-3.5 text-amber-500" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-slate-600" />
            )}
            <span>{isDark ? 'ڕووناک' : 'تاریک'}</span>
          </button>
        </div>

        <PWAInstallButton />
      </div>
    </div>
  );

  const printingMessage = useMemo(
    () =>
      printingMessageId
        ? messages.find((m) => m.id === printingMessageId) || null
        : null,
    [printingMessageId, messages]
  );

  return (
    <>
      {printingMessage && (
        <div
          dir="auto"
          className="hidden print:block print-only-target p-6 bg-white text-slate-900 space-y-4"
        >
          <div className="border-b border-slate-200 pb-3 flex items-center justify-between text-xs text-slate-500">
            <span className="font-bold text-slate-900 text-sm">Saad · سەعد</span>
            <span className="font-mono">
              {new Date(printingMessage.timestamp).toLocaleString()}
            </span>
          </div>
          {printingMessage.visuals?.map((vis) => (
            <GeneratedVisualCard key={vis.id} visual={vis} />
          ))}
          <MarkdownText text={printingMessage.text} />
          {printingMessage.sources && printingMessage.sources.length > 0 && (
            <div className="pt-3 border-t border-slate-200 space-y-1 text-xs">
              <div className="font-semibold">سەرچاوەکان</div>
              {printingMessage.sources.map((s) => (
                <div key={s.url}>
                  {s.title || s.domain}: {s.url}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        className={`h-screen h-dvh bg-white dark:bg-[#090d16] text-[#0f172a] dark:text-[#f1f5f9] flex flex-col overflow-hidden ${
          printingMessage ? 'no-print' : ''
        }`}
      >
        {mapsQuotaExceeded && (
          <div
            dir="ltr"
            className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm shrink-0"
          >
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        <div className="flex-1 min-h-0 flex overflow-hidden">
          <OfflineIndicator />

      {/* Desktop Workspace Sidebar (288px) */}
      <aside className="hidden lg:flex lg:flex-col w-72 shrink-0 bg-[#f8fafc] dark:bg-[#0f172a] border-l border-slate-200/80 dark:border-slate-800">
        <div className="px-5 h-14 shrink-0 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800">
          <span className="font-display text-lg font-bold tracking-tight text-slate-950 dark:text-white whitespace-nowrap">
            Saad · سەعد
          </span>
          <span className="font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
            2026
          </span>
        </div>

        <div className="flex-1 min-h-0">{renderSidebarControls()}</div>
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex justify-end"
          onClick={() => setDrawerOpen(false)}
        >
          <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs" />
          <aside
            className="relative z-10 w-80 max-w-[85vw] bg-[#f8fafc] dark:bg-[#0f172a] h-full border-r border-slate-200 dark:border-slate-800 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 h-14 shrink-0 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="font-display text-base font-bold">گفتوگۆ و ڕێکخستن</span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="داخستن"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0">{renderSidebarControls()}</div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 56px Top Header */}
        <header className="h-14 shrink-0 px-4 sm:px-6 bg-white/90 dark:bg-[#090d16]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="font-display text-sm sm:text-base font-bold truncate text-slate-950 dark:text-slate-50">
              {tabMeta[activeTab].title}
            </h1>
            <span className="hidden md:inline text-slate-300 dark:text-slate-700">/</span>
            <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400 truncate">
              {tabMeta[activeTab].subtitle}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />

            {activeTab === 'intel' && (
              <button
                type="button"
                onClick={handleNewChat}
                className="px-3.5 py-2 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>گفتوگۆی نوێ</span>
              </button>
            )}

            {activeTab !== 'chat' && (
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className="px-3.5 py-2 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Briefcase className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span className="hidden sm:inline">
                  {hasChatToken && activeSpaceObj?.displayName
                    ? activeSpaceObj.displayName
                    : 'Workspace'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="مێنوو و ڕێکخستنەکان"
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Mobile Tab Switcher */}
        <div className="lg:hidden shrink-0 px-3 py-2 border-b border-slate-200/80 dark:border-slate-800 bg-[#f8fafc] dark:bg-[#0f172a] grid grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('intel')}
            className={`py-2 px-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
              activeTab === 'intel'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">چاتی AI</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('radar')}
            className={`py-2 px-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
              activeTab === 'radar'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800'
            }`}
          >
            <Radio className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">هەواڵ</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('maps')}
            className={`py-2 px-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
              activeTab === 'maps'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800'
            }`}
          >
            <MapPin className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">نەخشە</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className={`py-2 px-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
              activeTab === 'chat'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Workspace</span>
          </button>
        </div>

        {/* Workspace Tab Content */}
        {activeTab === 'radar' ? (
          <LivePulsePanel
            language={prefs.language}
            watchlist={prefs.watchlist}
            onAddWatchTopic={handleAddWatchTopic}
            onRemoveWatchTopic={handleRemoveWatchTopic}
            onAskDeepDive={(prompt) => {
              setActiveTab('intel');
              void sendIntelQuery(prompt);
            }}
            onShareToChat={(text) => handleOpenChatShareModal(text)}
          />
        ) : activeTab === 'maps' ? (
          <GoogleMapsPanel
            language={prefs.language}
            externalSearchTrigger={externalMapTrigger}
            onAskAiAboutPlace={(prompt) => {
              setActiveTab('intel');
              void sendIntelQuery(prompt);
            }}
          />
        ) : activeTab === 'chat' ? (
          <GoogleWorkspacePanel
            user={user}
            accessToken={accessToken}
            isSignedIn={isSignedIn}
            hasChatToken={hasChatToken}
            isSigningIn={isSigningIn}
            isConnectingChat={isConnectingChat}
            authError={authError}
            spaces={chatSpaces}
            selectedSpace={selectedSpace}
            messages={chatMessages}
            members={chatMembers}
            webhooks={webhooks}
            selectedWebhookId={selectedWebhookId}
            webhookMessages={webhookMessages}
            localSpaces={localChatSpaces}
            selectedLocalSpaceId={selectedLocalSpaceId}
            isLoadingSpaces={isLoadingSpaces}
            isLoadingMessages={isLoadingChatMessages}
            chatError={chatError}
            chatTurnedOffNotice={chatTurnedOffNotice}
            language={prefs.language}
            onConnectGoogleAccount={connectGoogleAccount}
            onConnectGoogleChat={connectGoogleChat}
            onDisconnectGoogle={disconnectGoogle}
            onClearAuthError={clearAuthError}
            onInvalidateToken={invalidateToken}
            onDismissChatTurnedOffNotice={() => setChatTurnedOffNotice(false)}
            onRefreshSpaces={() => loadSpaces()}
            onSelectSpace={handleSelectSpace}
            onSelectWebhook={handleSelectWebhook}
            onAddWebhook={handleAddWebhook}
            onRemoveWebhook={handleRemoveWebhook}
            onSelectLocalSpace={handleSelectLocalSpace}
            onCreateLocalSpace={handleCreateLocalSpace}
            onDeleteLocalSpace={handleDeleteLocalSpace}
            onSendLocalMessage={handleSendLocalMessage}
            onRefreshMessages={() => loadSpaceDetails(selectedSpace)}
            onRequestSendMessage={(targetId, text) =>
              handleOpenChatShareModal(text, targetId)
            }
            onSendSummaryToIntel={(prompt) => {
              setActiveTab('intel');
              void sendIntelQuery(prompt);
            }}
          />
        ) : (
          <>
            {/* Scrollable Gemini-Style Open Conversation Canvas */}
            <main
              aria-live="polite"
              className="flex-1 overflow-y-auto px-4 sm:px-8 py-6"
            >
              <div className="max-w-3xl mx-auto min-h-full flex flex-col">
                {messages.length === 0 ? (
                  <div className="my-auto py-8 space-y-8">
                    <div className="space-y-3 text-center max-w-xl mx-auto">
                      <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400">
                        <Sparkles className="w-4 h-4" />
                        <span>
                          جیمینی بە ناوی {user?.displayName || 'سعد'} · دەستڕاگەیشتنی ڕاستەخۆ
                        </span>
                      </div>
                      <h2
                        className="font-display text-2xl sm:text-4xl font-bold text-slate-950 dark:text-white tracking-tight"
                        style={{ textWrap: 'balance' }}
                      >
                        چۆن دەتوانم ئەمڕۆ یارمەتیت بدەم، سعد؟
                      </h2>
                      <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
                        ڕاستەوخۆ بە ناوی تۆ Gmail، Tasks، Meet، Forms، نەخشەی گۆگڵ، تێبینی و وێنە بەڕێوەدەبەم — لەگەڵ گەڕانی خێرا و گفتوگۆی دەنگی بێ سنوور.
                      </p>

                      <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
                        {SAAD_AGENT_SHORTCUTS.map((sc) => (
                          <button
                            key={sc.id}
                            type="button"
                            onClick={() => void sendIntelQuery(sc.prompt)}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/35 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-xs font-semibold text-blue-800 dark:text-blue-300 transition-colors"
                          >
                            {sc.label}
                          </button>
                        ))}
                        {!hasChatToken && (
                          <button
                            type="button"
                            onClick={() => void connectGoogleChat()}
                            disabled={isConnectingChat}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/35 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-xs font-semibold text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                          >
                            {isConnectingChat ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Briefcase className="w-3.5 h-3.5" />
                            )}
                            <span>بەستنەوەی هەژماری سعد (Google)</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {QUICK_PROMPTS.map((item) => (
                        <button
                          key={item.title}
                          type="button"
                          onClick={() => {
                            if (item.action === 'upload') {
                              setInputText(item.prompt);
                              fileInputRef.current?.click();
                            } else {
                              void sendIntelQuery(item.prompt);
                            }
                          }}
                          className="p-4 min-h-[104px] rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-[#f8fafc] dark:bg-[#0f172a] hover:border-blue-600/70 dark:hover:border-blue-500/70 hover:bg-white dark:hover:bg-slate-900 transition-colors text-right flex flex-col justify-between gap-2"
                        >
                          <div className="text-xs font-bold text-blue-700 dark:text-blue-400">
                            {item.title}
                          </div>
                          <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed line-clamp-3">
                            {item.prompt}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-6 pb-6">
                    {messages.map((msg, msgIdx) => {
                      if (msg.role === 'err') {
                        return (
                          <div
                            key={msg.id}
                            className="mx-auto max-w-xl px-4 py-3.5 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/35 text-sm text-slate-900 dark:text-slate-100 space-y-2.5"
                          >
                            <p className="text-center leading-relaxed">{msg.text}</p>
                            {msg.errorDetail && (
                              <p
                                dir="ltr"
                                className="text-[11px] font-mono text-slate-600 dark:text-slate-400 text-center break-words"
                              >
                                {msg.errorDetail}
                              </p>
                            )}
                            {msg.retryQuery && (
                              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (msg.retryAction === 'image' && msg.retryQuery) {
                                      void handleGenerateImage(msg.retryQuery);
                                    } else {
                                      void sendIntelQuery(msg.retryQuery, {
                                        useSearchOverride: msg.usedSearch ?? true,
                                      });
                                    }
                                  }}
                                  className="min-h-[40px] px-4 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
                                >
                                  دووبارە هەوڵبدەرەوە
                                </button>
                                {msg.retryAction !== 'image' &&
                                  (msg.isRateLimit || msg.isUnavailable) &&
                                  msg.usedSearch && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void sendIntelQuery(msg.retryQuery, {
                                          useSearchOverride: false,
                                        })
                                      }
                                      className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-blue-700 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                                    >
                                      پرسیار بەبێ گەڕانی وێب
                                    </button>
                                  )}
                              </div>
                            )}
                          </div>
                        );
                      }

                      const isUser = msg.role === 'user';

                      if (isUser) {
                        return (
                          <div key={msg.id} className="flex justify-start">
                            <div className="max-w-[90%] sm:max-w-[78%] px-4 py-3 rounded-2xl rounded-ss-xs bg-slate-100 dark:bg-slate-800/90 text-slate-950 dark:text-slate-50 text-sm sm:text-base leading-relaxed whitespace-pre-wrap break-words space-y-2.5">
                              {msg.attachments && msg.attachments.length > 0 && (
                                <div className="flex flex-wrap gap-2">
                                  {msg.attachments.map((att) =>
                                    att.kind === 'image' && att.previewUrl ? (
                                      <img
                                        key={att.id}
                                        src={att.previewUrl}
                                        alt={att.name}
                                        className="max-h-44 rounded-xl border border-slate-200 dark:border-slate-700 object-contain bg-white dark:bg-slate-900"
                                      />
                                    ) : (
                                      <div
                                        key={att.id}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                                      >
                                        <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                                        <span className="truncate max-w-[180px]" dir="ltr">
                                          {att.name}
                                        </span>
                                      </div>
                                    )
                                  )}
                                </div>
                              )}
                              <div dir="auto">{msg.text}</div>
                              {msg.attachedUrls && msg.attachedUrls.length > 0 && (
                                <div className="pt-2 border-t border-slate-200 dark:border-slate-700 text-xs text-blue-700 dark:text-blue-300 space-y-1">
                                  {msg.attachedUrls.map((u) => (
                                    <div key={u} dir="ltr" className="truncate font-mono">
                                      {u}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      }

                      // Gemini-style Open-Canvas AI Answer Surface
                      return (
                        <article
                          key={msg.id}
                          className="group space-y-3 pt-1"
                        >
                          <div className="flex items-start gap-3">
                            <div
                              aria-hidden="true"
                              className={`w-7 h-7 rounded-xl shrink-0 mt-0.5 flex items-center justify-center border ${
                                msg.isStreaming
                                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 animate-pulse'
                                  : 'border-slate-200 dark:border-slate-800 bg-[#f8fafc] dark:bg-[#0f172a] text-blue-600 dark:text-blue-400'
                              }`}
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                            </div>

                            <div className="flex-1 min-w-0 text-base sm:text-[17px] text-slate-900 dark:text-slate-100 leading-relaxed">
                              {msg.generatedImages && msg.generatedImages.length > 0 && (
                                <div className="space-y-3 mb-3">
                                  {msg.generatedImages.map((gImg) => (
                                    <div
                                      key={gImg.id}
                                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 overflow-hidden shadow-xs"
                                    >
                                      <div className="p-2 bg-slate-50 dark:bg-slate-900/50 flex justify-center">
                                        <img
                                          src={gImg.url}
                                          alt={gImg.prompt || 'وێنەی دروستکراو'}
                                          referrerPolicy="no-referrer"
                                          className="max-h-[460px] w-auto rounded-xl object-contain"
                                        />
                                      </div>
                                      <div className="px-4 py-3 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 no-print">
                                        <span className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 truncate max-w-[260px]">
                                          {gImg.prompt || 'وێنەی AI'}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleDownloadGeneratedImage(gImg)}
                                          className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                                        >
                                          <Download className="w-4 h-4" />
                                          <span>داگرتنی وێنە</span>
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {msg.visuals && msg.visuals.length > 0 && (
                                <div className="space-y-3 mb-2">
                                  {msg.visuals.map((vis) => (
                                    <GeneratedVisualCard key={vis.id} visual={vis} />
                                  ))}
                                </div>
                              )}

                              {msg.text ? (
                                <MarkdownText text={msg.text} />
                              ) : msg.isStreaming ? (
                                <div className="py-2 inline-flex items-center gap-2.5 text-base text-slate-600 dark:text-slate-300">
                                  <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
                                  <span>
                                    {msg.mode === 'image'
                                      ? 'وێنەکە دروست دەکرێت…'
                                      : msg.mode === 'file'
                                        ? 'فایلەکە شیکار دەکرێت…'
                                        : 'جیمینی کارەکە دەکات و وەڵام ئامادە دەکات…'}
                                  </span>
                                </div>
                              ) : null}

                              {/* Google Workspace OAuth Connection Prompt */}
                              {msg.authPromptRequired && !hasChatToken && (
                                <div className="mt-4 rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/35 p-4 flex flex-wrap items-center justify-between gap-3 no-print">
                                  <div className="space-y-0.5 text-sm">
                                    <div className="font-bold text-slate-900 dark:text-white">
                                      بەستنەوەی هەژماری Google (سعد)
                                    </div>
                                    <div className="text-xs text-slate-600 dark:text-slate-300">
                                      بۆ ئەوەی جیمینی ڕاستەوخۆ Gmail، Tasks، Meet، Forms و Chat بەڕێوەببات، هەژمارەکەت ببەستەرەوە.
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => void connectGoogleChat()}
                                    disabled={isConnectingChat}
                                    className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-50"
                                  >
                                    {isConnectingChat ? (
                                      <Loader2 className="w-4 h-4 animate-spin" />
                                    ) : (
                                      <Briefcase className="w-4 h-4" />
                                    )}
                                    <span>پەیوەندی بە Google</span>
                                  </button>
                                </div>
                              )}

                              {/* Interactive Agent Action & 1-Click Approval Cards */}
                              {msg.agentActions && msg.agentActions.length > 0 && (
                                <div className="mt-4 space-y-2.5 no-print">
                                  {msg.agentActions.map((act) => {
                                    const currentThreadId =
                                      activeThread?.id || activeThreadId;
                                    const ActionIcon =
                                      act.kind === 'gmail_send' ||
                                      act.kind === 'gmail_trash'
                                        ? Mail
                                        : act.kind === 'meet_create'
                                          ? Video
                                          : act.kind === 'task_create' ||
                                              act.kind === 'task_toggle' ||
                                              act.kind === 'task_delete'
                                            ? CheckSquare
                                            : act.kind === 'chat_send'
                                              ? MessageSquare
                                              : act.kind === 'note_save'
                                                ? StickyNote
                                                : act.kind === 'maps_open'
                                                  ? MapPin
                                                  : ImagePlus;

                                    return (
                                      <div
                                        key={act.id}
                                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#f8fafc] dark:bg-[#0f172a] p-4 space-y-3 text-sm shadow-xs"
                                      >
                                        <div className="flex items-start justify-between gap-3">
                                          <div className="flex items-start gap-2.5 min-w-0">
                                            <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                                              <ActionIcon className="w-4 h-4" />
                                            </div>
                                            <div className="min-w-0 space-y-0.5">
                                              <div className="font-bold text-slate-900 dark:text-white text-sm">
                                                {act.title}
                                              </div>
                                              {act.summary && (
                                                <div
                                                  className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words"
                                                  dir="auto"
                                                >
                                                  {act.summary}
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                        </div>

                                        {act.kind === 'gmail_send' &&
                                          act.payload.body && (
                                            <div
                                              dir="auto"
                                              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap max-h-40 overflow-y-auto leading-relaxed"
                                            >
                                              {act.payload.body}
                                            </div>
                                          )}

                                        {act.status === 'pending' && (
                                          <div className="flex flex-wrap items-center gap-2">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                void handleExecuteAgentAction(
                                                  currentThreadId,
                                                  msg.id,
                                                  act
                                                )
                                              }
                                              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                                            >
                                              {act.kind === 'maps_open' ? (
                                                <>
                                                  <MapPin className="w-3.5 h-3.5" />
                                                  <span>پیشاندان لە نەخشەی گۆگڵ</span>
                                                </>
                                              ) : (
                                                <>
                                                  <Check className="w-3.5 h-3.5" />
                                                  <span>پەسەندکردن و جێبەجێکردن</span>
                                                </>
                                              )}
                                            </button>

                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleCancelAgentAction(
                                                  currentThreadId,
                                                  msg.id,
                                                  act.id
                                                )
                                              }
                                              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                            >
                                              هەڵوەشاندنەوە
                                            </button>
                                          </div>
                                        )}

                                        {act.status === 'running' && (
                                          <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                            <span>جێبەجێ دەکرێت…</span>
                                          </div>
                                        )}

                                        {act.status === 'done' && (
                                          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900/60 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-300">
                                            <span className="inline-flex items-center gap-1.5 font-semibold">
                                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                                              <span>
                                                {act.resultText || 'سەرکەوتوو بوو.'}
                                              </span>
                                            </span>
                                            {act.resultUrl && (
                                              <a
                                                href={act.resultUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1"
                                              >
                                                <ExternalLink className="w-3.5 h-3.5" />
                                                <span>کردنەوەی لینک</span>
                                              </a>
                                            )}
                                          </div>
                                        )}

                                        {act.status === 'error' && (
                                          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-900/60 px-3 py-2.5 space-y-2 text-xs text-amber-900 dark:text-amber-200">
                                            <div className="flex items-start gap-1.5 font-medium">
                                              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                                              <span>
                                                {act.errorText || 'جێبەجێکردن سەرکەوتوو نەبوو.'}
                                              </span>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  void handleExecuteAgentAction(
                                                    currentThreadId,
                                                    msg.id,
                                                    act
                                                  )
                                                }
                                                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 font-semibold text-slate-800 dark:text-slate-100"
                                              >
                                                دووبارە جێبەجێکردن
                                              </button>
                                              {act.requiresWorkspaceAuth &&
                                                !accessToken && (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      void connectGoogleChat()
                                                    }
                                                    className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold"
                                                  >
                                                    بەستنەوەی Google
                                                  </button>
                                                )}
                                            </div>
                                          </div>
                                        )}

                                        {act.status === 'cancelled' && (
                                          <div className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                                            <XCircle className="w-3.5 h-3.5" />
                                            <span>ئەم کردارە هەڵوەشێنرایەوە.</span>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {/* Verified Grounding Sources */}
                              {msg.sources && msg.sources.length > 0 && (
                                <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-slate-800/80 space-y-2">
                                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                    <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                                    <span>سەرچاوە ڕاستەوخۆکان</span>
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    {msg.sources.slice(0, 6).map((src) => (
                                      <a
                                        key={src.url}
                                        href={src.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#f8fafc] dark:bg-[#0f172a] hover:border-blue-600 dark:hover:border-blue-500 text-xs text-slate-700 dark:text-slate-300 transition-colors max-w-[240px]"
                                      >
                                        <ExternalLink className="w-3 h-3 shrink-0 text-blue-600 dark:text-blue-400" />
                                        <span className="truncate">
                                          {src.title || src.domain}
                                        </span>
                                      </a>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* Clean Inline Message Footer */}
                              {msg.text && !msg.isStreaming && (
                                <div className="mt-3 pt-2 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono tabular-nums">
                                      {new Date(msg.timestamp).toLocaleTimeString([], {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span>
                                      {msg.mode === 'voice'
                                        ? 'دەنگی ڕاستەوخۆ'
                                        : msg.mode === 'image'
                                          ? 'دروستکردنی وێنە'
                                          : msg.mode === 'file'
                                            ? 'شیکردنەوەی فایل'
                                            : 'گەڕانی ڕاستەوخۆ'}
                                    </span>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-3">
                                    {/* Bilingual Text-to-Speech (TTS) Read-Aloud Controls */}
                                    {(() => {
                                      const isTtsActive = tts.activeMessageId === msg.id;
                                      const ttsState = isTtsActive ? tts.status : 'idle';
                                      return (
                                        <div className="inline-flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => handleSpeakText(msg.id, msg.text)}
                                            aria-label={
                                              ttsState === 'playing'
                                                ? 'وەستاندنی کاتی خوێندنەوە'
                                                : ttsState === 'paused'
                                                  ? 'بەردەوامبوونی خوێندنەوە'
                                                  : ttsState === 'loading'
                                                    ? 'ئامادەکردنی دەنگ'
                                                    : 'خوێندنەوەی دەنگ'
                                            }
                                            className={`inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                                              isTtsActive && ttsState !== 'idle'
                                                ? 'text-blue-700 dark:text-blue-400 font-semibold'
                                                : 'hover:text-blue-700 dark:hover:text-blue-400'
                                            }`}
                                          >
                                            {ttsState === 'loading' ? (
                                              <>
                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                <span>ئامادە دەکرێت…</span>
                                              </>
                                            ) : ttsState === 'playing' ? (
                                              <>
                                                <Pause className="w-3.5 h-3.5" />
                                                <span>وچان</span>
                                              </>
                                            ) : ttsState === 'paused' ? (
                                              <>
                                                <Play className="w-3.5 h-3.5" />
                                                <span>بەردەوامبوون</span>
                                              </>
                                            ) : (
                                              <>
                                                <Volume2 className="w-3.5 h-3.5" />
                                                <span>گوێگرتن</span>
                                              </>
                                            )}
                                          </button>
                                          {isTtsActive && ttsState !== 'idle' && (
                                            <>
                                              {tts.chunkProgress.total > 1 && (
                                                <span className="font-mono tabular-nums text-[11px] text-slate-400">
                                                  {tts.chunkProgress.current}/{tts.chunkProgress.total}
                                                </span>
                                              )}
                                              <button
                                                type="button"
                                                onClick={tts.stopSpeech}
                                                aria-label="وەستاندنی تەواوی خوێندنەوە"
                                                className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 transition-colors whitespace-nowrap shrink-0"
                                              >
                                                <Square className="w-3 h-3 fill-current" />
                                                <span>وەستان</span>
                                              </button>
                                            </>
                                          )}
                                        </div>
                                      );
                                    })()}

                                    <button
                                      type="button"
                                      onClick={() => handleRegenerateLast(msgIdx)}
                                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white transition-colors"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                      <span>دووبارە</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handlePrintMessage(msg.id)}
                                      className="inline-flex items-center gap-1 hover:text-blue-700 dark:hover:text-blue-400 transition-colors"
                                    >
                                      <Printer className="w-3.5 h-3.5" />
                                      <span>PDF / چاپ</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handleDownloadMarkdown(msg)}
                                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white transition-colors"
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                      <span>Markdown</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handleOpenChatShareModal(msg.text)}
                                      className="inline-flex items-center gap-1 hover:text-blue-700 dark:hover:text-blue-400 transition-colors"
                                    >
                                      <MessageSquareShare className="w-3.5 h-3.5" />
                                      <span>Google Chat</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleCopyMessage(msg.id, msg.text)
                                      }
                                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white transition-colors"
                                    >
                                      {copiedId === msg.id ? (
                                        <>
                                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                          <span>کۆپی کرا</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3.5 h-3.5" />
                                          <span>کۆپی</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                </div>
                              )}
                              {tts.error && lastTtsMessageId === msg.id && (
                                <div
                                  role="alert"
                                  className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3 py-1.5 text-xs text-red-700 dark:text-red-300"
                                >
                                  <span>{tts.error}</span>
                                  <button
                                    type="button"
                                    onClick={tts.clearError}
                                    aria-label="داخستنی هەڵە"
                                    className="p-0.5 hover:opacity-75"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                    <div ref={logEndRef} />
                  </div>
                )}
              </div>
            </main>

            {/* Bottom Gemini-Style Composer & Live Voice Dock */}
            <footer className="shrink-0 px-4 sm:px-8 pt-2 pb-safe bg-white dark:bg-[#090d16]">
              <div className="max-w-3xl mx-auto">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf,.txt,.md,.csv,.json,.ts,.tsx,.js,.jsx,.py"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) {
                      void handleFilesSelected(e.target.files);
                    }
                    e.target.value = '';
                  }}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) {
                      void handleFilesSelected(e.target.files);
                    }
                    e.target.value = '';
                  }}
                />
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingFiles(true);
                  }}
                  onDragLeave={() => setIsDraggingFiles(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingFiles(false);
                    if (e.dataTransfer.files?.length) {
                      void handleFilesSelected(e.dataTransfer.files);
                    }
                  }}
                  className={`rounded-2xl border bg-[#f8fafc] dark:bg-[#0f172a] p-3 sm:p-3.5 space-y-2.5 transition-colors ${
                    isDraggingFiles
                      ? 'border-blue-600 bg-blue-50/40 dark:bg-blue-950/20'
                      : 'border-slate-200 dark:border-slate-800 focus-within:border-blue-600/80 dark:focus-within:border-blue-500/80'
                  }`}
                >
                  {/* Pending Image / PDF / Document Attachments Preview Strip */}
                  {(pendingAttachments.length > 0 || attachmentError) && (
                    <div className="space-y-2 pb-1">
                      {pendingAttachments.length > 0 && (
                        <div className="flex flex-wrap gap-2.5">
                          {pendingAttachments.map((att) => (
                            <div
                              key={att.id}
                              className="relative flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-sm"
                            >
                              {att.kind === 'image' && att.previewUrl ? (
                                <img
                                  src={att.previewUrl}
                                  alt={att.name}
                                  className="w-12 h-12 rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                                />
                              ) : (
                                <div className="w-12 h-12 rounded-lg bg-blue-50 dark:bg-blue-950/50 flex items-center justify-center shrink-0">
                                  <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                                </div>
                              )}
                              <div className="min-w-0 max-w-[150px]">
                                <div className="truncate font-semibold text-xs sm:text-sm text-slate-800 dark:text-slate-100" dir="ltr">
                                  {att.name}
                                </div>
                                <div className="text-[11px] font-mono tabular-nums text-slate-500">
                                  {Math.max(1, Math.round(att.size / 1024))} KB
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemovePendingAttachment(att.id)}
                                aria-label={`لابردنی ${att.name}`}
                                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400 inline-flex items-center gap-1 transition-colors"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>لابردن</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      {attachmentError && (
                        <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
                          {attachmentError}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Optional URL Input */}
                  {urlInputOpen && (
                    <div className="flex items-center gap-2 pb-1">
                      <input
                        type="url"
                        dir="ltr"
                        value={urlInputText}
                        onChange={(e) => setUrlInputText(e.target.value)}
                        placeholder="https://x.com/... یان لینکی هەواڵ / Reddit / YouTube دابنێ"
                        className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setUrlInputOpen(false);
                          setUrlInputText('');
                        }}
                        className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white"
                      >
                        لابردن
                      </button>
                    </div>
                  )}

                  {/* Voice-to-Text (STT) Live Recording / Transcribing / Error Bar */}
                  {(stt.status !== 'idle' ||
                    stt.error ||
                    (tts.error && lastTtsMessageId === 'composer-preview')) && (
                    <div className="space-y-2 pb-1">
                      {stt.status === 'recording' && (
                        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 px-3 py-2 text-xs sm:text-sm">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              aria-hidden="true"
                              className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse shrink-0"
                            />
                            <span className="font-semibold text-red-700 dark:text-red-300">
                              تۆمارکردنی دەنگ (سۆرانی / ئینگلیزی)…
                            </span>
                            <span className="font-mono tabular-nums text-xs font-semibold text-slate-700 dark:text-slate-200">
                              {formatDictationTime(stt.elapsedSec)}
                            </span>
                            <div
                              aria-hidden="true"
                              dir="ltr"
                              className="h-1.5 w-16 sm:w-24 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden shrink-0"
                            >
                              <div
                                className="h-full w-full origin-left rounded-full bg-red-600 dark:bg-red-400 transition-transform duration-75 will-change-transform"
                                style={{
                                  transform: `scaleX(${Math.max(0.08, stt.audioLevel)})`,
                                }}
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 ms-auto">
                            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={autoSendDictation}
                                onChange={(e) => setAutoSendDictation(e.target.checked)}
                                className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                              />
                              <span>ناردنی خۆکار</span>
                            </label>

                            <button
                              type="button"
                              onClick={stt.stopAndTranscribe}
                              className="min-h-[36px] px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                            >
                              <Square className="w-3 h-3 fill-current" />
                              <span>وەستان و گۆڕین</span>
                            </button>

                            <button
                              type="button"
                              onClick={stt.cancelRecording}
                              className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
                            >
                              هەڵوەشاندنەوە
                            </button>
                          </div>
                        </div>
                      )}

                      {stt.status === 'transcribing' && (
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 px-3 py-2 text-xs sm:text-sm text-blue-800 dark:text-blue-200">
                          <div className="flex items-center gap-2">
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                            <span className="font-medium">
                              دەنگەکە دەگۆڕدرێت بۆ نووسین…
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={stt.cancelRecording}
                            className="min-h-[32px] px-2.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap shrink-0"
                          >
                            هەڵوەشاندنەوە
                          </button>
                        </div>
                      )}

                      {stt.error && (
                        <div
                          role="alert"
                          className="flex items-center justify-between gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs sm:text-sm text-red-700 dark:text-red-300"
                        >
                          <div className="flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            <span>{stt.error}</span>
                          </div>
                          <button
                            type="button"
                            onClick={stt.clearError}
                            aria-label="داخستنی هەڵە"
                            className="p-1 hover:opacity-75 shrink-0"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      )}

                      {tts.error && lastTtsMessageId === 'composer-preview' && (
                        <div
                          role="alert"
                          className="flex items-center justify-between gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs sm:text-sm text-red-700 dark:text-red-300"
                        >
                          <div className="flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            <span>{tts.error}</span>
                          </div>
                          <button
                            type="button"
                            onClick={tts.clearError}
                            aria-label="داخستنی هەڵە"
                            className="p-1 hover:opacity-75 shrink-0"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Textarea + Voice + Create Image + Submit/Stop */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (isSearching) {
                        handleStopGenerating();
                      } else {
                        void sendIntelQuery();
                      }
                    }}
                    className="flex flex-wrap sm:flex-nowrap items-end gap-2"
                  >
                    {/* Live 24kHz Voice Button */}
                    <div className="relative w-11 h-11 shrink-0">
                      <div
                        ref={ringRef}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-xl bg-amber-400/40 transition-transform duration-75 will-change-transform"
                      />
                      <button
                        type="button"
                        onClick={() => void handleToggleMic()}
                        aria-label={
                          connectionState === 'live' ||
                          connectionState === 'connecting'
                            ? 'وەستاندنی مایکرۆفۆن'
                            : 'دەستپێکردنی گفتوگۆی دەنگی'
                        }
                        className={`relative w-full h-full rounded-xl flex items-center justify-center text-white transition-colors ${
                          connectionState === 'live'
                            ? 'bg-red-600 hover:bg-red-700'
                            : 'bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600'
                        }`}
                      >
                        {connectionState === 'live' ||
                        connectionState === 'connecting' ? (
                          <Square className="w-4 h-4 fill-current" />
                        ) : (
                          <Mic className="w-5 h-5" />
                        )}
                      </button>
                    </div>

                    <textarea
                      ref={composerRef}
                      rows={1}
                      dir="auto"
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                      onPaste={(e) => {
                        const items = e.clipboardData?.files;
                        if (items && items.length > 0) {
                          e.preventDefault();
                          void handleFilesSelected(items);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (
                          e.key === 'Enter' &&
                          !e.nativeEvent.isComposing &&
                          !e.shiftKey
                        ) {
                          e.preventDefault();
                          if (!isSearching) {
                            void sendIntelQuery();
                          }
                        }
                      }}
                      placeholder={
                        connectionState === 'live'
                          ? 'دەتوانیت قسە بکەیت یان لێرە بنووسیت…'
                          : 'پرسیار بنووسە، فایل هاوپێچ بکە، یان وەسفی وێنە بنووسە…'
                      }
                      aria-label="پرسیار"
                      className="flex-1 min-w-[160px] max-h-[160px] resize-none bg-transparent px-2 py-2.5 text-base sm:text-[17px] text-slate-950 dark:text-slate-50 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none leading-relaxed"
                    />

                    <div className="flex items-center gap-2 shrink-0 ms-auto">
                      <button
                        type="button"
                        disabled={isSearching}
                        onClick={() => void handleGenerateImage()}
                        className="min-h-[44px] px-3.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 font-semibold text-sm inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        <ImagePlus className="w-4 h-4 shrink-0" />
                        <span>
                          {pendingAttachments.some((a) => a.kind === 'image')
                            ? 'دەستکاری وێنە'
                            : 'دروستکردنی وێنە'}
                        </span>
                      </button>

                      {isSearching ? (
                        <button
                          type="button"
                          onClick={handleStopGenerating}
                          className="min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 font-semibold text-sm inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>وەستاندن</span>
                        </button>
                      ) : (
                        <button
                          type="submit"
                          disabled={!inputText.trim() && pendingAttachments.length === 0}
                          className="min-h-[44px] px-4 sm:px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                        >
                          <Send className="w-4 h-4" />
                          <span>ناردن</span>
                        </button>
                      )}
                    </div>
                  </form>

                  {/* Compact Interactive Tool Controls Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={handleToggleDictation}
                        disabled={stt.status === 'transcribing'}
                        className={`min-h-[38px] px-2.5 py-1 rounded-xl inline-flex items-center gap-1.5 font-medium transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
                          stt.status === 'recording'
                            ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 font-semibold'
                            : stt.status === 'transcribing'
                              ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400'
                              : 'hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {stt.status === 'transcribing' ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : stt.status === 'recording' ? (
                          <Square className="w-3.5 h-3.5 fill-current" />
                        ) : (
                          <AudioLines className="w-4 h-4" />
                        )}
                        <span>
                          {stt.status === 'recording'
                            ? 'وەستان و گۆڕین'
                            : stt.status === 'transcribing'
                              ? 'دەگۆڕدرێت…'
                              : 'نووسین بە دەنگ'}
                        </span>
                      </button>

                      {inputText.trim().length > 0 && (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleSpeakText('composer-preview', inputText)}
                            className={`min-h-[38px] px-2.5 py-1 rounded-xl inline-flex items-center gap-1.5 font-medium transition-colors whitespace-nowrap shrink-0 ${
                              tts.activeMessageId === 'composer-preview' &&
                              tts.status !== 'idle'
                                ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 font-semibold'
                                : 'hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                            }`}
                          >
                            {tts.activeMessageId === 'composer-preview' &&
                            tts.status === 'loading' ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : tts.activeMessageId === 'composer-preview' &&
                              tts.status === 'playing' ? (
                              <Pause className="w-4 h-4" />
                            ) : tts.activeMessageId === 'composer-preview' &&
                              tts.status === 'paused' ? (
                              <Play className="w-4 h-4" />
                            ) : (
                              <Volume2 className="w-4 h-4" />
                            )}
                            <span>
                              {tts.activeMessageId === 'composer-preview' &&
                              tts.status === 'playing'
                                ? 'وچان'
                                : tts.activeMessageId === 'composer-preview' &&
                                    tts.status === 'paused'
                                  ? 'بەردەوامبوون'
                                  : 'خوێندنەوە'}
                            </span>
                          </button>
                          {tts.activeMessageId === 'composer-preview' &&
                            tts.status !== 'idle' && (
                              <button
                                type="button"
                                onClick={tts.stopSpeech}
                                aria-label="وەستاندنی خوێندنەوە"
                                className="min-h-[38px] px-2 py-1 rounded-xl text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1 font-medium transition-colors whitespace-nowrap shrink-0"
                              >
                                <Square className="w-3 h-3 fill-current" />
                                <span>وەستان</span>
                              </button>
                            )}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className={`min-h-[38px] px-2.5 py-1 rounded-xl inline-flex items-center gap-1.5 font-medium transition-colors ${
                          pendingAttachments.length > 0
                            ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        <Paperclip className="w-4 h-4" />
                        <span>هاوپێچ (وێنە / PDF)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="min-h-[38px] px-2.5 py-1 rounded-xl inline-flex items-center gap-1.5 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                      >
                        <Camera className="w-4 h-4" />
                        <span>کامێرا</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setUseLiveSearch((prev) => !prev)}
                        className={`min-h-[38px] px-2.5 py-1 rounded-xl inline-flex items-center gap-1.5 font-medium transition-colors ${
                          useLiveSearch
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <Globe className="w-4 h-4" />
                        <span>گەڕانی وێب: {useLiveSearch ? 'کراوەیە' : 'ناچالاک'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setUrlInputOpen((prev) => !prev)}
                        className={`min-h-[38px] px-2.5 py-1 rounded-xl inline-flex items-center gap-1.5 font-medium transition-colors ${
                          urlInputOpen || urlInputText
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <Link2 className="w-4 h-4" />
                        <span>شیکردنەوەی لینک</span>
                      </button>

                      {hasChatToken && chatSpaces.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setIncludeChatContext((prev) => !prev)}
                          className={`min-h-[38px] px-2.5 py-1 rounded-xl inline-flex items-center gap-1.5 font-medium transition-colors ${
                            includeChatContext
                              ? 'text-blue-700 dark:text-blue-400'
                              : 'hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          <MessageSquare className="w-4 h-4" />
                          <span>
                            {activeSpaceObj?.displayName || 'Google Chat'}
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {(isSearching || connectionState === 'live') && (
                        <span
                          className={`w-2 h-2 rounded-full animate-pulse ${
                            connectionState === 'live' ? 'bg-red-600' : 'bg-blue-600'
                          }`}
                        />
                      )}
                      <span role="status" className="text-xs font-medium">
                        {isModelThinking
                          ? 'بیردەکاتەوە…'
                          : statusText}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </footer>
          </>
        )}
      </div>

      {/* Explicit Confirmation Modal Before Posting to Google Chat */}
      <ChatConfirmModal
        isOpen={confirmModalOpen}
        initialText={confirmModalText}
        spaces={chatSpaces}
        webhooks={webhooks}
        localSpaces={localChatSpaces}
        selectedTargetId={confirmTargetSpace}
        hasChatToken={hasChatToken}
        isConnectingChat={isConnectingChat}
        onConnectGoogleChat={connectGoogleChat}
        onOpenChatSetupTab={() => setActiveTab('chat')}
        onConfirmSend={handleConfirmedSendToChat}
        onClose={() => setConfirmModalOpen(false)}
      />
        </div>
      </div>
    </>
  );
}
