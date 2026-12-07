// The README is a contract with the reader: eight sections in a fixed order, no unquantified
// adjective, every documented command a form the shipped table actually names, and a measured
// comparison whose numbers can be checked against the artifact that produced them.
//
// The command check imports `helpText()` from `src/cli.js` on purpose: the test reads the table
// the binary ships, not a second copy of it, so a renamed command fails here instead of drifting.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { helpText } from '../src/cli.js';

const README = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const REVIEW = readFileSync(
  new URL('../examples/todo-cli/specs/todo-cli/review.md', import.meta.url),
  'utf8',
);

// The eight sections, in the order the task fixes.
const HEADINGS = [
  'What it is',
  'Quick start',
  'The specification',
  'Checking',
  'Exit codes',
  'The worked example',
  'Enabling the hook',
  'Measured',
];

// The adjectives the README must not use: each one promises an effect without a number behind it.
const BANNED_ADJECTIVES = ['blazing', 'super', 'production-ready', 'powerful', 'world-class', 'seamless'];

// A command line as the README documents it: the bare binary or the checkout invocation, then the
// command word this test resolves against `helpText()`.
const COMMAND_LINE = /^(?:node\s+bin\/speclevel\.js|speclevel)\s+(\S+)/;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// The body of one `## <name>` section: everything after its heading up to the next `## ` heading.
function section(name) {
  const marker = `\n## ${name}\n`;
  const start = README.indexOf(marker);
  assert.notEqual(start, -1, `README has no "## ${name}" section`);
  const body = README.slice(start + marker.length);
  const next = body.indexOf('\n## ');
  return next === -1 ? body : body.slice(0, next);
}

// Every fenced block body, in document order.
function fencedBlocks() {
  const blocks = [];
  const pattern = /```[a-zA-Z]*\r?\n([\s\S]*?)```/g;
  let match = pattern.exec(README);
  while (match !== null) {
    blocks.push(match[1]);
    match = pattern.exec(README);
  }
  return blocks;
}

test('the eight sections appear in the fixed order', () => {
  let previous = -1;
  for (const name of HEADINGS) {
    const marker = `\n## ${name}\n`;
    const index = README.indexOf(marker);
    assert.notEqual(index, -1, `README has no "## ${name}" section`);
    assert.ok(index > previous, `"## ${name}" is out of order`);
    previous = index;
  }
});

test('no unquantified adjective appears', () => {
  for (const adjective of BANNED_ADJECTIVES) {
    const pattern = new RegExp(
      `(^|[^\\p{L}\\p{N}_-])${escapeRegExp(adjective)}(?![\\p{L}\\p{N}_-])`,
      'iu',
    );
    assert.ok(!pattern.test(README), `README uses the banned adjective "${adjective}"`);
  }
});

test('every documented command is a form the shipped table names', () => {
  const help = helpText();
  const documented = [];
  for (const block of fencedBlocks()) {
    for (const rawLine of block.split(/\r?\n/)) {
      const line = rawLine.trim();
      const match = COMMAND_LINE.exec(line);
      if (match === null) {
        continue;
      }
      const word = match[1];
      if (word.startsWith('-')) {
        continue;
      }
      documented.push(word);
      assert.ok(
        help.includes(word),
        `README documents the command "${word}", which helpText() does not list`,
      );
    }
  }
  assert.ok(documented.length >= 3, 'README documents too few commands to check');
});

test('the quick start shows init, new and check with no step missing', () => {
  const quick = section('Quick start');
  const init = quick.indexOf('speclevel.js init');
  const created = quick.indexOf('speclevel.js new');
  const check = quick.indexOf('speclevel.js check');
  assert.ok(init !== -1, 'the quick start omits init');
  assert.ok(created !== -1, 'the quick start omits new');
  assert.ok(check !== -1, 'the quick start omits check');
  assert.ok(init < created && created < check, 'the quick start steps are out of order');
});

test('the worked example is linked', () => {
  assert.match(README, /\]\(examples\/todo-cli\/?\)/, 'README does not link to examples/todo-cli');
});

test('the exit-code table carries 0, 1 and 2 with their meanings', () => {
  const table = section('Exit codes');
  for (const code of ['0', '1', '2']) {
    assert.match(table, new RegExp(`^\\|\\s*${code}\\s*\\|`, 'm'), `the exit-code table omits ${code}`);
  }
  assert.match(table, /did what was asked/i, 'exit 0 has no meaning');
  assert.match(table, /found a finding/i, 'exit 1 has no meaning');
  assert.match(table, /execution error/i, 'exit 2 has no meaning');
});

test('the hook is enabled with the documented command', () => {
  assert.ok(
    README.includes('git config core.hooksPath .githooks'),
    'README omits "git config core.hooksPath .githooks"',
  );
});

test('the measured comparison quotes the numbers it recorded', () => {
  const measured = section('Measured');
  // The deterministic row: the summary the command prints and the wall-clock of the run.
  assert.match(measured, /1 specs, 0 critical, 48 warn, 1 info/, 'the deterministic summary line is missing');
  assert.match(measured, /\b0\.\d+\s*s\b/, 'the deterministic wall-clock is missing');
  // The two headline numbers: 0 critical for the checker, 1 blocker for the semantic round.
  assert.match(measured, /0 critical/, 'the checker\'s critical count is missing');
  assert.match(measured, /Round 1/, 'the semantic round number is missing');
  assert.match(measured, /CHANGES REQUESTED/, 'the semantic verdict is missing');
  assert.match(measured, /1 blocker/, 'the semantic blocker count is missing');
});

test('the semantic row is not a drift from the review it cites', () => {
  // The example's review.md is the artifact the measured semantic row points at; if the round
  // number, verdict or blocker count moves there, this test fails rather than the README lying.
  assert.match(REVIEW, /^## Round 1\b/m, 'review.md has no Round 1');
  assert.match(REVIEW, /\*\*Verdict: CHANGES REQUESTED\*\*/, 'Round 1 is not CHANGES REQUESTED');
  assert.match(REVIEW, /1 blocker/, 'Round 1 does not record 1 blocker');
});
