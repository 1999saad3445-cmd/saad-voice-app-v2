import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpLeft,
  Clock,
  ExternalLink,
  Flame,
  Globe,
  MessageSquareShare,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  LanguageFocus,
  PulseCategory,
  PulseItem,
  PulseResponse,
} from '../types/app';

interface LivePulsePanelProps {
  language: LanguageFocus;
  watchlist: string[];
  onAddWatchTopic: (topic: string) => void;
  onRemoveWatchTopic: (topic: string) => void;
  onAskDeepDive: (prompt: string) => void;
  onShareToChat: (text: string) => void;
}

const CATEGORIES: Array<{
  id: PulseCategory;
  label: string;
  desc: string;
}> = [
  {
    id: 'breaking',
    label: 'هەواڵە بەپەلەکان',
    desc: 'گۆڕانکاری و ڕووداوە ڕاستەوخۆکانی جیهان',
  },
  {
    id: 'social',
    label: 'سۆشیاڵ میدیا',
    desc: 'ترێندەکانی X، Reddit، YouTube و تۆڕەکان',
  },
  {
    id: 'ai_tech',
    label: 'AI و تەکنەلۆژیا ٢٠٢٦',
    desc: 'دوایین مۆدێل و گۆڕانکارییە تەکنەلۆژییەکان',
  },
  {
    id: 'markets',
    label: 'بازاڕ و ئابووری',
    desc: 'نەوت، زێڕ، دراو و جووڵەی بازاڕەکان',
  },
  {
    id: 'kurdistan',
    label: 'کوردستان و ناوچەکە',
    desc: 'هەواڵ و باسە گەرمەکانی هەرێم و عێراق',
  },
];

export const LivePulsePanel: React.FC<LivePulsePanelProps> = ({
  language,
  watchlist,
  onAddWatchTopic,
  onRemoveWatchTopic,
  onAskDeepDive,
  onShareToChat,
}) => {
  const [activeCategory, setActiveCategory] = useState<PulseCategory>('breaking');
  const [activeCustomTopic, setActiveCustomTopic] = useState<string>('');
  const [newTopicInput, setNewTopicInput] = useState('');
  const [filterQuery, setFilterQuery] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pulseData, setPulseData] = useState<PulseResponse | null>(null);
  const pulseCacheRef = React.useRef<Map<string, PulseResponse>>(new Map());

  const fetchPulse = useCallback(
    async (category: PulseCategory, topic = '', forceRefresh = false) => {
      const langKey = language === 'auto' ? 'ckb' : language;
      const cacheKey = `${category}::${topic.trim().toLowerCase()}::${langKey}`;

      if (!forceRefresh) {
        const cached = pulseCacheRef.current.get(cacheKey);
        if (cached) {
          setPulseData(cached);
          setErrorMsg(null);
          return;
        }
      }

      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch('/api/intel/pulse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category,
            topic,
            language: langKey,
            forceRefresh,
          }),
        });
        const data = (await res.json()) as PulseResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'نەتوانرا زانیارییە ڕاستەوخۆکان بهێنرێت.');
        }
        pulseCacheRef.current.set(cacheKey, data);
        setPulseData(data);
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'هەڵەیەک لە وەرگرتنی زانیارییە ڕاستەوخۆکاندا ڕوویدا.'
        );
      } finally {
        setIsLoading(false);
      }
    },
    [language]
  );

  useEffect(() => {
    void fetchPulse(activeCategory, activeCustomTopic, false);
  }, [activeCategory, activeCustomTopic, fetchPulse]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void fetchPulse(activeCategory, activeCustomTopic, true);
    }, 180_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, activeCategory, activeCustomTopic, fetchPulse]);

  const handleSelectCategory = (cat: PulseCategory) => {
    setActiveCustomTopic('');
    setActiveCategory(cat);
  };

  const handleSelectCustomTopic = (topic: string) => {
    setActiveCustomTopic(topic);
    setActiveCategory('custom');
  };

  const handleAddTopicSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTopicInput.trim();
    if (!cleaned) return;
    onAddWatchTopic(cleaned);
    setNewTopicInput('');
    handleSelectCustomTopic(cleaned);
  };

  const filteredItems: PulseItem[] = (pulseData?.items ?? []).filter((item) => {
    if (!filterQuery.trim()) return true;
    const q = filterQuery.toLowerCase();
    return (
      item.headline.toLowerCase().includes(q) ||
      item.summary.toLowerCase().includes(q) ||
      item.channel.toLowerCase().includes(q)
    );
  });

  const formatShareText = (item: PulseItem) => {
    const topLinks = (pulseData?.sources ?? [])
      .slice(0, 2)
      .map((s) => `${s.title}: ${s.url}`)
      .join('\n');
    return `${item.headline}\n\n${item.summary}\n\nسەرچاوە: ${item.channel}${topLinks ? `\n${topLinks}` : ''}`;
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header & Live Scan Controls */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-1.5">
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-50">
              ڕاداری ڕاستەوخۆی هەواڵ و سۆشیاڵ میدیا
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              پشکنینی ڕاستەوخۆی گۆگڵ، هەواڵە بەپەلەکان و باسە گەرمەکانی تۆڕە کۆمەڵایەتییەکان بە سەرچاوەی پشتڕاستکراوەوە.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
                autoRefresh
                  ? 'border-emerald-600/40 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>نوێبوونەوەی خۆکار: {autoRefresh ? 'چالاکە' : 'ناچالاک'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                void fetchPulse(activeCategory, activeCustomTopic, true)
              }
              disabled={isLoading}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>پشکنینی ئێستا</span>
            </button>
          </div>
        </div>

        {/* Category Interactive Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id && !activeCustomTopic;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleSelectCategory(cat.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-blue-700 bg-blue-700 text-white dark:border-blue-500 dark:bg-blue-600'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Custom Watchlist Tracker */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              بەدواداچوونی تایبەت (وشە، کەسایەتی، کۆمپانیا یان ترێند)
            </span>
            <form onSubmit={handleAddTopicSubmit} className="flex items-center gap-2">
              <input
                type="text"
                dir="auto"
                value={newTopicInput}
                onChange={(e) => setNewTopicInput(e.target.value)}
                placeholder="بۆ نموونە: Erbil Tech، Bitcoin، AI Agents..."
                className="min-w-[210px] sm:w-64 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={!newTopicInput.trim()}
                className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 disabled:opacity-45"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>زیادکردن</span>
              </button>
            </form>
          </div>

          {watchlist.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {watchlist.map((topic) => {
                const isSelected = activeCategory === 'custom' && activeCustomTopic === topic;
                return (
                  <div
                    key={topic}
                    className={`inline-flex items-center rounded-xl border text-xs font-medium overflow-hidden ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectCustomTopic(topic)}
                      className="px-3 py-1.5 hover:underline text-right"
                    >
                      {topic}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onRemoveWatchTopic(topic);
                        if (isSelected) {
                          handleSelectCategory('breaking');
                        }
                      }}
                      aria-label={`لابردنی ${topic}`}
                      className="px-2 py-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 border-r border-slate-200 dark:border-slate-800"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Situation Brief + Search Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
            {pulseData?.updatedAt && (
              <span className="font-mono tabular-nums">
                دواین پشکنین:{' '}
                {new Date(pulseData.updatedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
            {pulseData?.sources && pulseData.sources.length > 0 && (
              <>
                <span>·</span>
                <span className="font-mono tabular-nums">
                  {pulseData.sources.length} سەرچاوەی ڕاستەوخۆ
                </span>
              </>
            )}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              dir="auto"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="فلتەرکردنی ئەنجامەکان…"
              className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pr-9 pl-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-red-700 dark:text-red-300">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() =>
                void fetchPulse(activeCategory, activeCustomTopic, true)
              }
              className="shrink-0 min-h-[36px] px-3.5 py-1.5 rounded-xl border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              دووبارە هەوڵبدەرەوە
            </button>
          </div>
        )}

        {/* Loading Skeletons */}
        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 animate-pulse"
              >
                <div className="h-3 w-36 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-5 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-4 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-4 w-5/6 rounded bg-slate-100 dark:bg-slate-800/70" />
              </div>
            ))}
          </div>
        ) : (
          <>
            {pulseData?.overview && (
              <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 px-5 py-4 flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-blue-700 dark:text-blue-400 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>پوختەی بارودۆخی ئێستا</span>
                  </div>
                  <p dir="auto" className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                    {pulseData.overview}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onShareToChat(pulseData.overview)}
                  className="shrink-0 min-h-[36px] px-3 py-1.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <MessageSquareShare className="w-3.5 h-3.5" />
                  <span>ناردن بۆ Chat</span>
                </button>
              </div>
            )}

            {filteredItems.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
                <Globe className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  هیچ ئەنجامێک نەدۆزرایەوە بۆ ئەم فلتەرە. دوگمەی پشکنینی ئێستا دابگرە بۆ نوێکردنەوە.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                {filteredItems.map((item) => {
                  const impactLabel =
                    item.impact === 'breaking'
                      ? 'بەپەلە'
                      : item.impact === 'trending'
                        ? 'ترێند'
                        : 'نوێکاری';
                  const impactColor =
                    item.impact === 'breaking'
                      ? 'text-red-600 dark:text-red-400'
                      : item.impact === 'trending'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-blue-700 dark:text-blue-400';

                  return (
                    <article
                      key={item.id}
                      className="p-5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`font-semibold inline-flex items-center gap-1 ${impactColor}`}>
                            {item.impact === 'breaking' ? (
                              <Flame className="w-3.5 h-3.5" />
                            ) : (
                              <TrendingUp className="w-3.5 h-3.5" />
                            )}
                            {impactLabel}
                          </span>
                          <span>·</span>
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {item.channel}
                          </span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">{item.timeframe}</span>
                        </div>
                      </div>

                      <h3
                        dir="auto"
                        className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-50 leading-snug"
                      >
                        {item.headline}
                      </h3>

                      <p
                        dir="auto"
                        className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed"
                      >
                        {item.summary}
                      </p>

                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            onAskDeepDive(
                              item.suggestedFollowUp ||
                                `وردەکاری تەواو و دوایین گۆڕانکارییەکان دەربارەی "${item.headline}" بدۆزەرەوە.`
                            )
                          }
                          className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-600 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors"
                        >
                          <ArrowUpLeft className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          <span>لێکۆڵینەوەی قووڵتر</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onShareToChat(formatShareText(item))}
                          className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5 transition-colors"
                        >
                          <MessageSquareShare className="w-3.5 h-3.5" />
                          <span>ناردن بۆ Google Chat</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Verified Grounding Sources */}
            {pulseData?.sources && pulseData.sources.length > 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  سەرچاوە پشتڕاستکراوەکانی گەڕانی گۆگڵ
                </div>
                <div className="flex flex-wrap gap-2">
                  {pulseData.sources.map((src) => (
                    <a
                      key={src.url}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-blue-500 text-xs text-slate-700 dark:text-slate-300 transition-colors max-w-[280px]"
                    >
                      <ExternalLink className="w-3 h-3 shrink-0 text-blue-600 dark:text-blue-400" />
                      <span className="truncate">{src.title || src.domain}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
