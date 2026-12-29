# Take 5 puzzle desk

A private web page that helps enter the prize puzzles in Take 5 magazine. There
is nothing to install and no API key: it runs as a Claude artifact.

1. Add screenshots of the puzzle pages.
2. Claude finds and reads each puzzle. Ordinary code then checks the reading.
3. A bookmark types the answers into the official form. You check it, tick the
   terms box and press ENTER.

## How an answer is checked

Claude copies each puzzle into plain data (`web/reader.js`). The solvers
(`web/solvers.js`) work on that data, so a misread shows up as a contradiction,
such as a word that is not in the grid. Claude is then told exactly what did not
add up and looks once more.

| Label | Meaning |
| --- | --- |
| Proved | The answer follows from the puzzle, and nothing else fits |
| Likely | Nothing contradicts it, but it cannot be proved (trivia, for example) |
| Look at this | Something is wrong, missing or unclear; the page says what |

The competition number is read twice, once on the whole page and once close up.
If the two differ, the page asks.

## The entry form

The form is embedded in the magazine's page from `eu-x.wayin.com`. The bookmark
(`web/fill.js`) opens the form by itself on the first press and fills it in on
the second. It compares the prize beside each puzzle with the prize on the form,
which catches a wrong issue. It never ticks the terms box or presses ENTER.

## The rules

From the official terms for Issue 39, 2026 to Issue 02, 2027, listed at
<https://www.aremedia.com.au/competitions>:

- "Only one online entry is accepted per person, per puzzle, per issue." The
  entry page itself says you can enter once online for each issue.
- Entrants must be 18 or over, and must have bought the issue or received it "as
  part of a subscription". Keep the receipt or cover as proof of purchase.
- You do not have to complete every puzzle.
- Entries for each issue close 32 days after it goes on sale.

Those terms say nothing about software-assisted entries. They do let the
promoter disqualify anyone who "tampers with the entry process", and the form
runs its own fraud check. Terms change, so read the current ones.

## What has not been tested

No real Take 5 page has been through this yet. Reading was tested blind on pages
made to look like magazine puzzles (`test/readings.json`).

## Working on it

`web/` is the whole page, with no build step. `words.txt` comes from the MIT
licensed `an-array-of-english-words`, plus a few Australian words.

```bash
npm install
npx playwright install chromium   # or set CHROMIUM to a browser you have
npm test
```
