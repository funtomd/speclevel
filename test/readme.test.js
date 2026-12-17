// The README is a contract with the reader: its sections in a fixed order, no unqualified
// adjective, every documented command a form the shipped table actually names, a released 0.5.0
// install path with no branch banner, a qualitative comparison that carries no benchmark
// figures or ranking promises, and badges that point at a workflow, a package and a license that exist.
//
// The command check imports `helpText()` from `src/cli.js` on purpose: the test reads the table
// the binary ships, not a second copy of it, so a renamed command fails here instead of drifting.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { helpText } from '../src/cli.js';
import { VAGUE_TERMS } from '../src/checker/intent.js';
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

// The two business pages that carry the split beside the README: the lane page states the review mode
// of each kind and the brief grammar, and the routes page keeps the word "lane" for the `kind` field
// alone.
const LANES = normalizeEol(
  readFileSync(new URL('../docs/business/02-lanes.md', import.meta.url), 'utf8'),
);
const ROUTES = normalizeEol(
  readFileSync(new URL('../docs/business/06-delivery-and-changes.md', import.meta.url), 'utf8'),
);
const BUSINESS_INDEX = normalizeEol(
  readFileSync(new URL('../docs/business/README.md', import.meta.url), 'utf8'),
);

// A page wrapped at eighty columns splits a sentence across lines, so a sentence check reads one
// flattened copy: a reflow must not fail it and a deleted phrase must.
function flat(text) {
  return text.replace(/\s+/g, ' ');
}

// The sections, in the order the README fixes. `Commands` is the one section the verb table adds:
// the table's own list is the README's list, so the section that carries it is fixed here beside
// the base headings.
const HEADINGS = [
  'Start here',
  'Why use speclevel',
  'How the approaches differ (qualitative; not a benchmark result)',
  'How to use it',
  'Commands',
  'Exit codes',
  'The worked example',
  'Docs and graphs',
  'Enable the pre-commit hook',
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

cases("the sections appear in the fixed order (+2)", {
  "the sections appear in the fixed order": () => {
    let previous = -1;
    for (const name of HEADINGS) {
      const marker = `\n## ${name}\n`;
      const index = README.indexOf(marker);
      assert.notEqual(index, -1, `README has no "## ${name}" section`);
      assert.ok(index > previous, `"## ${name}" is out of order`);
      previous = index;
    }
  },
  "no unquantified adjective appears": () => {
    for (const adjective of BANNED_ADJECTIVES) {
      const pattern = new RegExp(
        `(^|[^\\p{L}\\p{N}_-])${escapeRegExp(adjective)}(?![\\p{L}\\p{N}_-])`,
        'iu',
      );
      assert.ok(!pattern.test(README), `README uses the banned adjective "${adjective}"`);
    }
  },
  "every documented command is a form the shipped table names": () => {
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
  },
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

cases("every command the help text lists is documented with a form in the README (+2)", {
  "every command the help text lists is documented with a form in the README": () => {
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
  },
  "the README command list is the table's set, in the table's order": () => {
    const listed = [];
    for (const rawLine of section('Commands').split(/\r?\n/)) {
      const match = COMMAND_LINE.exec(rawLine.trim());
      if (match !== null && !match[1].startsWith('-')) {
        listed.push(match[1]);
      }
    }
    assert.deepEqual(listed, verbCommands(), 'the README command list is the table\'s verbs, in table order');
  },
  "no fenced command line calls the script by its path": () => {
    for (const block of fencedBlocks()) {
      for (const rawLine of block.split(/\r?\n/)) {
        const line = rawLine.trim();
        assert.ok(
          !SCRIPT_PATH_LINE.test(line),
          `README.md documents "${line}" as a command line, but the documented form is "speclevel"`,
        );
      }
    }
  },
});

cases("npx appears in a fenced block only as the one-off init (+2)", {
  "npx appears in a fenced block only as the one-off init": () => {
    for (const block of fencedBlocks()) {
      for (const rawLine of block.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (NPX_LINE.test(line)) {
          assert.equal(line, 'npx speclevel init', `README.md documents "${line}", but npx is for init only`);
        }
      }
    }
  },
  "the start-here path installs, inits, and shows the one confirmation question": () => {
    const start = section('Start here');
    const init = start.indexOf('speclevel init');
    assert.notEqual(init, -1, 'Start here omits init');
    const firstBlock = /```sh\r?\n([\s\S]*?)```/.exec(start);
    assert.notEqual(firstBlock, null, 'Start here has no fenced sh block');
    const firstCommand = firstBlock[1]
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line !== '');
    assert.ok(firstCommand.startsWith('npm i -g speclevel'), 'Start here does not open with the npm install');
    assert.ok(start.includes('ok? (or name another verb)'), 'Start here omits the one confirmation line');
    assert.match(flat(start), /creates nothing before the answer/i, 'Start here omits the create-nothing rule');
  },
  "the README states the released 0.5.0 path with no branch banner": () => {
    const start = section('Start here');
    assert.equal(PACKAGE.version, '0.5.0', `package.json is at ${PACKAGE.version}, expected 0.5.0`);
    assert.ok(start.includes('0.5.0'), 'Start here does not name the released 0.5.0');
    const banner = README.slice(0, README.indexOf('## Start here'));
    assert.ok(!/Branch status/i.test(banner), 'the README still carries a branch-status banner');
    assert.ok(!/not yet merged/i.test(flat(README)), 'the README still says the branch is not yet merged');
    assert.ok(!README.includes('funtomd/v8-runtime'), 'the README still names the release branch');
    assert.ok(!README.includes('a585232'), 'the README still pins a branch commit');
    assert.ok(!start.includes('git clone'), 'Start here still tells the reader to clone a branch');
    assert.ok(!README.includes('npm link'), 'README still offers npm link as an install path');
  },
});

// Requirement 14.7: the README names the gate command and says where the isolation rests on the
// command's text instead of on an agent field, so a reader of a harness without that pin is not
// promised more than he gets. One sentence names all three harnesses.
cases("the README names the gate command and where each harness keeps its isolation (+2)", {
  "the README names the gate command and where each harness keeps its isolation": () => {
    const start = section('Start here');
    assert.ok(start.includes('/speclevel-review'), 'the integration paragraph names the gate command');
    assert.ok(README.includes('run /speclevel-review'), 'the review verb line names the command too');
    assert.match(start, /opencode holds that isolation in the agent field/, 'opencode rests on a field');
    assert.match(start, /Claude Code in the command's own text/, 'Claude Code rests on the text');
    assert.match(start, /codex, which lists no command directory, in neither/, 'codex rests on neither');
  },
  "the worked example is linked": () => {
    assert.match(README, /\]\(examples\/todo-cli\/?\)/, 'README does not link to examples/todo-cli');
  },
  "the exit-code table carries 0, 1 and 2 with their meanings": () => {
    const table = section('Exit codes');
    for (const code of ['0', '1', '2']) {
      assert.match(table, new RegExp(`^\\|\\s*${code}\\s*\\|`, 'm'), `the exit-code table omits ${code}`);
    }
    assert.match(table, /did what was asked/i, 'exit 0 has no meaning');
    assert.match(table, /found a finding/i, 'exit 1 has no meaning');
    assert.match(table, /execution error/i, 'exit 2 has no meaning');
  },
});

cases("the hook is enabled with the documented command (+2)", {
  "the hook is enabled with the documented command": () => {
    assert.ok(
      README.includes('git config core.hooksPath .githooks'),
      'README omits "git config core.hooksPath .githooks"',
    );
  },
  "the badges point at a workflow, a package and a license that exist": () => {
    const slug = repositorySlug();
    const workflowUrl = `https://github.com/${slug}/actions/workflows/ci.yml`;
    assert.ok(existsSync(new URL('.github/workflows/ci.yml', REPO_ROOT)), 'the CI workflow file is missing');
    assert.match(WORKFLOW, /^name: CI$/m, 'the workflow behind the CI badge is not named "CI"');
    assert.ok(README.includes(`${workflowUrl}/badge.svg?branch=master`), 'the CI badge is not on master');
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
  },
  "the CI workflow only checks paths a clean checkout contains": () => {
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
  },
});

// The GitHub `owner/name` that package.json declares, which every badge URL is built from.
function repositorySlug() {
  const declared =
    typeof PACKAGE.repository === 'string' ? PACKAGE.repository : (PACKAGE.repository?.url ?? '');
  const match = /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?$/.exec(declared);
  assert.notEqual(match, null, 'package.json declares no GitHub repository');
  return match[1];
}

// The split's documentation: the README names the field and points at the page that decides it, the
// page states what one pass reviews and what a round records, and the change routes keep their own
// word.

cases("the README names the two kind values, the trigger table and the lane page (+2)", {
  "the README names the two kind values, the trigger table and the lane page": () => {
    assert.match(README, /`light` or `heavy`/, 'the README names neither value of the kind field');
    assert.match(flat(README), /trigger table/, 'the README does not name the trigger table');
    assert.match(
      README,
      /\[`?docs\/business\/02-lanes\.md`?\]\(docs\/business\/02-lanes\.md\)/,
      'the README does not link the lane page',
    );
  },
  "the README gives the change routes as routes, apart from the kind field": () => {
    assert.match(
      section('How to use it'),
      /one of three routes/,
      'the README does not call the change routes routes',
    );
    assert.ok(!/three (change )?lanes/.test(README), 'the README still calls the change routes lanes');
  },
  "the README gives the state report and the step command as the deterministic fallback": () => {
    const text = section('How to use it');
    assert.match(text, /state report/, 'the README names no state report');
    assert.match(text, /step command/, 'the README names no step command');
    assert.match(text, /call no model/, 'the README does not say the fallback calls no model');
  },
});

// Item 7 of the lifecycle cleanup: `record` is the one path a normal flow approves by, and
// `status approved` is described as the manual path for a review outside the ledger.
cases("the README states one path to approved and the manual one for a review outside the ledger (+2)", {
  "the README states one path to approved and the manual one for a review outside the ledger": () => {
    const text = flat(section('How to use it'));
    assert.match(text, /`speclevel record <name> --scope\s+<paths> --agreed-by <id>` copies the last review round/);
    assert.match(text, /`speclevel status\s+<name> approved` is the manual path for a review that lives outside the\s+ledger/);
    assert.match(text, /keeps the state the round found/);
  },
  "the lane page states both review modes and the one command line that loads them": () => {
    const text = flat(LANES);
    assert.match(
      text,
      /`kind: light`[^.]*one read-only pass over four inputs[^.]*its brief[^.]*its plan[^.]*the diff against the `branch`[^.]*previous rounds/,
      'the lane page does not give the light pass its four inputs',
    );
    assert.match(
      text,
      /`kind: heavy`[^.]*every artifact and every contract[^.]*never one pass per artifact/,
      'the lane page does not say the heavy pass is the same single pass',
    );
    assert.match(
      text,
      /`speclevel review <slug>` prints the same one line whatever the kind[^.]*`review <slug> · <artifact> · run \/speclevel-review <slug>`[^.]*the skill picks the mode from the `kind` field/,
      'the lane page does not say the command prints one line whatever the kind',
    );
  },
  "the lane page records the mode on the round as an optional field": () => {
    const text = flat(LANES);
    assert.match(text, /`mode light` or `mode heavy`/, 'the lane page names neither mode value');
    assert.match(text, /optional on a round/, 'the lane page does not call the mode optional');
    assert.match(text, /reports no finding/, 'the lane page does not say a round without a mode is valid');
  },
});

cases("the lane page carries the brief grammar the checker enforces (+2)", {
  "the lane page carries the brief grammar the checker enforces": () => {
    const text = flat(LANES);
    for (const heading of ['## Behaviour', '## Acceptance', '## Out of Scope', '## Verification', '## Diagnosis']) {
      assert.ok(LANES.includes(heading), `the lane page omits the heading "${heading}"`);
    }
    assert.match(text, /`State:/, 'the lane page does not show the brief state line');
    assert.ok(
      LANES.includes('Questions: none — <reason>.'),
      'the lane page does not show the no-questions line',
    );
    assert.match(text, /`GRILL_MISSING`/, 'the lane page names no finding for a missing question log');
    assert.match(text, /`_BlockedBy:`/, 'the lane page does not say where the plan line arrives');
    assert.match(text, /`blocked-frontier`/, 'the lane page does not name the unit the plan line waits on');
  },
  "the lane page names the diagnostic gate and links the worked example": () => {
    const text = flat(LANES);
    assert.match(text, /no failing command/, 'the lane page does not state the diagnostic gate');
    assert.match(text, /`BRIEF_DIAGNOSIS_MISSING`/, 'the lane page names no finding for a brief with no diagnosis');
    assert.match(text, /`BRIEF_DIAGNOSIS_PASSES`.*`BRIEF_DIAGNOSIS_NO_OUTPUT`/,
      'the lane page does not name the exit-0 and missing-output findings');
    assert.match(text, /reported as a warning/, 'the lane page does not say a warn finding leaves the exit at 0');
    assert.ok(
      LANES.includes('(../../examples/todo-cli/specs/fix-order/)'),
      'the lane page does not link the worked light example',
    );
  },
  "the routes page and its index row call the change routes routes": () => {
    assert.match(ROUTES, /^# 6\..*three change routes$/m, 'the routes page title still says lanes');
    assert.match(ROUTES, /^## 6\.4 .*three routes$/m, 'the routes section still says lanes');
    assert.ok(!/three (change )?lanes/.test(ROUTES), 'the routes page still calls the routes lanes');
    assert.ok(!/three (change )?lanes/.test(BUSINESS_INDEX), 'the index row still calls the routes lanes');
    assert.match(
      BUSINESS_INDEX,
      /\| \[06-delivery-and-changes\.md\]\(06-delivery-and-changes\.md\) \|[^|]*three routes/,
      'the index row for the routes page does not say routes',
    );
  },
});

// Requirement 5.3: the frozen list is the checker's own, imported rather than copied, so a term added
// there is refused here on the next run.
test('no vague term stands where a number or a command belongs', () => {
  const pages = {
    'README.md': README,
    'docs/business/02-lanes.md': LANES,
    'docs/business/06-delivery-and-changes.md': ROUTES,
  };
  assert.ok(VAGUE_TERMS.length > 0, 'the vague-term list is empty');
  for (const [name, text] of Object.entries(pages)) {
    for (const term of VAGUE_TERMS) {
      const pattern = new RegExp(
        `(^|[^\\p{L}\\p{N}_-])${escapeRegExp(term)}(?![\\p{L}\\p{N}_-])`,
        'iu',
      );
      assert.ok(!pattern.test(text), `${name} uses the vague term "${term}"`);
    }
  }
});

// The comparison is qualitative positioning, not a benchmark result: it explains how the
// orchestration emphasis differs, carries no figure or ranking promise, and points to the dated
// bench documents for measurements instead of quoting them.
const COMPARISON_HEADING = 'How the approaches differ (qualitative; not a benchmark result)';

// Figures, tables and verdicts the README must not carry: the numbers live in the dated bench
// documents and reports. Kept as targeted strings so commit hashes, versions and the skills count
// still pass.
const FORBIDDEN_FIGURES = [
  '208,689', '331,504', '37.05', '33.08', '86.50', '83.75',
  '90,808', '125,226', '45,613', '95,665', '72,268', '110,613',
  '4.94', '7.20', '2.17', '5.01', '5.05', '5.96', '12.16', '18.17',
  '42.50', '44.00', '40.50', '43.25', '2.75', '0.75', '1.25',
  '63/63', '77/77', '77 tests', '15/15', '6/6 reviewers', '3/3 cells',
  '±0.5', '1.5 points', 'judge noise', 'Blind judge', 'Blind quality',
  'tokens / minutes', 'spec / code / total', '18/18',
  'RESULTS-comparative-v11', 'RESULTS-blind-v11', 'PROTOCOL-v3', 'RESULTS-v3',
  'OpenSpec 2.4.0', '0.3.0', '0.3.2',
];

// Promise and ranking wording the README must not use: behaviour is described in present
// indicative, never as a promised outcome or a superiority claim.
const PROMISE_WORDS = [
  'faster', 'cheaper', 'better', 'superior', 'beats', 'outperform', 'outperforms',
  'proven', 'guarantee', 'guarantees', 'guaranteed', 'ensures', 'saves', 'saved',
];

function assertNoWord(text, words, where) {
  for (const word of words) {
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_-])${escapeRegExp(word)}(?![\\p{L}\\p{N}_-])`, 'iu');
    assert.ok(!pattern.test(text), `${where} uses the promise/ranking word "${word}"`);
  }
}

test('the comparison section is qualitative, names the three approaches and carries no ranking', () => {
  const raw = section(COMPARISON_HEADING);
  const text = flat(raw);
  for (const fact of [
    'not a benchmark result',
    'time of writing',
    'overlap and evolve',
    'linked bench documents and reports',
    'orchestration',
    'lanes and a trigger table',
    'proof parity',
    'scaffolded authoring',
    'autonomous `exec`',
    'worker and reviewer',
    'guards',
    'test-integrity',
    'criteria receipts',
    'scripted `flow`',
    'author, reviewer and worker roles',
    'human gate pause',
    'decision table',
    'one confirmation',
    'three execution modes',
    'Spec Kit 1.5.0',
    'template and command kit',
    'specify -> plan -> tasks -> implement',
    'OpenSpec',
    'change-proposal',
    'lighter orchestration',
    'established approaches',
    'different trade-offs',
    'RESULTS-*.md',
  ]) {
    assert.ok(text.includes(fact), `the comparison section omits "${fact}"`);
  }
  assert.ok(!/no (checks|automation)|lack(s|ing)? (checks|automation)/i.test(text), 'the comparison says a peer has no checks or automation');
  assert.ok(!/why we are better|superiority|ranked/i.test(text), 'the comparison carries a ranking verdict');
  assertNoWord(text, ['only', 'best', ...PROMISE_WORDS, 'should'], 'the comparison section');
  assert.ok(
    !raw.split('\n').some((line) => line.trim().startsWith('|')),
    'the qualitative comparison carries a numeric table',
  );
  assert.ok(!/\]\([^)]*(spec-bench|\.\.\/)/.test(raw), 'the comparison links to a sibling checkout');
});

test('the README carries no benchmark figures, percentage tables or judge-noise details', () => {
  for (const figure of FORBIDDEN_FIGURES) {
    assert.ok(!README.includes(figure), `README still quotes benchmark figure "${figure}"`);
  }
  for (const line of README.split('\n')) {
    if (line.trim().startsWith('|')) {
      assert.ok(
        !/(tokens?|minutes?|wall|%|blind)/i.test(line),
        `README still carries a benchmark table line: "${line.trim()}"`,
      );
    }
  }
  assertNoWord(README, PROMISE_WORDS, 'README');
  assert.ok(!/\bthe best\b/i.test(README), 'README uses "the best"');
});

test('every relative link and in-page anchor in the README resolves', () => {
  const root = fileURLToPath(REPO_ROOT);
  const slug = (heading) => heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-');
  const anchors = new Set(
    README.split('\n')
      .filter((line) => /^#{1,6}\s+/.test(line))
      .map((line) => slug(line.replace(/^#{1,6}\s+/, ''))),
  );
  const targets = [];
  for (const match of README.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
    targets.push(match[1]);
  }
  assert.ok(targets.length >= 10, 'README carries too few links to check');
  for (const target of targets) {
    if (/^https?:\/\//.test(target) || target.startsWith('mailto:')) {
      continue;
    }
    assert.ok(!target.startsWith('../'), `README links outside the repository: "${target}"`);
    if (target.startsWith('#')) {
      assert.ok(anchors.has(target.slice(1)), `README anchor "${target}" resolves to no heading`);
      continue;
    }
    const [file, anchor] = target.split('#');
    const resolved = path.join(root, file);
    assert.ok(existsSync(resolved), `README links to a missing path: "${target}"`);
    if (anchor !== undefined) {
      const body = file.endsWith('.md') ? normalizeEol(readFileSync(resolved, 'utf8')) : '';
      const fileAnchors = new Set(
        body.split('\n')
          .filter((line) => /^#{1,6}\s+/.test(line))
          .map((line) => slug(line.replace(/^#{1,6}\s+/, ''))),
      );
      assert.ok(fileAnchors.has(anchor), `README anchor "${target}" resolves to no heading`);
    }
  }
  for (const bench of ['docs/flow-bench.md', 'docs/flow-bench-results.md', 'docs/authoring-closure-bench.md']) {
    assert.ok(README.includes(`(${bench})`), `README omits the bench document link ${bench}`);
  }
});

// Task 11 of flow-harness: the flow adapter is documented in the README and linked from the index.
cases("the README names the execution modes, the flow boundary and the unchanged manual path (+2)", {
  "the README documents the execution modes and links their references": () => {
    const text = flat(section('How to use it'));
    assert.ok(text.includes('speclevel flow <spec>'), 'the README omits the flow command form');
    assert.ok(text.includes('never calls `ship`'), 'the README does not state the close boundary');
    assert.match(text, /manual path[^.]*is unchanged/, 'the README does not say the manual path is unchanged');
    for (const link of ['[docs/execution.md](docs/execution.md)', '[docs/business/10-orchestration.md](docs/business/10-orchestration.md)', '[docs/business/11-flow.md](docs/business/11-flow.md)']) {
      assert.ok(README.includes(link), `README omits the link ${link}`);
    }
    assert.ok(text.includes('fresh specialised implementer per task with the full approved specification guide'), 'the README omits the fresh implementer with the full guide');
    assert.ok(text.includes('No execution mode hands an authoring session to a worker'), 'the README omits the no-handoff rule');
  },
  "the README keeps the V12 routing and warning facts": () => {
    const all = flat(README);
    for (const fact of [
      'deterministic helper',
      'decision table',
      'bugfix',
      'asks nothing',
      'one targeted fix pass',
      'proof parity',
      'Nothing is created before the answer',
      'I agree with the specification',
      '"begin"',
    ]) {
      assert.ok(all.includes(fact), `README omits V12 fact "${fact}"`);
    }
  },
  "the business index links the flow page": () => {
    assert.match(
      BUSINESS_INDEX,
      /\| \[11-flow\.md\]\(11-flow\.md\) \|[^|]*flow/,
      'the business index has no flow page row',
    );
  },
});
