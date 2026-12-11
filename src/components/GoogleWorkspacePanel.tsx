import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CheckSquare,
  ClipboardList,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Info,
  Loader2,
  Mail,
  MessageSquare,
  PenSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  Video,
} from 'lucide-react';
import type { ParsedGoogleAuthError } from '../hooks/useGoogleAuth';
import { GoogleChatApiError } from '../lib/googleChat';
import {
  createGoogleMeetSpace,
  createGoogleTask,
  deleteGoogleTask,
  fetchGoogleFormAndResponses,
  GoogleWorkspaceApiError,
  listDriveForms,
  listGmailMessages,
  listGoogleTaskLists,
  listGoogleTasks,
  sendGmailMessage,
  toggleGoogleTaskStatus,
  trashGmailMessage,
} from '../lib/googleWorkspace';
import type {
  DriveFormFile,
  GmailMessageItem,
  GoogleChatMember,
  GoogleChatMessage,
  GoogleChatSpace,
  GoogleChatWebhook,
  GoogleFormDetails,
  GoogleFormResponseSummary,
  GoogleMeetSpace,
  GoogleTaskItem,
  GoogleTaskList,
  LanguageFocus,
  LocalChatSpace,
  LocalQuickNote,
} from '../types/app';
import { GoogleChatPanel } from './GoogleChatPanel';
import { GoogleSignInButton } from './GoogleSignInButton';
import {
  WorkspaceConfirmModal,
  type WorkspaceConfirmRequest,
} from './WorkspaceConfirmModal';

type WorkspaceSection = 'gmail' | 'meet' | 'tasks' | 'forms' | 'chat' | 'notes';

const STORAGE_QUICK_NOTES_KEY = 'saad_workspace_quick_notes_v1';
const STORAGE_MEET_HISTORY_KEY = 'saad_workspace_meet_rooms_v1';

interface GoogleWorkspacePanelProps {
  user: User | null;
  accessToken: string | null;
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
  onInvalidateToken: () => void;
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

export const GoogleWorkspacePanel: React.FC<GoogleWorkspacePanelProps> = (props) => {
  const {
    accessToken,
    hasChatToken,
    isConnectingChat,
    authError,
    onConnectGoogleChat,
    onClearAuthError,
    onInvalidateToken,
    onSendSummaryToIntel,
  } = props;

  const [section, setSection] = useState<WorkspaceSection>('gmail');
  const [confirmRequest, setConfirmRequest] = useState<WorkspaceConfirmRequest | null>(null);

  // ---------------------------------------------------------------------------
  // Gmail State
  // ---------------------------------------------------------------------------
  const [gmailQuery, setGmailQuery] = useState('');
  const [gmailMessages, setGmailMessages] = useState<GmailMessageItem[]>([]);
  const [selectedGmail, setSelectedGmail] = useState<GmailMessageItem | null>(null);
  const [isLoadingGmail, setIsLoadingGmail] = useState(false);
  const [gmailError, setGmailError] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');

  // ---------------------------------------------------------------------------
  // Google Meet State
  // ---------------------------------------------------------------------------
  const [meetRooms, setMeetRooms] = useState<GoogleMeetSpace[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_MEET_HISTORY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as GoogleMeetSpace[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [meetError, setMeetError] = useState<string | null>(null);
  const [copiedMeetUri, setCopiedMeetUri] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MEET_HISTORY_KEY, JSON.stringify(meetRooms.slice(0, 15)));
    } catch {
      // ignore
    }
  }, [meetRooms]);

  // ---------------------------------------------------------------------------
  // Google Tasks State
  // ---------------------------------------------------------------------------
  const [taskLists, setTaskLists] = useState<GoogleTaskList[]>([]);
  const [selectedTaskListId, setSelectedTaskListId] = useState('');
  const [tasks, setTasks] = useState<GoogleTaskItem[]>([]);
  const [isLoadingTasks, setIsLoadingTasks] = useState(false);
  const [tasksError, setTasksError] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskNotes, setNewTaskNotes] = useState('');

  // ---------------------------------------------------------------------------
  // Google Forms State
  // ---------------------------------------------------------------------------
  const [driveForms, setDriveForms] = useState<DriveFormFile[]>([]);
  const [formInput, setFormInput] = useState('');
  const [activeForm, setActiveForm] = useState<GoogleFormDetails | null>(null);
  const [formResponses, setFormResponses] = useState<GoogleFormResponseSummary[]>([]);
  const [isLoadingForms, setIsLoadingForms] = useState(false);
  const [formsError, setFormsError] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Local Quick Notes (Keep Fallback) State
  // ---------------------------------------------------------------------------
  const [quickNotes, setQuickNotes] = useState<LocalQuickNote[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_QUICK_NOTES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as LocalQuickNote[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_QUICK_NOTES_KEY, JSON.stringify(quickNotes));
    } catch {
      // ignore
    }
  }, [quickNotes]);

  const handleApiError = useCallback(
    (err: unknown, setter: (msg: string) => void, fallback: string) => {
      if (err instanceof GoogleWorkspaceApiError && err.status === 401) {
        onInvalidateToken();
      }
      setter(err instanceof Error ? err.message : fallback);
    },
    [onInvalidateToken]
  );

  // ---------------------------------------------------------------------------
  // Gmail Actions
  // ---------------------------------------------------------------------------
  const loadGmail = useCallback(
    async (queryOverride?: string) => {
      if (!accessToken) return;
      setIsLoadingGmail(true);
      setGmailError(null);
      try {
        const items = await listGmailMessages(accessToken, queryOverride ?? gmailQuery);
        setGmailMessages(items);
        setSelectedGmail((prev) =>
          prev ? items.find((m) => m.id === prev.id) || items[0] || null : items[0] || null
        );
      } catch (err: unknown) {
        handleApiError(err, setGmailError, 'نەتوانرا نامەکانی Gmail بهێنرێن.');
      } finally {
        setIsLoadingGmail(false);
      }
    },
    [accessToken, gmailQuery, handleApiError]
  );

  // ---------------------------------------------------------------------------
  // Tasks Actions
  // ---------------------------------------------------------------------------
  const loadTasksForList = useCallback(
    async (listId: string) => {
      if (!accessToken || !listId) return;
      setIsLoadingTasks(true);
      setTasksError(null);
      try {
        const items = await listGoogleTasks(accessToken, listId);
        setTasks(items);
      } catch (err: unknown) {
        handleApiError(err, setTasksError, 'نەتوانرا ئەرکەکان بهێنرێن.');
      } finally {
        setIsLoadingTasks(false);
      }
    },
    [accessToken, handleApiError]
  );

  const loadTaskListsAndTasks = useCallback(async () => {
    if (!accessToken) return;
    setIsLoadingTasks(true);
    setTasksError(null);
    try {
      const lists = await listGoogleTaskLists(accessToken);
      setTaskLists(lists);
      const targetId =
        selectedTaskListId && lists.some((l) => l.id === selectedTaskListId)
          ? selectedTaskListId
          : lists[0]?.id || '';
      setSelectedTaskListId(targetId);
      if (targetId) {
        const items = await listGoogleTasks(accessToken, targetId);
        setTasks(items);
      } else {
        setTasks([]);
      }
    } catch (err: unknown) {
      handleApiError(err, setTasksError, 'نەتوانرا لیستی ئەرکەکان بهێنرێت.');
    } finally {
      setIsLoadingTasks(false);
    }
  }, [accessToken, selectedTaskListId, handleApiError]);

  // ---------------------------------------------------------------------------
  // Forms Actions
  // ---------------------------------------------------------------------------
  const loadDriveFormList = useCallback(async () => {
    if (!accessToken) return;
    setIsLoadingForms(true);
    setFormsError(null);
    try {
      const files = await listDriveForms(accessToken);
      setDriveForms(files);
    } catch (err: unknown) {
      handleApiError(err, setFormsError, 'نەتوانرا فۆڕمەکانی Drive بهێنرێن.');
    } finally {
      setIsLoadingForms(false);
    }
  }, [accessToken, handleApiError]);

  const handleOpenForm = async (rawIdOrUrl: string) => {
    if (!accessToken || !rawIdOrUrl.trim()) return;
    setIsLoadingForms(true);
    setFormsError(null);
    try {
      const result = await fetchGoogleFormAndResponses(accessToken, rawIdOrUrl);
      setActiveForm(result.form);
      setFormResponses(result.responses);
    } catch (err: unknown) {
      handleApiError(err, setFormsError, 'نەتوانرا زانیاریی فۆڕمەکە بخوێنرێتەوە.');
    } finally {
      setIsLoadingForms(false);
    }
  };

  // Auto-load section data when token is active and user visits a section
  useEffect(() => {
    if (!accessToken) return;
    if (section === 'gmail' && gmailMessages.length === 0 && !isLoadingGmail && !gmailError) {
      void loadGmail();
    } else if (section === 'tasks' && taskLists.length === 0 && !isLoadingTasks && !tasksError) {
      void loadTaskListsAndTasks();
    } else if (section === 'forms' && driveForms.length === 0 && !isLoadingForms && !formsError) {
      void loadDriveFormList();
    }
  }, [
    accessToken,
    section,
    gmailMessages.length,
    isLoadingGmail,
    gmailError,
    taskLists.length,
    isLoadingTasks,
    tasksError,
    driveForms.length,
    isLoadingForms,
    formsError,
    loadGmail,
    loadTaskListsAndTasks,
    loadDriveFormList,
  ]);

  const renderConnectGate = (serviceLabel: string) => (
    <div className="flex-1 flex items-center justify-center p-6">
      <div className="max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-center">
        <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900 flex items-center justify-center text-blue-600 dark:text-blue-400 mx-auto">
          <Sparkles className="w-6 h-6" />
        </div>
        <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
          بەستنەوەی Google Workspace بۆ {serviceLabel}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          بۆ بەکارهێنانی Gmail، Google Meet، Google Tasks و Google Forms بە شێوەی ڕاستەوخۆ، پێویستە ڕەزامەندی دەستڕاگەیشتنی Google Workspace بدەیت. تۆکنەکە تەنها لە یادگەی کاتیی ئەپەکەدا دەمێنێتەوە.
        </p>

        {authError && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-right text-slate-800 dark:text-slate-200 flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>{authError.message}</span>
            </div>
            <button
              type="button"
              onClick={onClearAuthError}
              className="text-slate-500 hover:text-slate-800 shrink-0"
            >
              داخستن
            </button>
          </div>
        )}

        <div className="flex justify-center pt-1">
          <GoogleSignInButton
            onClick={() => void onConnectGoogleChat()}
            loading={isConnectingChat}
            label="بەستنەوەی Google Workspace"
          />
        </div>
      </div>
    </div>
  );

  const subTabs: Array<{ id: WorkspaceSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'gmail', label: 'Gmail', icon: Mail },
    { id: 'meet', label: 'Google Meet', icon: Video },
    { id: 'tasks', label: 'Google Tasks', icon: CheckSquare },
    { id: 'forms', label: 'Google Forms', icon: ClipboardList },
    { id: 'chat', label: 'Google Chat', icon: MessageSquare },
    { id: 'notes', label: 'تێبینی و Keep', icon: StickyNote },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-50/40 dark:bg-[#090d16]">
      {/* Workspace Service Sub-navigation Bar */}
      <div className="shrink-0 px-3 sm:px-6 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2 overflow-x-auto">
        {subTabs.map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}

        {hasChatToken && (
          <div className="ms-auto flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 font-semibold whitespace-nowrap shrink-0 px-2">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Workspace بەستراوەتەوە</span>
          </div>
        )}
      </div>

      {/* Section: Google Chat (Preserves 100% of existing GoogleChatPanel functionality) */}
      {section === 'chat' && <GoogleChatPanel {...props} />}

      {/* Section: Gmail */}
      {section === 'gmail' &&
        (!accessToken ? (
          renderConnectGate('Gmail')
        ) : (
          <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
            {/* Inbox List & Search */}
            <aside className="w-full md:w-80 lg:w-96 shrink-0 border-b md:border-b-0 md:border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col max-h-[42dvh] md:max-h-none">
              <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setComposeOpen((v) => !v)}
                    className="flex-1 min-h-[38px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <PenSquare className="w-4 h-4" />
                    <span>نووسینی ئیمەیڵ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadGmail()}
                    disabled={isLoadingGmail}
                    aria-label="نوێکردنەوەی Gmail"
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className={`w-4 h-4 ${isLoadingGmail ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void loadGmail(gmailQuery);
                  }}
                  className="flex items-center gap-1.5"
                >
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      dir="auto"
                      value={gmailQuery}
                      onChange={(e) => setGmailQuery(e.target.value)}
                      placeholder="گەڕان لە ئیمەیڵەکان (from:, subject:)…"
                      className="w-full min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-8 pl-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <button
                    type="submit"
                    className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    گەڕان
                  </button>
                </form>
              </div>

              {gmailError && (
                <div className="m-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-2.5 text-xs text-amber-900 dark:text-amber-200">
                  {gmailError}
                </div>
              )}

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {isLoadingGmail && gmailMessages.length === 0 ? (
                  <div className="p-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>نامەکانی Gmail دەهێنرێن…</span>
                  </div>
                ) : gmailMessages.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    هیچ ئیمەیڵێک نەدۆزرایەوە.
                  </div>
                ) : (
                  gmailMessages.map((item) => {
                    const active = selectedGmail?.id === item.id && !composeOpen;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setComposeOpen(false);
                          setSelectedGmail(item);
                        }}
                        className={`w-full text-right p-3.5 space-y-1 transition-colors ${
                          active
                            ? 'bg-blue-50 dark:bg-blue-950/35 border-r-2 border-blue-600'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs truncate ${
                              item.isUnread
                                ? 'font-bold text-slate-950 dark:text-white'
                                : 'font-medium text-slate-700 dark:text-slate-300'
                            }`}
                            dir="auto"
                          >
                            {item.from}
                          </span>
                          {item.isUnread && (
                            <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
                          )}
                        </div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate" dir="auto">
                          {item.subject}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1" dir="auto">
                          {item.snippet}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </aside>

            {/* Email Reader / Composer */}
            <section className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
              {composeOpen ? (
                <div className="max-w-2xl mx-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-slate-950 dark:text-white">
                      نووسینی ئیمەیڵی نوێ
                    </h3>
                    <button
                      type="button"
                      onClick={() => setComposeOpen(false)}
                      className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      داخستن
                    </button>
                  </div>

                  <div className="space-y-3">
                    <input
                      type="email"
                      dir="ltr"
                      value={composeTo}
                      onChange={(e) => setComposeTo(e.target.value)}
                      placeholder="recipient@example.com"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <input
                      type="text"
                      dir="auto"
                      value={composeSubject}
                      onChange={(e) => setComposeSubject(e.target.value)}
                      placeholder="ناونیشانی ئیمەیڵ…"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <textarea
                      rows={7}
                      dir="auto"
                      value={composeBody}
                      onChange={(e) => setComposeBody(e.target.value)}
                      placeholder="ناوەڕۆکی ئیمەیڵ بنووسە…"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={!composeTo.trim() || !composeBody.trim()}
                        onClick={() => {
                          setConfirmRequest({
                            title: 'دڵنیاکردنەوەی ناردنی ئیمەیڵ',
                            description: 'ئایا دڵنیایت لە ناردنی ئەم ئیمەیڵە لە ڕێگەی هەژماری Gmailـەکەتەوە؟',
                            detailLines: [
                              `بۆ: ${composeTo.trim()}`,
                              `ناونیشان: ${composeSubject.trim() || '(بێ ناونیشان)'}`,
                            ],
                            confirmLabel: 'ناردنی ئیمەیڵ',
                            onConfirm: async () => {
                              await sendGmailMessage(
                                accessToken,
                                composeTo,
                                composeSubject,
                                composeBody
                              );
                              setComposeTo('');
                              setComposeSubject('');
                              setComposeBody('');
                              setComposeOpen(false);
                              await loadGmail();
                            },
                          });
                        }}
                        className="min-h-[42px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-40"
                      >
                        <Send className="w-4 h-4" />
                        <span>ناردن</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : selectedGmail ? (
                <div className="max-w-3xl mx-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-base sm:text-lg font-bold text-slate-950 dark:text-white" dir="auto">
                        {selectedGmail.subject}
                      </h3>
                      <div className="text-xs text-slate-600 dark:text-slate-400" dir="auto">
                        لەلایەن: {selectedGmail.from}
                      </div>
                      {selectedGmail.date && (
                        <div className="text-[11px] font-mono text-slate-400" dir="ltr">
                          {selectedGmail.date}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onSendSummaryToIntel(
                            `تکایە ئەم ئیمەیڵە بە سادەیی بە کوردی سۆرانی پوخت بکەرەوە و پێشنیاری وەڵامێکی گونجاوی بۆ بنووسە:\n\nلەلایەن: ${selectedGmail.from}\nناونیشان: ${selectedGmail.subject}\n\nدەق:\n${selectedGmail.bodyText.slice(0, 6000)}`
                          )
                        }
                        className="min-h-[38px] px-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 inline-flex items-center gap-1.5"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>پوختە و شیکردنەوە بە AI</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setConfirmRequest({
                            title: 'سڕینەوەی ئیمەیڵ',
                            description: 'ئەم ئیمەیڵە دەگوازرێتەوە بۆ سەتڵی خاشاک (Trash) لە Gmail.',
                            detailLines: [selectedGmail.subject],
                            confirmLabel: 'گواستنەوە بۆ خاشاک',
                            danger: true,
                            onConfirm: async () => {
                              await trashGmailMessage(accessToken, selectedGmail.id);
                              setSelectedGmail(null);
                              await loadGmail();
                            },
                          });
                        }}
                        className="min-h-[38px] px-3 rounded-xl border border-red-200 dark:border-red-900/60 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>سڕینەوە</span>
                      </button>
                    </div>
                  </div>

                  <div
                    dir="auto"
                    className="text-sm sm:text-base text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed"
                  >
                    {selectedGmail.bodyText || selectedGmail.snippet}
                  </div>
                </div>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-slate-500">
                  ئیمەیڵێک هەڵبژێرە بۆ خوێندنەوە یان ئیمەیڵێکی نوێ بنووسە.
                </div>
              )}
            </section>
          </div>
        ))}

      {/* Section: Google Meet */}
      {section === 'meet' &&
        (!accessToken ? (
          renderConnectGate('Google Meet')
        ) : (
          <div className="flex-1 overflow-y-auto p-4 sm:p-8">
            <div className="max-w-2xl mx-auto space-y-5">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="space-y-1">
                    <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white flex items-center gap-2">
                      <Video className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                      <span>دروستکردنی کۆبوونەوەی خێرای Google Meet</span>
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      بە یەک کلیک ژوورێکی ڕاستەقینەی Google Meet لەسەر هەژمارەکەت دروست بکە و لینکەکەی هاوبەش بکە.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setMeetError(null);
                      setConfirmRequest({
                        title: 'دروستکردنی ژووری Google Meet',
                        description: 'ژوورێکی نوێی کۆبوونەوە لەسەر هەژماری Google Meetـەکەت دروست دەکرێت.',
                        confirmLabel: 'دروستکردنی ژوور',
                        onConfirm: async () => {
                          try {
                            const created = await createGoogleMeetSpace(accessToken);
                            setMeetRooms((prev) => [created, ...prev]);
                          } catch (err: unknown) {
                            handleApiError(
                              err,
                              setMeetError,
                              'نەتوانرا ژووری Google Meet دروست بکرێت.'
                            );
                            throw err;
                          }
                        },
                      });
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2"
                  >
                    <Plus className="w-4 h-4" />
                    <span>ژووری نوێی Meet</span>
                  </button>
                </div>

                {meetError && (
                  <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200">
                    {meetError}
                  </div>
                )}
              </div>

              {meetRooms.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 px-1">
                    ژوورە دروستکراوەکان
                  </h3>
                  {meetRooms.map((room, idx) => {
                    const uri = room.meetingUri || '';
                    return (
                      <div
                        key={room.name || idx}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="text-sm font-bold text-slate-900 dark:text-white font-mono">
                            {room.meetingCode || room.name}
                          </div>
                          {uri && (
                            <div className="text-xs font-mono text-blue-600 dark:text-blue-400 truncate max-w-md" dir="ltr">
                              {uri}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {uri && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  await navigator.clipboard.writeText(uri).catch(() => {});
                                  setCopiedMeetUri(uri);
                                  window.setTimeout(() => setCopiedMeetUri(null), 1800);
                                }}
                                className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                {copiedMeetUri === uri ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    <span>کۆپی کرا</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>کۆپی لینک</span>
                                  </>
                                )}
                              </button>
                              <a
                                href={uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>چوونەژوورەوە</span>
                              </a>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ))}

      {/* Section: Google Tasks */}
      {section === 'tasks' &&
        (!accessToken ? (
          renderConnectGate('Google Tasks')
        ) : (
          <div className="flex-1 overflow-y-auto p-4 sm:p-8">
            <div className="max-w-3xl mx-auto space-y-5">
              {/* Task Lists Bar */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {taskLists.map((tl) => (
                    <button
                      key={tl.id}
                      type="button"
                      onClick={() => {
                        setSelectedTaskListId(tl.id);
                        void loadTasksForList(tl.id);
                      }}
                      className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold transition-colors ${
                        selectedTaskListId === tl.id
                          ? 'bg-blue-600 text-white'
                          : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {tl.title}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => void loadTaskListsAndTasks()}
                  disabled={isLoadingTasks}
                  className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingTasks ? 'animate-spin' : ''}`} />
                  <span>نوێکردنەوە</span>
                </button>
              </div>

              {tasksError && (
                <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-3 text-xs text-amber-900 dark:text-amber-200">
                  {tasksError}
                </div>
              )}

              {/* Create Task Form */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    dir="auto"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder="ناونیشانی ئەرکی نوێ (Task)…"
                    className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    disabled={!newTaskTitle.trim() || !selectedTaskListId}
                    onClick={() => {
                      const titleSnap = newTaskTitle.trim();
                      const notesSnap = newTaskNotes.trim();
                      setConfirmRequest({
                        title: 'زیادکردنی ئەرک بۆ Google Tasks',
                        description: 'ئەم ئەرکە لە لیستی هەڵبژێردراوی Google Tasks زیاد دەکرێت.',
                        detailLines: [titleSnap, ...(notesSnap ? [notesSnap] : [])],
                        confirmLabel: 'زیادکردن',
                        onConfirm: async () => {
                          await createGoogleTask(
                            accessToken,
                            selectedTaskListId,
                            titleSnap,
                            notesSnap
                          );
                          setNewTaskTitle('');
                          setNewTaskNotes('');
                          await loadTasksForList(selectedTaskListId);
                        },
                      });
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
                  >
                    <Plus className="w-4 h-4" />
                    <span>زیادکردن</span>
                  </button>
                </div>
                <input
                  type="text"
                  dir="auto"
                  value={newTaskNotes}
                  onChange={(e) => setNewTaskNotes(e.target.value)}
                  placeholder="تێبینی یان وردەکاری (ئارەزوومەندانە)…"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {/* Tasks List */}
              <div className="space-y-2">
                {isLoadingTasks && tasks.length === 0 ? (
                  <div className="p-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>ئەرکەکان دەهێنرێن…</span>
                  </div>
                ) : tasks.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
                    هیچ ئەرکێک لەم لیستەدا نییە.
                  </div>
                ) : (
                  tasks.map((task) => {
                    const completed = task.status === 'completed';
                    return (
                      <div
                        key={task.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-start justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            const nextStatus = completed ? 'needsAction' : 'completed';
                            setConfirmRequest({
                              title: completed
                                ? 'کردنەوەی ئەرک'
                                : 'تەواوکردنی ئەرک',
                              description: completed
                                ? 'ئایا دڵنیایت دەتەوێت ئەم ئەرکە بگەڕێنیتەوە دۆخی چالاک؟'
                                : 'ئایا دڵنیایت ئەم ئەرکە وەک تەواوبوو نیشانە بکەیت؟',
                              detailLines: [task.title],
                              confirmLabel: completed ? 'گەڕاندنەوە' : 'تەواوکردن',
                              onConfirm: async () => {
                                await toggleGoogleTaskStatus(
                                  accessToken,
                                  selectedTaskListId,
                                  task.id,
                                  nextStatus
                                );
                                await loadTasksForList(selectedTaskListId);
                              },
                            });
                          }}
                          className="flex items-start gap-3 text-right flex-1 min-w-0"
                        >
                          {completed ? (
                            <CheckSquare className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                          ) : (
                            <Square className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0 space-y-1">
                            <div
                              className={`text-sm font-semibold ${
                                completed
                                  ? 'line-through text-slate-400'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                              dir="auto"
                            >
                              {task.title}
                            </div>
                            {task.notes && (
                              <div className="text-xs text-slate-500 dark:text-slate-400" dir="auto">
                                {task.notes}
                              </div>
                            )}
                          </div>
                        </button>

                        <button
                          type="button"
                          aria-label={`سڕینەوەی ${task.title}`}
                          onClick={() => {
                            setConfirmRequest({
                              title: 'سڕینەوەی ئەرک',
                              description: 'ئەم ئەرکە بە یەکجاری لە Google Tasks دەسڕدرێتەوە.',
                              detailLines: [task.title],
                              confirmLabel: 'سڕینەوە',
                              danger: true,
                              onConfirm: async () => {
                                await deleteGoogleTask(
                                  accessToken,
                                  selectedTaskListId,
                                  task.id
                                );
                                await loadTasksForList(selectedTaskListId);
                              },
                            });
                          }}
                          className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        ))}

      {/* Section: Google Forms */}
      {section === 'forms' &&
        (!accessToken ? (
          renderConnectGate('Google Forms')
        ) : (
          <div className="flex-1 overflow-y-auto p-4 sm:p-8">
            <div className="max-w-4xl mx-auto space-y-5">
              {/* Open Form by URL/ID + Discover Drive Forms */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-base sm:text-lg font-bold text-slate-950 dark:text-white flex items-center gap-2">
                    <FileSpreadsheet className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                    <span>Google Forms · پرسیار و وەڵامەکان</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => void loadDriveFormList()}
                    disabled={isLoadingForms}
                    className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingForms ? 'animate-spin' : ''}`} />
                    <span>نوێکردنەوە</span>
                  </button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleOpenForm(formInput);
                  }}
                  className="flex flex-col sm:flex-row gap-2"
                >
                  <input
                    type="text"
                    dir="ltr"
                    value={formInput}
                    onChange={(e) => setFormInput(e.target.value)}
                    placeholder="https://docs.google.com/forms/d/.../edit یان Form ID"
                    className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="submit"
                    disabled={isLoadingForms || !formInput.trim()}
                    className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-40"
                  >
                    کردنەوەی فۆڕم
                  </button>
                </form>

                {driveForms.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      فۆڕمەکانی ناو Google Drive
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {driveForms.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => {
                            setFormInput(f.id);
                            void handleOpenForm(f.id);
                          }}
                          className={`px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                            activeForm?.formId === f.id
                              ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:border-blue-500'
                          }`}
                        >
                          {f.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {formsError && (
                  <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-3 text-xs text-amber-900 dark:text-amber-200">
                    {formsError}
                  </div>
                )}
              </div>

              {/* Active Form Details & Responses */}
              {activeForm && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                    <div className="space-y-1">
                      <h3 className="text-lg font-bold text-slate-950 dark:text-white" dir="auto">
                        {activeForm.title}
                      </h3>
                      {activeForm.description && (
                        <p className="text-xs text-slate-600 dark:text-slate-400" dir="auto">
                          {activeForm.description}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const qaDump = formResponses
                            .slice(0, 12)
                            .map(
                              (r, idx) =>
                                `وەڵام ${idx + 1}: ${r.answersPreview
                                  .map((a) => `${a.questionTitle}: ${a.value}`)
                                  .join(' | ')}`
                            )
                            .join('\n');
                          onSendSummaryToIntel(
                            `تکایە ئەم فۆڕم و وەڵامانەی Google Forms بە کوردی سۆرانی شیکار بکە و دەرەنجامی سەرەکی بخەرە ڕوو:\nناوی فۆڕم: ${activeForm.title}\nژمارەی پرسیارەکان: ${activeForm.items.length}\nژمارەی وەڵامەکان: ${formResponses.length}\n\n${qaDump}`
                          );
                        }}
                        className="min-h-[38px] px-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs font-semibold text-blue-700 dark:text-blue-300 inline-flex items-center gap-1.5"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>شیکردنەوەی وەڵامەکان بە AI</span>
                      </button>

                      {activeForm.responderUri && (
                        <a
                          href={activeForm.responderUri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>لینکی فۆڕم</span>
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        پرسیارەکان ({activeForm.items.length})
                      </h4>
                      <div className="space-y-2">
                        {activeForm.items.map((item, idx) => (
                          <div
                            key={item.itemId || idx}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs font-medium text-slate-800 dark:text-slate-200"
                            dir="auto"
                          >
                            {idx + 1}. {item.title}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        وەڵامە تۆمارکراوەکان ({formResponses.length})
                      </h4>
                      {formResponses.length === 0 ? (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 text-xs text-slate-500">
                          هێشتا هیچ وەڵامێک تۆمار نەکراوە.
                        </div>
                      ) : (
                        <div className="space-y-2 max-h-80 overflow-y-auto">
                          {formResponses.map((resp) => (
                            <div
                              key={resp.responseId}
                              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1.5 text-xs"
                            >
                              {resp.answersPreview.map((ans, aIdx) => (
                                <div key={aIdx} dir="auto">
                                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                                    {ans.questionTitle}:{' '}
                                  </span>
                                  <span className="text-slate-900 dark:text-white">
                                    {ans.value}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}

      {/* Section: Quick Notes & Enterprise Google Keep Notice */}
      {section === 'notes' && (
        <div className="flex-1 overflow-y-auto p-4 sm:p-8">
          <div className="max-w-3xl mx-auto space-y-5">
            <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/25 p-4 flex items-start gap-3 text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
              <Info className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold text-slate-900 dark:text-white">
                  تێبینی دەربارەی Google Keep API
                </div>
                <p>
                  خزمەتگوزاری فەرمیی Google Keep API لەلایەن گۆگڵەوە تەنها بۆ ئەپە کۆمپانیاییەکان (Enterprise Domain-Wide Delegation) کراوەتەوە و لە ڕێگەی چوونەژوورەوەی ئاسایی وێبەوە ڕێگەپێدراو نییە. بۆیە لێرەدا دەفتەری تێبینیی خێرا و پارێزراو لەسەر ئامێرەکەی خۆت دابینکراوە و دەتوانیت ڕاستەوخۆ تێبینییەکان بنێریت بۆ AI.
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!noteContent.trim() && !noteTitle.trim()) return;
                const created: LocalQuickNote = {
                  id: `note-${Date.now()}`,
                  title: noteTitle.trim() || 'تێبینیی نوێ',
                  content: noteContent.trim(),
                  updatedAt: Date.now(),
                };
                setQuickNotes((prev) => [created, ...prev]);
                setNoteTitle('');
                setNoteContent('');
              }}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <input
                type="text"
                dir="auto"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="سەردێڕی تێبینی…"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <textarea
                rows={4}
                dir="auto"
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                placeholder="تێبینییەکەت لێرە بنووسە…"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!noteTitle.trim() && !noteContent.trim()}
                  className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Plus className="w-4 h-4" />
                  <span>پاشەکەوتکردنی تێبینی</span>
                </button>
              </div>
            </form>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {quickNotes.map((note) => (
                <div
                  key={note.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <h4 className="font-bold text-sm text-slate-900 dark:text-white" dir="auto">
                      {note.title}
                    </h4>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed" dir="auto">
                      {note.content}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() =>
                        onSendSummaryToIntel(
                          `دەربارەی ئەم تێبینییەم هاوکاریم بکە:\nسەردێڕ: ${note.title}\nناوەڕۆک: ${note.content}`
                        )
                      }
                      className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>ناردن بۆ AI</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setQuickNotes((prev) => prev.filter((n) => n.id !== note.id))
                      }
                      aria-label={`سڕینەوەی ${note.title}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <WorkspaceConfirmModal
        request={confirmRequest}
        onClose={() => setConfirmRequest(null)}
      />
    </div>
  );
};
