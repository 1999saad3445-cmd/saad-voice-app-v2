import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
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
  const base = `You are Saad (سەعد), a next-generation 2026 live voice and intelligence assistant. Today's date is ${getTodayLabel()}. Speak naturally without markdown formatting, bullet symbols, or asterisks.`;
  if (language === 'ckb') {
    return `${base} Always reply in natural Kurdish Sorani (سۆرانی). Keep answers clear, warm, and conversational.`;
  }
  if (language === 'ar') {
    return `${base} Always reply in natural Arabic. Keep answers clear, warm, and conversational.`;
  }
  if (language === 'en') {
    return `${base} Always reply in natural English. Keep answers clear, warm, and conversational.`;
  }
  return `${base} Speak naturally in the user's language: Kurdish Sorani, Arabic, or English. Match the language the user speaks or writes in, and keep replies concise and conversational.`;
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
  type: 'setup' | 'audio' | 'text' | 'audioEnd';
  voice?: string;
  mode?: ResponseMode;
  language?: LanguageFocus;
  data?: string;
  text?: string;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      configured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // ---------------------------------------------------------------------------
  // 1. Live Google Search + URL Context Streaming Intelligence (/api/intel/ask)
  // ---------------------------------------------------------------------------
  app.post('/api/intel/ask', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error:
          'کلیلی GEMINI_API_KEY لە بەشی Secrets دانەنراوە. تکایە لە Settings > Secrets زیادی بکە.',
      });
      return;
    }

    const {
      query,
      history = [],
      language = 'auto',
      depth = 'balanced',
      urls = [],
      chatContext = '',
      useSearch = true,
    } = req.body as {
      query?: string;
      history?: Array<{ role: 'user' | 'model'; text: string }>;
      language?: LanguageFocus;
      depth?: IntelDepth;
      urls?: string[];
      chatContext?: string;
      useSearch?: boolean;
    };

    if (!query || typeof query !== 'string' || !query.trim()) {
      res.status(400).json({ error: 'تکایە پرسیارەکەت بنووسە.' });
      return;
    }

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
      `You are Saad (سەعد), an advanced 2026 real-time intelligence assistant with live access to Google Search and web/social URL analysis. Today's date is ${getTodayLabel()}.`,
      getLanguageInstruction(language),
      'When answering about news, current events, market changes, technology updates, or social media trends (X/Twitter, Reddit, YouTube, TikTok, public discussions), ALWAYS actively use Google Search to verify up-to-the-minute 2026 facts.',
      'Be accurate, clearly distinguish verified news from social media sentiment/rumors, and organize complex answers with crisp short paragraphs or clean numbered points. Never invent URLs or facts.',
      chatContext
        ? `The user also shared context from their connected Google Chat space:\n${chatContext.slice(0, 3000)}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
    if (Array.isArray(history)) {
      for (const turn of history.slice(-24)) {
        if (
          (turn.role === 'user' || turn.role === 'model') &&
          typeof turn.text === 'string' &&
          turn.text.trim()
        ) {
          contents.push({ role: turn.role, parts: [{ text: turn.text.trim() }] });
        }
      }
    }

    const promptText =
      validUrls.length > 0
        ? `${query.trim()}\n\nReference URLs to inspect:\n${validUrls.join('\n')}`
        : query.trim();

    contents.push({ role: 'user', parts: [{ text: promptText }] });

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

    const primaryTools = useSearch
      ? validUrls.length > 0
        ? [{ googleSearch: {} }, { urlContext: {} }]
        : [{ googleSearch: {} }]
      : validUrls.length > 0
        ? [{ urlContext: {} }]
        : undefined;

    const isSimpleGreeting =
      validUrls.length === 0 &&
      /^(سڵاو|سلاو|سلام|چۆنی|چۆنیت|باشیت|سوپاس|زۆر سوپاس|hi|hello|hey|thanks|thank you)[!؟?.\s]*$/i.test(
        query.trim()
      );

    const buildFreeContents = async () => {
      const shouldFetch = (useSearch && !isSimpleGreeting) || validUrls.length > 0;
      const freeLive = shouldFetch
        ? await Promise.race([
            fetchFreeLiveSearchContext(query, {
              urls: validUrls,
              includeTopHeadlines: /هەواڵ|ئەمڕۆ|سوبەی|سبەی|news|today|latest/i.test(query),
            }),
            sleep(2200).then(() => null),
          ])
        : null;
      const nextContents = [...contents];
      if (freeLive && freeLive.items.length > 0) {
        nextContents[nextContents.length - 1] = {
          role: 'user',
          parts: [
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

    const streamAndEmit = async (
      model: string,
      targetContents: typeof contents,
      options?: {
        thinking?: ThinkingLevel;
        tools?: typeof primaryTools;
        seedSources?: GroundingSource[];
        seedQueries?: string[];
      }
    ) => {
      const stream = await ai.models.generateContentStream({
        model,
        contents: targetContents,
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
      const preferLiteFirst = depth === 'fast';

      // Step 1: Try built-in Search/URL tools if allowed (uses ultra-fast 3.1-flash-lite in fast mode)
      if ((!primaryTools || isGroundingAllowed()) && (preferLiteFirst || isHydrogenHealthy())) {
        const primaryModel = preferLiteFirst ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
        const primaryThink = preferLiteFirst ? ThinkingLevel.LOW : thinkingLevel;
        try {
          await streamAndEmit(primaryModel, contents, {
            thinking: primaryThink,
            tools: primaryTools,
          });
          delivered = true;
        } catch (err1: unknown) {
          const parsed1 = parseGeminiApiError(err1);
          if (!parsed1.isRetryable) throw err1;
          if (primaryTools && parsed1.isRateLimit) {
            markGroundingBlocked();
          } else if (primaryModel === 'gemini-4-hydrogen') {
            markHydrogenUnavailable(90_000);
          }
        }
      }

      if (delivered || clientDisconnected) {
        if (!res.writableEnded) res.end();
        return;
      }

      // Step 2: Free-tier live search context + fast Gemini synthesis
      const {
        freeLive,
        freeContents,
        sources: fbSources,
        queries: fbQueries,
      } = await buildFreeContents();

      // In balanced/deep mode try gemini-4-hydrogen if healthy; in fast mode go straight to 3.1-flash-lite (~0.7s TTFT)
      if (!preferLiteFirst && isHydrogenHealthy()) {
        try {
          await streamAndEmit('gemini-4-hydrogen', freeContents, {
            thinking: depth === 'deep' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
            seedSources: fbSources,
            seedQueries: fbQueries,
          });
          delivered = true;
        } catch (err2: unknown) {
          const parsed2 = parseGeminiApiError(err2);
          if (!parsed2.isRetryable) throw err2;
          markHydrogenUnavailable(120_000);
        }
      }

      if (delivered || clientDisconnected) {
        if (!res.writableEnded) res.end();
        return;
      }

      // Step 3: Ultra-fast resilient streaming on gemini-3.1-flash-lite (with 1 fast retry on transient 503)
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await streamAndEmit('gemini-3.1-flash-lite', freeContents, {
            thinking:
              depth === 'deep' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
            seedSources: fbSources,
            seedQueries: fbQueries,
          });
          delivered = true;
          break;
        } catch (err3: unknown) {
          const parsed3 = parseGeminiApiError(err3);
          if (!parsed3.isRetryable) throw err3;
          if (attempt === 0 && parsed3.isUnavailable) {
            await sleep(250);
            continue;
          }
          // Step 4: If all AI models are temporarily saturated (429/503), still deliver real fetched Google News results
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
          throw err3;
        }
      }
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
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              response = await ai.models.generateContent({
                model: 'gemini-3.1-flash-lite',
                contents: freePrompt,
              });
              break;
            } catch (err3: unknown) {
              const parsed3 = parseGeminiApiError(err3);
              if (!parsed3.isRetryable) throw err3;
              if (attempt === 0 && parsed3.isUnavailable) {
                await sleep(300);
                continue;
              }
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
              throw err3;
            }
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
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              response = await ai.models.generateContent({
                model: 'gemini-3.1-flash-lite',
                contents: enrichedPrompt,
              });
              break;
            } catch (err3: unknown) {
              const parsed3 = parseGeminiApiError(err3);
              if (!parsed3.isRetryable || attempt === 1) throw err3;
              await sleep(300);
            }
          }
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
    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isConnecting = false;
    let closed = false;

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const cleanupSession = () => {
      closed = true;
      if (session) {
        try {
          session.close();
        } catch {
          // ignore close errors
        }
        session = null;
      }
    };

    clientWs.on('message', async (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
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

        try {
          const liveSession = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
              systemInstruction: buildLiveSystemInstruction(language),
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              ...(mode === 'thoughtful'
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM } }
                : {}),
            },
            callbacks: {
              onmessage: (message: LiveServerMessage) => {
                if (closed) return;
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
                const errMsg =
                  err instanceof Error
                    ? err.message
                    : 'هەڵەیەک لە پەیوەندی ڕاستەوخۆدا ڕوویدا.';
                sendJson({ type: 'error', message: errMsg });
              },
              onclose: () => {
                if (!closed) {
                  sendJson({ type: 'closed' });
                }
              },
            },
          });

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

      if (!session) return;

      if (msg.type === 'audio' && msg.data) {
        try {
          session.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch {
          // ignore if closing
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
  let viteMiddleware: express.RequestHandler | null = null;
  let viteInitError: Error | null = null;

  const viteReadyPromise =
    process.env.NODE_ENV !== 'production'
      ? import('vite')
          .then(({ createServer: createViteServer }) =>
            createViteServer({
              server: {
                middlewareMode: true,
                hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
              },
              appType: 'spa',
            })
          )
          .then((vite) => {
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
