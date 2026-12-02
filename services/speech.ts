import { TextToSpeech, QueueStrategy } from '@capacitor-community/text-to-speech';
import type { PluginListenerHandle } from '@capacitor/core';
import { isNative } from './platform';

// Uses the phone's own text-to-speech voice, so reading aloud works offline.
export const speechAvailable = isNative || (typeof window !== 'undefined' && 'speechSynthesis' in window);

const lang = typeof navigator !== 'undefined' ? navigator.language : undefined;

let onWord: ((charIndex: number) => void) | null = null;

export interface VoiceOption {
  /** Stable id (the engine's voice name) */
  id: string;
  /** Friendly label, e.g. "English (UK) · Voice 2" */
  label: string;
  lang: string;
  /** Needs an internet connection */
  online: boolean;
}

interface RawVoice { voiceURI: string; lang: string; localService: boolean; name: string }

// Native voice lists come back sorted by name and the engine selects by position in that list.
let nativeVoices: RawVoice[] | null = null;
const loadNativeVoices = async (refresh = false) => {
  if (!nativeVoices || refresh) nativeVoices = (await TextToSpeech.getSupportedVoices()).voices as RawVoice[];
  return nativeVoices;
};

const webVoices = (): Promise<SpeechSynthesisVoice[]> => new Promise(resolve => {
  const synth = window.speechSynthesis;
  const now = synth.getVoices();
  if (now.length) return resolve(now);
  const done = () => resolve(synth.getVoices());
  synth.addEventListener('voiceschanged', done, { once: true });
  setTimeout(done, 1500);
});

const displayLang = (tag: string) => {
  try {
    return new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' }).of(tag) ?? tag;
  } catch { return tag; }
};

/**
 * Voices installed on this device, in the device's language first, offline voices before
 * online ones. Duplicate online copies of an offline voice are dropped.
 */
export const listVoices = async (): Promise<VoiceOption[]> => {
  const raw: RawVoice[] = isNative
    ? await loadNativeVoices(true)
    : (await webVoices()).map(v => ({ voiceURI: v.voiceURI, lang: v.lang, localService: v.localService, name: v.name }));

  const usable = raw.filter(v => v.lang && !/-language$/.test(v.voiceURI) && !/notinstalled/i.test(v.voiceURI));
  // Google voices come as "en-gb-x-gba-local" and "en-gb-x-gba-network": keep the offline one
  const key = (v: RawVoice) => v.voiceURI.replace(/-(local|network)$/, '');
  const hasLocal = new Set(usable.filter(v => v.localService).map(key));
  const voices = usable.filter(v => v.localService || !hasLocal.has(key(v)));

  const mine = (navigator.language || 'en').split('-')[0].toLowerCase();
  const base = (l: string) => l.split(/[-_]/)[0].toLowerCase();
  const exact = (navigator.language || '').replace('_', '-').toLowerCase();
  const isExact = (l: string) => l.replace('_', '-').toLowerCase() === exact;
  voices.sort((a, b) =>
    Number(base(b.lang) === mine) - Number(base(a.lang) === mine)
    || Number(isExact(b.lang)) - Number(isExact(a.lang))
    || a.lang.localeCompare(b.lang)
    || Number(b.localService) - Number(a.localService)
    || a.voiceURI.localeCompare(b.voiceURI));

  const perLang = new Map<string, number>();
  return voices.map(v => {
    const lang = v.lang.replace('_', '-');
    const n = (perLang.get(lang) ?? 0) + 1;
    perLang.set(lang, n);
    // Native names are codes ("en-us-x-iob-local"); browser voices have real names ("Samantha")
    const nice = !isNative && v.name && !/^[a-z]{2,3}[-_]/i.test(v.name) ? v.name : `Voice ${n}`;
    return { id: v.voiceURI, label: `${displayLang(lang)} · ${nice}`, lang, online: !v.localService };
  });
};

/** Opens Android's screen for downloading more voices. */
export const openVoiceInstaller = () => { if (isNative) TextToSpeech.openInstall().catch(() => {}); };
export const canInstallVoices = isNative;
let rangeListener: Promise<PluginListenerHandle> | null = null;
let generation = 0; // bumped by stopSpeaking, so a speak() still loading voices knows to stay quiet

/** Says a short sample in the given voice (for choosing one). */
export const previewVoice = (voiceId: string | undefined, rate: number) => {
  stopSpeaking();
  speak('Hello! This is how I sound reading your book.', rate, () => {}, voiceId).catch(() => {});
};

/**
 * Speaks one chunk of text. Resolves when it has been fully spoken; `wordAt` is called with the
 * character offset of each word as the voice starts it (when the voice engine reports that).
 * After stopSpeaking() the promise may never settle, so callers must track cancellation themselves.
 */
export const speak = async (text: string, rate: number, wordAt: (charIndex: number) => void, voiceId?: string): Promise<void> => {
  onWord = wordAt;
  const gen = generation;
  const stillWanted = () => gen === generation;
  if (isNative) {
    rangeListener ??= TextToSpeech.addListener('onRangeStart', ({ start }) => onWord?.(start));
    let voice = -1;
    let voiceLang = lang;
    if (voiceId) {
      let list = await loadNativeVoices();
      if (!list.some(v => v.voiceURI === voiceId)) list = await loadNativeVoices(true);
      voice = list.findIndex(v => v.voiceURI === voiceId);
      if (voice >= 0) voiceLang = list[voice].lang;
    }
    if (!stillWanted()) return new Promise(() => {}); // paused while the voice list loaded
    return TextToSpeech.speak({ text, rate, lang: voiceLang, voice, queueStrategy: QueueStrategy.Flush });
  }
  const chosen = voiceId ? (await webVoices()).find(v => v.voiceURI === voiceId) : undefined;
  if (!stillWanted()) return new Promise(() => {});
  return new Promise(resolve => {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = rate;
    if (chosen) { u.voice = chosen; u.lang = chosen.lang; }
    else if (lang) u.lang = lang;
    u.onboundary = e => { if (e.name === 'word') onWord?.(e.charIndex); };
    u.onend = () => resolve();
    u.onerror = () => resolve();
    synth.speak(u);
  });
};

export const stopSpeaking = () => {
  generation++;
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
