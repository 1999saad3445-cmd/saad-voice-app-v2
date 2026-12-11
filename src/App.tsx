import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  MessageSquare,
  MessageSquareShare,
  Mic,
  Moon,
  Plus,
  Radio,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  X,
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
import { useGoogleAuth } from './hooks/useGoogleAuth';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { LivePulsePanel } from './components/LivePulsePanel';
import { GoogleChatPanel } from './components/GoogleChatPanel';
import { ChatConfirmModal } from './components/ChatConfirmModal';
import { MarkdownText } from './components/MarkdownText';
import type {
  ChatThread,
  GoogleChatMember,
  GoogleChatMessage,
  GoogleChatSpace,
  GoogleChatWebhook,
  GroundingSource,
  IntelDepth,
  IntelMessage,
  LanguageFocus,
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

const QUICK_PROMPTS: Array<{ title: string; prompt: string }> = [
  {
    title: 'هەواڵە بەپەلەکانی ئەمڕۆ',
    prompt: 'ئەمڕۆ چی گۆڕانکاری و هەواڵێکی بەپەلە لە جیهان و کوردستاندا ڕوویداوە؟',
  },
  {
    title: 'ترێندی سۆشیاڵ میدیا و AI',
    prompt: 'لە سۆشیاڵ میدیا و X ئەمڕۆ باسی چ ترێندێکی نوێی AI و تەکنەلۆژیا دەکرێت؟',
  },
  {
    title: 'نرخی زێڕ، نەوت و دراو',
    prompt: 'دوایین نرخ و گۆڕانکاری بازاڕی زێڕ، نەوت و بیتکۆین بە ڕاستەوخۆ چەندە؟',
  },
];

const STORAGE_THREADS_KEY = 'saad_intel_threads_v1';
const STORAGE_LEGACY_MESSAGES_KEY = 'saad_intel_messages_v2';
const STORAGE_THEME_KEY = 'saad_theme_v1';
const STORAGE_PREFS_KEY = 'saad_prefs_v3';
const STORAGE_WEBHOOKS_KEY = 'saad_gchat_webhooks_v1';

const DEFAULT_WATCHLIST = ['Kurdistan Tech', 'AI 2026', 'Bitcoin'];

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
  const curUserMsgIdRef = useRef<string | null>(null);
  const curBotMsgIdRef = useRef<string | null>(null);
  const prefsRef = useRef(prefs);
  const activeThreadIdRef = useRef(activeThreadId);
  const abortControllerRef = useRef<AbortController | null>(null);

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

  // Persist ALL unlimited threads & messages cleanly without artificial truncation
  useEffect(() => {
    try {
      const serializable = threads.map((t) => ({
        ...t,
        messages: t.messages.map((m) => ({ ...m, isStreaming: false })),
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
  }, []);

  const handleSelectWebhook = useCallback((webhookId: string) => {
    setSelectedWebhookId(webhookId);
    setSelectedSpace('');
  }, []);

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
              : '');
    setConfirmTargetSpace(defaultTarget);
    setConfirmModalOpen(true);
  };

  const handleConfirmedSendToChat = async (
    targetId: string,
    finalText: string
  ) => {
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

          if (payload.type === 'ready') {
            readyRef.current = true;
            connectingRef.current = false;
            if (withMic) {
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
            stopLive(true);
            finish(false);
            return;
          }

          if (payload.type === 'closed') {
            stopLive(true);
            finish(false);
          }
        };

        ws.onerror = () => {
          connectingRef.current = false;
          appendMessageToThread(
            'err',
            'پەیوەندی بە سێرڤەرەوە سەرکەوتوو نەبوو. ئینتەرنێتەکەت بپشکنە و دووبارە هەوڵبدەرەوە.'
          );
          stopLive(true);
          finish(false);
        };

        ws.onclose = (e) => {
          connectingRef.current = false;
          if (e.code !== 1000 && !resolved) {
            appendMessageToThread(
              'err',
              `پەیوەندی داخرا (${e.code}${e.reason ? `: ${e.reason}` : ''})`
            );
          }
          stopLive(true);
          finish(false);
        };
      });
    },
    [appendDeltaToMessage, appendMessageToThread, playPcm24k, stopLive]
  );

  const handleToggleMic = async () => {
    if (
      wsRef.current ||
      micStreamRef.current ||
      connectingRef.current ||
      connectionState === 'live'
    ) {
      stopLive();
      return;
    }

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
  // 2026 Real-Time Google Search + Streaming Ask (Unlimited & Fast)
  // ---------------------------------------------------------------------------
  const sendIntelQuery = async (
    overrideText?: string,
    options?: { useSearchOverride?: boolean }
  ) => {
    const query = (overrideText ?? inputText).trim();
    if (!query || isSearching) return;

    const targetThreadId = activeThread?.id || activeThreadId;
    const effectiveUseSearch =
      options?.useSearchOverride !== undefined
        ? options.useSearchOverride
        : useLiveSearch;

    if (connectionState === 'live' && wsRef.current && readyRef.current) {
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
    }
    setUrlInputText('');
    setUrlInputOpen(false);

    // Send up to 24 recent turns so long unlimited chats keep sharp memory
    const historyForModel = messages
      .filter((m) => m.role === 'user' || m.role === 'bot')
      .slice(-24)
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
      },
      targetThreadId
    );

    const botMsgId = appendMessageToThread(
      'bot',
      '',
      {
        mode: 'search',
        isStreaming: true,
      },
      targetThreadId
    );

    setIsSearching(true);
    setStatusText(
      effectiveUseSearch
        ? 'گەڕانی خێرا و ئامادەکردنی وەڵام…'
        : 'ئامادەکردنی وەڵامی خێرا…'
    );

    const controller = new AbortController();
    abortControllerRef.current = controller;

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

    let capturedDetail: string | undefined;
    let capturedIsRateLimit = false;
    let capturedIsUnavailable = false;

    try {
      const response = await fetch('/api/intel/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          query,
          history: historyForModel,
          language: prefs.language,
          depth: prefs.intelDepth,
          urls: parsedUrls,
          chatContext: chatContextSummary,
          useSearch: effectiveUseSearch,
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
            text?: string;
            message?: string;
            detail?: string;
            status?: number;
            isRateLimit?: boolean;
            isUnavailable?: boolean;
            sources?: GroundingSource[];
            searchQueries?: string[];
          };

          if (eventType === 'delta' && payload.text) {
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

  const handleNewChat = () => {
    abortControllerRef.current?.abort();
    stopLive();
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
      subtitle: 'گەڕانی خێرا · دەنگی ڕاستەوخۆ · گفتوگۆی بێ سنوور',
    },
    radar: {
      title: 'ڕاداری هەواڵ و سۆشیاڵ میدیا',
      subtitle: 'گۆڕانکارییە خێراکان و ترێندەکانی ئێستای ٢٠٢٦',
    },
    chat: {
      title: 'پەیوەندی Google Chat',
      subtitle: 'سپەیسەکان، پوختەی زیرەک و ناردن بە ڕەزامەندی',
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
            <MessageSquare className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <span>Google Chat</span>
          </span>
          <span
            className={`text-xs font-mono tabular-nums ${
              hasChatToken || webhooks.length > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : isSignedIn
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {hasChatToken
              ? chatSpaces.length
              : webhooks.length > 0
                ? webhooks.length
                : isSignedIn
                  ? 'گۆگڵ'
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
              {hasChatToken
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

  return (
    <div className="h-screen h-dvh bg-white dark:bg-[#090d16] text-[#0f172a] dark:text-[#f1f5f9] flex overflow-hidden">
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
                <MessageSquare className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span className="hidden sm:inline">
                  {hasChatToken && activeSpaceObj?.displayName
                    ? activeSpaceObj.displayName
                    : 'Google Chat'}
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
        <div className="lg:hidden shrink-0 px-3 py-2 border-b border-slate-200/80 dark:border-slate-800 bg-[#f8fafc] dark:bg-[#0f172a] grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('intel')}
            className={`py-2 px-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'intel'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>گفتوگۆی AI</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('radar')}
            className={`py-2 px-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'radar'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>ڕاداری هەواڵ</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className={`py-2 px-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'chat'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Google Chat</span>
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
        ) : activeTab === 'chat' ? (
          <GoogleChatPanel
            user={user}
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
            isLoadingSpaces={isLoadingSpaces}
            isLoadingMessages={isLoadingChatMessages}
            chatError={chatError}
            language={prefs.language}
            onConnectGoogleAccount={connectGoogleAccount}
            onConnectGoogleChat={connectGoogleChat}
            onDisconnectGoogle={disconnectGoogle}
            onClearAuthError={clearAuthError}
            onRefreshSpaces={() => loadSpaces()}
            onSelectSpace={handleSelectSpace}
            onSelectWebhook={handleSelectWebhook}
            onAddWebhook={handleAddWebhook}
            onRemoveWebhook={handleRemoveWebhook}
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
                        <span>سەعد · یاریدەدەری خێرا و بێ سنوور</span>
                      </div>
                      <h2
                        className="font-display text-2xl sm:text-4xl font-bold text-slate-950 dark:text-white tracking-tight"
                        style={{ textWrap: 'balance' }}
                      >
                        چۆن دەتوانم ئەمڕۆ یارمەتیت بدەم؟
                      </h2>
                      <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
                        هەر چەند پرسیار و بابەتت دەوێت بێ سنوور بنووسە — بە گەڕانی ڕاستەوخۆی هەواڵ، شیکردنەوەی لینک یان گفتوگۆی دەنگی.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {QUICK_PROMPTS.map((item) => (
                        <button
                          key={item.title}
                          type="button"
                          onClick={() => void sendIntelQuery(item.prompt)}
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
                                  onClick={() =>
                                    void sendIntelQuery(msg.retryQuery, {
                                      useSearchOverride: msg.usedSearch ?? true,
                                    })
                                  }
                                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
                                >
                                  دووبارە هەوڵبدەرەوە
                                </button>
                                {(msg.isRateLimit || msg.isUnavailable) && msg.usedSearch && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void sendIntelQuery(msg.retryQuery, {
                                        useSearchOverride: false,
                                      })
                                    }
                                    className="min-h-[36px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800"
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
                            <div className="max-w-[90%] sm:max-w-[78%] px-4 py-3 rounded-2xl rounded-ss-xs bg-slate-100 dark:bg-slate-800/90 text-slate-950 dark:text-slate-50 text-sm sm:text-base leading-relaxed whitespace-pre-wrap break-words">
                              <div dir="auto">{msg.text}</div>
                              {msg.attachedUrls && msg.attachedUrls.length > 0 && (
                                <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-700 text-xs text-blue-700 dark:text-blue-300 space-y-1">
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

                            <div className="flex-1 min-w-0 text-sm sm:text-[15.5px] text-slate-900 dark:text-slate-100">
                              {msg.text ? (
                                <MarkdownText text={msg.text} />
                              ) : msg.isStreaming ? (
                                <div className="py-1 text-sm text-slate-500 dark:text-slate-400">
                                  دەگەڕێت و وەڵام ئامادە دەکات…
                                </div>
                              ) : null}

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
                                        : 'گەڕانی ڕاستەوخۆ'}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-3">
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
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#f8fafc] dark:bg-[#0f172a] p-3 space-y-2.5 focus-within:border-blue-600/80 dark:focus-within:border-blue-500/80 transition-colors">
                  {/* Optional URL Input */}
                  {urlInputOpen && (
                    <div className="flex items-center gap-2 pb-1">
                      <input
                        type="url"
                        dir="ltr"
                        value={urlInputText}
                        onChange={(e) => setUrlInputText(e.target.value)}
                        placeholder="https://x.com/... یان لینکی هەواڵ / Reddit / YouTube دابنێ"
                        className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setUrlInputOpen(false);
                          setUrlInputText('');
                        }}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white"
                      >
                        لابردن
                      </button>
                    </div>
                  )}

                  {/* Textarea + Voice + Submit/Stop */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (isSearching) {
                        handleStopGenerating();
                      } else {
                        void sendIntelQuery();
                      }
                    }}
                    className="flex items-end gap-2"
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
                          : 'هەر پرسیارێکت هەیە لێرە بینووسە…'
                      }
                      aria-label="پرسیار"
                      className="flex-1 min-w-0 max-h-[148px] resize-none bg-transparent px-2 py-2.5 text-sm sm:text-base text-slate-950 dark:text-slate-50 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none leading-relaxed"
                    />

                    {isSearching ? (
                      <button
                        type="button"
                        onClick={handleStopGenerating}
                        className="min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 font-semibold text-xs sm:text-sm inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>وەستاندن</span>
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={!inputText.trim()}
                        className="min-h-[44px] px-4 sm:px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs sm:text-sm inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                      >
                        <Send className="w-4 h-4" />
                        <span className="hidden sm:inline">ناردن</span>
                      </button>
                    )}
                  </form>

                  {/* Compact Interactive Tool Controls Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setUseLiveSearch((prev) => !prev)}
                        className={`inline-flex items-center gap-1.5 font-medium transition-colors ${
                          useLiveSearch
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>گەڕانی وێب: {useLiveSearch ? 'کراوەیە' : 'ناچالاک'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setUrlInputOpen((prev) => !prev)}
                        className={`inline-flex items-center gap-1.5 font-medium transition-colors ${
                          urlInputOpen || urlInputText
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>شیکردنەوەی لینک</span>
                      </button>

                      {hasChatToken && chatSpaces.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setIncludeChatContext((prev) => !prev)}
                          className={`inline-flex items-center gap-1.5 font-medium transition-colors ${
                            includeChatContext
                              ? 'text-blue-700 dark:text-blue-400'
                              : 'hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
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
                      <span role="status" className="text-[11px] font-medium">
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
        selectedTargetId={confirmTargetSpace}
        hasChatToken={hasChatToken}
        isConnectingChat={isConnectingChat}
        onConnectGoogleChat={connectGoogleChat}
        onOpenChatSetupTab={() => setActiveTab('chat')}
        onConfirmSend={handleConfirmedSendToChat}
        onClose={() => setConfirmModalOpen(false)}
      />
    </div>
  );
}
