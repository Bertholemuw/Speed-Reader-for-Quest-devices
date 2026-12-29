import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Words, check, crossword, slotsOf, sudoku, wordsearch } from '../web/solvers.js';

const words = new Words(readFileSync(new URL('../web/words.txt', import.meta.url), 'utf8').split('\n'));

// A full-size code cracker made from everyday words. HAMSTER is the answer.
const { grid, code, given } = JSON.parse(readFileSync(new URL('./grid13.json', import.meta.url), 'utf8'));
const numbers = grid.map((row) => [...row].map((ch) => (ch === '#' ? 0 : code[ch])));
const codesFor = (word) => [...word].map((ch) => code[ch]);

const SUDOKU = ['530070000', '600195000', '098000060', '800060003', '400803001', '700020006', '060000280', '000419005', '000080079'];

test('a full-size code cracker is solved and proved', () => {
  const r = check({ kind: 'codecracker', rows: numbers, given, codes: codesFor('HAMSTER') }, words);
  assert.deepEqual([r.state, r.answer], ['proved', 'HAMSTER']);
});

test('no misread number in a code cracker ever proves a wrong answer', () => {
  let changed = 0;
  for (let r = 0; r < 13; r += 2) {
    for (let c = r % 3; c < 13; c += 3) {
      if (!numbers[r][c]) continue;
      const rows = numbers.map((row) => [...row]);
      rows[r][c] = (rows[r][c] % 26) + 1;
      const got = check({ kind: 'codecracker', rows, given, codes: codesFor('HAMSTER') }, words);
      assert.ok(got.state !== 'proved' || got.answer === 'HAMSTER', `row ${r + 1}, column ${c + 1}: ${JSON.stringify(got)}`);
      changed++;
    }
  }
  assert.ok(changed > 15);
});

test('a code cracker with too little to go on is not proved', () => {
  // CAT/ARE/TEN with no letters supplied: thousands of fills fit.
  const r = check({ kind: 'codecracker', rows: [[1, 2, 3], [2, 4, 5], [3, 5, 6]], given: {}, codes: [1, 2, 3] }, words);
  assert.notEqual(r.state, 'proved');
});

test('words are fitted into a full-size grid', () => {
  const cells = [[1, 1], [1, 3], [3, 5], [5, 1]];
  const list = slotsOf(grid.map((row) => [...row])).map((s) => s.cells.map(([r, c]) => grid[r][c]).join(''));
  const r = check({ kind: 'fit', rows: grid.map((row) => row.replace(/[A-Z]/g, '.')), words: list, cells }, words);
  assert.deepEqual([r.state, r.answer], ['proved', cells.map(([a, b]) => grid[a - 1][b - 1]).join('')]);
});

test('sudoku: marked squares, sums, a missed number and a clash', () => {
  const cells = [[1, 3], [9, 1], [5, 5]];
  assert.deepEqual(check({ kind: 'sudoku', rows: SUDOKU, cells }, words).answer, '435');
  assert.deepEqual(check({ kind: 'sudoku', rows: SUDOKU, cells, rule: 'sum' }, words).answer, '12');
  assert.equal(sudoku(Array.from({ length: 9 }, () => Array(9).fill(0))).solutions.length, 2);
  const clash = [...SUDOKU];
  clash[0] = '550070000';
  assert.match(check({ kind: 'sudoku', rows: clash, cells }, words).problems[0], /appears twice/);
});

test('wordsearch: the leftover letters, with the spacing kept', () => {
  const rows = ['CATI', 'DOGC', 'EMUE', 'CUBE'];
  const r = check({ kind: 'wordsearch', rows, words: ['cat', 'dog', 'emu', 'cub'], rule: 'leftover', answer: 'Icee' }, words);
  assert.deepEqual([r.state, r.answer], ['proved', 'ICEE']);
  const wrong = check({ kind: 'wordsearch', rows, words: ['cat', 'dog', 'emu', 'cub'], rule: 'leftover', answer: 'ICED' }, words);
  assert.equal(wrong.state, 'unsure');
  assert.match(wrong.problems[0], /left over are ICEE/);
});

test('wordsearch: a word that could be in two places does not hide the answer', () => {
  // TOP can be read from two different Ts; only one leaves the intended letters.
  const { leftovers } = wordsearch(['TOP', 'OXX', 'PXX'], ['TOP']);
  assert.deepEqual(new Set(leftovers), new Set(['OXXPXX', 'OPXXXX']));
});

test('wordsearch: the one listed word that is not there', () => {
  const r = check({ kind: 'wordsearch', rows: ['CAT', 'DOG', 'XXX'], words: ['CAT', 'DOG', 'EMU'], rule: 'missing' }, words);
  assert.deepEqual([r.state, r.answer], ['proved', 'EMU']);
});

test('a row with a square missing is noticed, and named', () => {
  const r = check({ kind: 'wordsearch', rows: ['CATS', 'DOG', 'EMUS'], words: ['CAT'], answer: 'X' }, words);
  assert.match(r.problems[0], /row 2 has 3 squares but the other rows have 4/);
});

test('crossword: clashes and wrong lengths are reported, agreement is proof', () => {
  const rows = ['...', '...', '...'];
  const entry = (n, dir, answer) => ({ n, dir, answer });
  const right = [entry(1, 'across', 'CAT'), entry(4, 'across', 'ARE'), entry(5, 'across', 'TEN'), entry(1, 'down', 'CAT'), entry(2, 'down', 'ARE'), entry(3, 'down', 'TEN')];
  const cells = [[3, 1], [2, 3], [3, 3]];
  assert.deepEqual(check({ kind: 'crossword', rows, entries: right, cells }, words).state, 'proved');
  const clash = crossword(rows, [...right.slice(0, 5), entry(3, 'down', 'TIN')], cells.map(([r, c]) => [r - 1, c - 1]));
  assert.match(clash.problems.join(), /3 down \(TIN\) and 4 across \(ARE\) cross on different letters/);
  assert.match(crossword(rows, [entry(1, 'across', 'CATS')], []).problems[0], /has 3 squares, but CATS has 4/);
});

test('anagrams must use exactly the letters given', () => {
  assert.equal(check({ kind: 'anagram', letters: 'TOMATO', answer: 'Tomato' }, words).state, 'proved');
  assert.equal(check({ kind: 'anagram', letters: 'TOMATO', answer: 'POTATO' }, words).state, 'unsure');
  assert.equal(check({ kind: 'anagram', letters: 'LISTEN', answer: 'SILENT' }, words).state, 'likely');
});

test('trivia is never called proved, and nonsense never throws', () => {
  assert.equal(check({ kind: 'other', answer: 'Canberra', sure: 'high' }, words).state, 'likely');
  assert.equal(check({ kind: 'other', answer: 'Canberra', sure: 'low' }, words).state, 'unsure');
  for (const junk of [null, undefined, 7, 'text', [], {}, { kind: 'crossword' }, { kind: 'fit', rows: [1, 2], cells: 'x' }, { kind: 'sudoku', rows: null }, { kind: 'codecracker', rows: [[1, 2], [3, 4]], codes: ['a'] }, { kind: 'wordsearch', rows: ['AB', 'CD'], words: 'AB' }]) {
    assert.equal(check(junk, words).state, 'unsure', JSON.stringify(junk));
  }
});
