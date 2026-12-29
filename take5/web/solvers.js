// Works out, or checks, puzzle answers with no guessing.
//
// Claude reads a puzzle off a screenshot into plain data. Everything here is
// ordinary code run on that data, so a misread shows up as a contradiction (a
// word that is not in the grid, a row that is too short, a sudoku with two
// solutions) instead of as a confident wrong answer.
//
// `check(reading, words)` is the way in. It returns
//   { answer, state, problems, proof }
// where state is
//   'proved'  the answer follows from the puzzle and nothing else fits
//   'likely'  nothing contradicts it, but it is not proved
//   'unsure'  something is wrong or missing; `problems` says what

export const lettersOf = (s) =>
  String(s ?? '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[^A-Z]/g, '');

const BLOCK = '#';
const TIME_LIMIT_MS = 2500;

export class Words {
  constructor(list) {
    this.all = new Set();
    this.byLength = new Map();
    for (const raw of list) {
      const word = lettersOf(raw);
      if (word.length < 2 || this.all.has(word)) continue;
      this.all.add(word);
      if (!this.byLength.has(word.length)) this.byLength.set(word.length, []);
      this.byLength.get(word.length).push(word);
    }
  }
  has(word) {
    return this.all.has(lettersOf(word));
  }
  /** Words fitting a pattern such as `C?T`. */
  match(pattern) {
    const fixed = [...pattern.toUpperCase()].map((ch, i) => [ch, i]).filter(([ch]) => ch !== '?');
    return (this.byLength.get(pattern.length) ?? []).filter((w) => fixed.every(([ch, i]) => w[i] === ch));
  }
}

// ---------------------------------------------------------------- grids

/** Every row must be the same length; a slipped row is the commonest misread. */
export function shapeProblems(rows) {
  if (!Array.isArray(rows) || rows.length < 2) return ['the grid was not read'];
  const widths = rows.map((r) => r.length);
  const usual = [...widths].sort((a, b) => widths.filter((w) => w === b).length - widths.filter((w) => w === a).length)[0];
  return widths.flatMap((w, i) => (w === usual ? [] : [`row ${i + 1} has ${w} squares but the other rows have ${usual}`]));
}

const toCells = (rows) => (rows ?? []).map((r) => (Array.isArray(r) ? r : [...String(r)]));

/** Runs of two or more open squares, numbered the way crosswords are. */
export function slotsOf(grid) {
  const open = (r, c) => grid[r]?.[c] !== undefined && grid[r][c] !== BLOCK && grid[r][c] !== 0;
  const slots = [];
  let n = 0;
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      if (!open(r, c)) continue;
      const across = !open(r, c - 1) && open(r, c + 1);
      const down = !open(r - 1, c) && open(r + 1, c);
      if (!across && !down) continue;
      n++;
      for (const [dir, starts, dr, dc] of [['across', across, 0, 1], ['down', down, 1, 0]]) {
        if (!starts) continue;
        const cells = [];
        for (let i = 0; open(r + dr * i, c + dc * i); i++) cells.push([r + dr * i, c + dc * i]);
        slots.push({ n, dir, cells });
      }
    }
  }
  return slots;
}

/** Answer squares arrive as 1-based [row, column] pairs, in answer order. */
function answerCells(cells, grid) {
  if (!Array.isArray(cells) || cells.length === 0) return null;
  const out = cells.map(([r, c]) => [r - 1, c - 1]);
  return out.every(([r, c]) => grid[r]?.[c] !== undefined && grid[r][c] !== BLOCK && grid[r][c] !== 0) ? out : null;
}

// ----------------------------------------------------------- wordsearch

const DIRECTIONS = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]];

function placesOf(grid, word) {
  const found = new Map();
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      if (grid[r][c] !== word[0]) continue;
      for (const [dr, dc] of DIRECTIONS) {
        const cells = [];
        for (let i = 0; i < word.length && grid[r + dr * i]?.[c + dc * i] === word[i]; i++) {
          cells.push(`${r + dr * i},${c + dc * i}`);
        }
        // A palindrome is found once from each end; the squares are the same.
        if (cells.length === word.length) found.set([...cells].sort().join(' '), cells);
      }
    }
  }
  return [...found.values()];
}

/** `leftovers` lists every reading the grid allows, most likely first. */
export function wordsearch(rows, list) {
  const grid = toCells(rows).map((r) => r.map(lettersOf));
  const names = [...new Set((list ?? []).map(lettersOf).filter((w) => w.length > 1))];
  const missing = [];
  let options = [new Set()];
  for (const word of names) {
    const places = placesOf(grid, word);
    if (places.length === 0) {
      missing.push(word);
      continue;
    }
    options = options.flatMap((used) => places.map((cells) => new Set([...used, ...cells]))).slice(0, 64);
  }
  // Setters do not hide one word inside another, so the arrangement that uses
  // the most squares is the intended one.
  options.sort((a, b) => b.size - a.size);
  const leftovers = [
    ...new Set(options.map((used) => grid.flatMap((row, r) => row.filter((_, c) => !used.has(`${r},${c}`))).join(''))),
  ];
  return { missing, leftovers };
}

// --------------------------------------------------------------- sudoku

/** Up to two solutions of a 9x9 (or 6x6, or 4x4) grid; blanks are 0. */
export function sudoku(given) {
  const size = given.length;
  const [bh, bw] = { 9: [3, 3], 6: [2, 3], 4: [2, 2] }[size] ?? [];
  if (!bh || given.some((r) => r.length !== size)) return { solutions: [], problem: 'the grid is not 9 by 9' };
  const grid = given.map((r) => r.map(Number));
  const clash = (r, c, v) => {
    for (let i = 0; i < size; i++) {
      if (i !== c && grid[r][i] === v) return true;
      if (i !== r && grid[i][c] === v) return true;
      const br = Math.floor(r / bh) * bh + Math.floor(i / bw);
      const bc = Math.floor(c / bw) * bw + (i % bw);
      if ((br !== r || bc !== c) && grid[br][bc] === v) return true;
    }
    return false;
  };
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c] && clash(r, c, grid[r][c])) {
        return { solutions: [], problem: `the ${grid[r][c]} in row ${r + 1}, column ${c + 1} appears twice in its row, column or box` };
      }
    }
  }
  const solutions = [];
  const stopAt = Date.now() + TIME_LIMIT_MS;
  const search = () => {
    if (Date.now() > stopAt) return true;
    let best = null;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (grid[r][c]) continue;
        const fits = [];
        for (let v = 1; v <= size; v++) if (!clash(r, c, v)) fits.push(v);
        if (!best || fits.length < best.fits.length) best = { r, c, fits };
      }
    }
    if (!best) {
      solutions.push(grid.map((r) => [...r]));
      return solutions.length > 1;
    }
    for (const v of best.fits) {
      grid[best.r][best.c] = v;
      if (search()) return true;
    }
    grid[best.r][best.c] = 0;
    return false;
  };
  search();
  return { solutions, problem: solutions.length ? undefined : 'no solution fits those numbers' };
}

// ------------------------------------------------ code crackers and fits

/**
 * Fills word slots so that every slot holds an allowed word, and looks for two
 * fills whose *answers* differ. Two fills that differ elsewhere do not matter.
 *
 * `keyOf(cell)` names what a square stands for: its code number in a code
 * cracker, or the square itself in a fit-the-words grid. Squares with the same
 * key always hold the same letter.
 */
function fill({ slots, keyOf, start, oneLetterPerKey, choices, target, useOnce, spare = 0 }) {
  const letterOf = new Map(start);
  const keyOfLetter = new Map(oneLetterPerKey ? [...start].map(([k, l]) => [l, k]) : []);
  const keys = slots.map((s) => s.cells.map(keyOf));
  const answers = new Map();
  const stopAt = Date.now() + TIME_LIMIT_MS;
  const used = new Set();
  let timedOut = false;

  const fits = (word, slotKeys) => {
    const mine = new Map();
    for (let i = 0; i < slotKeys.length; i++) {
      const key = slotKeys[i];
      const ch = word[i];
      const now = letterOf.get(key) ?? mine.get(key);
      if (now !== undefined) {
        if (now !== ch) return false;
        continue;
      }
      if (oneLetterPerKey) {
        if (keyOfLetter.has(ch)) return false;
        for (const l of mine.values()) if (l === ch) return false;
      }
      mine.set(key, ch);
    }
    return true;
  };
  const answerNow = () => target.map((k) => letterOf.get(k) ?? '?').join('');

  // `open` holds the words still possible for each unfilled slot. It only ever
  // shrinks on the way down, which is what keeps a full-size grid quick.
  const search = (open, misses) => {
    if (Date.now() > stopAt) {
      timedOut = true;
      return true;
    }
    const answer = answerNow();
    // Nothing below here can produce a new answer, so do not look.
    if (!answer.includes('?') && answers.has(answer)) return false;
    let best = null;
    for (const item of open) if (!best || item.words.length < best.words.length) best = item;
    if (!best) {
      answers.set(answer, { letters: new Map(letterOf), misses });
      return answers.size > 1;
    }
    const rest = open.filter((item) => item !== best);
    for (const word of best.words) {
      const added = [];
      keys[best.slot].forEach((key, i) => {
        if (letterOf.has(key)) return;
        letterOf.set(key, word[i]);
        if (oneLetterPerKey) keyOfLetter.set(word[i], key);
        added.push(key);
      });
      if (useOnce) used.add(word);
      const next = rest.map((item) => ({
        slot: item.slot,
        words: item.words.filter((w) => !(useOnce && used.has(w)) && fits(w, keys[item.slot])),
      }));
      const stop = next.every((item) => item.words.length || misses < spare) && search(next, misses);
      if (useOnce) used.delete(word);
      for (const key of added) {
        if (oneLetterPerKey) keyOfLetter.delete(letterOf.get(key));
        letterOf.delete(key);
      }
      if (stop) return true;
    }
    // A name or a new word may not be in the word list. Let a few slots go
    // unchecked rather than fail the whole grid over one of them.
    if (best.words.length === 0 && misses < spare) return search(rest, misses + 1);
    return false;
  };

  search(
    slots.map((s, slot) => ({ slot, words: choices(s).filter((w) => fits(w, keys[slot])) })),
    0,
  );
  return { answers: [...answers].map(([answer, info]) => ({ answer, ...info })), timedOut };
}

/** `rows` holds code numbers (0 for a black square); `given` maps number to letter. */
export function codeCracker(rows, given, target, words) {
  const slots = slotsOf(rows).filter((s) => s.cells.length > 2);
  const start = Object.entries(given ?? {})
    .map(([k, l]) => [Number(k), lettersOf(l)])
    .filter(([k, l]) => k && l.length === 1);
  let result;
  for (const spare of [0, 1, 3]) {
    result = fill({
      slots,
      keyOf: ([r, c]) => rows[r][c],
      start,
      oneLetterPerKey: true,
      choices: (s) => words.byLength.get(s.cells.length) ?? [],
      target,
      spare,
    });
    if (result.answers.length || result.timedOut) break;
  }
  return result;
}

/** A blank grid and the words that go in it, each used once. */
export function fitWords(rows, list, target) {
  const grid = toCells(rows);
  const slots = slotsOf(grid);
  const names = list.map(lettersOf);
  const lengths = (xs) => xs.sort((a, b) => a - b).join(',');
  if (lengths(slots.map((s) => s.cells.length)) !== lengths(names.map((w) => w.length))) {
    return { answers: [], problem: `the grid has ${slots.length} spaces but the ${names.length} words do not match their lengths` };
  }
  const start = grid.flatMap((row, r) => row.flatMap((ch, c) => (/^[A-Z]$/.test(ch) ? [[`${r},${c}`, ch]] : [])));
  return fill({
    slots,
    keyOf: ([r, c]) => `${r},${c}`,
    start,
    choices: (s) => names.filter((w) => w.length === s.cells.length),
    target: target.map(([r, c]) => `${r},${c}`),
    useOnce: true,
  });
}

// ------------------------------------------------------------ crossword

/** Lays Claude's answers in the grid and reports what crosses and what clashes. */
export function crossword(rows, entries, target) {
  const grid = toCells(rows);
  const slots = slotsOf(grid);
  const squares = new Map();
  const problems = [];
  let filled = 0;
  for (const slot of slots) {
    const entry = (entries ?? []).find((e) => Number(e.n) === slot.n && String(e.dir).toLowerCase()[0] === slot.dir[0]);
    const word = lettersOf(entry?.answer);
    if (!word) continue;
    if (word.length !== slot.cells.length) {
      problems.push(`${slot.n} ${slot.dir} has ${slot.cells.length} squares, but ${word} has ${word.length} letters`);
      continue;
    }
    filled++;
    slot.cells.forEach(([r, c], i) => {
      const key = `${r},${c}`;
      if (!squares.has(key)) squares.set(key, []);
      squares.get(key).push({ letter: word[i], from: `${slot.n} ${slot.dir}`, word });
    });
  }
  for (const e of entries ?? []) {
    if (!slots.some((s) => s.n === Number(e.n) && s.dir[0] === String(e.dir).toLowerCase()[0])) {
      problems.push(`there is no ${e.n} ${e.dir} in the grid as read`);
    }
  }
  for (const uses of squares.values()) {
    if (uses.length === 2 && uses[0].letter !== uses[1].letter) {
      problems.push(`${uses[0].from} (${uses[0].word}) and ${uses[1].from} (${uses[1].word}) cross on different letters`);
    }
  }
  const at = target.map(([r, c]) => squares.get(`${r},${c}`) ?? []);
  const agreed = (uses) => uses.length > 0 && uses.every((u) => u.letter === uses[0].letter);
  return {
    answer: at.map((uses) => (agreed(uses) ? uses[0].letter : '?')).join(''),
    crossed: at.every((uses) => uses.length === 2 && agreed(uses)),
    share: slots.length ? filled / slots.length : 0,
    problems,
  };
}

// ----------------------------------------------------------- one puzzle

const unsure = (answer, ...problems) => ({ answer: answer || '', state: 'unsure', problems: problems.flat(), proof: '' });

/** Claude's spacing ("ICE CREAM") is kept when the letters are the same. */
const keepSpacing = (letters, said) => (lettersOf(said) === lettersOf(letters) ? String(said).trim().toUpperCase() : letters);

const compare = (found, said) =>
  said && lettersOf(said) !== lettersOf(found) ? [`the squares spell ${found}, but the answer was given as ${said}`] : [];

const CHECKS = {
  wordsearch(p) {
    const shape = shapeProblems(toCells(p.rows));
    if (shape.length) return unsure(p.answer, shape);
    const { missing, leftovers } = wordsearch(p.rows, p.words);
    if (!p.words?.length) return unsure(p.answer, 'the word list was not read');
    if (p.rule === 'missing') {
      if (missing.length === 1) {
        return { answer: keepSpacing(missing[0], p.answer), state: 'proved', problems: [], proof: 'the only listed word not in the grid' };
      }
      return unsure(p.answer, `${missing.length} listed words are not in the grid, but there should be exactly one: ${missing.join(', ')}`);
    }
    if (missing.length) return unsure(p.answer, `these words are not in the grid as read: ${missing.join(', ')}`);
    const said = lettersOf(p.answer);
    const match = leftovers.find((l) => l === said);
    if (match) return { answer: p.answer.trim().toUpperCase(), state: 'proved', problems: [], proof: 'the letters left over once every word is crossed off' };
    const problem = `the letters left over are ${leftovers[0] || 'none'}`;
    if (said && leftovers.some((l) => l.includes(said))) return { answer: p.answer.trim().toUpperCase(), state: 'likely', problems: [problem], proof: '' };
    // The letters are certain even when their spacing is not, so trust them first.
    return unsure(leftovers[0] || p.answer, said ? `${problem}, but the answer was given as ${p.answer}` : problem);
  },

  sudoku(p) {
    const grid = toCells(p.rows).map((r) => r.map((v) => (/^[1-9]$/.test(String(v)) ? Number(v) : 0)));
    const shape = shapeProblems(grid);
    if (shape.length) return unsure(p.answer, shape);
    const { solutions, problem } = sudoku(grid);
    if (problem) return unsure(p.answer, problem);
    const cells = answerCells(p.cells, grid.map((r) => r.map(() => 1)));
    if (!cells) return unsure(p.answer, 'the marked answer squares were not read');
    const found = [...new Set(solutions.map((s) => cells.map(([r, c]) => s[r][c]).join('')))];
    if (found.length > 1) return unsure(p.answer, 'the numbers as read allow more than one answer, so one was probably missed');
    // Adding up the marked squares is a common way of asking for the answer.
    if (p.rule === 'sum') {
      const sum = String([...found[0]].reduce((a, d) => a + Number(d), 0));
      return { answer: sum, state: 'proved', problems: [], proof: `the marked squares ${[...found[0]].join(' + ')}` };
    }
    return { answer: found[0], state: 'proved', problems: [], proof: 'the only way to complete the grid' };
  },

  codecracker(p, words) {
    const grid = (p.rows ?? []).map((r) => r.map((v) => (Number(v) > 0 ? Number(v) : 0)));
    const shape = shapeProblems(grid);
    if (shape.length) return unsure(p.answer, shape);
    const cells = answerCells(p.cells, grid);
    const target = p.codes?.length ? p.codes.map(Number) : cells?.map(([r, c]) => grid[r][c]);
    if (!target) return unsure(p.answer, 'the answer squares or numbers were not read');
    const { answers, timedOut } = codeCracker(grid, p.given, target, words);
    if (!answers.length) return unsure(p.answer, timedOut ? 'it took too long to solve' : 'no words fit the numbers as read, so at least one was probably misread');
    if (answers.length > 1) {
      const both = `more than one answer fits: ${answers.map((a) => a.answer).join(' or ')}`;
      const real = answers.filter((a) => words.has(a.answer));
      if (real.length === 1) return { answer: real[0].answer, state: 'likely', problems: [`${both}; only ${real[0].answer} is a word`], proof: '' };
      return unsure(p.answer || answers[0].answer, both);
    }
    const [{ answer, misses }] = answers;
    if (answer.includes('?')) return unsure(p.answer, 'some of the answer numbers do not appear in the grid');
    if (misses || timedOut) {
      return { answer: keepSpacing(answer, p.answer), state: 'likely', problems: misses ? ['some words were not in the word list'] : [], proof: '' };
    }
    return { answer: keepSpacing(answer, p.answer), state: 'proved', problems: [], proof: 'the only letters that make every word work' };
  },

  fit(p) {
    const grid = toCells(p.rows);
    const shape = shapeProblems(grid);
    if (shape.length) return unsure(p.answer, shape);
    const cells = answerCells(p.cells, grid);
    if (!cells) return unsure(p.answer, 'the marked answer squares were not read');
    const { answers, problem } = fitWords(p.rows, p.words ?? [], cells);
    if (problem) return unsure(p.answer, problem);
    if (!answers.length) return unsure(p.answer, 'the words do not fit the grid as read');
    if (answers.length > 1) return unsure(p.answer, `more than one answer fits: ${answers.map((a) => a.answer).join(' or ')}`);
    return { answer: keepSpacing(answers[0].answer, p.answer), state: 'proved', problems: [], proof: 'the only way the words fit' };
  },

  crossword(p, words) {
    const grid = toCells(p.rows);
    const shape = shapeProblems(grid);
    if (shape.length) return unsure(p.answer, shape);
    const cells = answerCells(p.cells, grid);
    if (!cells) return unsure(p.answer, 'the marked answer squares were not read');
    const { answer, crossed, share, problems } = crossword(p.rows, p.entries, cells);
    if (answer.includes('?')) return unsure(p.answer || answer, problems, 'some answer squares are still empty or disputed');
    const differs = compare(answer, p.answer);
    if (problems.length || differs.length) return { ...unsure(answer, problems, differs), answer };
    // Every answer square confirmed by two clues, or the squares spell a word:
    // either is strong evidence that has nothing to do with how sure Claude felt.
    if (share > 0.9 && (crossed || words.has(answer))) {
      return { answer: keepSpacing(answer, p.answer), state: 'proved', problems: [], proof: crossed ? 'every answer square is confirmed by two clues' : 'the clues all cross, and the squares spell a word' };
    }
    return { answer: keepSpacing(answer, p.answer), state: 'likely', problems: [], proof: '' };
  },

  anagram(p, words) {
    const said = lettersOf(p.answer);
    const have = [...lettersOf((p.letters ?? []).join?.('') ?? p.letters)].sort().join('');
    if (!said || !have) return unsure(p.answer, 'the letters were not read');
    if ([...said].sort().join('') !== have) return unsure(p.answer, `${p.answer} does not use exactly the letters ${have}`);
    if (!/\s/.test(p.answer.trim()) && words.has(said)) {
      const others = (words.byLength.get(said.length) ?? []).filter((w) => w !== said && [...w].sort().join('') === have);
      if (!others.length) return { answer: said, state: 'proved', problems: [], proof: 'the only word made from those letters' };
      return { answer: said, state: 'likely', problems: [`the same letters also make ${others.join(', ')}`], proof: '' };
    }
    return { answer: p.answer.trim().toUpperCase(), state: 'likely', problems: [], proof: '' };
  },
};

export function check(reading, words) {
  const p = reading ?? {};
  try {
    const run = CHECKS[p.kind];
    if (run) return run(p, words);
  } catch (e) {
    return unsure(p.answer, `it could not be checked (${e.message})`);
  }
  // Quizzes, spot-the-difference and the rest: there is nothing to prove, so
  // go by how sure Claude was and never call it proved.
  if (!String(p.answer ?? '').trim()) return unsure('', 'no answer was found');
  return { answer: String(p.answer).trim(), state: p.sure === 'high' ? 'likely' : 'unsure', problems: p.sure === 'high' ? [] : ['Claude was not certain of this one'], proof: '' };
}
