// The bookmark, on a copy of how the official form behaves: boxes 1-33 are
// named Puzzle_N and the rest puzzle_N, and its drop-downs only take a mouse
// press and undo the choice if the box is left too soon.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { bookmarklet } from '../web/fill.js';

const PRIZES = { 4: 'Car', 21: '$100', 31: '$15,000' };
const box = (n) => {
  const name = `${n < 34 ? 'P' : 'p'}uzzle_${n}`;
  return `<label for="t${n}">${n}) ${PRIZES[n] ?? '$50'}</label><input id="t${n}" name="${name}">`;
};
const list = (name, options, chosen = '') =>
  `<input name="${name}" id="${name}" role="combobox" value="${chosen}"><div id="${name}_options_container">${options
    .map(([v, t]) => `<div role="option" data-value="${v}">${t}</div>`)
    .join('')}</div>`;
const FORM = `<!doctype html><form id="entries"><input type="hidden" name="email" value="x">
${['name_Firstname', 'name_Lastname', 'birth_month_year_Year', 'email', 'postal_address', 'postal_city', 'postal_code', 'phone'].map((n) => `<input name="${n}">`).join('')}
${list('birth_month_year_Month', [['', 'Month'], ['4', 'April'], ['5', 'May']])}
${list('gender', [['male', 'Male'], ['female', 'Female']], 'Female')}
${list('State_and_Country', [['NSW', 'NSW, Australia'], ['QLD', 'QLD, Australia']], 'NSW, Australia')}
${Array.from({ length: 58 }, (_, i) => box(i + 1)).join('')}
<input type="checkbox" id="terms" name="terms_and_conditions"><a id="enter">Enter</a></form>
<script>
window.sent = 0; enter.onclick = () => sent++;
for (const list of document.querySelectorAll('[id$=_options_container]')) {
  const input = document.getElementById(list.id.replace('_options_container', ''));
  let kept = input.value, settled = true;
  list.onmousedown = (e) => { input.value = e.target.textContent; settled = false; setTimeout(() => { kept = input.value; settled = true; }, 100); };
  input.onblur = () => { if (!settled) input.value = kept; };
}
</script>`;

const person = { firstName: 'Jane', lastName: 'Citizen', birthMonth: 'April', birthYear: '1975', gender: 'Male', email: 'jane@example.com', address: '12 Example St', suburb: 'Newtown', state: 'QLD, Australia', postcode: '4000', phone: '0400000000' };
const entry = (answers, who = person) => JSON.stringify({ take5: 1, issue: 'Take 5 Issue 52, 2026', person: who, answers });

let browser;
before(async () => (browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})));
after(() => browser?.close());

async function press(html, text) {
  const page = await browser.newPage();
  await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await page.goto('http://form.test/');
  await page.evaluate((href) => void (location.href = href), bookmarklet());
  if (text) {
    await page.locator('#t5-note textarea').fill(text);
    await page.locator('#t5-note', { hasText: 'Filled in' }).waitFor();
  }
  return page;
}
const value = (page, name) => page.locator(`input[name="${name}"]:not([type=hidden])`).inputValue();

test('every detail and answer lands in its own box, and nothing is sent', async () => {
  const page = await press(FORM, entry([{ n: 1, answer: 'FIRST', prize: '$50' }, { n: 31, answer: 'RESORT', prize: 'WIN $15,000' }, { n: 58, answer: "O'LAST", prize: '' }]));
  assert.deepEqual(await Promise.all(['Puzzle_1', 'Puzzle_31', 'puzzle_58', 'Puzzle_2'].map((n) => value(page, n))), ['FIRST', 'RESORT', "O'LAST", '']);
  assert.deepEqual(await Promise.all(['birth_month_year_Month', 'gender', 'State_and_Country', 'email', 'postal_code'].map((n) => value(page, n))), ['April', 'Male', 'QLD, Australia', 'jane@example.com', '4000']);
  assert.match(await page.locator('#t5-note').innerText(), /Filled in 3 answers.*press ENTER/s);
  assert.equal(await page.locator('#terms').isChecked(), false, 'accepting the terms is left to the entrant');
  assert.equal(await page.evaluate(() => window.sent), 0);
  await page.close();
});

test('prizes that do not match mean the wrong issue', async () => {
  const page = await press(FORM, entry([{ n: 21, answer: 'A', prize: '$50' }, { n: 31, answer: 'B', prize: '$50' }, { n: 5, answer: 'C', prize: '$20' }]));
  assert.match(await page.locator('#t5-note').innerText(), /STOP.*Do not submit/s);
  await page.close();
});

test('missing details are named', async () => {
  const page = await press(FORM, entry([{ n: 5, answer: 'C' }], { firstName: 'Jane' }));
  const note = await page.locator('#t5-note').innerText();
  assert.match(note, /Email is missing/);
  assert.doesNotMatch(note, /First name/);
  await page.close();
});

test("on the magazine's page, the first press opens the form by itself", async () => {
  const page = await press('<!doctype html><iframe src="https://eu-x.wayin.com/display/container/dc/abc?mode=adaptive"></iframe>');
  await page.waitForURL('https://eu-x.wayin.com/display/**');
  await page.close();
});

test('anywhere else it says so', async () => {
  const page = await press('<!doctype html><p>Hello</p>');
  assert.match(await page.locator('#t5-note').innerText(), /not a Take 5 entry form/);
  await page.close();
});
