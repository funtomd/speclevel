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

// core.autocrlf=true on Windows: the index keeps LF and the checkout keeps CRLF, so a document
// read here must be normalised before any `$`-anchored pattern or exact heading match runs.
function normalizeEol(text) {
  return text.replace(/\r\n/g, '\n');
}

const README = normalizeEol(readFileSync(new URL('../README.md', import.meta.url), 'utf8'));
const REVIEW = normalizeEol(
  readFileSync(new URL('../examples/todo-cli/specs/todo-cli/review.md', import.meta.url), 'utf8'),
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

// A command line as the README documents it: the installed binary, `speclevel <command>`, which is
// exactly the form the skills and the managed block run. The capture is the command word this test
// resolves against `helpText()`. `npx` is a one-off way to run the first command and may appear in
// a fenced block only as `npx speclevel init`.
const COMMAND_LINE = /^speclevel\s+(\S+)/;

// The checkout script path, which no fenced command line may use: it is an internal detail.
const SCRIPT_PATH_LINE = /^node\s+bin\/speclevel\.js\b/;

// A fenced `npx` line, which is allowed for the first command only.
const NPX_LINE = /^npx\b/;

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

// The command words the shipped help text lists, read from its usage lines: "  speclevel status
// <name> <state>  Move ..." contributes `status`, and the two global forms start with a dash, so
// they are skipped. The reverse check below needs the same source of truth as the forward one.
function helpCommandWords() {
  const words = [];
  for (const line of helpText().split(/\r?\n/)) {
    const match = /^ {2}speclevel (\S+)/.exec(line);
    if (match !== null && !match[1].startsWith('-')) {
      words.push(match[1]);
    }
  }
  return words;
}

test('every command the help text lists is documented with a form in the README', () => {
  const documented = new Set();
  for (const block of fencedBlocks()) {
    for (const rawLine of block.split(/\r?\n/)) {
      const match = COMMAND_LINE.exec(rawLine.trim());
      if (match !== null && !match[1].startsWith('-')) {
        documented.add(match[1]);
      }
    }
  }
  const commands = helpCommandWords();
  assert.ok(commands.length >= 15, 'helpText() lists too few commands to check');
  for (const command of commands) {
    assert.ok(
      documented.has(command),
      `helpText() lists "${command}", but README.md documents no form of it`,
    );
  }
});

test('no fenced command line calls the script by its path', () => {
  for (const block of fencedBlocks()) {
    for (const rawLine of block.split(/\r?\n/)) {
      const line = rawLine.trim();
      assert.ok(
        !SCRIPT_PATH_LINE.test(line),
        `README.md documents "${line}" as a command line, but the documented form is "speclevel"`,
      );
    }
  }
});

test('npx appears in a fenced block only as the one-off init', () => {
  for (const block of fencedBlocks()) {
    for (const rawLine of block.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (NPX_LINE.test(line)) {
        assert.equal(line, 'npx speclevel init', `README.md documents "${line}", but npx is for init only`);
      }
    }
  }
});

test('the quick start shows init, new and check with no step missing', () => {
  const quick = section('Quick start');
  const init = quick.indexOf('speclevel init');
  const created = quick.indexOf('speclevel new');
  const check = quick.indexOf('speclevel check');
  assert.ok(init !== -1, 'the quick start omits init');
  assert.ok(created !== -1, 'the quick start omits new');
  assert.ok(check !== -1, 'the quick start omits check');
  assert.ok(init < created && created < check, 'the quick start steps are out of order');
});

// The skills call the binary by name, so the quick start has to install it before any command runs.
// This test pins the first fenced command to the install.
test('the quick start opens with the install', () => {
  const quick = section('Quick start');
  const block = /```sh\r?\n([\s\S]*?)```/.exec(quick);
  assert.notEqual(block, null, 'the quick start has no fenced sh block');
  const firstCommand = block[1]
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line !== '');
  assert.equal(
    firstCommand,
    'npm i -g speclevel',
    'the quick start does not open with "npm i -g speclevel"',
  );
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
  assert.match(measured, /1 specs, 0 critical, 49 warn, 1 info/, 'the deterministic summary line is missing');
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
