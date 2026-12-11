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

export interface IntelAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'pdf' | 'text';
  data?: string;
  previewUrl?: string;
  textContent?: string;
}

export interface GeneratedVisual {
  id: string;
  title: string;
  svg: string;
  aspectRatio?: string;
  caption?: string;
}

export interface GeneratedImage {
  id: string;
  url: string;
  mimeType?: string;
  prompt?: string;
}

export interface IntelMessage {
  id: string;
  role: 'user' | 'bot' | 'err';
  text: string;
  timestamp: number;
  sources?: GroundingSource[];
  searchQueries?: string[];
  attachedUrls?: string[];
  attachments?: IntelAttachment[];
  visuals?: GeneratedVisual[];
  generatedImages?: GeneratedImage[];
  mode?: 'search' | 'voice' | 'image' | 'file';
  isStreaming?: boolean;
  isRateLimit?: boolean;
  isUnavailable?: boolean;
  retryQuery?: string;
  retryAction?: 'intel' | 'image';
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

export interface LocalChatSpace {
  id: string;
  name: string;
  createdAt: number;
  messages: GoogleChatMessage[];
}

export interface SavedPrefs {
  voice: VoiceOption;
  mode: ResponseMode;
  language: LanguageFocus;
  intelDepth: IntelDepth;
  watchlist: string[];
}
