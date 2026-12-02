import React, { useEffect, useMemo, useState } from 'react';
import { Check, Download, Loader2, Volume2, Wifi } from 'lucide-react';
import { listVoices, previewVoice, stopSpeaking, openVoiceInstaller, canInstallVoices, VoiceOption } from '../services/speech';

interface VoicePickerProps {
  value?: string;
  rate: number;
  onChange: (voiceId: string | undefined) => void;
  text: string;
  muted: string;
  border: string;
}

const myLang = () => (navigator.language || 'en').split('-')[0].toLowerCase();

const VoicePicker: React.FC<VoicePickerProps> = ({ value, rate, onChange, text, muted, border }) => {
  const [voices, setVoices] = useState<VoiceOption[] | null>(null);
  const [allLanguages, setAllLanguages] = useState(false);

  useEffect(() => {
    let live = true;
    listVoices().then(v => { if (live) setVoices(v); }).catch(() => { if (live) setVoices([]); });
    return () => { live = false; stopSpeaking(); };
  }, []);

  const shown = useMemo(() => {
    if (!voices) return [];
    const mine = voices.filter(v => v.lang.toLowerCase().startsWith(myLang()));
    const list = allLanguages || !mine.length ? voices : mine;
    // Keep the chosen voice visible even if it is in another language
    const chosen = voices.find(v => v.id === value);
    return chosen && !list.includes(chosen) ? [chosen, ...list] : list;
  }, [voices, allLanguages, value]);

  const others = voices ? voices.length - voices.filter(v => v.lang.toLowerCase().startsWith(myLang())).length : 0;

  const row = (id: string | undefined, label: string, online = false) => {
    const selected = value === id;
    return (
      <div key={id ?? 'default'} className={`flex items-center gap-2 rounded-xl border ${selected ? 'border-cyan-500 bg-cyan-500/10' : border}`}>
        <button
          onClick={() => { onChange(id); previewVoice(id, rate); }}
          role="radio"
          aria-checked={selected}
          className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2.5 text-left"
        >
          <span className={`shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center ${selected ? 'border-cyan-500 bg-cyan-500 text-white' : border}`}>
            {selected && <Check size={12} strokeWidth={3} />}
          </span>
          <span className={`truncate text-sm font-medium ${selected ? 'text-cyan-500' : text}`}>{label}</span>
          {online && <span className={`shrink-0 flex items-center gap-1 text-[10px] uppercase font-bold ${muted}`} title="Needs an internet connection"><Wifi size={11} /> online</span>}
        </button>
        <button
          onClick={() => previewVoice(id, rate)}
          aria-label={`Hear ${label}`}
          className={`shrink-0 p-2.5 mr-1 rounded-lg hover:bg-zinc-500/10 ${muted} hover:text-cyan-500`}
        >
          <Volume2 size={18} />
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-2">
      <span className={`font-bold text-xs ${muted}`}>VOICE</span>
      {voices === null ? (
        <div className={`flex items-center gap-2 text-sm ${muted}`}><Loader2 size={16} className="animate-spin" /> Finding voices…</div>
      ) : (
        <>
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1" role="radiogroup" aria-label="Voice">
            {row(undefined, 'Phone default')}
            {shown.map(v => row(v.id, v.label, v.online))}
          </div>
          {voices.length === 0 && <p className={`text-xs ${muted}`}>No voices found on this device.</p>}
          <div className="flex flex-wrap gap-2 pt-1">
            {others > 0 && (
              <button onClick={() => setAllLanguages(a => !a)} className={`text-xs font-bold px-3 py-2 rounded-lg border ${border} ${text}`}>
                {allLanguages ? 'Only my language' : `Show other languages (${others})`}
              </button>
            )}
            {canInstallVoices && (
              <button onClick={openVoiceInstaller} className={`flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg border ${border} ${text}`}>
                <Download size={14} /> Get more voices
              </button>
            )}
          </div>
          <p className={`text-[11px] ${muted}`}>Tap a voice to hear it. "Online" voices need internet; the others work offline.</p>
        </>
      )}
    </div>
  );
};

export default VoicePicker;
