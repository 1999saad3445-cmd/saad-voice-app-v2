import { useCallback, useEffect, useRef, useState } from 'react';
import { blobToBase64, pickSupportedRecorderMimeType } from '../lib/speech';
import type { LanguageFocus } from '../types/app';

export type VoiceToTextStatus = 'idle' | 'recording' | 'transcribing';

interface UseVoiceToTextOptions {
  language: LanguageFocus;
  onTranscribed: (text: string) => void;
}

export function useVoiceToText({ language, onTranscribed }: UseVoiceToTextOptions) {
  const [status, setStatus] = useState<VoiceToTextStatus>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const abortCtrlRef = useRef<AbortController | null>(null);
  const languageRef = useRef(language);
  const onTranscribedRef = useRef(onTranscribed);

  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  useEffect(() => {
    onTranscribedRef.current = onTranscribed;
  }, [onTranscribed]);

  const cleanupRecordingResources = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    mediaRecorderRef.current = null;
    setAudioLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      abortCtrlRef.current?.abort();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupRecordingResources();
    };
  }, [cleanupRecordingResources]);

  const clearError = useCallback(() => setError(null), []);

  const startRecording = useCallback(async () => {
    if (status !== 'idle') return;
    setError(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError(
        'وێبگەڕەکەت پشتگیری تۆمارکردنی دەنگ ناکات. دڵنیابە پەڕەکە بە HTTPS کراوەتەوە.'
      );
      return;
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
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setError(
          'ڕێگە بە مایکرۆفۆن نەدرا. تکایە لە ڕێکخستنی وێبگەڕەکەت ڕێگە بە مایکرۆفۆن بدە.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setError('هیچ مایکرۆفۆنێک لەسەر ئامێرەکەت نەدۆزرایەوە.');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setError('مایکرۆفۆنەکە لەلایەن ئەپێکی ترەوە بەکاردێت.');
      } else {
        setError('نەتوانرا دەست بە مایکرۆفۆن بگات. تکایە دووبارە هەوڵبدەرەوە.');
      }
      return;
    }

    cancelledRef.current = false;
    chunksRef.current = [];
    streamRef.current = stream;

    // Live audio level meter
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AC();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tickMeter = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        setAudioLevel(Math.min(1, rms * 4.5));
        rafRef.current = requestAnimationFrame(tickMeter);
      };
      rafRef.current = requestAnimationFrame(tickMeter);
    } catch {
      // meter is optional
    }

    const mimeType = pickSupportedRecorderMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
    } catch {
      cleanupRecordingResources();
      setError('نەتوانرا تۆمارکەری دەنگ دابمەزرێت.');
      return;
    }

    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
      }
    };

    recorder.onerror = () => {
      cleanupRecordingResources();
      setStatus('idle');
      setError('کێشەیەک لە تۆمارکردنی دەنگدا ڕوویدا.');
    };

    recorder.onstop = async () => {
      const wasCancelled = cancelledRef.current;
      const recordedChunks = chunksRef.current;
      const resolvedMime = recorder.mimeType || mimeType || 'audio/webm';
      cleanupRecordingResources();

      if (wasCancelled) {
        setStatus('idle');
        setElapsedSec(0);
        return;
      }

      const blob = new Blob(recordedChunks, { type: resolvedMime });
      if (blob.size < 400) {
        setStatus('idle');
        setElapsedSec(0);
        setError('دەنگەکە زۆر کورت یان بێدەنگ بوو. تکایە دووبارە قسە بکە.');
        return;
      }

      setStatus('transcribing');
      const ctrl = new AbortController();
      abortCtrlRef.current = ctrl;

      try {
        const base64Audio = await blobToBase64(blob);
        const res = await fetch('/api/speech/stt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            audio: base64Audio,
            mimeType: resolvedMime,
            language: languageRef.current,
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as {
          text?: string;
          error?: string;
        };

        if (!res.ok) {
          throw new Error(
            payload.error || 'نەتوانرا دەنگەکە بگۆڕدرێت بۆ نووسین.'
          );
        }

        const transcript = (payload.text || '').trim();
        if (!transcript) {
          setError('هیچ قسەیەکی ڕوون لە دەنگەکەدا نەدۆزرایەوە. تکایە دووبارە هەوڵبدەرەوە.');
        } else {
          onTranscribedRef.current(transcript);
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          setError(
            err instanceof Error
              ? err.message
              : 'هەڵەیەک لە گۆڕینی دەنگ بۆ نووسین ڕوویدا.'
          );
        }
      } finally {
        abortCtrlRef.current = null;
        setStatus('idle');
        setElapsedSec(0);
      }
    };

    setElapsedSec(0);
    setStatus('recording');
    recorder.start(250);
    timerRef.current = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
  }, [cleanupRecordingResources, status]);

  const stopAndTranscribe = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state === 'inactive') return;
    cancelledRef.current = false;
    rec.stop();
  }, []);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    abortCtrlRef.current?.abort();
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    } else {
      cleanupRecordingResources();
      setStatus('idle');
      setElapsedSec(0);
    }
  }, [cleanupRecordingResources]);

  return {
    status,
    elapsedSec,
    audioLevel,
    error,
    clearError,
    startRecording,
    stopAndTranscribe,
    cancelRecording,
  };
}
