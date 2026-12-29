// Turns screenshots into answers.
//
//   1. findPuzzles   what is on this screenshot, and where
//   2. solvePuzzle   one puzzle at a time, close up, read into plain data
//   3. check         ordinary code tests that data (solvers.js)
//   4. again         if the check fails, Claude is shown exactly what did not
//                    add up and looks at the picture a second time
//
// `ask(prompt, images, { hard })` is passed in and resolves to parsed JSON, so
// all of this can be tested without Claude.
import { check } from './solvers.js';

export const KINDS = ['wordsearch', 'sudoku', 'codecracker', 'fit', 'crossword', 'anagram', 'other'];

const MAGAZINE = 'Take 5, a weekly Australian puzzle magazine';

export const FIND_PROMPT = `The picture is a screenshot of a page from ${MAGAZINE}. Readers enter its competitions on a numbered form: each prize puzzle has a competition number (usually 1 to 58) printed with it, often beside the prize.

List every prize puzzle on the page, including small ones such as a trivia question, a hidden object to find or a riddle. Skip advertisements, stories, solutions to earlier issues and the entry coupon itself.

Reply with only a JSON array, one object for each puzzle:
{"n": 12, "prize": "$50", "title": "Wordsearch", "kind": "wordsearch", "box": [left, top, right, bottom], "cut": false}

n: the competition number exactly as printed for this puzzle, or null if you cannot see one. Never guess it, and do not use a page number or a clue number.
prize: as printed, or "" if not shown.
kind: one of ${KINDS.join(', ')}. "codecracker" is a grid of numbers standing for letters. "fit" is a blank grid with a list of words to fit in. "anagram" is any puzzle whose answer rearranges given letters. Use "other" for everything else.
box: where the puzzle is, in thousandths of the picture's width and height, from 0 to 1000. Include everything needed to solve it: the title, instructions, grid, clues, word list and prize.
cut: true if part of the puzzle is missing from the picture.

If there are no prize puzzles, reply [].`;

export const SOLVE_PROMPT = `The picture shows one prize puzzle from ${MAGAZINE}. Solve it and give the answer to write on the entry form.

First read the instructions: they say what the answer is. It is often a word spelled by shaded, circled or numbered squares, or by the letters left over.

Then copy the puzzle into data. A computer checks your copy, so copy what is printed, square by square, even where it looks odd. Before replying, count the squares in each row: every row of a grid must have the same number.

Reply with only one JSON object. Always include:
"n" (the competition number printed with this puzzle, or null if you cannot see one; never a clue or page number), "prize" (as printed, or ""), "kind", "how" (one short sentence: how the answer is formed), "answer" (what to write on the form), "sure" ("high", "medium" or "low"), "cut" (true if something needed to solve it is not in the picture)

and, depending on the kind:

"wordsearch": "rows": one string of letters for each row, no spaces. "words": every word in the list. "rule": "leftover" if the answer is made of the unused letters, or "missing" if it is the listed word that is not in the grid.

"sudoku": "rows": one string for each row, with 0 for an empty square. "cells": the marked answer squares in answer order, each as [row, column] counting from 1. "rule": "sum" if they are to be added up, otherwise "digits".

"codecracker": "rows": an array of numbers for each row, with 0 for a black square. "given": the letters already supplied, as {"7": "E"}. "codes": the numbers that spell the answer, in order.

"fit": "rows": one string for each row, # for a black square, . for an empty one, or the letter if it is printed. "words": every word in the list. "cells": the marked answer squares in answer order, as [row, column] from 1.

"crossword": "rows": one string for each row, # for a black square and . for a white one. "entries": every clue solved, as {"n": 1, "dir": "across", "answer": "CAT"}. "cells": the marked answer squares in answer order, as [row, column] from 1. If the answer is simply one of the clues, give the squares of that clue.

"anagram": "letters": the letters to rearrange, as one string.

"other": anything else, such as trivia, a riddle, spot the difference or find the object. Add "working": a sentence or two on how you got the answer.

Use Australian spelling.`;

// A neighbouring puzzle can show at the edges. The number is left out on
// purpose, so that reading it close up is a second opinion.
const solvePrompt = (title) => (title ? `${SOLVE_PROMPT}\n\nSolve the puzzle headed "${title}". Ignore any other puzzle at the edges of the picture.` : SOLVE_PROMPT);

const againPrompt = (title, reading, problems) => `${solvePrompt(title)}

You have already tried this once and replied:
${JSON.stringify(reading)}

The computer's check of that reply found:
${problems.map((p) => `- ${p}`).join('\n')}

Look at the picture again, closely, at the places those problems point to. Something was probably misread or miscounted. Reply with the whole corrected JSON object. If your first reply was right after all, send it again.`;

const number = (n) => (Number.isInteger(Number(n)) && Number(n) >= 1 && Number(n) <= 99 && n !== null ? Number(n) : null);

export async function findPuzzles(ask, image) {
  const list = await ask(FIND_PROMPT, [image], { hard: false });
  return (Array.isArray(list) ? list : [])
    .filter((p) => p && typeof p === 'object')
    .map((p) => {
      const box = Array.isArray(p.box) && p.box.length === 4 ? p.box.map((v) => Math.min(1000, Math.max(0, Number(v) || 0))) : [0, 0, 1000, 1000];
      const usable = box[2] - box[0] > 30 && box[3] - box[1] > 30;
      return {
        n: number(p.n),
        prize: String(p.prize ?? '').slice(0, 60),
        title: String(p.title ?? '').slice(0, 80) || 'Puzzle',
        kind: KINDS.includes(p.kind) ? p.kind : 'other',
        box: usable ? box : [0, 0, 1000, 1000],
        cut: p.cut === true,
      };
    });
}

const RANK = { proved: 2, likely: 1, unsure: 0 };
const MOST_PICTURES = 4; // that Claude accepts from a page at once

/**
 * `close` is the puzzle on its own; `wide` is every whole screenshot it is on,
 * used when something it needs is outside the close-up.
 */
export async function solvePuzzle(ask, { title, close, wide }, words) {
  let images = close.slice(0, MOST_PICTURES);
  let reading = await ask(solvePrompt(title), images, { hard: false });
  let result = check(reading, words);
  if (reading?.cut === true && result.state !== 'proved') {
    images = [...close, ...wide].slice(0, MOST_PICTURES);
    reading = await ask(`${solvePrompt(title)}\n\nThe first picture is a close-up. The others are the whole pages it came from: use them for anything the close-up cuts off.`, images, { hard: true });
    result = check(reading, words);
  }
  // Only go back when there is something definite to look for. Asking again
  // about a trivia question would just spend more of the reader's Claude usage.
  const checkable = reading?.kind && reading.kind !== 'other';
  if (checkable && result.state === 'unsure') {
    const second = await ask(againPrompt(title, reading, result.problems), images, { hard: true });
    const retried = check(second, words);
    if (RANK[retried.state] >= RANK[result.state]) {
      reading = second;
      result = retried;
    }
  }
  return {
    n: number(reading?.n),
    prize: String(reading?.prize ?? '').slice(0, 60),
    answer: result.answer,
    state: result.state,
    problems: result.problems,
    proof: result.proof,
    how: String(reading?.how ?? '').slice(0, 300),
    working: String(reading?.working ?? '').slice(0, 600),
    kind: KINDS.includes(reading?.kind) ? reading.kind : 'other',
  };
}

/**
 * The number decides which box an answer goes in, so it is read twice: once on
 * the whole page and once close up. A disagreement is put to the reader.
 */
export function agreeNumber(found, close) {
  if (found === null || close === null || found === close) return { n: found ?? close, problem: null };
  return { n: found, problem: `the competition number could be ${found} or ${close}` };
}

/** Joins the pieces of a puzzle that was split across screenshots. */
export function mergeFound(perImage) {
  const jobs = [];
  perImage.forEach((found, image) => {
    for (const p of found) {
      const same = p.n !== null && jobs.find((j) => j.n === p.n);
      if (same) {
        same.parts.push({ image, box: p.box });
        same.prize ||= p.prize;
        if (same.kind === 'other') same.kind = p.kind;
      } else {
        jobs.push({ n: p.n, prize: p.prize, title: p.title, kind: p.kind, parts: [{ image, box: p.box }] });
      }
    }
  });
  return jobs;
}

// --------------------------------------------------------------- issues

const DAY = 86400000;
// Issue 1 of 2027 opens on Monday 4 January 2027, and each issue takes entries
// for 32 days. Both come from the official terms and conditions. There are 52
// issues a year, whatever the calendar says; the reader can correct the number.
const FIRST = Date.UTC(2027, 0, 4);

/** The issue on sale on a date, as { issue, year, opens, closes }. */
export function issueFor(date) {
  const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return issueAt(Math.floor((day - FIRST) / (7 * DAY)));
}

function issueAt(weeks) {
  const opens = FIRST + weeks * 7 * DAY;
  return {
    issue: (((weeks % 52) + 52) % 52) + 1,
    year: 2027 + Math.floor(weeks / 52),
    opens: new Date(opens),
    closes: new Date(opens + 32 * DAY),
  };
}

/** The issue `by` weeks before or after another. */
export const stepIssue = ({ issue, year }, by) => issueAt((year - 2027) * 52 + issue - 1 + by);

export const issueKey = ({ issue, year }) => `issue-${year}-${String(issue).padStart(2, '0')}`;
export const entryPage = ({ issue, year }) => `https://www.nowtolove.com.au/puzzles/take-5-issue-${issue}-${year}-online-entry/`;
