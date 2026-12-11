export type LanguageFocus = 'auto' | 'ckb' | 'ar' | 'en';
export type VoiceOption = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';
export type ResponseMode = 'fast' | 'thoughtful';
export type IntelDepth = 'fast' | 'balanced' | 'deep';
export type WorkspaceTab = 'intel' | 'radar' | 'chat';

export interface GroundingSource {
  title: string;
  url: string;
  domain: string;
}

export interface IntelMessage {
  id: string;
  role: 'user' | 'bot' | 'err';
  text: string;
  timestamp: number;
  sources?: GroundingSource[];
  searchQueries?: string[];
  attachedUrls?: string[];
  mode?: 'search' | 'voice';
  isStreaming?: boolean;
  isRateLimit?: boolean;
  isUnavailable?: boolean;
  retryQuery?: string;
  errorDetail?: string;
  usedSearch?: boolean;
}

export interface ChatThread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: IntelMessage[];
}

export type PulseCategory =
  | 'breaking'
  | 'social'
  | 'ai_tech'
  | 'markets'
  | 'kurdistan'
  | 'custom';

export interface PulseItem {
  id: string;
  headline: string;
  summary: string;
  channel: string;
  impact: 'breaking' | 'trending' | 'update';
  timeframe: string;
  suggestedFollowUp: string;
}

export interface PulseResponse {
  updatedAt: string;
  overview: string;
  items: PulseItem[];
  sources: GroundingSource[];
  searchQueries: string[];
}

export interface GoogleChatSpace {
  name: string;
  type?: string;
  spaceType?: string;
  displayName?: string;
  singleUserBotDm?: boolean;
  spaceThreadingState?: string;
  externalUserAllowed?: boolean;
}

export interface GoogleChatSender {
  name?: string;
  displayName?: string;
  type?: string;
  domainId?: string;
}

export interface GoogleChatMessage {
  name: string;
  sender?: GoogleChatSender;
  createTime?: string;
  text?: string;
  formattedText?: string;
  thread?: {
    name?: string;
  };
}

export interface GoogleChatMember {
  name: string;
  state?: string;
  role?: string;
  member?: {
    name?: string;
    displayName?: string;
    type?: string;
  };
}

export interface GoogleChatWebhook {
  id: string;
  name: string;
  url: string;
  createdAt: number;
}

export interface SavedPrefs {
  voice: VoiceOption;
  mode: ResponseMode;
  language: LanguageFocus;
  intelDepth: IntelDepth;
  watchlist: string[];
}
