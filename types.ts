
export interface Book {
  id: string;
  title: string;
  content: string;
  lastPosition: number;
  addedAt: number;
  author?: string;
  synopsis?: string;
  subjects?: string[];
  /** Version of the word-splitting rules lastPosition was saved with. */
  tokenizer?: number;
}

export type BookMeta = Pick<Book, 'author' | 'synopsis' | 'subjects'>;

export type ThemeType = 'dark' | 'sepia' | 'light' | 'amoled';
export type FontType = 'jetbrains' | 'inter' | 'serif';
export type FontSize = 'small' | 'medium' | 'large' | 'extra-large';

export type ReadingMode = 'rsvp' | 'scroll';

export interface UserSettings {
  wpm: number;
  /** 'rsvp' flashes one word at a time; 'scroll' auto-scrolls the page */
  readingMode: ReadingMode;
  /** Word-flash mode: blank frame between words to stop ghosting at high WPM */
  wordGap?: boolean;
  /** Read the book aloud with the device's voice */
  readAloud?: boolean;
  /** Voice speed, 1 = normal */
  speechRate?: number;
  /** Chosen read-aloud voice (engine voice name); unset = device default */
  voiceId?: string;
  fontSize: FontSize;
  fontFamily: FontType;
  theme: ThemeType;
}

export interface ReaderState {
  currentWordIndex: number;
  isPlaying: boolean;
  wpm: number;
  isSettingsOpen: boolean;
  currentBook: Book | null;
}

export interface FlashWord {
  prefix: string;
  orp: string;
  suffix: string;
}
