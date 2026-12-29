import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Words } from '../web/solvers.js';
import { entryPage, findPuzzles, issueFor, issueKey, mergeFound, solvePuzzle, stepIssue } from '../web/reader.js';

const words = new Words(['CAT', 'DOG', 'EMU', 'TOMATO']);

/** Stands in for Claude: gives each reply in turn and remembers what it was asked. */
const scripted = (...replies) => {
  const asked = [];
  const ask = async (prompt, images, opts) => {
    asked.push({ prompt, images, ...opts });
    return replies[asked.length - 1];
  };
  return { ask, asked };
};

const good = { kind: 'wordsearch', rows: ['CAT', 'DOG', 'WIN'], words: ['CAT', 'DOG'], rule: 'leftover', answer: 'WIN', how: 'Leftover letters' };

test('a good reading is accepted without asking twice', async () => {
  const { ask, asked } = scripted(good);
  const r = await solvePuzzle(ask, { close: ['close'], wide: ['page'] }, words);
  assert.deepEqual([r.state, r.answer, asked.length], ['proved', 'WIN', 1]);
});

test('a misreading is sent back with what did not add up', async () => {
  const { ask, asked } = scripted({ ...good, rows: ['CAT', 'D0G', 'WIN'] }, good);
  const r = await solvePuzzle(ask, { close: ['close'], wide: ['page'] }, words);
  assert.deepEqual([r.state, r.answer, asked.length], ['proved', 'WIN', 2]);
  assert.match(asked[1].prompt, /not in the grid as read: DOG/);
  assert.equal(asked[1].hard, true);
});

test('it stops after one second look, and keeps the better reading', async () => {
  const bad = { ...good, words: ['CAT', 'EMU'] };
  const { ask, asked } = scripted(bad, bad, good);
  const r = await solvePuzzle(ask, { close: ['close'], wide: ['page'] }, words);
  assert.deepEqual([r.state, asked.length], ['unsure', 2]);
});

test('a puzzle cut off by the close-up is read again from the whole page', async () => {
  const { ask, asked } = scripted({ ...good, words: [], cut: true }, good);
  const r = await solvePuzzle(ask, { close: ['close'], wide: ['page'] }, words);
  assert.equal(r.state, 'proved');
  assert.deepEqual(asked[1].images, ['close', 'page']);
});

test('no more pictures are sent than Claude accepts', async () => {
  const { ask, asked } = scripted({ ...good, words: [], cut: true }, good);
  await solvePuzzle(ask, { close: ['a', 'b', 'c'], wide: ['A', 'B', 'C'] }, words);
  assert.deepEqual(asked.map((a) => a.images), [['a', 'b', 'c'], ['a', 'b', 'c', 'A']]);
});

test('trivia is asked once only, since there is nothing to check', async () => {
  const { ask, asked } = scripted({ kind: 'other', answer: 'Canberra', sure: 'low' });
  const r = await solvePuzzle(ask, { close: ['c'], wide: ['p'] }, words);
  assert.deepEqual([r.state, r.answer, asked.length], ['unsure', 'Canberra', 1]);
});

test('odd replies are tidied, not trusted', async () => {
  const { ask } = scripted([{ n: '12', kind: 'nonsense', box: [0, 0, 5, 5] }, { n: null, title: 'Quiz', box: [-50, 10, 2000, 900] }, 'junk', { n: 0 }]);
  const found = await findPuzzles(ask, 'img');
  assert.deepEqual(found.map((p) => [p.n, p.kind, p.box]), [
    [12, 'other', [0, 0, 1000, 1000]],
    [null, 'other', [0, 10, 1000, 900]],
    [null, 'other', [0, 0, 1000, 1000]],
  ]);
  assert.deepEqual(await findPuzzles(scripted({ not: 'a list' }).ask, 'img'), []);
});

test('a puzzle split across two screenshots becomes one job', () => {
  const p = (n, kind, prize) => ({ n, kind, prize, title: 'T', box: [0, 0, 1000, 1000] });
  const jobs = mergeFound([[p(4, 'other', ''), p(null, 'other', '')], [p(4, 'crossword', '$50'), p(null, 'other', '')]]);
  assert.equal(jobs.length, 3);
  assert.deepEqual([jobs[0].kind, jobs[0].prize, jobs[0].parts.map((x) => x.image)], ['crossword', '$50', [0, 1]]);
});

test('issue numbers and dates match the official terms', () => {
  // Table A of the terms for Issue 39, 2026 to Issue 02, 2027.
  for (const [issue, year, opens, closes] of [
    [39, 2026, '2026-09-28', '2026-10-30'],
    [47, 2026, '2026-11-23', '2026-12-25'],
    [52, 2026, '2026-12-28', '2027-01-29'],
    [1, 2027, '2027-01-04', '2027-02-05'],
    [2, 2027, '2027-01-11', '2027-02-12'],
  ]) {
    const [y, m, d] = opens.split('-').map(Number);
    for (const day of [0, 6]) {
      const got = issueFor(new Date(y, m - 1, d + day));
      assert.deepEqual([got.issue, got.year, got.opens.toISOString().slice(0, 10), got.closes.toISOString().slice(0, 10)], [issue, year, opens, closes]);
    }
  }
  assert.deepEqual(stepIssue({ issue: 52, year: 2026 }, 1).issue, 1);
  assert.equal(stepIssue({ issue: 1, year: 2027 }, -1).year, 2026);
  assert.equal(issueKey({ issue: 1, year: 2027 }), 'issue-2027-01');
  assert.equal(entryPage({ issue: 52, year: 2026 }), 'https://www.nowtolove.com.au/puzzles/take-5-issue-52-2026-online-entry/');
});

test('the competition number has to be read the same way twice', async () => {
  const { agreeNumber } = await import('../web/reader.js');
  assert.deepEqual(agreeNumber(12, 12), { n: 12, problem: null });
  assert.deepEqual(agreeNumber(null, 12), { n: 12, problem: null });
  assert.deepEqual(agreeNumber(null, null), { n: null, problem: null });
  assert.match(agreeNumber(12, 17).problem, /12 or 17/);
});
