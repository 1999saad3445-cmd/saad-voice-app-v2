export function normalizeKurdishSoraniText(text: string): string {
  const hasKurdishChars = /[ەۆێڵڕپچژڤگ]/.test(text);
  let normalized = text.replace(/\u200c+/g, '\u200c').trim();
  if (hasKurdishChars) {
    normalized = normalized
      .replace(/ك/g, 'ک')
      .replace(/ي/g, 'ی')
      .replace(/ى/g, 'ی')
      .replace(/ھ/g, 'ه');
  }
  return normalized;
}

export function prepareTextForSpeech(rawMarkdown: string): string {
  if (!rawMarkdown) return '';

  let cleaned = rawMarkdown
    // Replace fenced code blocks with a brief spoken note
    .replace(/```[\s\S]*?```/g, ' ، بەشێکی کۆد لێرەدایە ، ')
    // Inline code -> keep inner text without backticks
    .replace(/`([^`]+)`/g, '$1')
    // Markdown links [label](url) -> keep label
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    // Raw URLs -> remove verbose URL strings
    .replace(/https?:\/\/\S+/g, '')
    // Markdown headings & blockquotes
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    // Markdown table separators & pipes
    .replace(/^\|?[\s:-]+\|[\s|:-]*$/gm, '')
    .replace(/\|/g, ' ، ')
    // Bold/italic/strikethrough markers
    .replace(/(\*\*|__|\*|_|~~)/g, '')
    // Bullet prefixes -> gentle pause
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    // Collapse excessive whitespace while preserving sentence boundaries
    .replace(/\n{2,}/g, '.\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+([،؛؟!.])/g, '$1')
    .trim();

  cleaned = normalizeKurdishSoraniText(cleaned);
  return cleaned;
}

export function splitTextForSpeech(cleanText: string, maxChunkLen = 520): string[] {
  const trimmed = cleanText.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChunkLen) return [trimmed];

  const chunks: string[] = [];
  const paragraphs = trimmed
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  let current = '';

  const pushCurrent = () => {
    if (current.trim()) {
      chunks.push(current.trim());
      current = '';
    }
  };

  for (const para of paragraphs) {
    if ((current ? `${current} ${para}` : para).length <= maxChunkLen) {
      current = current ? `${current}\n${para}` : para;
      continue;
    }

    pushCurrent();

    // Split long paragraph by sentence endings (Kurdish, Arabic, English)
    const sentences = para
      .split(/(?<=[.!?؟۔؛])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sentence of sentences) {
      if (sentence.length <= maxChunkLen) {
        if ((current ? `${current} ${sentence}` : sentence).length <= maxChunkLen) {
          current = current ? `${current} ${sentence}` : sentence;
        } else {
          pushCurrent();
          current = sentence;
        }
      } else {
        // Hard-wrap an exceptionally long sentence on word boundaries
        pushCurrent();
        const words = sentence.split(/\s+/);
        for (const w of words) {
          if ((current ? `${current} ${w}` : w).length <= maxChunkLen) {
            current = current ? `${current} ${w}` : w;
          } else {
            pushCurrent();
            current = w;
          }
        }
      }
    }
  }

  pushCurrent();
  return chunks;
}

export function pickSupportedRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx !== -1 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('نەتوانرا دەنگە تۆمارکراوەکە بخوێنرێتەوە.'));
    reader.readAsDataURL(blob);
  });
}

export function base64ToBlobUrl(base64: string, mimeType = 'audio/wav'): string {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

export function speakWithBrowserSynthesis(
  text: string,
  language: 'auto' | 'ckb' | 'ar' | 'en',
  callbacks?: {
    onEnd?: () => void;
    onError?: () => void;
  }
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const hasKurdishOrArabic = /[\u0600-\u06FF]/.test(text);
    if (language === 'en' || !hasKurdishOrArabic) {
      utterance.lang = 'en-US';
    } else if (language === 'ar') {
      utterance.lang = 'ar-IQ';
    } else {
      utterance.lang = 'ckb-IQ';
    }
    utterance.rate = 0.96;
    utterance.onend = () => callbacks?.onEnd?.();
    utterance.onerror = () => callbacks?.onError?.();
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}
