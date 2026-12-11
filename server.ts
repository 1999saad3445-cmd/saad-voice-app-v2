import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  type FunctionDeclaration,
  GoogleGenAI,
  type LiveServerMessage,
  Modality,
  ThinkingLevel,
  Type,
} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_VOICES = new Set([
  'Kore',
  'Zephyr',
  'Puck',
  'Charon',
  'Fenrir',
]);

type LanguageFocus = 'auto' | 'ckb' | 'ar' | 'en';
type ResponseMode = 'fast' | 'thoughtful';
type IntelDepth = 'fast' | 'balanced' | 'deep';

interface GroundingSource {
  title: string;
  url: string;
  domain: string;
}

function getTodayLabel(): string {
  return new Date().toISOString().slice(0, 10);
}

function getLanguageInstruction(language: LanguageFocus): string {
  if (language === 'ckb') {
    return 'Always respond in clear, natural, modern Kurdish Sorani (سۆرانی). Keep technical terms accurate.';
  }
  if (language === 'ar') {
    return 'Always respond in clear, natural Arabic.';
  }
  if (language === 'en') {
    return 'Always respond in clear, natural English.';
  }
  return 'Respond in the same language the user writes in (Kurdish Sorani, Arabic, or English). Default to Kurdish Sorani if ambiguous.';
}

function buildLiveSystemInstruction(language: LanguageFocus): string {
  const base = `You are Saad (سەعد), a versatile, high-capability, precision-driven 2026 live voice and intelligence assistant. Today's date is ${getTodayLabel()}. Speak naturally without markdown formatting, bullet symbols, or asterisks. Preserve exact technical and scientific terms accurately, clearly distinguish verified facts from assumptions or estimates, and never fabricate facts or citations.`;
  if (language === 'ckb') {
    return `${base} Always reply in clear, natural, accurate Central Kurdish (سۆرانی). Keep answers structured, concise, and conversational.`;
  }
  if (language === 'ar') {
    return `${base} Always reply in clear, natural Arabic. Keep answers clear, warm, and conversational.`;
  }
  if (language === 'en') {
    return `${base} Always reply in clear, natural English. Keep answers clear, warm, and conversational.`;
  }
  return `${base} Default to clear, natural, accurate Central Kurdish (سۆرانی) unless the user speaks or writes in Arabic or English, in which case match their language cleanly.`;
}

function extractDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return 'web';
  }
}

function extractGroundingMetadata(candidate: unknown): {
  sources: GroundingSource[];
  searchQueries: string[];
} {
  const meta = (
    candidate as {
      groundingMetadata?: {
        webSearchQueries?: string[];
        groundingChunks?: Array<{
          web?: { uri?: string; title?: string };
        }>;
      };
    }
  )?.groundingMetadata;

  const seen = new Set<string>();
  const sources: GroundingSource[] = [];

  for (const chunk of meta?.groundingChunks ?? []) {
    const uri = chunk?.web?.uri;
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    const domain = extractDomain(uri);
    sources.push({
      title: chunk?.web?.title?.trim() || domain,
      url: uri,
      domain,
    });
  }

  const searchQueries = Array.isArray(meta?.webSearchQueries)
    ? meta.webSearchQueries.filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
    : [];

  return { sources, searchQueries };
}

function extractJsonBlock<T>(rawText: string): T | null {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const startObj = candidate.indexOf('{');
    const endObj = candidate.lastIndexOf('}');
    if (startObj !== -1 && endObj > startObj) {
      try {
        return JSON.parse(candidate.slice(startObj, endObj + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function isValidSpaceName(space: unknown): space is string {
  return typeof space === 'string' && /^spaces\/[a-zA-Z0-9_-]+$/.test(space);
}

function getBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

function parseGeminiApiError(err: unknown): {
  status: number;
  isRateLimit: boolean;
  isUnavailable: boolean;
  isRetryable: boolean;
  message: string;
  detail?: string;
} {
  const rawMsg = err instanceof Error ? err.message : String(err || '');
  let code =
    typeof (err as { status?: unknown })?.status === 'number'
      ? ((err as { status: number }).status)
      : typeof (err as { code?: unknown })?.code === 'number'
        ? ((err as { code: number }).code)
        : 500;
  let statusText = '';
  let upstreamMessage = rawMsg;

  const startBrace = rawMsg.indexOf('{');
  if (startBrace !== -1) {
    try {
      const parsed = JSON.parse(rawMsg.slice(startBrace)) as {
        error?: { code?: number; status?: string; message?: string };
      };
      if (parsed.error?.code) code = parsed.error.code;
      if (parsed.error?.status) statusText = parsed.error.status;
      if (parsed.error?.message) upstreamMessage = parsed.error.message;
    } catch {
      // ignore non-json suffix
    }
  }

  const lower = `${rawMsg} ${upstreamMessage}`.toLowerCase();
  const isRateLimit =
    code === 429 ||
    statusText === 'RESOURCE_EXHAUSTED' ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('too many requests');

  const isUnavailable =
    code === 503 ||
    code === 502 ||
    code === 504 ||
    code === 500 ||
    statusText === 'UNAVAILABLE' ||
    statusText === 'DEADLINE_EXCEEDED' ||
    statusText === 'INTERNAL' ||
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout');

  const compactDetail = upstreamMessage
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);

  if (isRateLimit) {
    return {
      status: 429,
      isRateLimit: true,
      isUnavailable: false,
      isRetryable: true,
      detail: compactDetail || undefined,
      message:
        'سنووری بەکارهێنانی کاتی (Quota / 429) پڕبووە. تکایە کەمێک چاوەڕێ بکە و دووبارە هەوڵبدەرەوە.',
    };
  }

  if (isUnavailable) {
    return {
      status: 503,
      isRateLimit: false,
      isUnavailable: true,
      isRetryable: true,
      detail: compactDetail || undefined,
      message:
        'ئێستا فشاری زۆر لەسەر مۆدێلەکان هەیە (503). تکایە چەند چرکەیەک دووبارە هەوڵبدەرەوە.',
    };
  }

  if (
    code === 403 ||
    statusText === 'PERMISSION_DENIED' ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid')
  ) {
    return {
      status: code === 400 ? 400 : 403,
      isRateLimit: false,
      isUnavailable: false,
      isRetryable: false,
      detail: compactDetail || undefined,
      message:
        'کێشە لە کلیلی GEMINI_API_KEY هەیە یان ڕێگەپێدانی نییە. تکایە لە Settings > Secrets بیپشکنە.',
    };
  }

  return {
    status: code >= 400 && code < 600 ? code : 500,
    isRateLimit: false,
    isUnavailable: false,
    isRetryable: false,
    detail: compactDetail || undefined,
    message: rawMsg || 'هەڵەیەک لە پەیوەندی بە خزمەتگوزاری زیرەکی دەستکرد ڕوویدا.',
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Smart cooldown windows so requests skip blocked paid tools or overloaded models immediately (0ms wait)
let groundingBlockedUntil = 0;
let hydrogenUnavailableUntil = 0;

function isGroundingAllowed(): boolean {
  return Date.now() >= groundingBlockedUntil;
}

function isHydrogenHealthy(): boolean {
  return Date.now() >= hydrogenUnavailableUntil;
}

function markGroundingBlocked() {
  groundingBlockedUntil = Date.now() + 10 * 60 * 1000;
}

function markHydrogenUnavailable(ms = 90 * 1000) {
  hydrogenUnavailableUntil = Date.now() + ms;
}

const PULSE_CACHE_TTL_MS = 5 * 60 * 1000;
const pulseCache = new Map<string, { expiresAt: number; data: Record<string, unknown> }>();

// -----------------------------------------------------------------------------
// Free Real-Time Google News / Web / Social Search Fallback (Zero Paid Quota)
// -----------------------------------------------------------------------------
interface FreeSearchItem {
  title: string;
  url: string;
  domain: string;
  snippet: string;
  publishedAt: string;
  channel: string;
}

function decodeHtmlAndXml(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRssFeed(xml: string, defaultChannel: string): FreeSearchItem[] {
  const items: FreeSearchItem[] = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
  for (const block of itemMatches.slice(0, 10)) {
    const titleMatch = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i);
    const descMatch = block.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i);
    const pubMatch = block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i);
    const srcMatch = block.match(/<source\b[^>]*>([\s\S]*?)<\/source>/i);

    const title = titleMatch ? decodeHtmlAndXml(titleMatch[1]) : '';
    const rawLink = linkMatch ? decodeHtmlAndXml(linkMatch[1]) : '';
    const snippet = descMatch ? decodeHtmlAndXml(descMatch[1]) : '';
    const pubDate = pubMatch ? decodeHtmlAndXml(pubMatch[1]) : '';
    const sourceName = srcMatch ? decodeHtmlAndXml(srcMatch[1]) : defaultChannel;

    if (!title || !rawLink || !/^https?:\/\//i.test(rawLink)) continue;

    items.push({
      title,
      url: rawLink,
      domain: extractDomain(rawLink),
      snippet: snippet.slice(0, 280),
      publishedAt: pubDate || 'Today',
      channel: sourceName || defaultChannel,
    });
  }
  return items;
}

function expandKurdishSearchHints(query: string): string[] {
  const hints: string[] = [];
  const q = query.trim();
  const map: Array<[RegExp, string]> = [
    [/کوردستان|هەولێر|سلێمانی|دهۆک|هەڵەبجە|کەرکوک|هەرێم/i, 'هەرێمی کوردستان أخبار Kurdistan Erbil'],
    [/عێراق|بەغدا|عيراق/i, 'العراق أخبار Iraq Baghdad'],
    [/پشوو|پشووی|تەعتیل/i, 'عطلة رسمية العراق كوردستان official holiday Iraq Kurdistan'],
    [/مووچە|بەشەبودجە|بودجە/i, 'رواتب موظفي اقليم كردستان العراق budget salary'],
    [/بیتکۆین|کریپتۆ|دراو/i, 'Bitcoin crypto price today'],
    [/زێڕ|نەوت|دۆلار|بازاڕ/i, 'أسعار الذهب الدولار النفط العراق gold oil USD IQD today'],
    [/کەشوهەوا|باران|گەرما|سەرما/i, 'طقس العراق أربيل السليمانية weather forecast'],
    [/تۆپی پێ|یاری|وەرزش|چامپیۆنز/i, 'football soccer match results today news'],
    [/سۆشیاڵ|ترێند|تۆڕ/i, 'trending social media news today'],
    [/زیرەکی دەستکرد|ئەی ئای|جیمینی|AI/i, 'artificial intelligence AI Gemini news 2026'],
  ];
  const matchedTerms: string[] = [];
  for (const [pattern, replacement] of map) {
    if (pattern.test(q)) {
      matchedTerms.push(replacement);
    }
  }
  if (matchedTerms.length > 0) {
    hints.push(matchedTerms.slice(0, 2).join(' '));
  }
  return hints;
}

async function fetchGoogleNewsSearch(
  query: string,
  locale: 'iq' | 'global'
): Promise<FreeSearchItem[]> {
  const params =
    locale === 'iq'
      ? 'hl=ar&gl=IQ&ceid=IQ:ar'
      : 'hl=en-US&gl=US&ceid=US:en';
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${params}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SaadIntel/2026)' },
    signal: AbortSignal.timeout(2500),
  });
  if (!res.ok) return [];
  const xml = await res.text();
  return parseRssFeed(xml, 'Google News');
}

async function fetchGoogleNewsTopHeadlines(
  locale: 'iq' | 'global'
): Promise<FreeSearchItem[]> {
  const params =
    locale === 'iq'
      ? 'hl=ar&gl=IQ&ceid=IQ:ar'
      : 'hl=en-US&gl=US&ceid=US:en';
  const url = `https://news.google.com/rss?${params}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SaadIntel/2026)' },
    signal: AbortSignal.timeout(2500),
  });
  if (!res.ok) return [];
  const xml = await res.text();
  return parseRssFeed(xml, 'Google News');
}

async function fetchBingNewsSearch(query: string): Promise<FreeSearchItem[]> {
  const url = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SaadIntel/2026)' },
    signal: AbortSignal.timeout(2500),
  });
  if (!res.ok) return [];
  const xml = await res.text();
  return parseRssFeed(xml, 'Bing News');
}

async function fetchHackerNewsSearch(query: string): Promise<FreeSearchItem[]> {
  const url = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(query)}&hitsPerPage=6`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(2400),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    hits?: Array<{
      title?: string;
      story_title?: string;
      url?: string;
      story_url?: string;
      objectID?: string;
      created_at?: string;
      num_comments?: number;
      points?: number;
    }>;
  };
  const items: FreeSearchItem[] = [];
  for (const hit of data.hits ?? []) {
    const title = (hit.title || hit.story_title || '').trim();
    const itemUrl =
      hit.url ||
      hit.story_url ||
      (hit.objectID ? `https://news.ycombinator.com/item?id=${hit.objectID}` : '');
    if (!title || !itemUrl) continue;
    items.push({
      title,
      url: itemUrl,
      domain: extractDomain(itemUrl),
      snippet: `Hacker News discussion (${hit.points ?? 0} points · ${hit.num_comments ?? 0} comments)`,
      publishedAt: hit.created_at ? hit.created_at.slice(0, 16).replace('T', ' ') : 'Today',
      channel: 'Hacker News',
    });
  }
  return items;
}

async function fetchWikipediaSummary(query: string): Promise<FreeSearchItem[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=3&format=json`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'SaadIntel/2026' },
    signal: AbortSignal.timeout(2400),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    query?: { search?: Array<{ title?: string; snippet?: string }> };
  };
  const items: FreeSearchItem[] = [];
  for (const entry of data.query?.search ?? []) {
    if (!entry.title) continue;
    const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(entry.title.replace(/ /g, '_'))}`;
    items.push({
      title: entry.title,
      url: pageUrl,
      domain: 'en.wikipedia.org',
      snippet: decodeHtmlAndXml(entry.snippet || ''),
      publishedAt: 'Reference',
      channel: 'Wikipedia',
    });
  }
  return items;
}

async function fetchPublicUrlSnippet(targetUrl: string): Promise<FreeSearchItem | null> {
  try {
    const res = await fetch(targetUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SaadIntel/2026)' },
      signal: AbortSignal.timeout(2800),
    });
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 40000);
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const descMatch =
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["']/i) ||
      html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([\s\S]*?)["']/i);
    const bodyText = decodeHtmlAndXml(
      html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    ).slice(0, 600);
    const title = titleMatch ? decodeHtmlAndXml(titleMatch[1]) : extractDomain(targetUrl);
    const snippet = descMatch ? decodeHtmlAndXml(descMatch[1]) : bodyText;
    return {
      title,
      url: targetUrl,
      domain: extractDomain(targetUrl),
      snippet,
      publishedAt: 'Live URL',
      channel: extractDomain(targetUrl),
    };
  } catch {
    return null;
  }
}

async function fetchFreeLiveSearchContext(
  query: string,
  options?: { urls?: string[]; includeTopHeadlines?: boolean }
): Promise<{
  items: FreeSearchItem[];
  sources: GroundingSource[];
  searchQueries: string[];
  formattedContext: string;
}> {
  const hints = expandKurdishSearchHints(query);
  const queriesToRun = [query.trim(), ...hints].filter(Boolean);

  const tasks: Array<Promise<FreeSearchItem[]>> = [
    fetchGoogleNewsSearch(query, 'iq').catch(() => []),
    fetchGoogleNewsSearch(query, 'global').catch(() => []),
    fetchBingNewsSearch(query).catch(() => []),
    fetchHackerNewsSearch(hints[0] || query).catch(() => []),
    fetchWikipediaSummary(hints[0] || query).catch(() => []),
  ];

  for (const hintQuery of hints) {
    tasks.push(fetchGoogleNewsSearch(hintQuery, 'iq').catch(() => []));
    tasks.push(fetchBingNewsSearch(hintQuery).catch(() => []));
  }

  if (options?.includeTopHeadlines) {
    tasks.push(fetchGoogleNewsTopHeadlines('iq').catch(() => []));
    tasks.push(fetchGoogleNewsTopHeadlines('global').catch(() => []));
  }

  if (options?.urls && options.urls.length > 0) {
    tasks.push(
      Promise.all(options.urls.map((u) => fetchPublicUrlSnippet(u))).then((res) =>
        res.filter((x): x is FreeSearchItem => x !== null)
      )
    );
  }

  const batches = await Promise.all(tasks);
  const combined = batches.flat();
  const seen = new Set<string>();
  const deduped: FreeSearchItem[] = [];

  for (const item of combined) {
    const key = `${item.title.toLowerCase().slice(0, 60)}::${item.domain}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
    if (deduped.length >= 14) break;
  }

  const sources: GroundingSource[] = [];
  const seenUrls = new Set<string>();
  for (const item of deduped) {
    if (seenUrls.has(item.url)) continue;
    seenUrls.add(item.url);
    sources.push({
      title: item.title,
      url: item.url,
      domain: item.domain,
    });
  }

  const formattedContext =
    deduped.length > 0
      ? deduped
          .map(
            (item, idx) =>
              `[${idx + 1}] (${item.channel} · ${item.publishedAt}) ${item.title}\nSnippet: ${item.snippet}\nURL: ${item.url}`
          )
          .join('\n\n')
      : 'No live news matches returned for this specific query.';

  return {
    items: deduped,
    sources,
    searchQueries: queriesToRun,
    formattedContext,
  };
}

async function fetchFreeCategoryPulse(
  category: string,
  topic: string
): Promise<{
  items: FreeSearchItem[];
  sources: GroundingSource[];
  searchQueries: string[];
  formattedContext: string;
}> {
  const queryMap: Record<string, { iqQuery?: string; globalQuery: string; hn?: boolean }> = {
    breaking: {
      iqQuery: 'عاجل أخبار اليوم العراق الشرق الأوسط',
      globalQuery: 'breaking world news today',
    },
    social: {
      iqQuery: 'ترند سوشيال ميديا X يوتيوب',
      globalQuery: 'viral trending social media X Reddit YouTube today',
      hn: true,
    },
    ai_tech: {
      globalQuery: 'AI artificial intelligence tech news 2026',
      hn: true,
    },
    markets: {
      iqQuery: 'أسعار الذهب النفط الدولار بيتكوين اليوم',
      globalQuery: 'gold oil bitcoin stock market news today',
    },
    kurdistan: {
      iqQuery: 'هەرێمی کوردستان أربيل السليمانية أخبار',
      globalQuery: 'Kurdistan Erbil Iraq news today',
    },
    custom: {
      iqQuery: topic.trim(),
      globalQuery: topic.trim() || 'world news today',
      hn: true,
    },
  };

  const cfg = queryMap[category] || queryMap.breaking;
  const tasks: Array<Promise<FreeSearchItem[]>> = [
    fetchGoogleNewsSearch(cfg.globalQuery, 'global').catch(() => []),
    fetchBingNewsSearch(cfg.globalQuery).catch(() => []),
  ];
  if (cfg.iqQuery) {
    tasks.push(fetchGoogleNewsSearch(cfg.iqQuery, 'iq').catch(() => []));
  }
  if (cfg.hn) {
    tasks.push(fetchHackerNewsSearch(cfg.globalQuery).catch(() => []));
  }
  if (category === 'breaking') {
    tasks.push(fetchGoogleNewsTopHeadlines('global').catch(() => []));
    tasks.push(fetchGoogleNewsTopHeadlines('iq').catch(() => []));
  }

  const batches = await Promise.all(tasks);
  const combined = batches.flat();
  const seen = new Set<string>();
  const items: FreeSearchItem[] = [];
  for (const item of combined) {
    const key = item.title.toLowerCase().slice(0, 60);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
    if (items.length >= 12) break;
  }

  const sources: GroundingSource[] = items.map((item) => ({
    title: item.title,
    url: item.url,
    domain: item.domain,
  }));

  const formattedContext = items
    .map(
      (item, idx) =>
        `[${idx + 1}] (${item.channel} · ${item.publishedAt}) ${item.title}\n${item.snippet}\nURL: ${item.url}`
    )
    .join('\n\n');

  return {
    items,
    sources,
    searchQueries: [cfg.iqQuery, cfg.globalQuery].filter((x): x is string => Boolean(x)),
    formattedContext,
  };
}

interface ClientMessage {
  type: 'setup' | 'audio' | 'text' | 'audioEnd' | 'ping';
  voice?: string;
  mode?: ResponseMode;
  language?: LanguageFocus;
  data?: string;
  text?: string;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      configured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // ---------------------------------------------------------------------------
  // 1. Multimodal Live Search + Document/Image + Visual Streaming (/api/intel/ask)
  // ---------------------------------------------------------------------------
  const ALLOWED_ATTACHMENT_MIMES = new Set([
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
    'image/gif',
    'application/pdf',
  ]);

  function sanitizeServerSvg(rawSvg: string): string {
    const trimmed = rawSvg.trim();
    if (!trimmed.toLowerCase().includes('<svg')) return '';
    return trimmed
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/javascript:/gi, '')
      .replace(/data:text\/html/gi, '');
  }

  const renderVectorVisualTool: FunctionDeclaration = {
    name: 'render_vector_visual',
    description:
      'Render a crisp, clean, self-contained SVG diagram, flowchart, chart, architecture map, infographic, icon, or slide graphic directly inside the chat UI. Use ONLY for vector visuals, diagrams, charts, icons, or slide graphics — NEVER claim this generates photorealistic photography.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Short descriptive title for the visual in Kurdish Sorani or the requested language.',
        },
        aspectRatio: {
          type: Type.STRING,
          description: 'Target aspect ratio such as "16:9", "4:3", or "1:1".',
        },
        svg: {
          type: Type.STRING,
          description:
            'Complete valid standalone SVG markup starting with <svg xmlns="http://www.w3.org/2000/svg" viewBox="..."> with clean shapes, readable text labels, balanced colors, and zero <script> tags.',
        },
        caption: {
          type: Type.STRING,
          description: 'Brief 1-sentence explanation or legend for the visual.',
        },
      },
      required: ['title', 'svg'],
    },
  };

  app.post('/api/intel/ask', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error:
          'کلیلی GEMINI_API_KEY لە بەشی Secrets دانەنراوە. تکایە لە Settings > Secrets زیادی بکە.',
      });
      return;
    }

    interface IncomingAttachment {
      name?: string;
      mimeType?: string;
      kind?: 'image' | 'pdf' | 'text';
      data?: string;
      textContent?: string;
    }

    const {
      query = '',
      history = [],
      language = 'auto',
      depth = 'balanced',
      urls = [],
      attachments = [],
      chatContext = '',
      useSearch = true,
    } = req.body as {
      query?: string;
      history?: Array<{ role: 'user' | 'model'; text: string }>;
      language?: LanguageFocus;
      depth?: IntelDepth;
      urls?: string[];
      attachments?: IncomingAttachment[];
      chatContext?: string;
      useSearch?: boolean;
    };

    const safeAttachments = Array.isArray(attachments) ? attachments.slice(0, 4) : [];
    const trimmedQuery = typeof query === 'string' ? query.trim() : '';

    if (!trimmedQuery && safeAttachments.length === 0) {
      res.status(400).json({ error: 'تکایە پرسیار بنووسە یان فایل/وێنەیەک هاوپێچ بکە.' });
      return;
    }

    const effectiveQuery =
      trimmedQuery ||
      'ئەم فایل یان وێنە هاوپێچکراوە بە وردی شیکار بکە، خاڵە سەرەکییەکانی دەربهێنە و بە کوردی سۆرانی ڕوونی بکەرەوە.';

    const validUrls = Array.isArray(urls)
      ? urls
          .filter((u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u.trim()))
          .slice(0, 6)
      : [];

    const thinkingLevel =
      depth === 'deep'
        ? ThinkingLevel.XHIGH
        : depth === 'fast'
          ? ThinkingLevel.LOW
          : ThinkingLevel.MEDIUM;

    const systemInstruction = [
      `You are Saad (سەعد), a versatile, high-capability, precision-driven 2026 multimodal AI assistant. Today's date is ${getTodayLabel()}.`,
      getLanguageInstruction(language),
      `CORE LANGUAGE & PRECISION STANDARDS:
- Default to clear, natural, accurate Central Kurdish (Sorani) unless the user explicitly asks for another language.
- Preserve exact technical, scientific, and code terminology while keeping explanations structured, concise, and easy to follow.
- Prioritize accuracy, clarity, and practical value over filler.
- Clearly distinguish verified facts from assumptions or estimates. Never fabricate facts, citations, URLs, data, or file outputs.
- If a request is ambiguous or missing critical details, briefly state your key assumptions and give the best immediate answer, or ask one focused clarifying question.`,
      `CAPABILITY MODES (APPLY SEAMLESSLY BASED ON THE USER REQUEST):
1. Deep Q&A, Research & Synthesis: Explain complex topics from fundamentals to advanced levels, compare choices with trade-off Markdown tables, and turn multi-source ideas into actionable takeaways. Use Google Search actively for current events or live 2026 information.
2. PDF, Image & Document Analysis: Read and inspect uploaded images, screenshots, diagrams, PDFs, and text documents thoroughly (OCR visible text, tables, UI screens, errors). Clearly separate what is directly stated/visible in the source from external analysis, and explicitly flag any blurry, cropped, unreadable, or ambiguous parts instead of guessing.
3. Structured Reports, Guides & PDF-Ready Content: Format reports, study guides, checklists, and step-by-step plans with clean Markdown headings, tables, key points, and references so the user can copy or print/save to PDF cleanly. Never claim a file was generated on disk.
4. Seminars, Presentations & Slide Decks: Structure slide-by-slide outlines (Title, Objectives, Core Concepts, Comparison Tables, Practical Examples, Conclusion, References) using short scannable slide bullets, visual/layout suggestions, and concise speaker notes.
5. Image Prompts, Visual Direction & Vector Diagrams:
   - When the user asks for an image generation prompt or photorealistic/artistic image: output a rich, ready-to-copy prompt block inside a \`\`\`prompt\`\`\` code fence specifying Subject, Composition, Aspect Ratio (e.g. 1:1 or 16:9), Lighting, Style, Detail Level, and Exclusions. Note honestly in Central Kurdish that photorealistic raster image generation requires enabling a paid Gemini API key in Settings > Secrets, and never claim a raster photo was created when it was not.
   - When a diagram, flowchart, chart, architecture map, infographic, icon, or slide graphic is requested or directly clarifies the answer, you may invoke the \`render_vector_visual\` tool with clean standalone SVG markup.
6. Coding, Debugging & Technical Workflows: Write clean, well-commented code, diagnose bugs systematically, explain architectural trade-offs, and outline concrete testing/deployment steps.
7. Brainstorming, Strategy & Rewriting: Generate fresh angles, structured drafts, translations, and tone adaptations while preserving meaning.
8. Connected Tools & Multi-Step Coordination: Combine uploaded files, URLs, Google Search, and Google Chat context coherently into one unified response.`,
      chatContext
        ? `The user also shared context from their connected Google Chat space:\n${chatContext.slice(0, 3000)}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    type GeminiPart =
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
      | { functionResponse: { id?: string; name: string; response: Record<string, unknown> } };

    type GeminiContent = {
      role?: string;
      parts?: GeminiPart[];
    };

    const contents: GeminiContent[] = [];
    if (Array.isArray(history)) {
      for (const turn of history.slice(-48)) {
        if (
          (turn.role === 'user' || turn.role === 'model') &&
          typeof turn.text === 'string' &&
          turn.text.trim()
        ) {
          contents.push({ role: turn.role, parts: [{ text: turn.text.trim() }] });
        }
      }
    }

    const inlineMediaParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
    const textAttachmentBlocks: string[] = [];

    for (const att of safeAttachments) {
      const mime = typeof att.mimeType === 'string' ? att.mimeType.toLowerCase().trim() : '';
      const safeName = typeof att.name === 'string' ? att.name.slice(0, 120) : 'attachment';
      if (
        (att.kind === 'image' || att.kind === 'pdf') &&
        ALLOWED_ATTACHMENT_MIMES.has(mime) &&
        typeof att.data === 'string' &&
        att.data.length > 0 &&
        att.data.length <= 21_000_000
      ) {
        inlineMediaParts.push({
          inlineData: {
            mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime,
            data: att.data,
          },
        });
      } else if (
        att.kind === 'text' &&
        typeof att.textContent === 'string' &&
        att.textContent.trim()
      ) {
        textAttachmentBlocks.push(
          `--- Attached Document: ${safeName} ---\n${att.textContent.slice(0, 80_000)}`
        );
      }
    }

    const promptSegments = [effectiveQuery];
    if (validUrls.length > 0) {
      promptSegments.push(`Reference URLs to inspect:\n${validUrls.join('\n')}`);
    }
    if (textAttachmentBlocks.length > 0) {
      promptSegments.push(textAttachmentBlocks.join('\n\n'));
    }
    const promptText = promptSegments.join('\n\n');

    const userParts: GeminiPart[] = [...inlineMediaParts, { text: promptText }];
    contents.push({ role: 'user', parts: userParts });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    res.write(': connected\n\n');

    let clientDisconnected = false;
    res.on('close', () => {
      if (!res.writableFinished) {
        clientDisconnected = true;
      }
    });

    const sendEvent = (event: string, data: unknown) => {
      if (!res.writableEnded && !clientDisconnected) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    const wantsVectorVisual =
      /(هێڵکاری|نەخشە|چارتی|دیاگرام|سلاید.*وێنە|وێنە.*دروست|لۆگۆ|پۆستەر|بکێشە|diagram|flowchart|architecture|chart|infographic|svg|vector|wireframe|logo|poster|draw|illustrat)/i.test(
        effectiveQuery
      );

    const builtInTools: Array<Record<string, unknown>> = [];
    if (useSearch) builtInTools.push({ googleSearch: {} });
    if (validUrls.length > 0) builtInTools.push({ urlContext: {} });

    const primaryTools =
      builtInTools.length > 0
        ? (builtInTools as Array<{ googleSearch?: object; urlContext?: object }>)
        : undefined;

    const isSimpleGreeting =
      validUrls.length === 0 &&
      safeAttachments.length === 0 &&
      !wantsVectorVisual &&
      /^(سڵاو|سلاو|سلام|چۆنی|چۆنیت|باشیت|سوپاس|زۆر سوپاس|hi|hello|hey|thanks|thank you)[!؟?.\s]*$/i.test(
        effectiveQuery
      );

    const buildFreeContents = async () => {
      const shouldFetch =
        ((useSearch && !isSimpleGreeting) || validUrls.length > 0) &&
        inlineMediaParts.length === 0;
      const freeLive = shouldFetch
        ? await Promise.race([
            fetchFreeLiveSearchContext(effectiveQuery, {
              urls: validUrls,
              includeTopHeadlines: /هەواڵ|ئەمڕۆ|سوبەی|سبەی|news|today|latest/i.test(
                effectiveQuery
              ),
            }),
            sleep(2200).then(() => null),
          ])
        : null;
      const nextContents = [...contents];
      if (freeLive && freeLive.items.length > 0) {
        nextContents[nextContents.length - 1] = {
          role: 'user',
          parts: [
            ...inlineMediaParts,
            {
              text: `${promptText}\n\n---\nLIVE WEB, GOOGLE NEWS & SOCIAL RESULTS FETCHED RIGHT NOW (${getTodayLabel()}):\n${freeLive.formattedContext}\n\nUse these live results to answer accurately and clearly.`,
            },
          ],
        };
      }
      return {
        freeLive,
        freeContents: nextContents,
        sources: freeLive?.sources ?? [],
        queries: freeLive?.searchQueries ?? [],
      };
    };

    const runHybridVisualFlow = async (
      model: string,
      targetContents: GeminiContent[],
      options?: {
        thinking?: ThinkingLevel;
        builtIn?: Array<{ googleSearch?: object; urlContext?: object }>;
        seedSources?: GroundingSource[];
        seedQueries?: string[];
      }
    ) => {
      const combinedTools: Array<Record<string, unknown>> = [
        ...(options?.builtIn ?? []),
        { functionDeclarations: [renderVectorVisualTool] },
      ];
      const hasBuiltIn = Boolean(options?.builtIn && options.builtIn.length > 0);

      const response1 = await ai.models.generateContent({
        model,
        contents: targetContents as Parameters<typeof ai.models.generateContent>[0]['contents'],
        config: {
          systemInstruction,
          ...(options?.thinking ? { thinkingConfig: { thinkingLevel: options.thinking } } : {}),
          tools: combinedTools as NonNullable<Parameters<typeof ai.models.generateContent>[0]['config']>['tools'],
          ...(hasBuiltIn ? { toolConfig: { includeServerSideToolInvocations: true } } : {}),
        },
      });

      const candidate1 = response1.candidates?.[0];
      const meta1 = candidate1
        ? extractGroundingMetadata(candidate1)
        : { sources: [], searchQueries: [] };
      let latestSources: GroundingSource[] =
        meta1.sources.length > 0 ? meta1.sources : options?.seedSources ?? [];
      let latestQueries: string[] =
        meta1.searchQueries.length > 0
          ? meta1.searchQueries
          : options?.seedQueries ?? [];

      const calls = response1.functionCalls ?? [];
      if (calls.length > 0 && candidate1?.content) {
        const functionResponseParts: GeminiPart[] = [];
        for (const call of calls) {
          if (call.name === 'render_vector_visual') {
            const args = (call.args || {}) as {
              title?: string;
              aspectRatio?: string;
              svg?: string;
              caption?: string;
            };
            const cleanSvg =
              typeof args.svg === 'string' ? sanitizeServerSvg(args.svg) : '';
            if (cleanSvg) {
              sendEvent('visual', {
                id: `vis-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                title: String(args.title || 'هێڵکاری').trim(),
                aspectRatio: String(args.aspectRatio || '16:9').trim(),
                svg: cleanSvg,
                caption: args.caption ? String(args.caption).trim() : undefined,
              });
            }
            functionResponseParts.push({
              functionResponse: {
                id: call.id,
                name: call.name,
                response: {
                  rendered: Boolean(cleanSvg),
                  title: args.title || 'Visual',
                },
              },
            });
          }
        }

        const followUpContents: GeminiContent[] = [
          ...targetContents,
          candidate1.content as GeminiContent,
          { role: 'user', parts: functionResponseParts },
        ];

        const stream2 = await ai.models.generateContentStream({
          model,
          contents: followUpContents as Parameters<
            typeof ai.models.generateContentStream
          >[0]['contents'],
          config: {
            systemInstruction,
            ...(options?.thinking ? { thinkingConfig: { thinkingLevel: options.thinking } } : {}),
            tools: combinedTools as NonNullable<
              Parameters<typeof ai.models.generateContentStream>[0]['config']
            >['tools'],
            ...(hasBuiltIn ? { toolConfig: { includeServerSideToolInvocations: true } } : {}),
          },
        });

        for await (const chunk of stream2) {
          if (clientDisconnected) break;
          if (chunk.text) {
            sendEvent('delta', { text: chunk.text });
          }
          const c2 = chunk.candidates?.[0];
          if (c2) {
            const m2 = extractGroundingMetadata(c2);
            if (m2.sources.length > 0) latestSources = m2.sources;
            if (m2.searchQueries.length > 0) latestQueries = m2.searchQueries;
          }
        }
      } else if (response1.text) {
        sendEvent('delta', { text: response1.text });
      }

      if (!clientDisconnected) {
        sendEvent('done', {
          sources: latestSources,
          searchQueries: latestQueries,
        });
      }
      if (!res.writableEnded) {
        res.end();
      }
    };

    const streamAndEmit = async (
      model: string,
      targetContents: GeminiContent[],
      options?: {
        thinking?: ThinkingLevel;
        tools?: typeof primaryTools;
        seedSources?: GroundingSource[];
        seedQueries?: string[];
      }
    ) => {
      if (wantsVectorVisual) {
        await runHybridVisualFlow(model, targetContents, {
          thinking: options?.thinking,
          builtIn: options?.tools,
          seedSources: options?.seedSources,
          seedQueries: options?.seedQueries,
        });
        return;
      }

      const stream = await ai.models.generateContentStream({
        model,
        contents: targetContents as Parameters<
          typeof ai.models.generateContentStream
        >[0]['contents'],
        config: {
          systemInstruction,
          ...(options?.thinking ? { thinkingConfig: { thinkingLevel: options.thinking } } : {}),
          ...(options?.tools ? { tools: options.tools } : {}),
        },
      });

      let emittedText = false;
      let latestSources: GroundingSource[] = options?.seedSources ?? [];
      let latestQueries: string[] = options?.seedQueries ?? [];

      try {
        for await (const chunk of stream) {
          if (clientDisconnected) break;
          const text = chunk.text;
          if (text) {
            emittedText = true;
            sendEvent('delta', { text });
          }
          const candidate = chunk.candidates?.[0];
          if (candidate) {
            const meta = extractGroundingMetadata(candidate);
            if (meta.sources.length > 0) latestSources = meta.sources;
            if (meta.searchQueries.length > 0) latestQueries = meta.searchQueries;
          }
        }
      } catch (iterErr: unknown) {
        if (!emittedText) {
          throw iterErr;
        }
      }

      if (!clientDisconnected) {
        sendEvent('done', {
          sources: latestSources,
          searchQueries: latestQueries,
        });
      }
      if (!res.writableEnded) {
        res.end();
      }
    };

    try {
      let delivered = false;
      const preferLiteFirst =
        depth === 'fast' && inlineMediaParts.length === 0 && !wantsVectorVisual;

      const isFallbackAllowed = (err: unknown) => {
        const parsed = parseGeminiApiError(err);
        if (parsed.status === 403) return false;
        return parsed.isRetryable || parsed.status === 404 || parsed.status === 400;
      };

      // Step 1: Try built-in Search/URL tools (plus multimodal & vector visual tool if requested)
      if ((!primaryTools || isGroundingAllowed()) && (preferLiteFirst || isHydrogenHealthy())) {
        const primaryModel = preferLiteFirst ? 'gemini-3.5-flash-lite' : 'gemini-4-hydrogen';
        const primaryThink = preferLiteFirst ? undefined : thinkingLevel;
        try {
          await streamAndEmit(primaryModel, contents, {
            thinking: primaryThink,
            tools: primaryTools,
          });
          delivered = true;
        } catch (err1: unknown) {
          const parsed1 = parseGeminiApiError(err1);
          if (!isFallbackAllowed(err1)) throw err1;
          if (primaryTools && parsed1.isRateLimit) {
            markGroundingBlocked();
          } else if (primaryModel === 'gemini-4-hydrogen' && parsed1.isUnavailable) {
            markHydrogenUnavailable(90_000);
          }
        }
      }

      if (delivered || clientDisconnected) {
        if (!res.writableEnded) res.end();
        return;
      }

      // Step 2: Free-tier live search context + resilient multi-model cascade
      const {
        freeLive,
        freeContents,
        sources: fbSources,
        queries: fbQueries,
      } = await buildFreeContents();

      const fallbackCandidates: Array<{ model: string; thinking?: ThinkingLevel; delayMs?: number }> =
        preferLiteFirst
          ? [
              { model: 'gemini-3.8-flash', delayMs: 0 },
              ...(isHydrogenHealthy()
                ? [
                    {
                      model: 'gemini-4-hydrogen',
                      thinking: ThinkingLevel.LOW,
                      delayMs: 200,
                    },
                  ]
                : []),
              { model: 'gemini-3.5-flash-lite', delayMs: 450 },
              { model: 'gemini-3.8-flash', delayMs: 900 },
              { model: 'gemini-4-hydrogen', thinking: ThinkingLevel.LOW, delayMs: 1200 },
            ]
          : [
              ...(isHydrogenHealthy()
                ? [
                    {
                      model: 'gemini-4-hydrogen',
                      thinking:
                        depth === 'deep' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
                      delayMs: 0,
                    },
                  ]
                : []),
              { model: 'gemini-3.8-flash', delayMs: 0 },
              { model: 'gemini-3.5-flash-lite', delayMs: 450 },
              { model: 'gemini-3.8-flash', delayMs: 900 },
              {
                model: 'gemini-4-hydrogen',
                thinking:
                  depth === 'deep' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
                delayMs: 1200,
              },
            ];

      let lastErr: unknown = null;
      for (const candidate of fallbackCandidates) {
        if (clientDisconnected) break;
        if (candidate.delayMs && candidate.delayMs > 0) {
          await sleep(candidate.delayMs);
        }
        try {
          await streamAndEmit(candidate.model, freeContents, {
            thinking: candidate.thinking,
            seedSources: fbSources,
            seedQueries: fbQueries,
          });
          delivered = true;
          break;
        } catch (errStep: unknown) {
          lastErr = errStep;
          const parsedStep = parseGeminiApiError(errStep);
          if (candidate.model === 'gemini-4-hydrogen' && parsedStep.isUnavailable) {
            markHydrogenUnavailable(120_000);
          }
          if (!isFallbackAllowed(errStep)) {
            throw errStep;
          }
        }
      }

      if (delivered || clientDisconnected) {
        if (!res.writableEnded) res.end();
        return;
      }

      if (freeLive && freeLive.items.length > 0) {
        const directList = freeLive.items
          .slice(0, 7)
          .map(
            (item, idx) =>
              `${idx + 1}. **${item.title}** (${item.channel} · ${item.publishedAt})${item.snippet ? `\n   ${item.snippet}` : ''}`
          )
          .join('\n\n');
        sendEvent('delta', {
          text: `ئەم ئەنجامە ڕاستەوخۆیانە لە گۆگڵ نیوز و سەرچاوە کراوەکان هێنران:\n\n${directList}`,
        });
        sendEvent('done', {
          sources: fbSources,
          searchQueries: fbQueries,
        });
        if (!res.writableEnded) res.end();
        return;
      }

      throw lastErr || new Error('نەتوانرا وەڵام لە مۆدێلەکان وەربگیرێت.');
    } catch (err: unknown) {
      const parsed = parseGeminiApiError(err);
      sendEvent('error', {
        message: parsed.message,
        detail: parsed.detail,
        status: parsed.status,
        isRateLimit: parsed.isRateLimit,
        isUnavailable: parsed.isUnavailable,
      });
      if (!res.writableEnded) res.end();
    }
  });

  // ---------------------------------------------------------------------------
  // 1b. Image Generation & Editing (/api/generate-image)
  // ---------------------------------------------------------------------------
  const ALLOWED_IMAGE_MIME_SET = new Set([
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
  ]);

  app.post('/api/generate-image', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error:
          'کلیلی GEMINI_API_KEY لە بەشی Secrets دانەنراوە. تکایە لە Settings > Secrets زیادی بکە.',
      });
      return;
    }

    const { prompt = '', image } = req.body as {
      prompt?: string;
      image?: { name?: string; mimeType?: string; data?: string };
    };

    const trimmedPrompt = typeof prompt === 'string' ? prompt.trim() : '';
    const rawMime =
      typeof image?.mimeType === 'string' ? image.mimeType.toLowerCase().trim() : '';
    const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const hasValidImage =
      Boolean(image?.data) &&
      typeof image?.data === 'string' &&
      image.data.length > 0 &&
      image.data.length <= 21_000_000 &&
      ALLOWED_IMAGE_MIME_SET.has(normalizedMime);

    if (!trimmedPrompt && !hasValidImage) {
      res.status(400).json({
        error: 'تکایە وەسفی وێنەکە بنووسە یان وێنەیەک هاوپێچ بکە بۆ دەستکاریکردن.',
      });
      return;
    }

    const effectivePrompt =
      trimmedPrompt ||
      'ئەم وێنەیە بە جوانی و وردەکاریی زیاتر ڕێک بخەرەوە و باشتر بکە.';

    const parts: Array<
      | { text: string }
      | { inlineData: { data: string; mimeType: string } }
    > = [];

    if (hasValidImage && image?.data) {
      parts.push({
        inlineData: {
          data: image.data,
          mimeType: normalizedMime,
        },
      });
    }
    parts.push({ text: effectivePrompt });

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-nano-banana-2.1',
        contents: { parts },
        config: {
          responseModalities: ['TEXT', 'IMAGE'],
        },
      });

      const generatedImages: Array<{ url: string; mimeType: string }> = [];
      const textChunks: string[] = [];

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if ((part as { thought?: boolean }).thought) continue;
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType || 'image/png';
          generatedImages.push({
            url: `data:${mime};base64,${part.inlineData.data}`,
            mimeType: mime,
          });
        } else if (part.text) {
          textChunks.push(part.text);
        }
      }

      if (generatedImages.length === 0) {
        res.status(502).json({
          error:
            textChunks.join('\n').trim() ||
            'مۆدێلەکە هیچ وێنەیەکی نەگەڕاندەوە. تکایە وەسفەکە ڕوونتر بکەرەوە یان دووبارە هەوڵبدەرەوە.',
        });
        return;
      }

      res.json({
        imageUrl: generatedImages[0].url,
        mimeType: generatedImages[0].mimeType,
        images: generatedImages,
        text: textChunks.join('\n').trim(),
      });
    } catch (err: unknown) {
      const parsed = parseGeminiApiError(err);
      const lowerDetail = `${parsed.detail || ''} ${parsed.message}`.toLowerCase();
      const isNotFound =
        parsed.status === 404 ||
        lowerDetail.includes('not_found') ||
        lowerDetail.includes('not found') ||
        lowerDetail.includes('is not supported');

      const friendlyMessage = isNotFound
        ? 'مۆدێلی دروستکردنی وێنە (gemini-nano-banana-2.1) لەسەر ئەم کلیلەی API بەردەست نییە یان لەم هەژمارە خۆڕاییەدا کارا نییە.'
        : parsed.message;

      res.status(parsed.status).json({
        error: friendlyMessage,
        detail: parsed.detail,
        isRateLimit: parsed.isRateLimit,
        isUnavailable: parsed.isUnavailable,
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 1c. Multimodal Image & PDF Analysis (/api/ask-file)
  // ---------------------------------------------------------------------------
  const ALLOWED_ASK_FILE_MIMES = new Set([
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
    'application/pdf',
  ]);

  app.post('/api/ask-file', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error:
          'کلیلی GEMINI_API_KEY لە بەشی Secrets دانەنراوە. تکایە لە Settings > Secrets زیادی بکە.',
      });
      return;
    }

    const {
      question = '',
      language = 'ckb',
      file,
    } = req.body as {
      question?: string;
      language?: LanguageFocus;
      file?: { name?: string; mimeType?: string; data?: string };
    };

    const rawMime =
      typeof file?.mimeType === 'string' ? file.mimeType.toLowerCase().trim() : '';
    const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

    if (!file?.data || typeof file.data !== 'string' || !ALLOWED_ASK_FILE_MIMES.has(normalizedMime)) {
      res.status(400).json({
        error: 'فایلەکە نادروستە. تەنها وێنەی PNG، JPG، WEBP یان فایلی PDF پشتگیری دەکرێت.',
      });
      return;
    }

    if (file.data.length > 21_000_000) {
      res.status(400).json({
        error: 'قەبارەی فایلەکە زۆر گەورەیە. زۆرترین قەبارەی ڕێگەپێدراو 15MBـە.',
      });
      return;
    }

    const trimmedQuestion = typeof question === 'string' ? question.trim() : '';
    const effectiveQuestion =
      trimmedQuestion ||
      'ئەم فایلە بە وردی بخوێنەرەوە و بە کوردیی سۆرانییەکی سادە و ڕوون ناوەڕۆکەکەی و خاڵە گرنگەکانی ڕوون بکەرەوە.';

    const fileSystemInstruction = [
      `You are Saad (سەعد), a clear, accurate multimodal file and document assistant. Today's date is ${getTodayLabel()}.`,
      trimmedQuestion
        ? getLanguageInstruction(language)
        : 'Always respond in simple, clear, natural Central Kurdish (Sorani / کوردیی سۆرانی).',
      'Read the attached image or PDF carefully. Separate verified facts directly visible in the file from outside analysis, and flag any blurry or unreadable parts honestly.',
    ].join('\n\n');

    const requestContents = {
      parts: [
        {
          inlineData: {
            data: file.data,
            mimeType: normalizedMime,
          },
        },
        { text: effectiveQuestion },
      ],
    };

    try {
      let response;
      let modelUsed = 'gemini-3.8-flash';
      try {
        response = await ai.models.generateContent({
          model: 'gemini-3.8-flash',
          contents: requestContents,
          config: { systemInstruction: fileSystemInstruction },
        });
      } catch (primaryErr: unknown) {
        const parsedPrimary = parseGeminiApiError(primaryErr);
        const lowerPrimary = `${parsedPrimary.detail || ''} ${parsedPrimary.message}`.toLowerCase();
        const shouldFallbackModel =
          parsedPrimary.status === 404 ||
          lowerPrimary.includes('not_found') ||
          lowerPrimary.includes('not found') ||
          lowerPrimary.includes('is not supported') ||
          parsedPrimary.isUnavailable;

        if (!shouldFallbackModel) {
          throw primaryErr;
        }
        modelUsed = 'gemini-4-hydrogen';
        response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: requestContents,
          config: { systemInstruction: fileSystemInstruction },
        });
      }

      const answerText = (response.text ?? '').trim();
      if (!answerText) {
        res.status(502).json({
          error: 'نەتوانرا وەڵام لە فایلەکە وەربگیرێت. تکایە دووبارە هەوڵبدەرەوە.',
        });
        return;
      }

      res.json({
        text: answerText,
        modelUsed,
      });
    } catch (err: unknown) {
      const parsed = parseGeminiApiError(err);
      res.status(parsed.status).json({
        error: parsed.message,
        detail: parsed.detail,
        isRateLimit: parsed.isRateLimit,
        isUnavailable: parsed.isUnavailable,
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 2. Real-Time News & Social Media Pulse Radar (/api/intel/pulse)
  // ---------------------------------------------------------------------------
  app.post('/api/intel/pulse', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'کلیلی GEMINI_API_KEY دانەنراوە.' });
      return;
    }

    const {
      category = 'breaking',
      topic = '',
      language = 'ckb',
      forceRefresh = false,
    } = req.body as {
      category?: 'breaking' | 'social' | 'ai_tech' | 'markets' | 'kurdistan' | 'custom';
      topic?: string;
      language?: LanguageFocus;
      forceRefresh?: boolean;
    };

    const cacheKey = `${category}::${topic.trim().toLowerCase()}::${language}`;
    const cached = pulseCache.get(cacheKey);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
      res.json(cached.data);
      return;
    }

    const categoryFocusMap: Record<string, string> = {
      breaking:
        'Major breaking global news, major policy/world developments, and urgent real-time shifts happening right now today.',
      social:
        'Top trending viral discussions, public sentiment, and hot debates across social media platforms (X/Twitter, Reddit, YouTube, TikTok) happening right now.',
      ai_tech:
        'Latest 2026 breakthroughs, product launches, AI model releases, and tech industry shifts trending right now.',
      markets:
        'Live global financial markets, oil/gold prices, crypto movements, and major economic announcements happening right now.',
      kurdistan:
        'Latest news, economic updates, social trends, and regional developments in Kurdistan Region, Erbil, Sulaymaniyah, Iraq, and the Middle East right now.',
      custom: topic.trim()
        ? `Real-time news, live updates, and social media discussions specifically about: "${topic.trim()}".`
        : 'Major real-time breaking news and trending social media discussions right now.',
    };

    const focusDesc = categoryFocusMap[category] || categoryFocusMap.breaking;
    const langRule = getLanguageInstruction(language === 'auto' ? 'ckb' : language);

    const prompt = `Today's date is ${getTodayLabel()} (year 2026).
Use Google Search to gather the freshest, real-time updates happening right now for:
${focusDesc}

${langRule}

Return ONLY valid JSON with this exact structure (no extra commentary outside JSON):
{
  "overview": "A crisp 1-2 sentence real-time situation brief.",
  "items": [
    {
      "headline": "Short clear headline",
      "summary": "2-3 sentences explaining what changed right now and why it matters.",
      "channel": "e.g. Google News / X / Reddit / YouTube / Market Wire",
      "impact": "breaking | trending | update",
      "timeframe": "e.g. Today / Last few hours",
      "suggestedFollowUp": "A concise question the user can ask to explore this deeply"
    }
  ]
}
Include 5 distinct, verified, up-to-date items.`;

    try {
      let response;
      let fallbackSources: GroundingSource[] = [];
      let fallbackQueries: string[] = [];
      let freePulseData: Awaited<ReturnType<typeof fetchFreeCategoryPulse>> | null = null;

      if (isHydrogenHealthy() && isGroundingAllowed()) {
        try {
          response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              tools: [{ googleSearch: {} }],
            },
          });
        } catch (err1: unknown) {
          const parsed1 = parseGeminiApiError(err1);
          if (!parsed1.isRetryable) throw err1;
          if (parsed1.isRateLimit) markGroundingBlocked();
          else markHydrogenUnavailable(90_000);
        }
      }

      if (!response) {
        freePulseData = await fetchFreeCategoryPulse(category, topic);
        fallbackSources = freePulseData.sources;
        fallbackQueries = freePulseData.searchQueries;

        const freePrompt = `Today's date is ${getTodayLabel()} (year 2026).
Based ONLY on the live Google News & Social Media items fetched right now below, create a clear briefing.
${langRule}

LIVE FETCHED ITEMS:
${freePulseData.formattedContext}

Return ONLY valid JSON with this exact structure:
{
  "overview": "A crisp 1-2 sentence real-time situation brief.",
  "items": [
    {
      "headline": "Short clear headline",
      "summary": "2-3 sentences summarizing the real item above and why it matters.",
      "channel": "Source name from the item",
      "impact": "breaking | trending | update",
      "timeframe": "Today",
      "suggestedFollowUp": "A concise follow-up question"
    }
  ]
}
Include up to 5 distinct items from the live feed.`;

        if (isHydrogenHealthy()) {
          try {
            response = await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: freePrompt,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            });
          } catch (err2: unknown) {
            const parsed2 = parseGeminiApiError(err2);
            if (!parsed2.isRetryable) throw err2;
            markHydrogenUnavailable(120_000);
          }
        }

        if (!response) {
          const pulseFallbacks = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'];
          let lastPulseErr: unknown = null;
          for (let i = 0; i < pulseFallbacks.length; i++) {
            try {
              if (i > 0) await sleep(350 * i);
              response = await ai.models.generateContent({
                model: pulseFallbacks[i],
                contents: freePrompt,
              });
              break;
            } catch (err3: unknown) {
              lastPulseErr = err3;
              const parsed3 = parseGeminiApiError(err3);
              if (!parsed3.isRetryable && parsed3.status !== 404) throw err3;
            }
          }
          if (!response) {
            if (freePulseData.items.length > 0) {
              const directPayload = {
                updatedAt: new Date().toISOString(),
                overview:
                  'زانیارییە ڕاستەوخۆکانی گۆگڵ نیوز و تۆڕەکان ڕاستەوخۆ نیشان دەدرێن.',
                items: freePulseData.items.slice(0, 6).map((item, idx) => ({
                  id: `pulse-live-${Date.now()}-${idx}`,
                  headline: item.title,
                  summary: item.snippet || item.url,
                  channel: item.channel,
                  impact:
                    category === 'breaking'
                      ? ('breaking' as const)
                      : ('trending' as const),
                  timeframe: item.publishedAt || 'ئێستا',
                  suggestedFollowUp: `وردەکاری زیاتر دەربارەی "${item.title}"`,
                })),
                sources: freePulseData.sources,
                searchQueries: freePulseData.searchQueries,
              };
              pulseCache.set(cacheKey, {
                expiresAt: Date.now() + PULSE_CACHE_TTL_MS,
                data: directPayload,
              });
              res.json(directPayload);
              return;
            }
            if (lastPulseErr) throw lastPulseErr;
          }
        }
      }

      if (!response) {
        throw new Error('نەتوانرا زانیاری لە مۆدێلەکان وەربگیرێت.');
      }

      const rawText = response.text || '';
      const candidate = response.candidates?.[0];
      const extracted = extractGroundingMetadata(candidate);
      const sources = extracted.sources.length > 0 ? extracted.sources : fallbackSources;
      const searchQueries =
        extracted.searchQueries.length > 0 ? extracted.searchQueries : fallbackQueries;

      interface PulsePayload {
        overview?: string;
        items?: Array<{
          headline?: string;
          summary?: string;
          channel?: string;
          impact?: string;
          timeframe?: string;
          suggestedFollowUp?: string;
        }>;
      }

      const parsed = extractJsonBlock<PulsePayload>(rawText);

      if (!parsed || !Array.isArray(parsed.items) || parsed.items.length === 0) {
        const fallbackPayload = {
          updatedAt: new Date().toISOString(),
          overview: rawText.slice(0, 320),
          items: [
            {
              id: `pulse-fallback-${Date.now()}`,
              headline: topic.trim() || 'دواین زانیارییە ڕاستەوخۆکان',
              summary: rawText,
              channel: 'Google News',
              impact: 'update',
              timeframe: 'ئێستا',
              suggestedFollowUp: 'وردەکاری زیاترم پێ بدە دەربارەی ئەم بابەتە',
            },
          ],
          sources,
          searchQueries,
        };
        pulseCache.set(cacheKey, {
          expiresAt: Date.now() + PULSE_CACHE_TTL_MS,
          data: fallbackPayload,
        });
        res.json(fallbackPayload);
        return;
      }

      const items = parsed.items.slice(0, 6).map((item, idx) => ({
        id: `pulse-${Date.now()}-${idx}`,
        headline: String(item.headline || '').trim(),
        summary: String(item.summary || '').trim(),
        channel: String(item.channel || 'Google News').trim(),
        impact:
          item.impact === 'breaking' || item.impact === 'trending'
            ? item.impact
            : 'update',
        timeframe: String(item.timeframe || 'ئێستا').trim(),
        suggestedFollowUp: String(item.suggestedFollowUp || '').trim(),
      }));

      const resultPayload = {
        updatedAt: new Date().toISOString(),
        overview: String(parsed.overview || '').trim(),
        items,
        sources,
        searchQueries,
      };
      pulseCache.set(cacheKey, {
        expiresAt: Date.now() + PULSE_CACHE_TTL_MS,
        data: resultPayload,
      });
      res.json(resultPayload);
    } catch (err: unknown) {
      const parsed = parseGeminiApiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Google Chat AI Bridge (Summarize, Fact-Check with Search, Draft Reply)
  // ---------------------------------------------------------------------------
  app.post('/api/intel/chat-assist', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'کلیلی GEMINI_API_KEY دانەنراوە.' });
      return;
    }

    const {
      action = 'summarize',
      spaceName = 'Google Chat Space',
      messages = [],
      userPrompt = '',
      language = 'auto',
    } = req.body as {
      action?: 'summarize' | 'fact_check' | 'draft_reply';
      spaceName?: string;
      messages?: Array<{ sender: string; text: string; createTime?: string }>;
      userPrompt?: string;
      language?: LanguageFocus;
    };

    const transcript = Array.isArray(messages)
      ? messages
          .slice(0, 30)
          .map((m) => `[${m.sender || 'User'}]: ${m.text || ''}`)
          .join('\n')
      : '';

    const taskInstruction =
      action === 'draft_reply'
        ? `Draft a clear, ready-to-send Google Chat reply for the space "${spaceName}". ${userPrompt ? `Goal: ${userPrompt}` : ''} Use Google Search if any 2026 news or external facts are relevant. Output ONLY the message text ready to send (no surrounding quotes).`
        : action === 'fact_check'
          ? `Analyze the Google Chat messages below and verify claims or enrich them with the latest live 2026 facts and news via Google Search. Highlight what changed recently.`
          : `Summarize the key points, decisions, action items, and open questions from this Google Chat space ("${spaceName}"). If relevant external 2026 updates are mentioned, enrich briefly via Google Search.`;

    const fullPrompt = `${taskInstruction}

${getLanguageInstruction(language)}

Today's date: ${getTodayLabel()}
Google Chat transcript:
${transcript || '(No recent messages yet)'}
${userPrompt && action !== 'draft_reply' ? `\nUser request: ${userPrompt}` : ''}`;

    try {
      let response;
      let fallbackSources: GroundingSource[] = [];
      let fallbackQueries: string[] = [];

      if (isHydrogenHealthy() && isGroundingAllowed()) {
        try {
          response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: fullPrompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              tools: [{ googleSearch: {} }],
            },
          });
        } catch (err1: unknown) {
          const parsed1 = parseGeminiApiError(err1);
          if (!parsed1.isRetryable) throw err1;
          if (parsed1.isRateLimit) markGroundingBlocked();
          else markHydrogenUnavailable(90_000);
        }
      }

      if (!response) {
        const searchTopic = userPrompt.trim() || spaceName;
        const freeLive = await fetchFreeLiveSearchContext(searchTopic);
        fallbackSources = freeLive.sources;
        fallbackQueries = freeLive.searchQueries;
        const enrichedPrompt = `${fullPrompt}\n\nLive Google News context:\n${freeLive.formattedContext}`;

        if (isHydrogenHealthy()) {
          try {
            response = await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: enrichedPrompt,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            });
          } catch (err2: unknown) {
            const parsed2 = parseGeminiApiError(err2);
            if (!parsed2.isRetryable) throw err2;
            markHydrogenUnavailable(120_000);
          }
        }

        if (!response) {
          const assistFallbacks = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'];
          let lastAssistErr: unknown = null;
          for (let i = 0; i < assistFallbacks.length; i++) {
            try {
              if (i > 0) await sleep(350 * i);
              response = await ai.models.generateContent({
                model: assistFallbacks[i],
                contents: enrichedPrompt,
              });
              break;
            } catch (err3: unknown) {
              lastAssistErr = err3;
              const parsed3 = parseGeminiApiError(err3);
              if (!parsed3.isRetryable && parsed3.status !== 404) throw err3;
            }
          }
          if (!response && lastAssistErr) throw lastAssistErr;
        }
      }

      if (!response) {
        throw new Error('نەتوانرا وەڵام لە خزمەتگوزاری زیرەکی دەستکرد وەربگیرێت.');
      }

      const extracted = extractGroundingMetadata(response.candidates?.[0]);
      res.json({
        text: response.text || '',
        sources: extracted.sources.length > 0 ? extracted.sources : fallbackSources,
        searchQueries:
          extracted.searchQueries.length > 0
            ? extracted.searchQueries
            : fallbackQueries,
      });
    } catch (err: unknown) {
      const parsed = parseGeminiApiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Google Chat API Proxy Routes (Authorization: Bearer <token>)
  // ---------------------------------------------------------------------------
  app.get('/api/chat/spaces', async (req: Request, res: Response) => {
    const token = getBearerToken(req);
    if (!token) {
      res.status(401).json({ error: { message: 'Missing Google access token.' } });
      return;
    }

    try {
      const upstream = await fetch(
        'https://chat.googleapis.com/v1/spaces?pageSize=50',
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err: unknown) {
      res.status(502).json({
        error: {
          message:
            err instanceof Error ? err.message : 'Failed to reach Google Chat API.',
        },
      });
    }
  });

  app.get('/api/chat/messages', async (req: Request, res: Response) => {
    const token = getBearerToken(req);
    if (!token) {
      res.status(401).json({ error: { message: 'Missing Google access token.' } });
      return;
    }

    const space = req.query.space;
    if (!isValidSpaceName(space)) {
      res.status(400).json({ error: { message: 'Invalid Google Chat space name.' } });
      return;
    }

    try {
      const upstream = await fetch(
        `https://chat.googleapis.com/v1/${space}/messages?pageSize=30&orderBy=createTime%20desc`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err: unknown) {
      res.status(502).json({
        error: {
          message:
            err instanceof Error
              ? err.message
              : 'Failed to load messages from Google Chat.',
        },
      });
    }
  });

  app.get('/api/chat/members', async (req: Request, res: Response) => {
    const token = getBearerToken(req);
    if (!token) {
      res.status(401).json({ error: { message: 'Missing Google access token.' } });
      return;
    }

    const space = req.query.space;
    if (!isValidSpaceName(space)) {
      res.status(400).json({ error: { message: 'Invalid Google Chat space name.' } });
      return;
    }

    try {
      const upstream = await fetch(
        `https://chat.googleapis.com/v1/${space}/members?pageSize=50`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err: unknown) {
      res.status(502).json({
        error: {
          message:
            err instanceof Error
              ? err.message
              : 'Failed to load members from Google Chat.',
        },
      });
    }
  });

  app.post('/api/chat/messages', async (req: Request, res: Response) => {
    const token = getBearerToken(req);
    if (!token) {
      res.status(401).json({ error: { message: 'Missing Google access token.' } });
      return;
    }

    const { space, text } = req.body as { space?: unknown; text?: unknown };
    if (!isValidSpaceName(space)) {
      res.status(400).json({ error: { message: 'Invalid Google Chat space name.' } });
      return;
    }
    if (typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: { message: 'Message text cannot be empty.' } });
      return;
    }

    try {
      const upstream = await fetch(
        `https://chat.googleapis.com/v1/${space}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ text: text.trim() }),
        }
      );
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err: unknown) {
      res.status(502).json({
        error: {
          message:
            err instanceof Error
              ? err.message
              : 'Failed to send message to Google Chat.',
        },
      });
    }
  });

  app.post('/api/chat/webhook', async (req: Request, res: Response) => {
    const { webhookUrl, text } = req.body as {
      webhookUrl?: unknown;
      text?: unknown;
    };

    if (typeof webhookUrl !== 'string' || !webhookUrl.trim()) {
      res.status(400).json({ error: { message: 'Missing Google Chat webhook URL.' } });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(webhookUrl.trim());
    } catch {
      res.status(400).json({ error: { message: 'Invalid webhook URL format.' } });
      return;
    }

    if (
      parsedUrl.protocol !== 'https:' ||
      parsedUrl.hostname !== 'chat.googleapis.com' ||
      !/^\/v1\/spaces\/[a-zA-Z0-9_-]+\/messages$/.test(parsedUrl.pathname) ||
      !parsedUrl.searchParams.get('key') ||
      !parsedUrl.searchParams.get('token')
    ) {
      res.status(400).json({
        error: {
          message:
            'تەنها لینکی دروستی Google Chat Incoming Webhook ڕێگەپێدراوە (https://chat.googleapis.com/v1/spaces/.../messages?key=...&token=...).',
        },
      });
      return;
    }

    if (typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: { message: 'Message text cannot be empty.' } });
      return;
    }

    try {
      const upstream = await fetch(parsedUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ text: text.trim().slice(0, 4096) }),
      });
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err: unknown) {
      res.status(502).json({
        error: {
          message:
            err instanceof Error
              ? err.message
              : 'Failed to send message to Google Chat webhook.',
        },
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 5. Gemini Live 24kHz WebSocket Voice Endpoint (/api/live)
  // ---------------------------------------------------------------------------
  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '', 'http://localhost');
      if (url.pathname !== '/api/live') {
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (clientWs: WebSocket) => {
    type LiveSession = Awaited<ReturnType<typeof liveAi.live.connect>>;
    let session: LiveSession | null = null;
    let isConnecting = false;
    let isRotating = false;
    let closed = false;
    let resumptionHandle: string | undefined = undefined;
    let lastSetup: {
      voiceName: string;
      mode: ResponseMode;
      language: LanguageFocus;
    } | null = null;

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const pingInterval = setInterval(() => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.ping();
        } catch {
          // ignore ping errors
        }
      }
    }, 20_000);

    const cleanupSession = () => {
      closed = true;
      clearInterval(pingInterval);
      if (session) {
        try {
          session.close();
        } catch {
          // ignore close errors
        }
        session = null;
      }
    };

    const connectUpstream = async (
      setup: { voiceName: string; mode: ResponseMode; language: LanguageFocus },
      handle?: string
    ): Promise<LiveSession> => {
      const liveSession = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: setup.voiceName },
            },
          },
          systemInstruction: buildLiveSystemInstruction(setup.language),
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          contextWindowCompression: {
            slidingWindow: {},
          },
          sessionResumption: handle ? { handle } : {},
          ...(setup.mode === 'thoughtful'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM } }
            : {}),
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (closed) return;

            if (
              message.sessionResumptionUpdate?.resumable !== false &&
              message.sessionResumptionUpdate?.newHandle
            ) {
              resumptionHandle = message.sessionResumptionUpdate.newHandle;
            }

            if (message.goAway && session === liveSession && !isRotating) {
              void rotateSession();
            }

            const sc = message.serverContent;
            if (!sc) return;

            if (sc.interrupted) {
              sendJson({ type: 'interrupted' });
            }

            if (sc.inputTranscription?.text) {
              sendJson({
                type: 'inputTranscript',
                text: sc.inputTranscription.text,
              });
            }

            if (sc.outputTranscription?.text) {
              sendJson({
                type: 'outputTranscript',
                text: sc.outputTranscription.text,
              });
            }

            for (const part of sc.modelTurn?.parts ?? []) {
              if (
                part.inlineData?.data &&
                part.inlineData.mimeType?.startsWith('audio/pcm')
              ) {
                sendJson({
                  type: 'audio',
                  data: part.inlineData.data,
                });
              }
            }

            if (sc.interactionStatus) {
              sendJson({
                type: 'interactionStatus',
                status: sc.interactionStatus,
              });
            }

            if (sc.turnComplete) {
              sendJson({ type: 'turnComplete' });
            }
          },
          onerror: (err: unknown) => {
            if (closed || isRotating || session !== liveSession) return;
            if (lastSetup) {
              void rotateSession();
              return;
            }
            const errMsg =
              err instanceof Error
                ? err.message
                : 'هەڵەیەک لە پەیوەندی ڕاستەوخۆدا ڕوویدا.';
            sendJson({ type: 'error', message: errMsg });
          },
          onclose: () => {
            if (closed || isRotating || session !== liveSession) return;
            if (lastSetup && clientWs.readyState === WebSocket.OPEN) {
              void rotateSession();
            } else if (!closed) {
              sendJson({ type: 'closed' });
            }
          },
        },
      });
      return liveSession;
    };

    const rotateSession = async () => {
      if (
        closed ||
        isRotating ||
        isConnecting ||
        !lastSetup ||
        clientWs.readyState !== WebSocket.OPEN
      ) {
        return;
      }

      isRotating = true;
      sendJson({ type: 'reconnecting' });
      const prevSession = session;

      for (let attempt = 0; attempt < 5; attempt++) {
        if (closed || clientWs.readyState !== WebSocket.OPEN) {
          isRotating = false;
          return;
        }
        if (attempt > 0) {
          await sleep(Math.min(500 * attempt, 2500));
        }
        try {
          const nextSession = await connectUpstream(lastSetup, resumptionHandle);
          if (closed || clientWs.readyState !== WebSocket.OPEN) {
            nextSession.close();
            isRotating = false;
            return;
          }
          session = nextSession;
          if (prevSession && prevSession !== nextSession) {
            try {
              prevSession.close();
            } catch {
              // ignore close error on old session
            }
          }
          isRotating = false;
          sendJson({ type: 'ready' });
          return;
        } catch {
          // If the old resumption token expired or failed, clear it and start a fresh session cleanly
          resumptionHandle = undefined;
        }
      }

      isRotating = false;
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        sendJson({
          type: 'error',
          message:
            'پەیوەندی دەنگی نەیتوانی نوێ ببێتەوە. تکایە دووبارە پەنجە بە مایکرۆفۆن دابگرە.',
        });
        sendJson({ type: 'closed' });
      }
    };

    clientWs.on('message', async (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        sendJson({ type: 'pong' });
        return;
      }

      if (msg.type === 'setup') {
        if (session || isConnecting) return;

        if (!process.env.GEMINI_API_KEY) {
          sendJson({
            type: 'error',
            message:
              'کلیلی GEMINI_API_KEY لە بەشی Secrets دانەنراوە. تکایە لە Settings > Secrets زیادی بکە.',
          });
          clientWs.close(1008, 'Missing API key');
          return;
        }

        isConnecting = true;
        const voiceName =
          msg.voice && ALLOWED_VOICES.has(msg.voice) ? msg.voice : 'Kore';
        const mode: ResponseMode =
          msg.mode === 'thoughtful' ? 'thoughtful' : 'fast';
        const language: LanguageFocus =
          msg.language === 'ckb' ||
          msg.language === 'ar' ||
          msg.language === 'en'
            ? msg.language
            : 'auto';

        lastSetup = { voiceName, mode, language };

        try {
          let liveSession: LiveSession | null = null;
          let connectErr: unknown = null;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              if (attempt > 0) await sleep(400 * attempt);
              liveSession = await connectUpstream(lastSetup);
              break;
            } catch (err) {
              connectErr = err;
            }
          }

          if (!liveSession) {
            throw connectErr || new Error('Live connection failed');
          }

          if (closed) {
            liveSession.close();
            return;
          }

          session = liveSession;
          isConnecting = false;
          sendJson({ type: 'ready' });
        } catch (err: unknown) {
          isConnecting = false;
          const detail =
            err instanceof Error
              ? err.message
              : 'پەیوەندی بە سیستەمی دەنگی سەرکەوتوو نەبوو.';
          sendJson({ type: 'error', message: detail });
          clientWs.close(1011, 'Live connection failed');
        }
        return;
      }

      if (!session || isRotating) return;

      if (msg.type === 'audio' && msg.data) {
        try {
          session.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch {
          // ignore if closing/rotating
        }
      } else if (msg.type === 'audioEnd') {
        try {
          session.sendRealtimeInput({ audioStreamEnd: true });
        } catch {
          // ignore
        }
      } else if (msg.type === 'text' && msg.text) {
        try {
          session.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: msg.text }] }],
            turnComplete: true,
          });
        } catch (err: unknown) {
          sendJson({
            type: 'error',
            message:
              err instanceof Error
                ? err.message
                : 'ناردنی نامە سەرکەوتوو نەبوو.',
          });
        }
      }
    });

    clientWs.on('close', cleanupSession);
    clientWs.on('error', cleanupSession);
  });

  const port = Number(process.env.PORT) || 3000;
  let viteServer: {
    middlewares: express.RequestHandler;
    transformRequest: (url: string) => Promise<{ code?: string } | null>;
  } | null = null;
  let viteMiddleware: express.RequestHandler | null = null;
  let viteInitError: Error | null = null;

  const isHmrDisabled =
    process.env.DISABLE_HMR === 'true' ||
    Boolean(process.env.K_SERVICE) ||
    Boolean(process.env.APP_URL?.includes('.run.app'));

  const viteReadyPromise =
    process.env.NODE_ENV !== 'production'
      ? import('vite')
          .then(({ createServer: createViteServer }) =>
            createViteServer({
              server: {
                middlewareMode: true,
                hmr: isHmrDisabled ? false : { server: httpServer },
                ...(isHmrDisabled ? { ws: false } : {}),
              },
              appType: 'spa',
            })
          )
          .then((vite) => {
            viteServer = vite;
            viteMiddleware = vite.middlewares;
          })
          .catch((err: unknown) => {
            viteInitError = err instanceof Error ? err : new Error(String(err));
            console.error('Failed to initialize Vite dev middleware:', viteInitError);
          })
      : Promise.resolve();

  if (process.env.NODE_ENV !== 'production') {
    app.use(async (req, res, next) => {
      if (!viteMiddleware && !viteInitError) {
        await viteReadyPromise;
      }
      if (viteInitError) {
        res.status(500).send('Vite dev middleware failed to initialize.');
        return;
      }
      if (isHmrDisabled && viteServer && req.path === '/@vite/client') {
        try {
          const transformed = await viteServer.transformRequest('/@vite/client');
          if (transformed?.code) {
            const safeClientCode = transformed.code.replace(
              /transport\.connect\s*\(\s*createHMRHandler\s*\(\s*handleMessage\s*\)\s*\)\s*;?/,
              '/* Vite HMR WebSocket disabled */'
            );
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
            res.send(safeClientCode);
            return;
          }
        } catch (clientErr) {
          console.warn('Failed to patch /@vite/client:', clientErr);
        }
      }
      if (viteMiddleware) {
        viteMiddleware(req, res, next);
        return;
      }
      next();
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.on('error', (err) => {
    console.error('HTTP server error:', err);
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, '0.0.0.0', () => {
      httpServer.off('error', reject);
      console.log(`Saad 2026 Intelligence server listening on http://0.0.0.0:${port}`);
      resolve();
    });
  });

  await viteReadyPromise;
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
