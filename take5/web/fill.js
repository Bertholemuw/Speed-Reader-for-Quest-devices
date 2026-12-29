// Fills the official Take 5 entry form with answers copied from the Take 5 page.
//
// This runs inside the form's own page, as a bookmark. It never presses ENTER
// and never ticks the terms box: both are the entrant's to do.
//
// It is one self-contained function because it is turned into a bookmark by
// `bookmarklet()` below, so it cannot use anything defined outside itself.
export async function fillEntry(given) {
  const doc = document;
  const say = (lines, bad) => {
    doc.getElementById('t5-note')?.remove();
    const box = doc.createElement('div');
    box.id = 't5-note';
    box.setAttribute('role', 'status');
    box.style.cssText =
      'position:fixed;z-index:2147483647;left:12px;right:12px;top:12px;max-width:560px;margin:auto;padding:16px 18px;' +
      'font:16px/1.45 system-ui,sans-serif;color:#fff;border-radius:10px;box-shadow:0 6px 30px #0006;' +
      `max-height:70vh;overflow:auto;background:${bad ? '#9b1c1c' : '#14532d'}`;
    for (const line of lines) {
      const p = doc.createElement('p');
      p.style.cssText = 'margin:0 0 8px';
      p.textContent = line;
      box.append(p);
    }
    const close = doc.createElement('button');
    close.type = 'button';
    close.textContent = 'Close this note';
    close.style.cssText = 'font:inherit;padding:8px 14px;border:0;border-radius:6px;background:#fff;color:#111;cursor:pointer';
    close.onclick = () => box.remove();
    box.append(close);
    doc.body.append(box);
  };

  const form = doc.querySelector('form#entries');
  if (!form) {
    // The magazine's page shows the form in a frame that other pages cannot
    // reach into, so go to the form itself. The bookmark is pressed again there.
    const frame = [...doc.querySelectorAll('iframe')].find((f) => /wayin\.com\/display\//.test(f.src));
    if (frame) {
      location.href = frame.src;
      return { moved: true };
    }
    say(['This is not a Take 5 entry form. Open the entry page first, then press the bookmark.'], true);
    return {};
  }

  const parse = (t) => {
    try {
      const e = JSON.parse(t);
      return e?.take5 === 1 && Array.isArray(e.answers) ? e : null;
    } catch {
      return null;
    }
  };
  let entry = given ?? null;
  if (!entry) {
    // Browsers may refuse to hand over what was copied; then ask for a paste.
    try {
      entry = parse(await navigator.clipboard.readText());
    } catch {
      entry = null;
    }
  }
  if (!entry) {
    say(['Paste here what you copied with "Copy my entry":'], false);
    const box = doc.createElement('textarea');
    box.setAttribute('aria-label', 'Paste your entry');
    box.style.cssText = 'display:block;width:100%;height:70px;margin:0 0 10px;font:14px monospace;color:#111;background:#fff';
    doc.querySelector('#t5-note button').before(box);
    box.focus();
    entry = await new Promise((done) => {
      box.oninput = () => {
        const e = parse(box.value);
        if (e) done(e);
        else box.style.outline = '3px solid #fca5a5';
      };
    });
  }

  const problems = [];
  const byName = (name) =>
    [...form.querySelectorAll('input')].find((i) => i.name.toLowerCase() === name.toLowerCase() && i.type !== 'hidden');

  const setText = (name, value, what) => {
    const input = byName(name);
    if (!input) {
      problems.push(`${what}: the form has no such box.`);
      return false;
    }
    input.focus();
    // The form's own code listens for real input, so go through the browser's
    // setter and tell it, rather than only changing what is displayed.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    for (const type of ['input', 'change']) input.dispatchEvent(new Event(type, { bubbles: true }));
    input.blur();
    if (input.value !== value) problems.push(`${what}: the form changed "${value}" to "${input.value}".`);
    return true;
  };

  const choose = async (name, value, what) => {
    const input = byName(name);
    const list = doc.getElementById(`${name}_options_container`);
    const wanted = value.trim().toLowerCase();
    const option = [...(list?.querySelectorAll('[role=option]') ?? [])].find(
      (o) => o.dataset.value && [o.dataset.value, o.textContent].some((t) => t.trim().toLowerCase() === wanted),
    );
    if (!input || !option) {
      problems.push(`${what}: please choose "${value}" yourself.`);
      return;
    }
    // The list picks up a mouse press, not a click, and hands focus back to the
    // box a moment later. Leaving the box before then would undo the choice.
    input.focus();
    input.click();
    await new Promise((r) => setTimeout(r, 100));
    for (const type of ['mousedown', 'mouseup', 'click']) {
      option.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
    }
    await new Promise((r) => setTimeout(r, 250));
    if (input.value.trim() !== option.textContent.trim()) problems.push(`${what}: please choose "${value}" yourself.`);
  };

  const me = entry.person ?? {};
  const details = [
    ['name_Firstname', me.firstName, 'First name'],
    ['name_Lastname', me.lastName, 'Last name'],
    ['birth_month_year_Year', me.birthYear, 'Birth year'],
    ['email', me.email, 'Email'],
    ['postal_address', me.address, 'Mailing address'],
    ['postal_city', me.suburb, 'Suburb'],
    ['postal_code', me.postcode, 'Postcode'],
    ['phone', me.phone, 'Phone'],
  ];
  for (const [name, value, what] of details) {
    if (value) setText(name, String(value), what);
    else problems.push(`${what} is missing: please type it in.`);
  }
  for (const [name, value, what] of [
    ['birth_month_year_Month', me.birthMonth, 'Birth month'],
    ['gender', me.gender, 'Gender'],
    ['State_and_Country', me.state, 'State'],
  ]) {
    if (value) await choose(name, String(value), what);
    else problems.push(`${what} is missing: please choose it.`);
  }

  // Each box is labelled with its prize, e.g. "31) $15,000". Comparing that with
  // the prize printed beside the puzzle catches a wrong issue or a misread number.
  const plain = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const mismatched = [];
  let filled = 0;
  for (const { n, answer, prize } of entry.answers) {
    const input = byName(`puzzle_${n}`);
    const label = input && doc.querySelector(`label[for="${CSS.escape(input.id)}"]`)?.textContent.trim();
    if (!setText(`puzzle_${n}`, String(answer), `Puzzle ${n}`)) continue;
    filled++;
    const boxPrize = /\$\s?[\d,]+/.exec(label ?? '')?.[0];
    const myPrize = /\$\s?[\d,]+/.exec(prize ?? '')?.[0];
    if (boxPrize && myPrize && plain(boxPrize) !== plain(myPrize)) {
      mismatched.push(`${n} (form says ${boxPrize}, magazine says ${myPrize})`);
      input.style.outline = '3px solid #dc2626';
    }
  }
  window.scrollTo(0, 0);

  const lines = [`Filled in ${filled} answer${filled === 1 ? '' : 's'} for ${entry.issue}.`];
  const wrongIssue = mismatched.length >= 3 && mismatched.length > entry.answers.length / 4;
  if (wrongIssue) {
    lines.push(`STOP: the prizes on this form do not match your magazine. This is probably a different issue. Do not submit.`);
  }
  if (mismatched.length) lines.push(`Check these boxes, their prizes differ: ${mismatched.join('; ')}.`);
  if (problems.length) lines.push(...problems);
  if (!wrongIssue) lines.push('Read it through, tick the terms box, then press ENTER. You can only enter once.');
  say(lines, wrongIssue || problems.length > 0);
  return { filled, mismatched, problems };
}

/** The bookmark's address: the function above, ready to run on the form. */
export function bookmarklet() {
  const source = fillEntry
    .toString()
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\n\s*/g, '\n')
    .trim();
  return `javascript:${encodeURIComponent(`(${source})();void 0`)}`;
}
