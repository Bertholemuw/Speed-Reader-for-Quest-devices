import { TextToSpeech, QueueStrategy } from '@capacitor-community/text-to-speech';
import type { PluginListenerHandle } from '@capacitor/core';
import { isNative } from './platform';

// Uses the phone's own text-to-speech voice, so reading aloud works offline.
export const speechAvailable = isNative || (typeof window !== 'undefined' && 'speechSynthesis' in window);

const lang = typeof navigator !== 'undefined' ? navigator.language : undefined;

let onWord: ((charIndex: number) => void) | null = null;
let rangeListener: Promise<PluginListenerHandle> | null = null;

/**
 * Speaks one chunk of text. Resolves when it has been fully spoken; `wordAt` is called with the
 * character offset of each word as the voice starts it (when the voice engine reports that).
 * After stopSpeaking() the promise may never settle, so callers must track cancellation themselves.
 */
export const speak = (text: string, rate: number, wordAt: (charIndex: number) => void): Promise<void> => {
  onWord = wordAt;
  if (isNative) {
    rangeListener ??= TextToSpeech.addListener('onRangeStart', ({ start }) => onWord?.(start));
    return TextToSpeech.speak({ text, rate, lang, queueStrategy: QueueStrategy.Flush });
  }
  return new Promise(resolve => {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = rate;
    if (lang) u.lang = lang;
    u.onboundary = e => { if (e.name === 'word') onWord?.(e.charIndex); };
    u.onend = () => resolve();
    u.onerror = () => resolve();
    synth.speak(u);
  });
};

export const stopSpeaking = () => {
  onWord = null;
  if (isNative) TextToSpeech.stop().catch(() => {});
  else if (speechAvailable) window.speechSynthesis.cancel();
};

const ABBREVIATION = /^(mr|mrs|ms|dr|st|mt|jr|sr|prof|rev|capt|col|gen|lt|vs|etc|no|vol|ch)\.$/i;
const SENTENCE_END = /[.!?…]["'”’)\]_*]*$/;
const DASH_END = /[-‐‑–—]$/;

/** Splits the book into speakable chunks: one sentence at a time, long sentences at a comma. */
export const chunkEnd = (words: string[], start: number): number => {
  for (let i = start; i < words.length; i++) {
    const n = i - start + 1;
    const w = words[i];
    if (SENTENCE_END.test(w) && !ABBREVIATION.test(w)) return i + 1;
    if (n >= 30 && /[,;:]["'”’)]*$/.test(w)) return i + 1;
    if (n >= 60) return i + 1;
  }
  return words.length;
};

/** Text for words[start..end) plus the character offset where each word begins. */
export const chunkText = (words: string[], start: number, end: number) => {
  let text = '';
  const offsets: number[] = [];
  for (let i = start; i < end; i++) {
    offsets.push(text.length);
    text += words[i].replace(/[_*]/g, '');
    if (!DASH_END.test(words[i])) text += ' ';
  }
  return { text: text.trim(), offsets };
};
