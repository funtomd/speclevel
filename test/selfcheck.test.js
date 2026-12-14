// The four self-checks this unit settles, and the fifth that is the bundle's: the register `init`
// writes ships filled defaults a project can live with, a criterion that names a test is bound, a
// declaration is not prose, a draft is refused by the recording path, and a contract an `Inputs:` line
// names is printed.
//
// The first three are pure rules and are proved against their modules; the last two are the command
// boundary and are proved against a real scratch project, because what they promise is the exit code,
// the stream and the bytes the verb left behind.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../test-support/cli.js';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkPrinciples, parseRules } from '../src/checker/principles.js';
import { checkNormalForm } from '../src/checker/normform.js';
import { checkBriefBody, checkTaskBlock } from '../src/checker/prose.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');
const TEMPLATE = readFileSync(path.join(ROOT, 'assets', 'templates', 'principles.md'), 'utf8');

const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Test Owner',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test Owner',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

// The paragraph shapes the claim rule judges, one unit dated after the normal form's cut-off.
const UNIT = { name: 'demo', started: '2026-12-14' };

function codes(findings) {
  return findings.map((finding) => finding.code);
}

function claimsFor(text) {
  return checkNormalForm({ artifacts: [{ file: 'architecture.md', text }], unit: UNIT });
}

// ---------------------------------------------------------------------------------------------
// 1. The register `init` writes ships defaults a project can live with.
// ---------------------------------------------------------------------------------------------

// `init` copies the shipped template, so the template is the fixture. The six statements are filled
// defaults: an untouched copy is the project's own register, not an unfinished one, so no state
// reports it and no slot survives into a fresh project.
cases("the shipped register is six filled defaults and reports nothing at any state (+2)", {
  "the shipped register is six filled defaults and reports nothing at any state": () => {
  for (const status of ['draft', 'grilled', 'approved', 'in-progress', 'shipped']) {
    assert.deepEqual(
      codes(checkPrinciples({ text: TEMPLATE, file: 'principles.md', statuses: [status] })),
      [],
      `a ${status} specification reads clean on the shipped defaults`,
    );
  }
  assert.deepEqual(
    codes(checkPrinciples({ text: TEMPLATE, file: 'principles.md', statuses: [] })),
    [],
    'a run over no specification at all reports nothing either',
  );
  assert.deepEqual(codes(checkPrinciples({ text: TEMPLATE, file: 'principles.md' })), []);
},
  "the shipped register holds no angle-bracket slot and no placeholder marker": () => {
  const rules = parseRules(TEMPLATE);
  assert.equal(rules.length, 6, 'six rules, one per slot');
  for (const rule of rules) {
    assert.doesNotMatch(rule.statement, /<[^<>\n]+>/, `rule ${rule.number} carries a slot`);
    assert.doesNotMatch(
      rule.statement,
      /NEEDS CLARIFICATION|TBD|TODO|FIXME|\?\?\?/,
      `rule ${rule.number} carries a marker`,
    );
    assert.notEqual(rule.statement.trim(), '', `rule ${rule.number} states nothing`);
  }
  assert.match(TEMPLATE, /<!-- These are defaults; replace the ones this project decides differently/);
},
  "a project that edits a rule keeps the per-rule guarantee: a slot it writes is a finding": () => {
  const edited = TEMPLATE.replace(
    'every caller acts in one role, and the change keeps each role inside what it may do.',
    '<state who may act, and in which role>',
  );
  assert.notEqual(edited, TEMPLATE, 'the rule the test edits is the one the template carries');
  const line = parseRules(edited)[1].line;
  for (const status of ['draft', 'grilled', 'approved']) {
    const findings = checkPrinciples({ text: edited, file: 'principles.md', statuses: [status] });
    assert.deepEqual(codes(findings), ['PRINCIPLE_PLACEHOLDER'], status);
    assert.deepEqual(findings.map((finding) => finding.line), [line]);
  }
},
});



cases("a rule whose statement was deleted is a finding at its line (+2)", {
  "a rule whose statement was deleted is a finding at its line": () => {
  const deleted = TEMPLATE.replace(
    'the project adds a dependency only once it has agreed to keep it.',
    '',
  );
  const findings = checkPrinciples({ text: deleted, file: 'principles.md' });
  assert.deepEqual(codes(findings), ['PRINCIPLE_PLACEHOLDER']);
  assert.match(findings[0].message, /principle 1 \(Dependencies\) has no statement/);
},
  "quoting a template slot in a comment reports nothing": () => {
  const quoted = `<!-- the old slot was: <state this project's dependency rule> -->\n${TEMPLATE}`;

  assert.deepEqual(codes(checkPrinciples({ text: quoted, file: 'principles.md' })), []);
},
  "a fresh project built from the templates reports no PRINCIPLE finding": () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-register-'));
  try {
    const init = cli(dir, ['init']);
    assert.equal(init.status, 0, init.stderr);
    const created = cli(dir, ['new', 'demo']);
    assert.equal(created.status, 0, created.stderr);

    const checked = cli(dir, ['check', '--all', '--fail-on=none', '--json']);
    assert.equal(checked.status, 0, checked.stderr);
    const { report } = JSON.parse(checked.stdout.trim().split('\n').pop());
    const principles = [...report.global, ...report.checked.flatMap((entry) => entry.findings)]
      .filter((finding) => finding.code.startsWith('PRINCIPLE'));
    assert.deepEqual(principles, [], 'the shipped register is a filled register');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});


// The measurement item 4 answers: `PRINCIPLE_TEMPLATE_UNFILLED` greeted every new project. A project
// `init` and `new` built from the shipped templates reports no `PRINCIPLE_*` finding at all.

// ---------------------------------------------------------------------------------------------
// 2. A criterion that names a test is bound.
// ---------------------------------------------------------------------------------------------

cases("a closed set with a bare check reference is bound (+2)", {
  "a closed set with a bare check reference is bound": () => {
  const text = 'The queue emits `done` and `idle` - exactly these two events '
    + '(check: app/src/app/tasks.service.spec.ts > adds the task with priority).';

  // The measured defect: the reference names a file and a test, and the old reading of a span did not
  // recognise the bare form, so the rule demanded a `bound:` the criterion did not need.
  assert.deepEqual(codes(claimsFor(text)), []);
},
  "a closed set with a backticked check reference is bound": () => {
  const text = 'The queue emits `done` and `idle` - exactly these two events (check: `test/queue.test.js`).';
  const findings = claimsFor(text);

  // A backticked reference resolves against a tree this run does not provide, so the declaration rule
  // may speak; the claim rule itself is silent, which is what this test is about.
  assert.equal(codes(findings).includes('CLAIM_UNBOUND'), false);
},
  "a closed set with a bound declaration is bound": () => {
  const findings = claimsFor('The queue emits `done` and `idle` (bound: src/queue.js::emit).');

  // The declaration resolves against a tree the run did not provide; the claim rule itself is silent.
  assert.equal(codes(findings).includes('CLAIM_UNBOUND'), false);
},
});



cases("a closed set that names neither a test nor a module reports once, naming both forms (+2)", {
  "a closed set that names neither a test nor a module reports once, naming both forms": () => {
  const findings = claimsFor('The queue emits `done` and `idle` - exactly these two events.');
  const claim = findings.filter((finding) => finding.code === 'CLAIM_UNBOUND');

  assert.equal(claim.length, 1);
  assert.match(claim[0].message, /names neither a test nor a module that owns it/);
  assert.match(claim[0].message, /\(check: <test path>\) or \(bound: <path>\)/);
},
  "a task block reports a bare path in prose and not a path inside a declaration": () => {
  const block = [
    '- [ ] 1. Print the answer',
    '  - Files: `src/demo.js`',
    '  - Prints the answer (bound: src/x.ts).',
    '  - Also reads src/x.ts.',
  ].join('\n');
  const findings = checkTaskBlock(block);

  assert.deepEqual(findings.map((finding) => `${finding.code}@${finding.line}`), ['PROSE_PATH@4']);
  assert.match(findings[0].message, /path `src\/x\.ts` appears outside/);
},
  "a task block reports no path inside a check reference": () => {
  const block = [
    '- [ ] 1. Print the answer',
    '  - Files: `src/demo.js`',
    '  - Prints the answer (check: `test/x.test.js`).',
  ].join('\n');

  assert.deepEqual(checkTaskBlock(block), []);
},
});

// ---------------------------------------------------------------------------------------------
// 3. A declaration is not prose.
// ---------------------------------------------------------------------------------------------



cases("a brief reports a bare path and not the one inside a declaration (+2)", {
  "a brief reports a bare path and not the one inside a declaration": () => {
  const brief = [
    '## Behaviour',
    '',
    'Prints the answer (bound: src/x.ts) and reads src/y.ts.',
    '',
    '## Acceptance',
    '',
    '1. Prints `done` (check: `test/z.test.js`) and `idle` (bound: src/b.ts).',
  ].join('\n');
  const findings = checkBriefBody(brief);

  assert.deepEqual(findings.map((finding) => finding.code), ['PROSE_PATH']);
  assert.equal(findings[0].line, 3);
},
  "review --scope refuses a draft with the state refusal and writes nothing": () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/review.md', ROUND);
    const result = cli(dir, ['review', 'demo', '--scope', SCOPE, '--agreed-by', 'alex']);

    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(
      result.stderr,
      /^E_REVIEW_STATE: review demo: the status is "draft", earlier than "grilled"/,
    );
    assert.equal(status(dir), 'draft', 'the refused round wrote no field');
    assert.equal(read(dir, 'specs/demo/intent.md').includes('verdict:'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "review --scope on a grilled specification records the round and approves it": () => {
  const dir = project();
  try {
    const opened = cli(dir, ['review', 'demo']);
    assert.equal(opened.status, 0, opened.stderr);
    assert.equal(status(dir), 'grilled');

    write(dir, 'specs/demo/review.md', ROUND);
    const recorded = cli(dir, ['review', 'demo', '--scope', SCOPE, '--agreed-by', 'alex']);

    assert.equal(recorded.status, 0, recorded.stderr);
    assert.match(recorded.stdout, /round 1 \u00b7 verdict APPROVED .* status approved$/m);
    assert.equal(status(dir), 'approved');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// ---------------------------------------------------------------------------------------------
// 4 and 5. The command boundary: the recording path's state, and the bundle's contracts.
// ---------------------------------------------------------------------------------------------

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

const INTENT = `---
kind: heavy
status: draft
updated: 2026-12-13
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

Two visible behaviours behind one command.

## Non-Goals

Nothing beyond those behaviours.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).
2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: test/demo.test.js).
`;

// Task 1 names the contract on its `Inputs:` line, in the rooted spelling the measured task used; task 2
// names none, so one plan proves both halves of the bundle's contract section.
const TASKS = [
  '# Tasks: demo',
  '',
  '- [ ] 1. Print the answer',
  '  - Files: `src/demo.js`',
  '  - Outputs: `src/demo.js`',
  '  - Inputs: `specs/demo/contracts/core.md`',
  '  - The command prints the answer or the empty-input error.',
  '  - _Type: backend_',
  '  - _Requirements: 1.1_',
  '  - _Tests: yes_',
  '',
  '- [ ] 2. Print the empty-input error',
  '  - Files: `src/empty.js`',
  '  - Outputs: `src/empty.js`',
  '  - Inputs: none',
  '  - The command prints E_EMPTY for empty input.',
  '  - _Type: backend_',
  '  - _Requirements: 1.2_',
  '  - _Tests: yes_',
  '',
  '## Task Dependency Graph',
  '',
  '```json',
  '{"waves":[{"id":1,"tasks":[1,2]}]}',
  '```',
  '',
].join('\n');

const ARCHITECTURE = `# Architecture: demo

## Components

Two command modules.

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

const CONTRACT = `# Contract: core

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

const GRILL = `# Grill: demo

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

const ROUND = `# Review: demo

## Round 1 \u2014 2026-12-13 \u2014 speclevel-review

**Verdict: APPROVED** \u00b7 0 blockers

The specification is consistent; no blocker was found.
`;

const SCOPE = 'intent.md, architecture.md, contracts/core.md, tasks.md, grill.md, review.md';

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function write(dir, file, text) {
  const full = path.join(dir, ...file.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function read(dir, file) {
  return readFileSync(path.join(dir, ...file.split('/')), 'utf8').replace(/\r\n/g, '\n');
}

// A specification project on disk, the boundary every command below is judged at.
function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-selfcheck-'));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'core.autocrlf', 'false']);
  write(dir, 'principles.md', PRINCIPLES);
  write(dir, 'specs/demo/intent.md', INTENT);
  write(dir, 'specs/demo/tasks.md', TASKS);
  write(dir, 'specs/demo/architecture.md', ARCHITECTURE);
  write(dir, 'specs/demo/grill.md', GRILL);
  write(dir, 'specs/demo/contracts/core.md', CONTRACT);
  return dir;
}

function cli(dir, args) {
  const result = runCli([...args, '--dir', dir], {
    cwd: dir,
    env: { ...process.env, ...GIT_ENV, SPECLEVEL_OWNER: '' },
  });
  return result;
}

function status(dir) {
  return /^status:\s*(.*)$/m.exec(read(dir, 'specs/demo/intent.md'))?.[1] ?? null;
}



test('the start and claim bundles print the contract an Inputs line names, and name the held ones when none is', () => {
  const dir = project();
  try {
    assert.equal(cli(dir, ['review', 'demo']).status, 0);
    write(dir, 'specs/demo/review.md', ROUND);
    assert.equal(cli(dir, ['review', 'demo', '--scope', SCOPE, '--agreed-by', 'alex']).status, 0);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'author the specification']);

    const started = cli(dir, ['start', 'demo', '--branch', 'feature/demo']);
    assert.equal(started.status, 0, started.stdout + started.stderr);
    assert.match(started.stdout, /^## Contracts - specs\/demo\/contracts\/core\.md$/m, 'start prints the contract');
    assert.match(started.stdout, /One command that prints an answer\./, 'the contract body is the file');
    const note = 'no contract is named by this task; the specification holds contracts/core.md';
    assert.ok(started.stdout.includes(note), 'the task that names none names what the specification holds');

    const claimed = cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1']);
    assert.equal(claimed.status, 0, claimed.stderr);
    assert.match(claimed.stdout, /^## Contracts - specs\/demo\/contracts\/core\.md$/m, 'claim prints the contract');
    assert.match(claimed.stdout, /One command that prints an answer\./);

    const unbound = cli(dir, ['claim', 'demo', '2', '--owner', 'agent-1']);
    assert.equal(unbound.status, 0, unbound.stderr);
    const held = `## Contracts - specs/demo/contracts/\n\n${note}`;
    assert.ok(started.stdout.includes(held), 'start prints the heading over the held contracts');
    assert.ok(unbound.stdout.includes(held), 'claim prints the same two lines, byte for byte');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
