// What Claude actually read from magazine-style test pages at phone-screenshot
// size, working blind. The pages were made for this test; they are not real
// Take 5 pages.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Words, check } from '../web/solvers.js';

const words = new Words(readFileSync(new URL('../web/words.txt', import.meta.url), 'utf8').split('\n'));
const readings = JSON.parse(readFileSync(new URL('./readings.json', import.meta.url), 'utf8'));

for (const [n, { want, state, reading }] of Object.entries(readings)) {
  test(`puzzle ${n}: ${reading.kind}`, () => {
    const r = check(reading, words);
    assert.deepEqual([r.answer, r.state], [want, state], r.problems.join('; '));
  });
}

test('a real slip: the grid read perfectly, but a word dropped from the answer', () => {
  // From the same page at half the resolution.
  const r = check({ ...readings[9].reading, answer: 'Christmas in the backyard' }, words);
  assert.deepEqual([r.state, r.answer], ['unsure', 'CHRISTMASSTOCKINGINTHEBACKYARD']);
  assert.match(r.problems[0], /left over are CHRISTMASSTOCKINGINTHEBACKYARD, but the answer was given as Christmas in the backyard/);
});
