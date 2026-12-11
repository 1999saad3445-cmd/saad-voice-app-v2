import { useCallback, useEffect, useRef, useState } from 'react';
import {
  base64ToBlobUrl,
  prepareTextForSpeech,
  speakWithBrowserSynthesis,
  splitTextForSpeech,
} from '../lib/speech';
import type { LanguageFocus, VoiceOption } from '../types/app';

export type TtsPlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused';

export function useTextToSpeech() {
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [status, setStatus] = useState<TtsPlaybackStatus>('idle');
  const [chunkProgress, setChunkProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });
  const [error, setError] = useState<string | null>(null);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const sessionIdRef = useRef(0);
  const abortCtrlRef = useRef<AbortController | null>(null);
  const cacheRef = useRef<Map<string, string>>(new Map());
  const isBrowserFallbackRef = useRef(false);

  const stopSpeech = useCallback(() => {
    sessionIdRef.current += 1;
    abortCtrlRef.current?.abort();
    abortCtrlRef.current = null;

    if (audioElRef.current) {
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
      audioElRef.current = null;
    }

    if (isBrowserFallbackRef.current && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
      isBrowserFallbackRef.current = false;
    }

    setActiveMessageId(null);
    setStatus('idle');
    setChunkProgress({ current: 0, total: 0 });
  }, []);

  useEffect(() => {
    const cache = cacheRef.current;
    return () => {
      sessionIdRef.current += 1;
      abortCtrlRef.current?.abort();
      if (audioElRef.current) {
        audioElRef.current.pause();
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, []);

  const fetchChunkBlobUrl = useCallback(
    async (
      cacheKey: string,
      chunkText: string,
      voice: VoiceOption,
      language: LanguageFocus,
      signal: AbortSignal
    ): Promise<string> => {
      const cached = cacheRef.current.get(cacheKey);
      if (cached) return cached;

      const res = await fetch('/api/speech/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          text: chunkText,
          voice,
          language,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      };

      if (!res.ok || !payload.audioBase64) {
        throw new Error(payload.error || 'نەتوانرا دەنگەکە دروست بکرێت.');
      }

      const blobUrl = base64ToBlobUrl(
        payload.audioBase64,
        payload.mimeType || 'audio/wav'
      );

      // Keep cache bounded cleanly
      if (cacheRef.current.size >= 40) {
        const oldestKey = cacheRef.current.keys().next().value;
        if (oldestKey) {
          const oldestUrl = cacheRef.current.get(oldestKey);
          if (oldestUrl) URL.revokeObjectURL(oldestUrl);
          cacheRef.current.delete(oldestKey);
        }
      }
      cacheRef.current.set(cacheKey, blobUrl);
      return blobUrl;
    },
    []
  );

  const playChunkSequence = useCallback(
    async (
      messageId: string,
      chunks: string[],
      startIdx: number,
      voice: VoiceOption,
      language: LanguageFocus,
      sessionToken: number
    ) => {
      if (sessionIdRef.current !== sessionToken) return;
      if (startIdx >= chunks.length) {
        setActiveMessageId(null);
        setStatus('idle');
        setChunkProgress({ current: 0, total: 0 });
        return;
      }

      setChunkProgress({ current: startIdx + 1, total: chunks.length });
      const cacheKey = `${messageId}::${voice}::${startIdx}::${chunks[startIdx].slice(0, 24)}`;
      const cachedReady = cacheRef.current.has(cacheKey);
      if (!cachedReady) {
        setStatus('loading');
      }

      const ctrl = new AbortController();
      abortCtrlRef.current = ctrl;

      try {
        const blobUrl = await fetchChunkBlobUrl(
          cacheKey,
          chunks[startIdx],
          voice,
          language,
          ctrl.signal
        );

        if (sessionIdRef.current !== sessionToken) return;

        // Prefetch next chunk smoothly while current plays
        if (startIdx + 1 < chunks.length) {
          const nextKey = `${messageId}::${voice}::${startIdx + 1}::${chunks[startIdx + 1].slice(0, 24)}`;
          if (!cacheRef.current.has(nextKey)) {
            void fetchChunkBlobUrl(
              nextKey,
              chunks[startIdx + 1],
              voice,
              language,
              ctrl.signal
            ).catch(() => {});
          }
        }

        const audio = new Audio(blobUrl);
        audioElRef.current = audio;

        audio.onended = () => {
          if (sessionIdRef.current !== sessionToken) return;
          void playChunkSequence(
            messageId,
            chunks,
            startIdx + 1,
            voice,
            language,
            sessionToken
          );
        };

        audio.onerror = () => {
          if (sessionIdRef.current !== sessionToken) return;
          setError('پەخشکردنی دەنگەکە سەرکەوتوو نەبوو.');
          stopSpeech();
        };

        await audio.play();
        if (sessionIdRef.current !== sessionToken) {
          audio.pause();
          return;
        }
        setStatus('playing');
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (sessionIdRef.current !== sessionToken) return;

        // Graceful browser speechSynthesis fallback when Gemini TTS fails
        const remainingText = chunks.slice(startIdx).join(' ');
        const fallbackStarted = speakWithBrowserSynthesis(remainingText, language, {
          onEnd: () => {
            if (sessionIdRef.current === sessionToken) {
              isBrowserFallbackRef.current = false;
              setActiveMessageId(null);
              setStatus('idle');
              setChunkProgress({ current: 0, total: 0 });
            }
          },
          onError: () => {
            if (sessionIdRef.current === sessionToken) {
              isBrowserFallbackRef.current = false;
              setError(
                err instanceof Error
                  ? err.message
                  : 'نەتوانرا دەنگەکە بخوێنرێتەوە.'
              );
              stopSpeech();
            }
          },
        });

        if (fallbackStarted) {
          isBrowserFallbackRef.current = true;
          setStatus('playing');
          return;
        }

        setError(
          err instanceof Error
            ? err.message
            : 'هەڵەیەک لە خوێندنەوەی دەقەکەدا ڕوویدا.'
        );
        stopSpeech();
      }
    },
    [fetchChunkBlobUrl, stopSpeech]
  );

  const toggleSpeakMessage = useCallback(
    async (
      messageId: string,
      rawText: string,
      voice: VoiceOption,
      language: LanguageFocus
    ) => {
      setError(null);

      // Same message active -> toggle Pause / Resume
      if (activeMessageId === messageId) {
        if (status === 'playing') {
          if (isBrowserFallbackRef.current && 'speechSynthesis' in window) {
            window.speechSynthesis.pause();
            setStatus('paused');
            return;
          }
          if (audioElRef.current) {
            audioElRef.current.pause();
            setStatus('paused');
            return;
          }
        }
        if (status === 'paused') {
          if (isBrowserFallbackRef.current && 'speechSynthesis' in window) {
            window.speechSynthesis.resume();
            setStatus('playing');
            return;
          }
          if (audioElRef.current) {
            try {
              await audioElRef.current.play();
              setStatus('playing');
            } catch {
              setError('نەتوانرا دەنگەکە بەردەوام بکرێت.');
            }
            return;
          }
        }
        if (status === 'loading') {
          stopSpeech();
          return;
        }
      }

      // New message -> stop any previous playback first
      stopSpeech();

      const cleaned = prepareTextForSpeech(rawText);
      const chunks = splitTextForSpeech(cleaned, 520);
      if (chunks.length === 0) {
        setError('هیچ دەقێکی گونجاو بۆ خوێندنەوە نییە.');
        return;
      }

      const token = sessionIdRef.current;
      setActiveMessageId(messageId);
      setStatus('loading');
      setChunkProgress({ current: 1, total: chunks.length });

      await playChunkSequence(messageId, chunks, 0, voice, language, token);
    },
    [activeMessageId, playChunkSequence, status, stopSpeech]
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    activeMessageId,
    status,
    chunkProgress,
    error,
    clearError,
    toggleSpeakMessage,
    stopSpeech,
  };
}
