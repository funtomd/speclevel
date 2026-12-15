// The README is a contract with the reader: its sections in a fixed order, no unquantified
// adjective, every documented command a form the shipped table actually names, and badges that
// point at a workflow, a package and a license that exist.
//
// The command check imports `helpText()` from `src/cli.js` on purpose: the test reads the table
// the binary ships, not a second copy of it, so a renamed command fails here instead of drifting.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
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
// the table's own list is the README's list (Requirement 1.1), so the section that carries it is
// fixed here beside the base headings.
const HEADINGS = [
  'What it is',
  'Spec-driven development',
  'Why',
  'How it compares',
  'Quick start',
  'Commands',
  'The specification',
  'A lane is a data file',
  'A profile is a data file',
  'The exploration step',
  'Checking',
  'Migrating to 0.3',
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

cases("the fifteen sections appear in the fixed order (+2)", {
  "the fifteen sections appear in the fixed order": () => {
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

// Requirement 1.1: the README's command list is the table's set, in the table's order. The
// `## Commands` section is that list; the other blocks show the same verbs in the order their
// subject needs, so only this one is compared for order.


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
  "the quick start shows init, new and check with no step missing": () => {
  const quick = section('Quick start');
  const init = quick.indexOf('speclevel init');
  const created = quick.indexOf('speclevel new');
  const check = quick.indexOf('speclevel check');
  assert.ok(init !== -1, 'the quick start omits init');
  assert.ok(created !== -1, 'the quick start omits new');
  assert.ok(check !== -1, 'the quick start omits check');
  assert.ok(init < created && created < check, 'the quick start steps are out of order');
},
  "the quick start opens with the install": () => {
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
},
});


// The skills call the binary by name, so the quick start has to install it before any command runs.
// This test pins the first fenced command to the install.

// Requirement 14.7: the README names the gate command and says where the isolation rests on the
// command's text instead of on an agent field, so a reader of a harness without that pin is not
// promised more than he gets. One sentence names all three harnesses.
cases("the README names the gate command and where each harness keeps its isolation (+2)", {
  "the README names the gate command and where each harness keeps its isolation": () => {
  const quick = section('Quick start');
  assert.ok(quick.includes('/speclevel-review'), 'the integration paragraph names the gate command');
  assert.ok(README.includes('run /speclevel-review'), 'the review verb line names the command too');

  assert.match(quick, /opencode holds that isolation in the agent field/, 'opencode rests on a field');
  assert.match(quick, /Claude Code in the command's own text/, 'Claude Code rests on the text');
  assert.match(quick, /codex, which lists no command directory, in neither/, 'codex rests on neither');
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


// The reason the CI badge was red: the workflow checked a root that a clean checkout does not
// have. Every `bin/speclevel.js check <path> [--dir <root>]` the workflow runs must name something
// the repository itself ships, resolved against the project root the command is given.

// The split's documentation: the README names the field and points at the page that decides it, the
// page states what one pass reviews and what a round records, and the change routes keep their own
// word.

cases("the README names the two kind values, the trigger table and the lane page (+2)", {
  "the README names the two kind values, the trigger table and the lane page": () => {
  assert.match(README, /`light` or `heavy`/, 'the README names neither value of the kind field');
  assert.match(flat(README), /trigger table/, 'the README does not name the trigger table');
  assert.ok(
    README.includes('[`docs/business/02-lanes.md`](docs/business/02-lanes.md)'),
    'the README does not link the lane page',
  );
},
  "the README gives the change routes as routes, apart from the kind field": () => {
  assert.match(
    section('The specification'),
    /one of three routes/,
    'the README does not call the change routes routes',
  );
  assert.ok(!/three (change )?lanes/.test(README), 'the README still calls the change routes lanes');
},
  "the README gives the state report and the step command as the deterministic fallback": () => {
  const text = section('The specification');
  assert.match(text, /state report/, 'the README names no state report');
  assert.match(text, /step command/, 'the README names no step command');
  assert.match(text, /call no model/, 'the README does not say the fallback calls no model');
},
});



// Item 7 of the lifecycle cleanup: `record` is the one path a normal flow approves by, and
// `status approved` is described as the manual path for a review outside the ledger.
cases("the README states one path to approved and the manual one for a review outside the ledger (+2)", {
  "the README states one path to approved and the manual one for a review outside the ledger": () => {
  const text = flat(section('The specification'));
  assert.match(text, /`record <name> --scope <paths> --agreed-by <id>` copies the last review round/);
  assert.match(text, /`status <name> approved` is the manual path for a review that lives outside the ledger/);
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

// The comparison section is a record of scoped runs, not a pitch: every table names its run and
// artifact version, the two runs that were not repeated say so, and no promise language stands in.
test('the comparison section states its provenance and avoids promise language', () => {
  const text = flat(section('How it compares'));
  for (const fact of [
    'todo-angular',
    'bench/base` 2226056',
    '73e6629',
    'DeepSeek Flash in OpenCode',
    'PR #22',
    'd855697',
    'spec-bench/RESULTS-zero-rounds.md',
    '0.3.2-era artifacts and were not re-run',
    'were not repeated on the new ones',
    'snapshots of 0.3.6 (light change, bug fix) and 0.3.5 (refactor) and were not part of this run',
    'Light change (speclevel 0.3.6 snapshot)',
    'Bug fix (speclevel 0.3.6 snapshot)',
    "On 0.3.6, a light change cost $0.0232",
    "smaller only on the light-change cell (539 words against 557); on bug-fix our spec is smaller (476 words against OpenSpec's 673)",
    'speclevel (zero/boost re-run)',
    'Spec Kit 1.5.0 (v3r run)',
    'OpenSpec 2.4.0 (v3r run)',
    'not re-scored blind',
    'Fix rounds = `check` passes that report a finding after which the spec was edited; semantic review rounds are not counted here.',
    '$0.1975',
    '$0.1698',
    '$0.1392',
    '15.1 min',
    '17.8 min',
    '18.4 min',
    '10 497 / 22',
    '18 811 / 47',
    '6 361 / 21',
    '| Tool calls | 291 | 347 | 319 |',
    '| Tool errors | 0 | 0 | 0 |',
    '17 (8 firsts)',
    '26 (1)',
    '29 (3)',
    '26 (2)',
    '16 (9)',
    '30 (1)',
    '5/6 (one CHANGES, fix, SHIP)',
    'Gated cost (v3r 0.3.2 run; new build gated cost not measured)',
    '$0.2620',
    '$0.2171',
    '$0.1638',
    '$0.0232',
    '$0.0223',
    '$0.0225',
    '$0.0269',
    '$0.0247',
    '$0.0322',
    '$0.0342',
    '$0.0219',
    '$0.0292',
    '0.3.5 light-lane snapshot',
    '0.3.6 snapshot',
    'not a guarantee',
  ]) {
    assert.ok(text.includes(fact), `the comparison section omits "${fact}"`);
  }
  assert.ok(text.includes('What the measurements show:'), 'the comparison section omits the neutral facts heading');
  assert.ok(!text.includes('Why a person or an agent should reach for'), 'the old pitch heading remains');
  assert.ok(!/\bshould\b/i.test(text), 'the comparison section uses "should"');
  assert.ok(!/\bbest\b/i.test(text), 'the comparison section uses "best"');
  assert.ok(!/\bwe are\b/i.test(text), 'the comparison section makes a cross-run "we are" claim');
  assert.equal((text.match(/guarantee/gi) ?? []).length, 1, 'the comparison section uses "guarantee" outside the caveat');
});

// Task 11 of flow-harness: the flow adapter is documented in the README and linked from the index.
cases("the README names the flow command, its configuration, logs and unchanged manual path (+2)", {
  "the README documents the flow command form, flags and configuration keys": () => {
    const text = flat(section('The flow command'));
    assert.ok(text.includes('speclevel flow <slug>'), 'the README omits the flow command form');
    for (const flag of ['--source', '--source-file', '--source -', '--kind', '--branch', '--orchestration', '--specs-dir']) {
      assert.ok(text.includes(flag), `the README omits the flow flag ${flag}`);
    }
    assert.ok(text.includes('.speclevel/orchestration.json'), 'the README omits the orchestration configuration file');
    for (const key of ['roles.author', 'resumeCommand', '{session}', 'maxAttempts', 'warnings']) {
      assert.ok(text.includes(key), `the README omits the flow configuration key ${key}`);
    }
  },
  "the README names the flow logs, close boundary and unchanged manual path": () => {
    const text = flat(section('The flow command'));
    assert.ok(text.includes('.speclevel/runs/<runId>.jsonl'), 'the README omits the flow event log path');
    assert.match(text, /never calls `ship`/, 'the README does not state the close boundary');
    assert.match(text, /manual path[^.]*is unchanged/, 'the README does not say the manual path is unchanged');
  },
  "the business index links the flow page": () => {
    assert.match(
      BUSINESS_INDEX,
      /\| \[11-flow\.md\]\(11-flow\.md\) \|[^|]*flow/,
      'the business index has no flow page row',
    );
  },
});
