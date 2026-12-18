// `record` (specs/schema-profiles-explore/contracts/record.md): the one writer of the fields the
// merge gate reads.
//
// Every case builds a throwaway project and calls the command module. The four fields are copied
// from the last round of the ledger, never from a flag: a round that says APPROVED with blockers
// above zero is a contradiction, a round with no verdict line is bad, and a ledger whose last
// heading is not the highest numbered one is stale. Every refusal writes nothing and exits 2.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { run as recordRun } from '../../src/commands/record.js';
import { run as reviewRun } from '../../src/commands/review.js';
import { run as checkRun } from '../../src/commands/check.js';
import { run as startRun } from '../../src/commands/transition.js';
import { specDigest } from '../../src/spec-digest.js';
import { createTree } from '../../src/tree.js';

const TODAY = new Date().toISOString().slice(0, 10);

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function project(ledger, status = 'grilled') {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-record-'));
  write(
    dir,
    'specs/demo/intent.md',
    ['---', 'kind: heavy', `status: ${status}`, 'updated: 2026-12-01', 'revision: 1', '---', '', '# Intent: demo', '', 'The demo specification.', ''].join('\n'),
  );
  if (ledger !== null) {
    write(dir, 'specs/demo/review.md', ledger);
  }
  return dir;
}

function round(number, date, verdict, blockers) {
  return [
    `## Round ${number} \u2014 ${date} \u2014 speclevel-review on \`model\``,
    '',
    `**Verdict: ${verdict}** \u00b7 ${blockers} blockers \u00b7 2 non-blockers \u00b7 4.0 min`,
    '',
    'Everything below the verdict line is prose.',
    '',
  ].join('\n');
}

function ledgerOf(...rounds) {
  return rounds.join('\n');
}

async function record(dir, argv) {
  const printed = [];
  const code = await recordRun('record', argv, { dir, out: (text) => printed.push(text) });
  return { code, stdout: printed.join('') };
}

async function review(dir, argv) {
  const printed = [];
  const code = await reviewRun('review', argv, { dir, out: (text) => printed.push(text) });
  return { code, stdout: printed.join('') };
}

function intentText(dir) {
  return readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8');
}

// The block including both `---` lines, so a test can compare it byte for byte.
function block(text) {
  return text.slice(0, text.indexOf('\n---', 4) + 4);
}

function frontmatter(text) {
  const cut = text.indexOf('\n---', 4) + 4;
  const lines = text.slice(4, cut - 4).split('\n').filter((line) => line !== '');
  return Object.fromEntries(lines.map((line) => {
    const colon = line.indexOf(':');
    return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
  }));
}

cases("an approved round writes the five fields, records the scope and moves the status to approved (+2)", {
  "an approved round writes the five fields, records the scope and moves the status to approved": async () => {
  const dir = project(ledgerOf(round(1, '2026-12-08', 'CHANGES REQUESTED', 1), round(2, '2026-12-09', 'APPROVED', 0)));
  try {
    const result = await record(dir, ['demo', '--scope', 'intent.md, tasks.md, contracts/cli.md, review.md', '--agreed-by', 'alex']);
    assert.equal(result.code, 0);
    assert.equal(
      result.stdout,
      `record demo \u00b7 round 2 \u00b7 verdict APPROVED \u00b7 reviewed 2026-12-09 \u00b7 blockers 0 \u00b7 scope 4 path(s) \u00b7 status approved\n`,
    );

    const digest = specDigest({ dir: 'specs/demo', tree: createTree(dir) });
    const text = intentText(dir);
    assert.equal(
      block(text),
      [
        '---',
        'kind: heavy',
        'status: approved',
        `updated: ${TODAY}`,
        'revision: 1',
        'verdict: APPROVED',
        'reviewed: 2026-12-09',
        'reviewer: speclevel-review on `model`',
        'blockers: 0',
        'scope: intent.md, tasks.md, contracts/cli.md, review.md',
        `spec_digest: ${digest}`,
        'agreed_by: alex',
        'agreed_at: 2026-12-09',
        '---',
      ].join('\n'),
      'every other field survives byte for byte, the five joined the block and the approval carries its attestation',
    );
    assert.equal(text.slice(block(text).length), '\n\n# Intent: demo\n\nThe demo specification.\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the two later verdicts record the date and the count and leave the status exactly as it was": async () => {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'CHANGES REQUESTED', 2), round(2, '2026-12-10', 'BLOCKED', 1)));
  try {
    const result = await record(dir, ['demo', '--scope', 'intent.md, review.md']);
    assert.equal(result.code, 0);
    assert.equal(result.stdout.includes('status unchanged'), true);

    const fields = frontmatter(intentText(dir));
    assert.equal(fields.status, 'grilled', 'the status a review found is left where it was');
    assert.equal(fields.verdict, 'BLOCKED');
    assert.equal(fields.reviewed, '2026-12-10');
    assert.equal(fields.blockers, '1');
    assert.equal(fields.scope, 'intent.md, review.md');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an APPROVED that contradicts its own blocker count is a contradiction and writes nothing": async () => {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'APPROVED', 3)));
  try {
    const before = intentText(dir);
    await assert.rejects(
      record(dir, ['demo', '--scope', 'intent.md']),
      (error) => error.code === 'E_RECORD_CONTRADICTION' && error.exit === 2,
    );
    assert.equal(intentText(dir), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a last round with no verdict line is bad and writes nothing (+2)", {
  "a last round with no verdict line is bad and writes nothing": async () => {
  const dir = project(['## Round 1 \u2014 2026-12-09 \u2014 speclevel-review', '', 'Nothing judged.', ''].join('\n'));
  try {
    const before = intentText(dir);
    await assert.rejects(
      record(dir, ['demo', '--scope', 'intent.md']),
      (error) => error.code === 'E_RECORD_BAD_VERDICT' && error.exit === 2,
    );
    assert.equal(intentText(dir), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a ledger with no round and a ledger whose rounds are out of order are both refused": async () => {
  const empty = project('# Review\n\nNo round yet.\n');
  const stale = project(ledgerOf(round(2, '2026-12-09', 'APPROVED', 0), round(1, '2026-12-08', 'APPROVED', 0)));
  try {
    const emptyBefore = intentText(empty);
    await assert.rejects(
      record(empty, ['demo', '--scope', 'intent.md']),
      (error) => error.code === 'E_RECORD_NO_ROUND',
    );
    assert.equal(intentText(empty), emptyBefore);

    const staleBefore = intentText(stale);
    await assert.rejects(
      record(stale, ['demo', '--scope', 'intent.md']),
      (error) => error.code === 'E_RECORD_NOT_LAST',
    );
    assert.equal(intentText(stale), staleBefore);
  } finally {
    rmSync(empty, { recursive: true, force: true });
    rmSync(stale, { recursive: true, force: true });
  }
},
  "a round with no scope is refused with the flag it is missing": async () => {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'APPROVED', 0)));
  try {
    const before = intentText(dir);
    for (const argv of [['demo'], ['demo', '--scope', '  ,  ']]) {
      await assert.rejects(
        record(dir, argv),
        (error) => {
          assert.equal(error.code, 'E_RECORD_NO_SCOPE');
          assert.equal(error.exit, 2);
          assert.match(error.description, /no --scope was given; pass --scope/);
          return true;
        },
      );
      assert.equal(intentText(dir), before);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});


// The flag itself is the first thing to fix, and the message says so: a missing `--scope` is its own
// code, `E_RECORD_NO_SCOPE`, and the message names the flag to pass rather than a path to add.

// The two scope refusals are two facts, and the contract states both codes: the flag is missing, or
// the list is incomplete. Merging them would leave one of the two documented codes unraised.
cases("a missing --scope and an incomplete scope are two codes (+2)", {
  "a missing --scope and an incomplete scope are two codes": async () => {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'APPROVED', 0)));
  try {
    // One more implied path so a scope that names only the intent is genuinely incomplete: the review
    // ledger is never required, so intent.md alone would be a complete scope on the minimal project.
    write(dir, 'specs/demo/tasks.md', '# Plan\n');
    await assert.rejects(
      record(dir, ['demo']),
      (error) => error.code === 'E_RECORD_NO_SCOPE' && error.exit === 2,
    );
    await assert.rejects(
      record(dir, ['demo', '--scope', 'intent.md', ...ATTESTATION]),
      (error) => error.code === 'E_RECORD_SCOPE_NARROW' && error.exit === 2,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a slug no specification carries is E_SPEC_NOT_FOUND at exit 2": async () => {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'APPROVED', 0)));
  try {
    await assert.rejects(
      record(dir, ['ghost', '--scope', 'intent.md']),
      (error) => error.code === 'E_SPEC_NOT_FOUND' && error.exit === 2,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an approval with no --agreed-by is E_RECORD_NO_ATTESTATION and writes nothing": async () => {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'APPROVED', 0)));
  try {
    await refused(dir, ['demo', '--scope', 'intent.md'], 'E_RECORD_NO_ATTESTATION');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});


// The approval is earned by the same conditions `status <spec> approved` applies: a state the
// lifecycle allows, an `APPROVED` last round with zero blockers, and an attestor. A recorded
// approval that skipped one of them is the approval the checker refuses and `start` will not accept.
// Each case below also passes a scope that is genuinely narrow (`review.md` is missing), so the code
// it expects is the proof that the state refusal outranks the scope refusal: one round fixes both.
const ATTESTATION = ['--agreed-by', 'alex'];

async function refused(dir, argv, code) {
  const before = intentText(dir);
  await assert.rejects(
    record(dir, argv),
    (error) => error.code === code && error.exit === 2,
  );
  assert.equal(intentText(dir), before, 'a refusal writes nothing');
}


cases("an approval from draft is R_NOT_GRILLED even with an attestor, and writes nothing (+2)", {
  "an approval from draft is R_NOT_GRILLED even with an attestor, and writes nothing": async () => {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'APPROVED', 0)), 'draft');
  try {
    await refused(dir, ['demo', '--scope', 'intent.md', ...ATTESTATION], 'R_NOT_GRILLED');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an approval from a status outside the lifecycle is E_RECORD_STATE and writes nothing": async () => {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'APPROVED', 0)), 'mystery');
  try {
    await refused(dir, ['demo', '--scope', 'intent.md', ...ATTESTATION], 'E_RECORD_STATE');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an approved round recorded under way keeps in-progress and review --close then works": async () => {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'APPROVED', 0)), 'in-progress');
  try {
    const result = await record(dir, ['demo', '--scope', 'intent.md, review.md', ...ATTESTATION]);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /status unchanged$/m);

    const fields = frontmatter(intentText(dir));
    assert.equal(fields.status, 'in-progress');
    assert.equal(fields.verdict, 'APPROVED');
    assert.equal(fields.reviewed, '2026-12-09');
    assert.equal(fields.agreed_by, undefined, 'a record of work under way is no new approval');

    const closing = await review(dir, ['demo', '--close', '--owner', 'agent-2']);
    assert.equal(closing.code, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The guard that stops `record` writing fields into a unit whose status is not a lifecycle state at
// all: an approval moves nothing it cannot name, and it writes nothing.

// Item 4 of the lifecycle cleanup: a round recorded while the work is under way writes its fields
// and leaves the state alone, so `review --close` still finds the `in-progress` it requires.

// A state later than the work is left alone too: the round is recorded, the lifecycle does not move.
cases("an approved round from done records its fields and keeps done (+2)", {
  "an approved round from done records its fields and keeps done": async () => {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'APPROVED', 0)), 'done');
  try {
    const result = await record(dir, ['demo', '--scope', 'intent.md, review.md', ...ATTESTATION]);
    assert.equal(result.code, 0);

    const fields = frontmatter(intentText(dir));
    assert.equal(fields.status, 'done');
    assert.equal(fields.verdict, 'APPROVED');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a recorded approval passes check with no critical and start accepts it": async () => {
  const dir = greenProject();
  const scope = 'intent.md, architecture.md, contracts/core.md, tasks.md, grill.md, review.md, src/demo.js';
  try {
    const recorded = await record(dir, ['demo', '--scope', scope, ...ATTESTATION]);
    assert.equal(recorded.code, 0);

    const checked = await check(dir, ['specs/demo']);
    assert.equal(checked.code, 0, `check exits 0, got ${checked.code}`);
    assert.equal(checked.report.summary.critical, 0);

    const started = await start(dir, ['demo', '--branch', 'feature/demo']);
    assert.equal(started.code, 0);
    assert.match(started.stdout, /^demo: approved -> in-progress$/m);
    assert.match(intentText(dir), /^status: in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a scope that omits only task files nobody has written yet leaves check green": async () => {
  const dir = greenProject();
  // The pre-implementation round: `src/demo.js` is named by the tasks but does not exist, so a round
  // that read the artifacts it has is complete. Requiring the file would make the criterion
  // impossible by construction (`specs/schema-profiles-explore/measurements/spec-defect-scope-rule.md`).
  const scope = 'intent.md, architecture.md, contracts/core.md, tasks.md, grill.md, review.md';
  try {
    const recorded = await record(dir, ['demo', '--scope', scope, ...ATTESTATION]);
    assert.equal(recorded.code, 0);

    const checked = await check(dir, ['specs/demo']);
    const narrow = checked.report.checked[0].findings.filter((finding) => finding.code === 'RECORD_SCOPE_NARROW');
    assert.deepEqual(narrow, []);
    assert.equal(checked.report.summary.critical, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The integration proof the gate asked for: a specification the verb recorded is one `check` finds
// no critical in and one `start` accepts, which is what makes a recorded approval a valid approval.
const PRINCIPLES = `# Principles

1. **Visible behaviour** - a criterion states what a caller observes.
   Check: review Does the criterion name an observable effect?

2. **Announced steps** - a blocking step announces itself.
   Check: review Does the step print its start?

3. **Stated conditions** - every code names its condition.
   Check: review Does the code carry a condition?

4. **One root** - a specification lives in the specification root.
   Check: review Does the artifact live outside the root?

5. **One language** - the repository is written in English.
   Check: review Is the artifact in English?
`;

const GREEN_INTENT = `---
kind: heavy
status: grilled
updated: 2026-12-09
revision: 1
stage-intent: agent
stage-requirements: human
stage-clarify: agent
stage-design: agent
stage-contracts: agent
stage-tasks: agent
---

# Intent: demo

## Scope

One visible behaviour behind one command.

## Non-Goals

Nothing beyond that behaviour.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).
2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: test/demo.test.js).
`;

const GREEN_TASKS = `# Tasks: demo

- [ ] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - The command prints the answer or the empty-input error.
  - _Type: backend_
  - _Requirements: 1.1, 1.2_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":1,"tasks":[1]}]}
\`\`\`
`;

const GREEN_ARCHITECTURE = `# Architecture: demo

## Components

One command module.

## Data Model

No stored data.

## Error Model

One error code.

## CLI Surface

One command.

## Testing

The demo test.

The command is specified in \`contracts/core.md\`.
`;

const GREEN_CONTRACT = `# Contract: core

## Interface

One command that prints an answer.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| \`input\` | string | The text to answer |

## Outputs

The answer as one line.

## Errors

| Code | Condition |
| --- | --- |
| \`E_EMPTY\` | The input is empty |
`;

const GREEN_GRILL = `# Grill: demo

### Q1. What is printed?

**Answer.** The answer line.
**Change.** The command prints one line.

### Q2. What happens on empty input?

**Answer.** The empty-input code is printed.
**Change.** The error table gained the code.

### Q3. Where does the contract live?

**Answer.** Under the contracts directory.
**Change.** The architecture names the path.
`;

// A green heavy specification at `grilled`, with the approving round in its ledger: the state a
// real review leaves before the verb records it.
function greenProject() {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'APPROVED', 0)));
  write(dir, 'principles.md', PRINCIPLES);
  write(dir, 'specs/demo/intent.md', GREEN_INTENT);
  write(dir, 'specs/demo/tasks.md', GREEN_TASKS);
  write(dir, 'specs/demo/architecture.md', GREEN_ARCHITECTURE);
  write(dir, 'specs/demo/contracts/core.md', GREEN_CONTRACT);
  write(dir, 'specs/demo/grill.md', GREEN_GRILL);
  return dir;
}

async function check(dir, argv) {
  const printed = [];
  const code = await checkRun('check', argv, { dir, json: true, out: (text) => printed.push(text) });
  const events = printed.map((line) => JSON.parse(line));
  return { code, report: events[events.length - 1].report };
}

async function start(dir, argv) {
  const printed = [];
  const code = await startRun('start', argv, { dir, out: (text) => printed.push(text) });
  return { code, stdout: printed.join('') };
}



// Item G of the lifecycle cleanup: the file the task created after the round exists now, and it is
// still not a required read. The delta-only round below is the control: it is refused.
cases("a scope that covers the artifacts and contracts is accepted even after a task wrote its output (+2)", {
  "a scope that covers the artifacts and contracts is accepted even after a task wrote its output": async () => {
  const dir = greenProject();
  const scope = 'intent.md, architecture.md, contracts/core.md, tasks.md, grill.md, review.md';
  try {
    write(dir, 'src/demo.js', 'export const answer = 1;\n');

    const recorded = await record(dir, ['demo', '--scope', scope, ...ATTESTATION]);
    assert.equal(recorded.code, 0);
    assert.match(recorded.stdout, /scope 6 path\(s\)/);

    const checked = await check(dir, ['specs/demo']);
    const narrow = checked.report.checked[0].findings.filter((finding) => finding.code === 'RECORD_SCOPE_NARROW');
    assert.deepEqual(narrow, []);
    assert.equal(checked.report.summary.critical, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a scope that omits paths the specification implies is E_RECORD_SCOPE_NARROW and names them all": async () => {
  const dir = greenProject();
  try {
    const before = intentText(dir);
    await assert.rejects(
      record(dir, ['demo', '--scope', 'intent.md', ...ATTESTATION]),
      (error) => {
        assert.equal(error.code, 'E_RECORD_SCOPE_NARROW');
        assert.equal(error.exit, 2);
        for (const path of ['architecture.md', 'contracts/core.md', 'tasks.md', 'grill.md']) {
          assert.ok(error.description.includes(path), `the refusal omits ${path}`);
        }
        return true;
      },
    );
    assert.equal(intentText(dir), before, 'a narrow scope writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a round heading written with a hyphen is recorded, not refused for a missing date": async () => {
  const ledger = [
    '## Round 1 - 2026-12-09 - speclevel-review on `model`',
    '',
    '**Verdict: APPROVED** \u00b7 0 blockers',
    '',
  ].join('\n');
  const dir = project(ledger);
  try {
    const result = await record(dir, ['demo', '--scope', 'intent.md', ...ATTESTATION]);
    assert.equal(result.code, 0, result.stdout);
    assert.match(result.stdout, /reviewed 2026-12-09/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The defect this case exists for: the command used to record whatever scope it was given and exit
// 0, so a narrow round surfaced much later, as a `RECORD_SCOPE_NARROW` finding under `start`. The
// command now makes the checker's own comparison itself, before it writes, and names every missing
// path.


// The scope flag accepts every honest spelling of one set (the defect the speed-loop cell hit):
// project-root-relative paths, a comma list PowerShell split into separate argv entries, and a
// repeated flag all normalise to the same specification-relative set before the comparison.

const SCOPE = 'intent.md, architecture.md, contracts/core.md, tasks.md, grill.md, review.md';

cases("a project-root-relative --scope records the same set as the spec-relative one (+2)", {
  "a project-root-relative --scope records the same set as the spec-relative one": async () => {
  const dir = greenProject();
  try {
    const rootRelative = 'specs/demo/intent.md, specs/demo/architecture.md, specs/demo/contracts/core.md, specs/demo/tasks.md, specs/demo/grill.md, specs/demo/review.md';
    const result = await record(dir, ['demo', '--scope', rootRelative, ...ATTESTATION]);
    assert.equal(result.code, 0, result.stdout);
    assert.match(result.stdout, /scope 6 path\(s\)/);
    assert.equal(frontmatter(intentText(dir)).scope, SCOPE, 'the stored scope is the normalised spec-relative set');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an unquoted --scope split into separate arguments records every entry": async () => {
  const dir = greenProject();
  try {
    const split = ['intent.md', 'architecture.md', 'contracts/core.md', 'tasks.md', 'grill.md', 'review.md'];
    const result = await record(dir, ['demo', '--scope', ...split, ...ATTESTATION]);
    assert.equal(result.code, 0, result.stdout);
    assert.match(result.stdout, /scope 6 path\(s\)/);
    assert.equal(frontmatter(intentText(dir)).scope, SCOPE);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a repeated --scope accumulates into one set": async () => {
  const dir = greenProject();
  try {
    const result = await record(dir, [
      'demo',
      '--scope', 'intent.md',
      '--scope', 'architecture.md, contracts/core.md',
      '--scope', 'tasks.md', 'grill.md', 'review.md',
      ...ATTESTATION,
    ]);
    assert.equal(result.code, 0, result.stdout);
    assert.match(result.stdout, /scope 6 path\(s\)/);
    assert.equal(frontmatter(intentText(dir)).scope, SCOPE);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a split --scope that genuinely omits a path still refuses E_RECORD_SCOPE_NARROW (+2)", {
  "a split --scope that genuinely omits a path still refuses E_RECORD_SCOPE_NARROW": async () => {
  const dir = greenProject();
  try {
    const before = intentText(dir);
    await assert.rejects(
      record(dir, ['demo', '--scope', 'intent.md', 'architecture.md', ...ATTESTATION]),
      (error) => {
        assert.equal(error.code, 'E_RECORD_SCOPE_NARROW');
        assert.equal(error.exit, 2);
        for (const path of ['contracts/core.md', 'tasks.md', 'grill.md']) {
          assert.ok(error.description.includes(path), `the refusal omits ${path}`);
        }
        return true;
      },
    );
    assert.equal(intentText(dir), before, 'a narrow scope writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "record takes --scope repeated, inline, and with a space list on one flag": async () => {
  const dir = greenProject();
  try {
    const result = await record(dir, [
      'demo',
      '--scope', 'intent.md',
      '--scope', 'architecture.md, contracts/core.md',
      '--scope=tasks.md, grill.md',
      ...ATTESTATION,
    ]);
    assert.equal(result.code, 0, result.stdout);
    assert.equal(frontmatter(intentText(dir)).scope, SPELLED);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a spec-relative and a root-relative scope produce the same round": async () => {
  const specRelative = greenProject();
  const rootRelative = greenProject();
  try {
    const first = await record(specRelative, ['demo', '--scope', SPELLED, ...ATTESTATION]);
    const second = await record(rootRelative, [
      'demo',
      '--scope',
      'specs/demo/intent.md, specs/demo/architecture.md, specs/demo/contracts/core.md, specs/demo/tasks.md, specs/demo/grill.md',
      ...ATTESTATION,
    ]);
    assert.equal(first.code, 0, first.stdout);
    assert.equal(second.code, 0, second.stdout);
    assert.equal(second.stdout, first.stdout, 'the two spellings print the same round line');
    assert.equal(block(intentText(rootRelative)), block(intentText(specRelative)), 'and write the same fields');
  } finally {
    rmSync(specRelative, { recursive: true, force: true });
    rmSync(rootRelative, { recursive: true, force: true });
  }
},
});

// The measured defect: an agent names exactly the implied paths and still hears
// `E_RECORD_SCOPE_NARROW`, because the spelling it typed (absolute, quoted, backslashed, `./`,
// a list in one token) was never normalised before the comparison. Every honest spelling of the one
// set now records the same specification-relative scope.
const SPELLED = 'intent.md, architecture.md, contracts/core.md, tasks.md, grill.md';

const SPELLINGS = [
  ['an absolute Windows path', (dir) => ['intent.md', 'architecture.md', 'contracts/core.md', 'tasks.md', 'grill.md']
    .map((file) => path.join(dir, 'specs', 'demo', file))],
  ['a quoted path', () => ['"intent.md"', '"architecture.md"', '"contracts/core.md"', '"tasks.md"', '"grill.md"']],
  ['a backslash path', () => ['specs\\demo\\intent.md', 'specs\\demo\\architecture.md', 'specs\\demo\\contracts\\core.md', 'specs\\demo\\tasks.md', 'specs\\demo\\grill.md']],
  ['a ./ prefix', () => ['./specs/demo/intent.md', './specs/demo/architecture.md', './specs/demo/contracts/core.md', './specs/demo/tasks.md', './specs/demo/grill.md']],
  ['a comma list in one token', () => ['intent.md,architecture.md,contracts/core.md,tasks.md,grill.md']],
  ['a space list in one token', () => ['intent.md architecture.md contracts/core.md tasks.md grill.md']],
  ['a quoted list in one token', () => ['`intent.md, architecture.md, contracts/core.md, tasks.md, grill.md`']],
];

for (const [name, entries] of SPELLINGS) {
  test(`record takes --scope given as ${name}`, async () => {
    const dir = greenProject();
    try {
      const result = await record(dir, ['demo', '--scope', ...entries(dir), ...ATTESTATION]);
      assert.equal(result.code, 0, result.stdout);
      assert.match(result.stdout, /scope 5 path\(s\)/);
      assert.equal(frontmatter(intentText(dir)).scope, SPELLED, 'the stored scope is the normalised spec-relative set');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}


// The round a spelling produces is the round: the same files named spec-relative and root-relative
// give the same line, the same stored scope and the same frontmatter, so a reader cannot tell which
// one an agent typed.

cases("a spelling that still omits a path is E_RECORD_SCOPE_NARROW naming it (+1)", {
  "a spelling that still omits a path is E_RECORD_SCOPE_NARROW naming it": async () => {
  const dir = greenProject();
  try {
    await assert.rejects(
      record(dir, ['demo', '--scope', '"intent.md" "architecture.md" "contracts/core.md"', ...ATTESTATION]),
      (error) => {
        assert.equal(error.code, 'E_RECORD_SCOPE_NARROW');
        assert.ok(error.description.includes('tasks.md'), 'the refusal names the missing task plan');
        assert.ok(error.description.includes('grill.md'), 'the refusal names the missing grill log');
        return true;
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a quoted scope entry keeps the spaces of a specification directory name": async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-record-space-'));
  try {
    write(
      dir,
      'specs/my spec/intent.md',
      ['---', 'kind: heavy', 'status: grilled', 'updated: 2026-12-01', 'revision: 1', '---', '', '# Intent: demo', ''].join('\n'),
    );
    write(dir, 'specs/my spec/review.md', ledgerOf(round(1, '2026-12-09', 'APPROVED', 0)));

    const result = await record(dir, [
      'my spec',
      '--scope', '"specs/my spec/intent.md, specs/my spec/review.md"',
      ...ATTESTATION,
    ]);
    assert.equal(result.code, 0, result.stdout);
    assert.match(result.stdout, /scope 2 path\(s\)/);
    const text = readFileSync(path.join(dir, 'specs', 'my spec', 'intent.md'), 'utf8');
    assert.match(text, /^scope: intent\.md, review\.md$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The defect this case exists for: `scopePaths` split one token on whitespace, so a quoted entry
// was torn apart and a specification directory whose name holds a space could never be recorded.
