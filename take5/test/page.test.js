// The whole page in a real browser, with stand-ins for Claude and the database.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';

const web = new URL('../web/', import.meta.url);
const TYPES = { html: 'text/html', js: 'text/javascript', txt: 'text/plain' };
const readings = JSON.parse(readFileSync(new URL('./readings.json', import.meta.url), 'utf8'));
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

let server, browser, origin;
before(async () => {
  server = createServer((req, res) => {
    const name = req.url === '/' ? 'index.html' : req.url.slice(1);
    try {
      res.writeHead(200, { 'content-type': TYPES[name.split('.').pop()] }).end(readFileSync(new URL(name, web)));
    } catch {
      res.writeHead(404).end();
    }
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  origin = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
});
after(async () => {
  await browser?.close();
  server?.close();
});

/**
 * Installs `window.claude`. `script` is what Claude answers, in the order it is
 * asked. Two puzzles are read at once, so `titled` answers by puzzle instead.
 */
async function open({ script = [], titled = {}, saved = {}, claude = true } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.problems = [];
  page.on('pageerror', (e) => page.problems.push(String(e)));
  await page.route(/fonts\./, (r) => r.abort());
  await page.clock.setFixedTime(new Date('2026-12-29T03:00:00Z'));
  if (claude) {
    await page.addInitScript(
      ({ script, titled, saved }) => {
        const docs = new Map(Object.entries(saved));
        const listeners = [];
        const under = (path) => [...docs].filter(([k]) => k.startsWith(`${path}/`)).map(([k, v]) => ({ id: k.slice(path.length + 1), data: () => v }));
        const doc = (path) => ({
          get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
          set: async (v) => (docs.set(path, structuredClone(v)), tell()),
          delete: async () => (docs.delete(path), tell()),
        });
        const tell = () => listeners.forEach((l) => l.on && l.next({ docs: under(l.path) }));
        const db = {
          doc,
          collection: (path) => ({
            doc: (id) => doc(`${path}/${id}`),
            onSnapshot(next) {
              const l = { path, next, on: true };
              listeners.push(l);
              setTimeout(() => l.on && next({ docs: under(path) }));
              return () => (l.on = false);
            },
          }),
        };
        window.asked = [];
        window.docs = docs;
        const sample = {
          json: async (prompt, opts) => {
            const i = window.asked.push({ prompt, images: opts.images.length, tier: opts.modelTier, bytes: opts.images.map((b) => b.size) }) - 1;
            await new Promise((r) => setTimeout(r, 20));
            const reply = titled[/headed "(.*?)"/.exec(prompt)?.[1]] ?? script[i];
            if (reply?.fail) throw { code: reply.fail, message: '' };
            return reply;
          },
        };
        window.claude = { use: async (n) => ({ db, sample, user: { id: async () => 'me' } })[n] ?? null };
      },
      { script, titled, saved },
    );
  }
  await page.goto(origin);
  await page.locator('#details input').first().waitFor();
  return page;
}

const found = (n, extra = {}) => ({ n, prize: '$50', title: `Puzzle ${n}`, kind: 'other', box: [0, 0, 1000, 1000], cut: false, ...extra });
const add = (page, count) => page.setInputFiles('#files', Array.from({ length: count }, (_, i) => ({ name: `${i}.png`, mimeType: 'image/png', buffer: PIXEL })));
const finish = (page) => page.getByText('All done').waitFor();
const ISSUE = 'data/users/me/lists/issue-2026-52';

test('screenshots become checked answers, ready to copy', async () => {
  const order = ['9', '10', '21', '22', '31', '33', '44'];
  const script = [order.map((n) => found(Number(n)))];
  const titled = Object.fromEntries(order.map((n) => [`Puzzle ${n}`, { ...readings[n].reading, n: Number(n) }]));
  const page = await open({ script, titled, saved: { 'data/users/me/details': { firstName: 'Jane', state: 'QLD, Australia' } } });
  assert.equal(await page.locator('#issue').innerText(), 'Issue 52, 2026');
  assert.match(await page.locator('#closes').innerText(), /Friday,? 29 January/);
  await add(page, 1);
  await finish(page);
  assert.equal(await page.locator('#done').innerText(), '7');
  assert.equal(await page.locator('#board .proved').count(), 6);
  assert.equal(await page.locator('.card').count(), 1, 'only the trivia needs a look');

  await page.locator('.card').getByRole('button', { name: 'Looks right' }).click();
  assert.equal(await page.locator('#look').isHidden(), true);

  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => void (window.copied = t) } }));
  await page.locator('#d-lastName').fill('Citizen');
  await page.locator('#d-lastName').blur();
  await page.locator('#copy').click();
  const entry = JSON.parse(await page.evaluate(() => window.copied));
  assert.deepEqual(entry.answers.map((a) => [String(a.n), a.answer]), order.map((n) => [n, readings[n].want]));
  assert.deepEqual([entry.take5, entry.person.firstName, entry.person.lastName], [1, 'Jane', 'Citizen']);
  assert.match(await page.locator('#copied').innerText(), /Copied 7 answers.*Not filled in above: birth month/);
  assert.equal(await page.evaluate((k) => window.docs.get(k).answer, `${ISSUE}/p31`), 'RESORT');
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('a usage limit pauses the work, and it carries on from there', async () => {
  const other = (answer, n) => ({ kind: 'other', answer, sure: 'high', n });
  const page = await open({ script: [[found(1)], other('ONE', 1), [found(2)], { fail: 'rate_limited' }, other('TWO', 2)] });
  await add(page, 1);
  await finish(page);
  await add(page, 1);
  await page.getByText('Claude needs a rest').waitFor();
  assert.equal(await page.locator('#done').innerText(), '1');
  await page.getByRole('button', { name: 'Carry on' }).click();
  await finish(page);
  assert.equal(await page.locator('#done').innerText(), '2');
  await page.close();
});

test('a puzzle whose number cannot be seen is asked about, not guessed', async () => {
  const page = await open({ script: [[found(null, { title: 'Riddle' })], { kind: 'other', answer: 'ECHO', sure: 'high', n: null }] });
  await add(page, 1);
  await finish(page);
  const card = page.locator('.card');
  assert.match(await card.innerText(), /Which box\?/);
  await card.getByRole('button', { name: 'Looks right' }).click();
  assert.match(await card.innerText(), /from 1 to 58/);
  await card.getByLabel('Box').fill('14');
  await card.getByRole('button', { name: 'Looks right' }).click();
  await page.locator('[data-id=p14]').waitFor();
  assert.equal(await page.locator('.card').count(), 0);
  assert.deepEqual(await page.evaluate((k) => [...window.docs.keys()].filter((d) => d.startsWith(k)), ISSUE), [`${ISSUE}/p14`]);
  await page.close();
});

test('two readings of the number that disagree are flagged', async () => {
  const page = await open({ script: [[found(12)], { kind: 'anagram', letters: 'OTAMTO', answer: 'TOMATO', n: 17 }] });
  await add(page, 1);
  await finish(page);
  assert.match(await page.locator('.card').innerText(), /could be 12 or 17/);
  assert.equal(await page.locator('#board .proved').count(), 0, 'a proved answer in a doubtful box is not a tick');
  await page.close();
});

test("the reader's own answer is never overwritten by a new reading", async () => {
  const saved = { [`${ISSUE}/p5`]: { n: 5, title: 'Puzzle 5', prize: '$50', answer: 'MINE', state: 'unsure', ok: true, problems: [] } };
  const page = await open({ saved, script: [[found(5)], { kind: 'anagram', letters: 'OTAMTO', answer: 'TOMATO', n: 5 }] });
  await page.locator('[data-id=p5]').waitFor();
  await add(page, 1);
  await finish(page);
  assert.equal(await page.locator('#l-p5').inputValue(), 'MINE');
  await page.close();
});

test('two different puzzles cannot both take one box', async () => {
  const anagram = { kind: 'anagram', letters: 'OTAMTO', answer: 'TOMATO', n: 5 };
  const page = await open({ script: [[found(5, { title: 'Mix-up' })], anagram, [found(5, { title: 'Riddle' })], anagram] });
  for (let i = 0; i < 2; i++) {
    await add(page, 1);
    await page.waitForFunction((n) => window.asked.length === n, 2 * (i + 1));
    await finish(page);
  }
  await page.locator('.card').waitFor();
  assert.equal(await page.locator('#board .proved').count(), 1);
  assert.match(await page.locator('.card').innerText(), /read as number 5, but that box holds "Mix-up"/);
  await page.close();
});

test('once entered, the issue cannot be copied again by accident', async () => {
  const saved = { [`${ISSUE}/p5`]: { n: 5, title: 'Quiz', answer: 'MINE', state: 'proved', problems: [] } };
  const page = await open({ saved });
  await page.locator('[data-id=p5]').waitFor();
  await page.getByRole('button', { name: 'I have entered this issue' }).click();
  assert.equal(await page.locator('#copy').isDisabled(), true);
  await page.locator('#next').click();
  assert.equal(await page.locator('#issue').innerText(), 'Issue 1, 2027');
  assert.equal(await page.locator('#sent').isHidden(), true);
  await page.locator('#prev').click();
  await page.locator('#sent').waitFor();
  await page.close();
});

test('answers can still be typed and kept without Claude', async () => {
  const page = await open({ claude: false });
  await add(page, 1);
  await page.getByText('Claude cannot be reached from here').waitFor();
  await page.locator('#d-email').fill('jane@example.com');
  await page.locator('#d-email').blur();
  await page.reload();
  await page.locator('#details input').first().waitFor();
  assert.equal(await page.locator('#d-email').inputValue(), 'jane@example.com');
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('nothing is wider than a phone', async () => {
  const page = await open({ saved: { [`${ISSUE}/p5`]: { n: 5, title: 'A long puzzle title for a small screen', answer: 'SOMETHING QUITE LONG TO WRITE', how: 'How', state: 'unsure', problems: ['A problem'] } } });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.locator('.card').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
  await page.close();
});
