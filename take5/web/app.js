import { agreeNumber, entryPage, findPuzzles, issueFor, issueKey, mergeFound, solvePuzzle, stepIssue } from './reader.js';
import { bookmarklet } from './fill.js';
import { Words } from './solvers.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter((k) => k !== null && k !== undefined));
  return node;
};
const BOXES = 58;

// ---------------------------------------------------------------- saving
//
// Answers and details go in the reader's own private part of the page's
// database, so screenshots added on a phone turn up on a computer. Where there
// is no database (the page opened outside Claude), this browser keeps them.

const within = (promise, ms) => Promise.race([promise, new Promise((r) => setTimeout(r, ms, null))]);
const use = async (name) => {
  try {
    return (await window.claude?.use(name)) ?? null;
  } catch {
    return null;
  }
};

function browserStore() {
  const read = (key) => {
    try {
      return JSON.parse(localStorage.getItem(`take5:${key}`)) ?? {};
    } catch {
      return {};
    }
  };
  const write = (key, value) => {
    try {
      localStorage.setItem(`take5:${key}`, JSON.stringify(value));
    } catch {
      /* a full or blocked store only means it is not remembered */
    }
  };
  return {
    async details() {
      return read('details');
    },
    async saveDetails(d) {
      write('details', d);
    },
    watch(key, next) {
      next(Object.entries(read(key)));
      return () => {};
    },
    async save(key, id, value) {
      write(key, { ...read(key), [id]: value });
    },
    async remove(key, id) {
      const all = read(key);
      delete all[id];
      write(key, all);
    },
  };
}

function cloudStore(db, uid) {
  const mine = `data/users/${uid}`;
  const issue = (key) => db.collection(`${mine}/lists/${key}`);
  // One write at a time for each document, always ending on the newest value.
  const waiting = new Map();
  const write = (path, job) => {
    const last = waiting.get(path) ?? Promise.resolve();
    const next = last.catch(() => {}).then(job);
    waiting.set(path, next);
    return next;
  };
  return {
    async details() {
      const snap = await db.doc(`${mine}/details`).get();
      return snap.exists ? { ...snap.data() } : {};
    },
    saveDetails: (d) => write('details', () => db.doc(`${mine}/details`).set(d)),
    watch: (key, next, failed) =>
      issue(key).onSnapshot((snap) => next(snap.docs.map((d) => [d.id, d.data()])), failed),
    save: (key, id, value) => write(`${key}/${id}`, () => issue(key).doc(id).set(value)),
    remove: (key, id) => write(`${key}/${id}`, () => issue(key).doc(id).delete()),
  };
}

// ----------------------------------------------------------------- state

let store = null;
let sample = null; // the page's line to Claude, once it is up
const reachClaude = use('sample').then((s) => (sample = s));
let words = null;
let now = issueFor(new Date());
let puzzles = new Map(); // id -> saved puzzle
let sentAt = null;
let unwatch = () => {};
let details = {};
const pictures = new Map(); // `${issue key}/${id}` -> close-up, this visit only

const trouble = (text) => {
  $('trouble').textContent = text ?? '';
  $('trouble').hidden = !text;
};
const saveFailed = () => trouble('Your last change could not be saved. Check your connection, then make it again.');

// A right answer in the wrong box wins nothing, so doubt about the number
// outweighs any proof of the answer.
const status = (p) => (p.ok ? 'ok' : p.clash || !p.n ? 'unsure' : p.state);
const confirmed = (p) => ['ok', 'proved'].includes(status(p));
const LABEL = { ok: 'Checked by you', proved: 'Proved', likely: 'Likely', unsure: 'Look at this' };

function save(id, puzzle) {
  puzzles.set(id, puzzle);
  store.save(issueKey(now), id, puzzle).catch(saveFailed);
}

/** Puts a puzzle in its numbered box, without losing a better answer already there. */
function place(key, puzzle, picture) {
  const current = key === issueKey(now);
  const old = current && puzzle.n ? puzzles.get(`p${puzzle.n}`) : null;
  // The same puzzle read again keeps whichever answer is better. A different
  // puzzle claiming the same number means one of them was misread.
  if (old && old.title !== puzzle.title) {
    puzzle = { ...puzzle, n: null, clash: `it was read as number ${puzzle.n}, but that box holds "${old.title}"` };
  }
  const id = puzzle.n ? `p${puzzle.n}` : `x${crypto.randomUUID().slice(0, 8)}`;
  if (picture) pictures.set(`${key}/${id}`, picture);
  const rank = { ok: 3, proved: 2, likely: 1, unsure: 0 };
  if (puzzle.n && old && rank[status(old)] > rank[status(puzzle)]) return draw();
  if (current) {
    save(id, puzzle);
    draw();
  } else {
    store.save(key, id, puzzle).catch(saveFailed);
  }
}

// --------------------------------------------------------------- drawing

function drawIssue() {
  $('issue').textContent = `Issue ${now.issue}, ${now.year}`;
  const left = Math.ceil((now.closes.getTime() + 14 * 3600e3 - Date.now()) / 86400e3);
  const day = now.closes.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  $('closes').textContent = left < 0 ? `Entries closed on ${day}` : `Entries close on ${day}`;
  $('open').href = entryPage(now);
}

const byBox = () => [...puzzles].filter(([, p]) => p.n).sort((a, b) => a[1].n - b[1].n);

function draw() {
  const boxes = byBox();
  const answered = boxes.filter(([, p]) => p.answer);
  $('done').textContent = answered.length;

  const at = new Map(boxes.map(([, p]) => [p.n, p]));
  for (const cell of $('board').children) {
    const p = at.get(Number(cell.dataset.n));
    cell.className = p ? status(p) : '';
    cell.lastChild.textContent = !p ? '' : confirmed(p) ? '✓' : p.state === 'likely' ? '•' : '?';
    cell.setAttribute('aria-label', `Box ${cell.dataset.n}: ${p ? `${p.answer || 'no answer'}, ${LABEL[status(p)]}` : 'empty'}`);
  }

  drawCards();
  drawList(boxes);
  $('empty').hidden = puzzles.size > 0;
  $('sent').hidden = !sentAt;
  if (sentAt) $('sent').textContent = `You entered this issue on ${new Date(sentAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'long' })}. Only one online entry is allowed, so do not send it again.`;
  $('entered').textContent = sentAt ? 'I have not entered it after all' : 'I have entered this issue';
  $('copy').disabled = answered.length === 0 || Boolean(sentAt);
}

/** Keeps what is on screen, and the reader's typing, when other rows change. */
function reconcile(parent, items, build) {
  const have = new Map([...parent.children].map((c) => [c.dataset.id, c]));
  let after = null;
  for (const [id, p] of items) {
    const stamp = JSON.stringify(p);
    let node = have.get(id);
    have.delete(id);
    if (!node || (node.dataset.stamp !== stamp && !node.contains(document.activeElement))) {
      const fresh = build(id, p);
      fresh.dataset.id = id;
      fresh.dataset.stamp = stamp;
      node?.replaceWith(fresh);
      node = fresh;
    }
    if (node.previousElementSibling !== after || node.parentElement !== parent) after ? after.after(node) : parent.prepend(node);
    after = node;
  }
  for (const node of have.values()) node.remove();
}

function drawCards() {
  const todo = [...puzzles].filter(([, p]) => !confirmed(p)).sort((a, b) => (a[1].n ?? 99) - (b[1].n ?? 99));
  $('look').hidden = todo.length === 0;
  reconcile($('cards'), todo, card);
}

function card(id, p) {
  const picture = pictures.get(`${issueKey(now)}/${id}`);
  const answer = el('input', { value: p.answer, autocomplete: 'off', id: `a-${id}` });
  const num = el('input', { value: p.n ?? '', inputMode: 'numeric', autocomplete: 'off', id: `n-${id}` });
  const say = el('p', { className: 'fine' });
  const accept = el('button', {
    className: 'plain',
    type: 'button',
    textContent: 'Looks right',
    onclick: () => {
      const n = Number(num.value);
      if (!Number.isInteger(n) || n < 1 || n > BOXES) return void (say.textContent = `Type the competition number, from 1 to ${BOXES}.`);
      if (!answer.value.trim()) return void (say.textContent = 'Type an answer, or press "Leave it out".');
      const target = `p${n}`;
      if (target !== id && puzzles.has(target)) return void (say.textContent = `Box ${n} already has an answer. Change or remove that one first.`);
      accept.blur();
      settle(id, { ...p, n, answer: answer.value.trim(), ok: true, clash: '' });
    },
  });
  const drop = el('button', { className: 'plain', type: 'button', textContent: 'Leave it out', onclick: () => remove(id) });
  const why = [p.clash, ...(p.problems ?? [])].filter(Boolean);
  return el(
    'div',
    { className: `card${picture ? '' : ' nopic'}` },
    picture ? el('img', { src: picture, alt: `Screenshot of ${p.title}` }) : null,
    el(
      'div',
      {},
      el('h3', { textContent: [p.n ? `Box ${p.n}` : 'Which box?', p.title, p.prize].filter(Boolean).join(' · ') }),
      p.how ? el('p', { textContent: p.how }) : null,
      p.working ? el('p', { textContent: p.working }) : null,
      why.length ? el('ul', {}, ...why.map((t) => el('li', { textContent: t }))) : null,
      el('div', { className: 'ans' }, el('label', { className: 'num' }, 'Box', num), el('label', {}, 'Answer', answer), accept, drop),
      say,
    ),
  );
}

function settle(id, puzzle) {
  const target = `p${puzzle.n}`;
  if (target !== id) {
    const key = issueKey(now);
    pictures.set(`${key}/${target}`, pictures.get(`${key}/${id}`));
    puzzles.delete(id);
    store.remove(key, id).catch(saveFailed);
  }
  save(target, puzzle);
  draw();
}

function remove(id) {
  puzzles.delete(id);
  store.remove(issueKey(now), id).catch(saveFailed);
  document.activeElement?.blur();
  draw();
}

function drawList(boxes) {
  reconcile($('list'), boxes, (id, p) => {
    const input = el('input', { value: p.answer, autocomplete: 'off', id: `l-${id}`, ariaLabel: `Answer for box ${p.n}` });
    input.onchange = () => {
      const answer = input.value.trim();
      if (answer === p.answer) return;
      if (!answer) remove(id);
      else settle(id, { ...p, answer, ok: true });
    };
    input.onkeydown = (e) => e.key === 'Enter' && input.blur();
    return el('div', { className: `line ${status(p)}` }, el('b', { textContent: p.n }), input, el('small', { textContent: LABEL[status(p)] }));
  });
}

// --------------------------------------------------------------- reading

const PIXELS = 1.6e6;

async function cut(bitmap, box, margin) {
  const [l, t, r, b] = box.map((v, i) => Math.min(1000, Math.max(0, v + (i < 2 ? -margin : margin))) / 1000);
  const w = (r - l) * bitmap.width;
  const h = (b - t) * bitmap.height;
  // Small print is enlarged and big pages shrunk to what Claude can take in.
  const scale = Math.min(2, Math.sqrt(PIXELS / (w * h)));
  const canvas = el('canvas', { width: Math.round(w * scale), height: Math.round(h * scale) });
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, l * bitmap.width, t * bitmap.height, w, h, 0, 0, canvas.width, canvas.height);
  return new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('no picture'))), 'image/jpeg', 0.92));
}

const WHOLE = [0, 0, 1000, 1000];
const queue = []; // jobs not finished, in order
let total = 0;
let finished = 0;
let running = false;
let control = null;

const ask = (signal) => (prompt, images, { hard }) =>
  sample.json(prompt, { images, signal, modelTier: hard ? 'complex' : 'default', cache: false });

const STOPPERS = {
  rate_limited: 'Claude needs a rest: you have reached a usage limit for now. Your answers are saved. Press "Carry on" later.',
  not_granted: 'This page needs your permission to ask Claude. Press "Carry on" and choose Allow.',
  sampling_disabled: 'Claude is not available to this page on your account.',
  images_unavailable: 'This view cannot send pictures to Claude. Open the page at claude.ai or in the Claude app.',
  session_expired: 'Please sign in to Claude again, then press "Carry on".',
};

function drawWork(text) {
  $('work').hidden = total === 0;
  $('fill').style.width = `${total ? (100 * finished) / total : 0}%`;
  if (text) $('status').textContent = text;
  $('stop').hidden = !running;
  $('carry').hidden = running || queue.length === 0;
}

async function addPages(files) {
  const images = [...files].filter((f) => f.type.startsWith('image/'));
  if (images.length === 0) return trouble('Those are not pictures. Add screenshots or photos of the puzzle pages.');
  await within(Promise.all([reachClaude, started]), 12000);
  if (!sample || !words) return trouble('Claude cannot be reached from here, so puzzles cannot be read. Open this page at claude.ai or in the Claude app. You can still type answers in.');
  trouble(null);
  if (!running && queue.length === 0) finished = 0;
  // The files are kept, not the opened pictures: thirty open pages would be
  // too much for a phone.
  const batch = { key: issueKey(now), pages: images, found: [], left: images.length };
  images.forEach((_, index) => queue.push({ kind: 'page', batch, index }));
  total = finished + queue.length;
  run();
}

/** Puzzles split over two screenshots can only be joined once every page of the batch is in. */
function pageDone(batch, index, found) {
  batch.found[index] = found;
  if (--batch.left > 0) return;
  const jobs = mergeFound(batch.found);
  if (jobs.length === 0) trouble('No prize puzzles were found in those pictures. Check that the competition numbers can be seen.');
  for (const puzzle of jobs) queue.push({ kind: 'puzzle', batch, puzzle });
  total += jobs.length;
}

async function runPage({ batch, index }, askNow) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(batch.pages[index]);
  } catch {
    trouble(`${batch.pages[index].name} could not be opened, so it was skipped.`);
    return pageDone(batch, index, []);
  }
  const picture = await cut(bitmap, WHOLE, 0);
  bitmap.close();
  pageDone(batch, index, await findPuzzles(askNow, picture));
}

async function runPuzzle({ batch, puzzle }, askNow) {
  const close = [];
  const wide = [];
  for (const { image, box } of puzzle.parts.slice(0, 4)) {
    const bitmap = await createImageBitmap(batch.pages[image]);
    close.push(await cut(bitmap, box, 25));
    wide.push(await cut(bitmap, WHOLE, 0));
    bitmap.close();
  }
  const base = { title: puzzle.title, prize: puzzle.prize, at: Date.now(), ok: false };
  let result;
  try {
    result = await solvePuzzle(askNow, { title: puzzle.title, close, wide }, words);
  } catch (e) {
    if (!['invalid_json', 'empty_completion', 'refused', 'image_rejected'].includes(e?.code)) throw e;
    result = { n: null, prize: '', answer: '', state: 'unsure', problems: ['Claude could not read this one'], how: '', working: '', kind: puzzle.kind };
  }
  const { n, problem } = agreeNumber(puzzle.n, result.n);
  place(batch.key, { ...base, ...result, prize: puzzle.prize || result.prize, n: n && n <= BOXES ? n : null, clash: problem ?? '' }, URL.createObjectURL(close[0]));
}

async function run() {
  if (running) return drawWork();
  running = true;
  control = new AbortController();
  const askNow = ask(control.signal);
  let halted = null;
  const say = () => {
    const pages = queue.filter((j) => j.kind === 'page').length;
    drawWork(pages ? `Looking through your pages, ${pages} to go` : `Solving, ${queue.length} to go`);
  };
  const worker = async () => {
    for (;;) {
      const job = queue.find((j) => !j.busy);
      if (halted) return;
      if (!job) {
        // Another worker may be about to turn a page into puzzles.
        if (!queue.length) return;
        await new Promise((r) => setTimeout(r, 200));
        continue;
      }
      job.busy = true;
      say();
      try {
        await (job.kind === 'page' ? runPage : runPuzzle)(job, askNow);
        queue.splice(queue.indexOf(job), 1);
        finished++;
      } catch (e) {
        job.busy = false;
        const code = e?.code;
        if (code === 'cancelled') halted ??= 'Stopped.';
        else if (STOPPERS[code]) halted ??= STOPPERS[code];
        else if ((job.tries = (job.tries ?? 0) + 1) >= 2) {
          queue.splice(queue.indexOf(job), 1);
          finished++;
          if (job.kind === 'page') pageDone(job.batch, job.index, []);
          trouble(job.kind === 'page' ? 'One page could not be read. Add that screenshot again.' : `${job.puzzle.title}${job.puzzle.n ? ` (box ${job.puzzle.n})` : ''} could not be read. Add that screenshot again.`);
        } else {
          // Most likely a dropped connection. Stop and let the reader decide,
          // rather than keep asking.
          halted ??= 'The connection to Claude dropped. Press "Carry on" to continue.';
        }
        if (halted) return;
      }
      say();
    }
  };
  await Promise.all([worker(), worker()]);
  running = false;
  if (halted && halted !== 'Stopped.') trouble(halted);
  drawWork(halted ? `Paused, ${queue.length} to go` : 'All done');
}

// --------------------------------------------------------------- details

const STATES = ['NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'ACT', 'NT'].map((s) => `${s}, Australia`);
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString('en-AU', { month: 'long' }));
const FIELDS = [
  ['firstName', 'First name', { autocomplete: 'given-name' }],
  ['lastName', 'Last name', { autocomplete: 'family-name' }],
  ['birthMonth', 'Birth month', MONTHS],
  ['birthYear', 'Birth year', { inputMode: 'numeric', autocomplete: 'bday-year' }],
  ['gender', 'Gender', ['Female', 'Male', 'Non-binary', 'Prefer not to say']],
  ['email', 'Email', { type: 'email', autocomplete: 'email' }],
  ['phone', 'Phone', { type: 'tel', autocomplete: 'tel' }],
  ['address', 'Mailing address', { autocomplete: 'street-address' }],
  ['suburb', 'Suburb', { autocomplete: 'address-level2' }],
  ['state', 'State', STATES],
  ['postcode', 'Postcode', { inputMode: 'numeric', autocomplete: 'postal-code' }],
];

function drawDetails() {
  $('details').replaceChildren(
    ...FIELDS.map(([key, name, how]) => {
      const input = Array.isArray(how)
        ? el('select', {}, el('option', { value: '', textContent: 'Choose' }), ...how.map((v) => el('option', { value: v, textContent: v })))
        : el('input', how);
      input.id = `d-${key}`;
      input.value = details[key] ?? '';
      input.onchange = () => {
        details = { ...details, [key]: input.value.trim() };
        store.saveDetails(details).catch(saveFailed);
      };
      return el('label', {}, name, input);
    }),
  );
}

// --------------------------------------------------------------- sending

async function copyText(text, done) {
  $('manual').hidden = true;
  try {
    await navigator.clipboard.writeText(text);
    $('copied').textContent = done;
  } catch {
    $('manual').hidden = false;
    $('manual').value = text;
    $('manual').select();
    $('copied').textContent = 'Your browser did not allow copying. Select the text below and copy it yourself.';
  }
}

function copyEntry() {
  const answers = byBox().filter(([, p]) => p.answer).map(([, p]) => ({ n: p.n, answer: p.answer, prize: p.prize }));
  const missing = FIELDS.filter(([key]) => !details[key]).map(([, name]) => name.toLowerCase());
  const loose = byBox().filter(([, p]) => p.answer && !confirmed(p)).length;
  const notes = [`Copied ${answers.length} answer${answers.length === 1 ? '' : 's'}.`];
  if (loose) notes.push(`${loose} of them ${loose === 1 ? 'has' : 'have'} not been checked; a wrong one just does not win.`);
  if (missing.length) notes.push(`Not filled in above: ${missing.join(', ')}.`);
  copyText(JSON.stringify({ take5: 1, issue: `Take 5 Issue ${now.issue}, ${now.year}`, person: details, answers }), notes.join(' '));
}

// ----------------------------------------------------------------- start

function openIssue(next) {
  now = next;
  unwatch();
  puzzles = new Map();
  sentAt = null;
  drawIssue();
  draw();
  unwatch = store.watch(
    issueKey(now),
    (rows) => {
      puzzles = new Map(rows.filter(([id]) => id !== 'sent'));
      sentAt = rows.find(([id]) => id === 'sent')?.[1].at ?? null;
      draw();
    },
    () => trouble('Your saved answers cannot be reached. Reload the page to try again.'),
  );
}

async function start() {
  for (let n = 1; n <= BOXES; n++) {
    const cell = el('button', { type: 'button' }, el('span', { textContent: n }), document.createTextNode(''));
    cell.dataset.n = n;
    cell.onclick = () => {
      const row = document.querySelector(`[data-id="p${n}"]`);
      (row ?? $('drop')).scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
      row?.querySelector('input')?.focus({ preventScroll: true });
    };
    $('board').append(cell);
  }
  drawIssue();
  const href = bookmarklet();
  $('mark').href = href;
  $('mark').onclick = (e) => {
    e.preventDefault();
    $('copied').textContent = '';
    trouble(null);
    $('mark').textContent = 'Drag me to your bookmarks bar';
  };
  $('copymark').onclick = () => copyText(href, 'Copied the bookmark address.');
  $('pick').onclick = () => $('files').click();
  $('files').onchange = (e) => {
    addPages(e.target.files);
    e.target.value = '';
  };
  $('copy').onclick = copyEntry;
  $('stop').onclick = () => control?.abort();
  $('carry').onclick = () => {
    trouble(null);
    run();
  };
  $('entered').onclick = () => {
    const undo = Boolean(sentAt);
    sentAt = undo ? null : Date.now();
    (undo ? store.remove(issueKey(now), 'sent') : store.save(issueKey(now), 'sent', { at: sentAt })).catch(saveFailed);
    draw();
  };
  for (const type of ['dragover', 'dragleave', 'drop']) {
    addEventListener(type, (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      $('drop').classList.toggle('over', type === 'dragover');
      if (type === 'drop') addPages(e.dataTransfer.files);
    });
  }
  addEventListener('paste', (e) => {
    if (e.clipboardData?.files.length) {
      e.preventDefault();
      addPages(e.clipboardData.files);
    }
  });

  const [text, db, user] = await Promise.all([
    fetch('words.txt').then((r) => (r.ok ? r.text() : '')).catch(() => ''),
    within(use('db'), 12000),
    within(use('user'), 12000),
  ]);
  words = new Words(text.split('\n'));
  const uid = db && user ? await user.id().catch(() => null) : null;
  store = uid ? cloudStore(db, uid) : browserStore();
  details = await store.details().catch(() => ({}));
  drawDetails();
  $('prev').onclick = () => openIssue(stepIssue(now, -1));
  $('next').onclick = () => openIssue(stepIssue(now, 1));
  openIssue(now);
}

const started = start();
