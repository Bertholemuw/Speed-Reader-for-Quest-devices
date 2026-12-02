import { tokenize } from './tokenize';

export interface StoryStart {
  /** Word index (same numbering as the reader) where the story begins */
  index: number;
  /** The heading found there, e.g. "CHAPTER I. Down the Rabbit-Hole" */
  label: string;
}

const NUM = String.raw`(?:\d+|[ivxlcdm]+|one|two|three|first|second|the\s+first)`;
// A chapter-like heading: "Chapter 1", "CHAPTER I.", "Letter 1", "Book the First", "I. A Scandal in Bohemia", "Prologue"
const HEADING = new RegExp(
  String.raw`^(?:(?:chapter|letter|book|part|stave|canto|volume|section|act)\b[\s.:]*${NUM}\b|[ivxlc]+\.\s+\S|\d+\.\s+[A-Z]|prologue\b)`,
  'i',
);
// ...and specifically the first one
const FIRST = new RegExp(
  String.raw`^(?:(?:chapter|letter|book|part|stave|canto|volume|section|act)\b[\s.:]*(?:1|i|one|first|the\s+first)\b|i\.\s+\S|1\.\s+[A-Z]|prologue\b)`,
  'i',
);
const GUTENBERG_START = /\*{3}\s*START OF (?:THE|THIS) PROJECT GUTENBERG/i;

const MIN_STORY_WORDS = 150; // a contents-page entry has only a few words before the next heading
const SEARCH_WORDS = 40000;  // the story starts near the front; don't wander into the book

const words = (p: string) => p.split(/\s+/).filter(Boolean).length;

/**
 * Finds where the actual story begins, skipping the Project Gutenberg licence header,
 * title page, table of contents, prefaces and other front matter.
 */
export const findStoryStart = (content: string): StoryStart | null => {
  const paras = content.split(/\n\s*\n/).map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const counts = paras.map(words);

  // Never land inside the Gutenberg header
  let from = 0;
  let seen = 0;
  for (let i = 0; i < paras.length && seen < SEARCH_WORDS; seen += counts[i], i++) {
    if (GUTENBERG_START.test(paras[i])) { from = i + 1; break; }
  }

  const isHeading = (i: number) => counts[i] <= 12 && HEADING.test(paras[i]);
  let found = -1;
  seen = 0;
  for (let i = from; i < paras.length && seen < SEARCH_WORDS; seen += counts[i], i++) {
    if (!FIRST.test(paras[i])) continue;
    // A long paragraph only counts if it opens with a real heading word, not a numbered point like "1. The..."
    if (counts[i] > 12 && !/^(?:chapter|letter|stave|book|part|canto|prologue)\b/i.test(paras[i])) continue;
    // Real chapter, or a contents-page line? Count words up to the next heading.
    // (Some books run the heading into the first paragraph: "Chapter I. My father's family name...")
    let run = counts[i] > 12 ? counts[i] : 0;
    for (let j = i + 1; j < paras.length && run < MIN_STORY_WORDS; j++) {
      if (isHeading(j)) break;
      run += counts[j];
    }
    if (run >= MIN_STORY_WORDS) { found = i; break; }
  }

  // No chapter headings: start at the first real paragraph after the Gutenberg header
  if (found < 0 && from > 0) {
    for (let i = from; i < paras.length; i++) if (counts[i] >= 30) { found = i; break; }
  }
  if (found < 0) return null;

  let index = 0;
  for (let i = 0; i < found; i++) index += tokenize(paras[i]).length;
  let label = paras[found];
  if (counts[found] > 12) {
    // Heading run into the text: keep just "Chapter I." / "Letter 1" etc.
    const m = label.match(/^\S+(?:\s+\S+)?[.:]?/);
    label = FIRST.test(label) && m ? m[0] : 'Start of the book';
  }
  if (label.length > 48) label = label.slice(0, 46).trimEnd() + '…';
  return { index, label };
};
