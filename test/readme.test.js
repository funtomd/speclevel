// The README is a contract with the reader: its sections in a fixed order, no unquantified
// adjective, every documented command a form the shipped table actually names, and badges that
// point at a workflow, a package and a license that exist.
//
// The command check imports `helpText()` from `src/cli.js` on purpose: the test reads the table
// the binary ships, not a second copy of it, so a renamed command fails here instead of drifting.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { helpText } from '../src/cli.js';
import { verbCommands } from '../src/verbs.js';

// core.autocrlf=true on Windows: the index keeps LF and the checkout keeps CRLF, so a document
// read here must be normalised before any `$`-anchored pattern or exact heading match runs.
function normalizeEol(text) {
  return text.replace(/\r\n/g, '\n');
}

const README = normalizeEol(readFileSync(new URL('../README.md', import.meta.url), 'utf8'));
const PACKAGE = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const WORKFLOW = normalizeEol(
  readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8'),
);
const LICENSE = readFileSync(new URL('../LICENSE', import.meta.url), 'utf8');
const REPO_ROOT = new URL('../', import.meta.url);

// The sections, in the order the README fixes. `Commands` is the one section the verb table adds:
// the table's own list is the README's list (Requirement 1.1), so the section that carries it is
// fixed here beside the base headings.
const HEADINGS = [
  'What it is',
  'Why',
  'Quick start',
  'Commands',
  'The specification',
  'Checking',
  'Exit codes',
  'The worked example',
  'Enabling the hook',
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

test('the nine sections appear in the fixed order', () => {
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

// Requirement 1.1: the README's command list is the table's set, in the table's order. The
// `## Commands` section is that list; the other blocks show the same verbs in the order their
// subject needs, so only this one is compared for order.
test('the README command list is the table\'s set, in the table\'s order', () => {
  const listed = [];
  for (const rawLine of section('Commands').split(/\r?\n/)) {
    const match = COMMAND_LINE.exec(rawLine.trim());
    if (match !== null && !match[1].startsWith('-')) {
      listed.push(match[1]);
    }
  }
  assert.deepEqual(listed, verbCommands(), 'the README command list is the table\'s verbs, in table order');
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

// Requirement 14.7: the README names the gate command and says where the isolation rests on the
// command's text instead of on an agent field, so a reader of a harness without that pin is not
// promised more than he gets. One sentence names all three harnesses.
test('the README names the gate command and where each harness keeps its isolation', () => {
  const quick = section('Quick start');
  assert.ok(quick.includes('/speclevel-review'), 'the integration paragraph names the gate command');
  assert.ok(README.includes('run /speclevel-review'), 'the review verb line names the command too');

  assert.match(quick, /opencode holds that isolation in the agent field/, 'opencode rests on a field');
  assert.match(quick, /Claude Code in the command's own text/, 'Claude Code rests on the text');
  assert.match(quick, /codex, which lists no command directory, in neither/, 'codex rests on neither');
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

// The GitHub `owner/name` that package.json declares, which every badge URL is built from.
function repositorySlug() {
  const declared =
    typeof PACKAGE.repository === 'string' ? PACKAGE.repository : (PACKAGE.repository?.url ?? '');
  const match = /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?$/.exec(declared);
  assert.notEqual(match, null, 'package.json declares no GitHub repository');
  return match[1];
}

test('the badges point at a workflow, a package and a license that exist', () => {
  const slug = repositorySlug();
  const workflowUrl = `https://github.com/${slug}/actions/workflows/ci.yml`;
  assert.ok(existsSync(new URL('.github/workflows/ci.yml', REPO_ROOT)), 'the CI workflow file is missing');
  assert.match(WORKFLOW, /^name: CI$/m, 'the workflow behind the CI badge is not named "CI"');
  assert.ok(README.includes(`${workflowUrl}/badge.svg`), 'the CI badge image is not the workflow badge');
  assert.ok(README.includes(`href="${workflowUrl}"`), 'the CI badge does not link to the workflow');
  assert.ok(README.includes(`https://img.shields.io/npm/v/${PACKAGE.name}`), 'the npm version badge is missing');
  assert.ok(README.includes(`https://img.shields.io/node/v/${PACKAGE.name}`), 'the node version badge is missing');
  assert.equal(typeof PACKAGE.engines?.node, 'string', 'package.json declares no engines.node');
  assert.equal(PACKAGE.license, 'MIT', 'the license badge below says MIT');
  assert.match(LICENSE, /MIT License/, 'the LICENSE file is not the MIT License');
  assert.ok(
    README.includes(`https://img.shields.io/badge/license-${PACKAGE.license}-blue`),
    'the license badge is missing',
  );
});

// The reason the CI badge was red: the workflow checked a root that a clean checkout does not
// have. Every `bin/speclevel.js check <path> [--dir <root>]` the workflow runs must name something
// the repository itself ships, resolved against the project root the command is given.
test('the CI workflow only checks paths a clean checkout contains', () => {
  const targets = [];
  for (const line of WORKFLOW.split('\n')) {
    const match = /bin\/speclevel\.js\s+check\s+(\S+)/.exec(line);
    if (match !== null) {
      const root = /--dir\s+(\S+)/.exec(line);
      targets.push(root === null ? match[1] : `${root[1]}/${match[1]}`);
    }
  }
  assert.ok(targets.length >= 1, 'the workflow runs no check at all');
  for (const target of targets) {
    // Tracked, not merely present: a local `specs/` that git ignores exists on a developer's disk
    // and not in the runner's clean checkout, which is exactly the case this test guards.
    const tracked = execFileSync('git', ['ls-files', '--', target], {
      cwd: fileURLToPath(REPO_ROOT),
      encoding: 'utf8',
    });
    assert.notEqual(
      tracked.trim(),
      '',
      `the CI workflow checks "${target}", which a clean checkout does not contain`,
    );
  }
});
