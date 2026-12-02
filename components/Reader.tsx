
import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Book, FlashWord, UserSettings, ThemeType, FontType, FontSize, ReadingMode } from '../types';
import ScrollText from './ScrollText';
import VoicePicker from './VoicePicker';
import { 
  Play, Pause, RotateCcw, SkipBack, SkipForward, 
  Settings2, ChevronLeft, BrainCircuit, MessageSquareText,
  Type, FastForward, X, Maximize, Minimize, Zap, AlignJustify, Minus, Plus, Headphones, BookOpen, ChevronsRight
} from 'lucide-react';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { summarizePassage, explainWord, aiAvailable } from '../services/geminiService';
import { useBackHandler } from '../services/backButton';
import { isNative } from '../services/platform';
import { tokenize } from '../services/tokenize';
import { findStoryStart } from '../services/storyStart';
import { speak, stopSpeaking, speechAvailable, chunkEnd, chunkText } from '../services/speech';

interface ReaderProps {
  book: Book;
  onUpdatePosition: (id: string, pos: number) => void;
  onClose: () => void;
  settings: UserSettings;
  onUpdateSettings: (settings: Partial<UserSettings>) => void;
}

const Reader: React.FC<ReaderProps> = ({ book, onUpdatePosition, onClose, settings, onUpdateSettings }) => {
  const [index, setIndex] = useState(book.lastPosition || 0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [summary, setSummary] = useState("");
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isZenMode, setIsZenMode] = useState(false);
  const [showControlsInZen, setShowControlsInZen] = useState(false);

  const controlsTimeoutRef = useRef<number | null>(null);
  const words = useRef<string[]>(tokenize(book.content));
  // Keeps the pause layer up until the tap that paused finishes, so it can't fall through to a button.
  const [pauseGuard, setPauseGuard] = useState(false);
  const mode: ReadingMode = settings.readingMode ?? 'rsvp';
  const readAloud = speechAvailable && (settings.readAloud ?? false);
  const speechRate = settings.speechRate ?? 1;
  // When reading aloud, the voice sets the pace instead of the WPM timer.
  const listening = isPlaying && readAloud;
  // While flashing, words are painted straight into these spans on screen refreshes (not via React).
  const flashing = isPlaying && mode === 'rsvp' && !readAloud;
  const prefixRef = useRef<HTMLSpanElement>(null);
  const orpRef = useRef<HTMLSpanElement>(null);
  const suffixRef = useRef<HTMLSpanElement>(null);
  const indexRef = useRef(index);
  // Where the story proper begins, past the licence, title page and contents
  const storyStart = useMemo(() => findStoryStart(book.content), [book.content]);
  const showSkipToStory = !isPlaying && storyStart !== null && index < storyStart.index - 10;

  // Optimal Recognition Point: the letter the eye should fix on
  const getFlashWord = (word: string): FlashWord => {
    if (!word) return { prefix: '', orp: '', suffix: '' };
    let orpIndex = 0;
    const len = word.length;
    if (len === 1) orpIndex = 0;
    else if (len >= 2 && len <= 5) orpIndex = 1;
    else if (len >= 6 && len <= 9) orpIndex = 2;
    else if (len >= 10 && len <= 13) orpIndex = 3;
    else orpIndex = 4;

    return {
      prefix: word.substring(0, orpIndex),
      orp: word.charAt(orpIndex),
      suffix: word.substring(orpIndex + 1),
    };
  };

  const handleTogglePlay = () => {
    setIsPlaying(!isPlaying);
  };

  // Tap anywhere to pause: reacts on touch-down, the fastest possible moment.
  const handlePauseTap = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsPlaying(false);
    setPauseGuard(true);
    showZenUI();
    window.setTimeout(() => setPauseGuard(false), 600);
  };

  // Space bar toggles play on Quest/desktop keyboards
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      e.preventDefault();
      setIsPlaying(p => !p);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleSkip = (amount: number) => {
    const next = Math.max(0, Math.min(words.current.length - 1, index + amount));
    setIndex(next);
  };

  // Speed steps; these buttons stay live while playing (they sit above the pause layer).
  // In read-aloud mode they change the voice speed instead of the WPM.
  const changeSpeed = (direction: 1 | -1) => {
    if (readAloud) onUpdateSettings({ speechRate: Math.round(Math.max(0.5, Math.min(2.5, speechRate + direction * 0.1)) * 10) / 10 });
    else onUpdateSettings({ wpm: Math.max(100, Math.min(1500, settings.wpm + direction * 25)) });
  };
  const showSpeedButtons = mode === 'scroll' || readAloud;

  const handleReset = () => {
    setIndex(0);
    setIsPlaying(false);
  };

  const toggleZenMode = () => {
    setIsZenMode(!isZenMode);
    setShowControlsInZen(false);
  };

  const showZenUI = () => {
    if (!isZenMode) return;
    setShowControlsInZen(true);
    if (controlsTimeoutRef.current) window.clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = window.setTimeout(() => {
      setShowControlsInZen(false);
    }, 4000); // Hide controls after 4 seconds of inactivity in Zen mode
  };

  // Listen for interaction in Zen mode
  useEffect(() => {
    const handleActivity = () => showZenUI();
    window.addEventListener('click', handleActivity);
    window.addEventListener('keydown', handleActivity);
    return () => {
      window.removeEventListener('click', handleActivity);
      window.removeEventListener('keydown', handleActivity);
    };
  }, [isZenMode]);

  const handleSummarize = async () => {
    if (isSummarizing) return;
    setIsSummarizing(true);
    setShowSummary(true);
    const start = Math.max(0, index - 50);
    const end = Math.min(words.current.length, index + 300);
    const context = words.current.slice(start, end).join(" ");
    const result = await summarizePassage(context);
    setSummary(result || "No summary available.");
    setIsSummarizing(false);
  };

  const handleExplain = async () => {
    const word = words.current[index];
    const context = words.current.slice(Math.max(0, index - 10), Math.min(words.current.length, index + 10)).join(" ");
    setExplanation("Thinking...");
    const result = await explainWord(word, context);
    setExplanation(result || "Could not define word.");
  };

  useLayoutEffect(() => { if (!flashing) indexRef.current = index; }, [index, flashing]);

  // Word-flash playback, synced to screen refreshes. Each word gets whole frames, and with
  // "clear between words" on, its last frame is blank so the screen fully clears before the
  // next word (prevents ghosting at high WPM, especially on OLED screens).
  useLayoutEffect(() => {
    if (!flashing) return;
    const total = words.current.length;
    const duration = 60000 / settings.wpm;
    const gapOn = settings.wordGap ?? true;
    let cur = indexRef.current;
    let wordStart = performance.now();
    let lastFrame = wordStart;
    let frameMs = 1000 / 60;
    let lastReport = 0;
    let blank = false;
    let raf = 0;

    const paint = (i: number) => {
      const w = getFlashWord(words.current[i]);
      if (prefixRef.current) prefixRef.current.textContent = w.prefix;
      if (orpRef.current) orpRef.current.textContent = w.orp;
      if (suffixRef.current) suffixRef.current.textContent = w.suffix;
      blank = false;
    };
    const clear = () => {
      if (prefixRef.current) prefixRef.current.textContent = '';
      if (orpRef.current) orpRef.current.textContent = '';
      if (suffixRef.current) suffixRef.current.textContent = '';
      blank = true;
    };

    paint(cur);
    const tick = (now: number) => {
      const delta = now - lastFrame;
      lastFrame = now;
      if (delta > 4 && delta < 50) frameMs += (delta - frameMs) * 0.1;
      // Fall behind (e.g. app was backgrounded)? Resync rather than racing through words.
      if (now - wordStart > duration * 3) wordStart = now - duration;

      const elapsed = now - wordStart;
      if (elapsed + frameMs / 2 >= duration) {
        if (cur >= total - 1) { setIsPlaying(false); return; }
        cur += 1;
        indexRef.current = cur;
        wordStart += duration;
        paint(cur);
      } else if (gapOn && !blank && duration >= frameMs * 2.5 && elapsed + frameMs * 1.5 >= duration) {
        clear(); // this word's final frame is blank
      }
      if (now - lastReport > 200) { lastReport = now; setIndex(cur); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      setIndex(indexRef.current); // applied before the next paint, so the paused word is exact
    };
  }, [flashing, settings.wpm, settings.wordGap]);

  // Read aloud: speak a sentence at a time from the current word. The voice engine reports each
  // word as it starts it, which moves the on-screen word / scroll position along with the voice.
  useEffect(() => {
    if (!listening) return;
    let cancelled = false;
    let estimator = 0;
    const toks = words.current;
    (async () => {
      let start = indexRef.current;
      while (!cancelled && start < toks.length) {
        const end = chunkEnd(toks, start);
        const { text, offsets } = chunkText(toks, start, end);
        let heard = false;
        const show = (i: number) => { if (!cancelled) { indexRef.current = i; setIndex(i); } };
        show(start);
        // Some voices don't report word positions: then estimate them from typical speaking speed.
        const t0 = performance.now();
        estimator = window.setInterval(() => {
          if (heard) return;
          const guess = Math.floor(((performance.now() - t0) / 1000) * 2.7 * speechRate);
          show(Math.min(end - 1, start + guess));
        }, 120);
        if (text) {
          await speak(text, speechRate, ch => {
            heard = true;
            let k = 0;
            while (k + 1 < offsets.length && offsets[k + 1] <= ch) k++;
            show(start + k);
          }, settings.voiceId);
        }
        window.clearInterval(estimator);
        start = end;
      }
      if (!cancelled) { indexRef.current = toks.length - 1; setIndex(toks.length - 1); setIsPlaying(false); }
    })();
    return () => { cancelled = true; window.clearInterval(estimator); stopSpeaking(); };
  }, [listening, speechRate, settings.voiceId]);

  // Stop talking when leaving the reader
  useEffect(() => () => stopSpeaking(), []);

  useEffect(() => {
    onUpdatePosition(book.id, index);
  }, [index, book.id, onUpdatePosition]);

  // Keep the screen on while words are flashing
  useEffect(() => {
    if (!isNative) return;
    (isPlaying ? KeepAwake.keepAwake() : KeepAwake.allowSleep()).catch(() => {});
  }, [isPlaying]);
  useEffect(() => () => { if (isNative) KeepAwake.allowSleep().catch(() => {}); }, []);

  // Android back button closes the top-most layer first
  const closeAi = () => { setShowSummary(false); setExplanation(null); };
  useBackHandler(isZenMode, () => setIsZenMode(false));
  useBackHandler(isSettingsOpen, () => setIsSettingsOpen(false));
  useBackHandler(showSummary || explanation !== null, closeAi);

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    setIndex(Math.round(ratio * (words.current.length - 1)));
  };

  const currentWord = getFlashWord(words.current[index]);

  // CSS Mapping
  const fontClassMap: Record<FontType, string> = {
    jetbrains: 'jetbrains-mono',
    inter: 'font-sans',
    serif: 'font-serif'
  };

  const sizeClassMap: Record<FontSize, string> = {
    small: 'text-3xl md:text-5xl',
    medium: 'text-4xl md:text-7xl',
    large: 'text-5xl md:text-8xl',
    'extra-large': 'text-6xl md:text-9xl'
  };

  const scrollSizeMap: Record<FontSize, string> = {
    small: 'text-lg md:text-2xl',
    medium: 'text-xl md:text-3xl',
    large: 'text-2xl md:text-4xl',
    'extra-large': 'text-3xl md:text-5xl'
  };

  const themeColors = {
    dark: { bg: 'bg-zinc-950', card: 'bg-zinc-900', border: 'border-zinc-800', text: 'text-zinc-100', muted: 'text-zinc-500', accent: 'text-cyan-500' },
    amoled: { bg: 'bg-black', card: 'bg-zinc-950', border: 'border-zinc-900', text: 'text-white', muted: 'text-zinc-600', accent: 'text-cyan-600' },
    sepia: { bg: 'bg-[#f4ecd8]', card: 'bg-[#e8dfc4]', border: 'border-[#d3cbb3]', text: 'text-[#5b4636]', muted: 'text-[#a6927d]', accent: 'text-orange-800' },
    light: { bg: 'bg-zinc-50', card: 'bg-white', border: 'border-zinc-200', text: 'text-zinc-900', muted: 'text-zinc-400', accent: 'text-cyan-600' }
  }[settings.theme];

  const uiVisible = !isZenMode || showControlsInZen;

  return (
    <div className={`min-h-full flex flex-col items-center justify-center p-4 md:p-6 relative transition-all duration-300 ${themeColors.bg} ${isZenMode ? 'cursor-none' : ''}`}>
      
      {/* Stable Reader Unit */}
      <div className="w-full max-w-5xl flex flex-col items-center">
        
        {/* Return Navigation */}
        <div className={`transition-opacity duration-500 ${uiVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
          <button 
            onClick={onClose}
            className={`mb-4 md:mb-10 flex items-center gap-2 hover:opacity-80 px-5 md:px-8 py-2 md:py-3 rounded-full border transition-all ${themeColors.text} ${themeColors.border} ${themeColors.card} shadow-lg`}
          >
            <ChevronLeft size={20} />
            Library
          </button>
        </div>

        {/* The Main Reading HUD */}
        <div className={`w-full rounded-3xl md:rounded-[2rem] border p-5 md:p-16 relative overflow-hidden transition-all duration-500 ${isZenMode ? 'border-transparent bg-transparent shadow-none p-0' : `${themeColors.card} ${themeColors.border} shadow-2xl`}`}>
          
          {/* Word Display Engine */}
          {mode === 'scroll' ? (
            <ScrollText
              content={book.content}
              index={index}
              wpm={settings.wpm}
              playing={isPlaying && !readAloud}
              follow={listening}
              onIndexChange={setIndex}
              onEnd={() => setIsPlaying(false)}
              className={`${fontClassMap[settings.fontFamily]} ${scrollSizeMap[settings.fontSize]}`}
              textClass={themeColors.text}
              onClick={handleTogglePlay}
            />
          ) : (
          <div
            onClick={handleTogglePlay}
            className={`h-40 md:h-64 flex items-center justify-center relative overflow-hidden select-none cursor-pointer transition-transform duration-500 ${isZenMode ? 'scale-110 translate-y-8' : ''}`}
          >
            <div className={`${fontClassMap[settings.fontFamily]} ${sizeClassMap[settings.fontSize]} flex items-center justify-start w-full relative pl-[35%] font-black tracking-tight`}>
              <span ref={prefixRef} className={`${themeColors.muted} absolute right-[65%] text-right whitespace-nowrap`}>
                {flashing ? null : currentWord.prefix}
              </span>
              <span ref={orpRef} className={themeColors.accent}>
                {flashing ? null : currentWord.orp}
              </span>
              <span ref={suffixRef} className={themeColors.text}>
                {flashing ? null : currentWord.suffix}
              </span>
            </div>
          </div>
          )}

          {/* Progress Indicator */}
          <div className={`mt-6 md:mt-12 space-y-3 md:space-y-4 md:px-6 transition-opacity duration-500 ${uiVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
            <div onClick={handleSeek} className="w-full py-2 -my-2 cursor-pointer" title="Tap to jump">
            <div className="w-full bg-zinc-500/10 h-2 rounded-full overflow-hidden border border-zinc-500/5">
              <div 
                className="bg-cyan-600 h-full transition-all duration-300" 
                style={{ width: `${(index / Math.max(1, words.current.length - 1)) * 100}%` }}
              />
            </div>
            </div>
            <div className={`flex justify-between gap-2 text-[10px] md:text-[11px] uppercase tracking-wider md:tracking-[0.2em] jetbrains-mono font-bold ${themeColors.muted}`}>
              <span>WORD {index + 1} / {words.current.length}</span>
              {readAloud && <span className="text-cyan-500 flex items-center gap-1"><Headphones size={12} /> {speechRate.toFixed(1)}×</span>}
              <span>{Math.round((index / words.current.length) * 100)}%</span>
            </div>
          </div>
        </div>

        {/* Control Panel */}
        <div className={`mt-4 md:mt-10 flex flex-col items-center gap-5 md:gap-8 w-full max-w-3xl p-5 md:p-10 rounded-3xl md:rounded-[2rem] border transition-all duration-500 ${uiVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'} ${themeColors.card} ${themeColors.border} shadow-xl`}>
          {showSkipToStory && storyStart && (
            <button
              onClick={() => setIndex(storyStart.index)}
              className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl bg-cyan-600/10 border border-cyan-600/30 text-cyan-500 hover:bg-cyan-600/20 transition-all active:scale-[0.98] text-left"
            >
              <BookOpen size={20} className="shrink-0" />
              <span className="flex-1 min-w-0">
                <span className="block font-bold text-sm">Skip to the start of the story</span>
                <span className={`block text-xs truncate ${themeColors.muted}`}>{storyStart.label}</span>
              </span>
              <ChevronsRight size={20} className="shrink-0" />
            </button>
          )}

          <div className="flex items-center gap-8 md:gap-16">
            {showSpeedButtons ? (
              <button onClick={() => changeSpeed(-1)} aria-label={readAloud ? 'Read slower' : 'Scroll slower'} className={`relative ${isPlaying ? "z-[410]" : ""} w-12 h-12 rounded-full border ${themeColors.border} ${themeColors.text} flex items-center justify-center transition-all active:scale-90`}><Minus className="w-6 h-6" /></button>
            ) : (
              <button onClick={() => handleSkip(-10)} aria-label="Back 10 words" className={`${themeColors.muted} hover:text-cyan-500 transition-all hover:scale-110 active:scale-95`}><SkipBack className="w-7 h-7 md:w-8 md:h-8" /></button>
            )}
            <button 
              onClick={handleTogglePlay}
              aria-label={isPlaying ? "Pause" : "Play"}
              className="w-16 h-16 md:w-24 md:h-24 shrink-0 rounded-full bg-cyan-600 flex items-center justify-center text-white hover:bg-cyan-500 hover:scale-105 active:scale-90 transition-all shadow-lg"
            >
              {isPlaying ? <Pause className="w-8 h-8 md:w-10 md:h-10" fill="currentColor" /> : <Play className="w-8 h-8 md:w-10 md:h-10 ml-1 md:ml-2" fill="currentColor" />}
            </button>
            {showSpeedButtons ? (
              <button onClick={() => changeSpeed(1)} aria-label={readAloud ? 'Read faster' : 'Scroll faster'} className={`relative ${isPlaying ? "z-[410]" : ""} w-12 h-12 rounded-full border ${themeColors.border} ${themeColors.text} flex items-center justify-center transition-all active:scale-90`}><Plus className="w-6 h-6" /></button>
            ) : (
              <button onClick={() => handleSkip(10)} aria-label="Forward 10 words" className={`${themeColors.muted} hover:text-cyan-500 transition-all hover:scale-110 active:scale-95`}><SkipForward className="w-7 h-7 md:w-8 md:h-8" /></button>
            )}
            <button onClick={handleReset} aria-label="Restart" className={`${themeColors.muted} hover:text-red-500 transition-all hover:scale-110 active:scale-95`}><RotateCcw className="w-7 h-7 md:w-8 md:h-8" /></button>
          </div>

          {/* Speed slider, right on the reading screen (WPM, or voice speed in Listen mode) */}
          <div className="w-full md:px-8 space-y-2">
            <div className="flex items-center justify-between">
              <span className={`flex items-center gap-2 font-bold text-xs tracking-wider ${themeColors.muted}`}>
                {readAloud ? <><Headphones size={14} /> VOICE SPEED</> : <><FastForward size={14} /> SPEED</>}
              </span>
              <span className="text-xl font-black text-cyan-500 jetbrains-mono">
                {readAloud ? `${speechRate.toFixed(1)}×` : <>{settings.wpm} <span className="text-xs">WPM</span></>}
              </span>
            </div>
            {readAloud ? (
              <input
                type="range" min="0.5" max="2.5" step="0.1" value={speechRate}
                aria-label="Voice speed"
                onChange={(e) => onUpdateSettings({ speechRate: parseFloat(e.target.value) })}
                className="w-full accent-cyan-600 h-8 cursor-pointer"
              />
            ) : (
              <input
                type="range" min="100" max="1500" step="25" value={settings.wpm}
                aria-label="Words per minute"
                onChange={(e) => onUpdateSettings({ wpm: parseInt(e.target.value) })}
                className="w-full accent-cyan-600 h-8 cursor-pointer"
              />
            )}
          </div>

          <div className={`flex flex-wrap items-center gap-3 md:gap-6 w-full md:px-8 border-t ${themeColors.border} pt-5 md:pt-8 justify-center md:justify-between`}>
            {aiAvailable && <div className="flex gap-3 md:gap-4">
              <button onClick={handleSummarize} className={`flex items-center gap-2 px-4 md:px-5 py-2.5 rounded-xl border ${themeColors.border} hover:bg-zinc-500/5 transition-all text-sm font-bold uppercase tracking-wider ${themeColors.text}`}>
                <BrainCircuit size={18} /> Summarize
              </button>
              <button onClick={handleExplain} className={`flex items-center gap-2 px-4 md:px-5 py-2.5 rounded-xl border ${themeColors.border} hover:bg-zinc-500/5 transition-all text-sm font-bold uppercase tracking-wider ${themeColors.text}`}>
                <MessageSquareText size={18} /> Explain
              </button>
            </div>}
            
            <div className="flex gap-3">
              {speechAvailable && (
                <button
                  onClick={() => onUpdateSettings({ readAloud: !readAloud })}
                  aria-label={readAloud ? 'Stop reading aloud' : 'Read aloud'}
                  aria-pressed={readAloud}
                  className={`flex items-center gap-2 px-4 md:px-6 py-2.5 rounded-xl border transition-all text-sm font-bold uppercase tracking-wider ${readAloud ? 'border-cyan-500 bg-cyan-500/10 text-cyan-500' : `${themeColors.border} ${themeColors.text} hover:bg-zinc-500/5`}`}
                >
                  <Headphones size={18} />
                  <span className="hidden sm:inline">Listen</span>
                </button>
              )}
              <button
                onClick={() => onUpdateSettings({ readingMode: mode === 'rsvp' ? 'scroll' : 'rsvp' })}
                aria-label={mode === 'rsvp' ? 'Switch to scroll mode' : 'Switch to word flash mode'}
                className={`flex items-center gap-2 px-4 md:px-6 py-2.5 rounded-xl border ${themeColors.border} hover:bg-zinc-500/5 transition-all text-sm font-bold uppercase tracking-wider ${themeColors.text}`}
              >
                {mode === 'rsvp' ? <AlignJustify size={18} /> : <Zap size={18} />}
                <span className="hidden sm:inline">{mode === 'rsvp' ? 'Scroll' : 'Flash'}</span>
              </button>
              <button 
                onClick={toggleZenMode}
                className={`flex items-center gap-2 px-4 md:px-6 py-2.5 rounded-xl border ${themeColors.border} hover:bg-zinc-500/5 transition-all text-sm font-bold uppercase tracking-wider ${themeColors.text}`}
                title={isZenMode ? "Exit Zen Mode" : "Enter Zen Mode"}
                aria-label={isZenMode ? "Exit Zen Mode" : "Enter Zen Mode"}
              >
                {isZenMode ? <Minimize size={18} /> : <Maximize size={18} />}
                <span className="hidden sm:inline">{isZenMode ? "Windowed" : "Zen Mode"}</span>
              </button>

              <button 
                onClick={() => setIsSettingsOpen(true)}
                aria-label="Settings"
                className="flex items-center gap-2 px-4 md:px-6 py-2.5 rounded-xl bg-cyan-600 text-white hover:bg-cyan-500 transition-all text-sm font-bold uppercase tracking-wider shadow-md"
              >
                <Settings2 size={18} /> <span className="hidden sm:inline">Settings</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* While playing, the whole screen is the pause button */}
      {(isPlaying || pauseGuard) && (
        <div
          className="fixed inset-0 z-[400]"
          style={{ touchAction: 'none' }}
          onPointerDown={isPlaying ? handlePauseTap : undefined}
          onClick={e => e.stopPropagation()}
          aria-label="Tap anywhere to pause"
          role="button"
        />
      )}

      {/* Settings Modal */}
      {isSettingsOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[110] flex items-end sm:items-center justify-center p-3 sm:p-6" onClick={() => setIsSettingsOpen(false)}>
          <div className={`w-full max-w-xl max-h-[90vh] overflow-auto rounded-3xl md:rounded-[2rem] border p-6 md:p-10 space-y-6 md:space-y-8 shadow-2xl relative transition-all duration-300 ${themeColors.card} ${themeColors.border}`} onClick={e => e.stopPropagation()}>
            <div className={`flex items-center justify-between border-b ${themeColors.border} pb-6`}>
              <h3 className={`text-xl md:text-2xl font-bold flex items-center gap-3 ${themeColors.text}`}><Settings2 /> Reading Settings</h3>
              <button onClick={() => setIsSettingsOpen(false)} className={`${themeColors.muted} hover:text-white`}><X size={32} /></button>
            </div>

            <div className="space-y-8">
              {/* WPM */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className={`flex items-center gap-2 font-bold text-sm ${themeColors.muted}`}><FastForward size={14} /> WPM SPEED</span>
                  <span className="text-2xl font-black text-cyan-500 jetbrains-mono">{settings.wpm}</span>
                </div>
                <input 
                  type="range" min="100" max="1500" step="50" 
                  value={settings.wpm} 
                  onChange={(e) => onUpdateSettings({ wpm: parseInt(e.target.value) })}
                  className="w-full accent-cyan-600 h-2 bg-zinc-500/20 rounded-lg appearance-none cursor-pointer"
                />
              </div>

              {/* Font Family */}
              <div className="space-y-4">
                <span className={`font-bold text-sm ${themeColors.muted}`}>TYPEFACE</span>
                <div className="grid grid-cols-3 gap-3">
                  {(['jetbrains', 'inter', 'serif'] as FontType[]).map(f => (
                    <button 
                      key={f}
                      onClick={() => onUpdateSettings({ fontFamily: f })}
                      className={`py-3 rounded-xl border-2 transition-all text-xs font-bold uppercase ${
                        settings.fontFamily === f ? 'border-cyan-500 bg-cyan-500/10 text-cyan-500' : `${themeColors.border} ${themeColors.text} hover:bg-zinc-500/5`
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              {/* Reading Mode */}
              <div className="space-y-4">
                <span className={`font-bold text-sm ${themeColors.muted}`}>MODE</span>
                <div className="grid grid-cols-2 gap-3">
                  {([['rsvp', 'Word flash', Zap], ['scroll', 'Auto scroll', AlignJustify]] as const).map(([m, label, Icon]) => (
                    <button
                      key={m}
                      onClick={() => onUpdateSettings({ readingMode: m })}
                      className={`py-3 rounded-xl border-2 transition-all text-xs font-bold uppercase flex items-center justify-center gap-2 ${
                        mode === m ? 'border-cyan-500 bg-cyan-500/10 text-cyan-500' : `${themeColors.border} ${themeColors.text} hover:bg-zinc-500/5`
                      }`}
                    >
                      <Icon size={16} /> {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Read aloud */}
              {speechAvailable && (
                <div className={`space-y-4 p-4 rounded-xl border-2 ${themeColors.border}`}>
                  <button
                    onClick={() => onUpdateSettings({ readAloud: !readAloud })}
                    role="switch"
                    aria-checked={readAloud}
                    className="w-full flex items-center justify-between gap-4 text-left"
                  >
                    <span>
                      <span className={`flex items-center gap-2 font-bold text-sm ${themeColors.text}`}><Headphones size={16} /> Read aloud</span>
                      <span className={`block text-xs ${themeColors.muted}`}>Your phone's voice reads the book while the words follow along</span>
                    </span>
                    <span className={`shrink-0 w-12 h-7 rounded-full p-1 transition-colors ${readAloud ? 'bg-cyan-600' : 'bg-zinc-500/40'}`}>
                      <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${readAloud ? 'translate-x-5' : ''}`} />
                    </span>
                  </button>
                  {readAloud && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className={`font-bold text-xs ${themeColors.muted}`}>VOICE SPEED</span>
                        <span className="text-lg font-black text-cyan-500 jetbrains-mono">{speechRate.toFixed(1)}×</span>
                      </div>
                      <input
                        type="range" min="0.5" max="2.5" step="0.1"
                        value={speechRate}
                        aria-label="Voice speed"
                        onChange={(e) => onUpdateSettings({ speechRate: parseFloat(e.target.value) })}
                        className="w-full accent-cyan-600 h-2 bg-zinc-500/20 rounded-lg appearance-none cursor-pointer"
                      />
                    </div>
                  )}
                  {readAloud && (
                    <VoicePicker
                      value={settings.voiceId}
                      rate={speechRate}
                      onChange={voiceId => onUpdateSettings({ voiceId })}
                      text={themeColors.text}
                      muted={themeColors.muted}
                      border={themeColors.border}
                    />
                  )}
                </div>
              )}

              {/* Word gap */}
              <button
                onClick={() => onUpdateSettings({ wordGap: !(settings.wordGap ?? true) })}
                role="switch"
                aria-checked={settings.wordGap ?? true}
                className={`w-full flex items-center justify-between gap-4 p-4 rounded-xl border-2 ${themeColors.border} text-left`}
              >
                <span>
                  <span className={`block font-bold text-sm ${themeColors.text}`}>Clear between words</span>
                  <span className={`block text-xs ${themeColors.muted}`}>A blank frame between words keeps them crisp at high speed</span>
                </span>
                <span className={`shrink-0 w-12 h-7 rounded-full p-1 transition-colors ${settings.wordGap ?? true ? 'bg-cyan-600' : 'bg-zinc-500/40'}`}>
                  <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${settings.wordGap ?? true ? 'translate-x-5' : ''}`} />
                </span>
              </button>

              {/* Font Size */}
              <div className="space-y-4">
                <span className={`flex items-center gap-2 font-bold text-sm ${themeColors.muted}`}><Type size={14} /> SIZE</span>
                <div className="grid grid-cols-4 gap-3">
                  {(['small', 'medium', 'large', 'extra-large'] as FontSize[]).map(sz => (
                    <button
                      key={sz}
                      onClick={() => onUpdateSettings({ fontSize: sz })}
                      className={`py-3 rounded-xl border-2 transition-all text-xs font-bold uppercase ${
                        settings.fontSize === sz ? 'border-cyan-500 bg-cyan-500/10 text-cyan-500' : `${themeColors.border} ${themeColors.text} hover:bg-zinc-500/5`
                      }`}
                    >
                      {sz === 'extra-large' ? 'XL' : sz === 'medium' ? 'MED' : sz}
                    </button>
                  ))}
                </div>
              </div>

              {/* Themes */}
              <div className="space-y-4">
                <span className={`font-bold text-sm ${themeColors.muted}`}>THEME</span>
                <div className="grid grid-cols-4 gap-3">
                  {(['dark', 'amoled', 'sepia', 'light'] as ThemeType[]).map(t => (
                    <button 
                      key={t}
                      onClick={() => onUpdateSettings({ theme: t })}
                      className={`py-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 ${
                        settings.theme === t ? 'border-cyan-500' : themeColors.border
                      }`}
                    >
                      <div className={`w-4 h-4 rounded-full border ${t === 'light' ? 'bg-white' : t === 'dark' ? 'bg-zinc-900' : t === 'sepia' ? 'bg-[#e8dfc4]' : 'bg-black'}`} />
                      <span className="text-[10px] uppercase font-bold text-zinc-500">{t}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AI Modals */}
      {(showSummary || explanation) && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[150] flex items-center justify-center p-4 md:p-12" onClick={() => { setShowSummary(false); setExplanation(null); }}>
          <div className={`${themeColors.card} border ${themeColors.border} p-6 md:p-10 rounded-3xl md:rounded-[2.5rem] max-w-3xl w-full shadow-2xl space-y-6`} onClick={e => e.stopPropagation()}>
            <div className={`flex items-center gap-3 font-bold text-xl border-b ${themeColors.border} pb-6 text-cyan-500 uppercase`}>
              {explanation ? <MessageSquareText /> : <BrainCircuit />}
              {explanation ? "Definition" : "Summary"}
            </div>
            <div className={`${themeColors.text} leading-relaxed text-base md:text-xl max-h-[50vh] overflow-auto pr-2 md:pr-6 scrollbar-thin`}>
              {explanation || (isSummarizing ? "Processing..." : summary)}
            </div>
            <button 
              onClick={() => { setShowSummary(false); setExplanation(null); }}
              className="w-full py-4 bg-cyan-600 text-white font-bold rounded-2xl hover:bg-cyan-500 transition-all shadow-lg active:scale-95"
            >
              Back to Reader
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Reader;
