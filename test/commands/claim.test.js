// Proofs for `claim`, `done` and `release` (task 37): the three markers, the
// owner comment and the evidence record.
//
// Every case works in its own temporary git repository copied from one committed
// template, spawns the real binary against it, and removes the directory
// afterwards. A refusal case compares `tasks.md` and the evidence file before and
// after, because "nothing was written" is the promise, not an implementation
// detail.

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');

const TASKS = [
  '# Tasks: demo',
  '',
  '- [ ] 1. First task',
  '- [x] 2. Finished task',
  '- [ ] 3. [M] Manual step',
  '- [ ] 4. Second open task',
  '',
].join('\n');

// A fixed identity keeps a machine without a global git identity working.
const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Test Owner',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test Owner',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

let template;

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function makeTemplate() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-claim-template-'));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'core.autocrlf', 'false']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  mkdirSync(path.join(dir, 'specs', 'demo'), { recursive: true });
  writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), TASKS);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'initial']);
  return dir;
}

before(() => {
  template = makeTemplate();
});

after(() => {
  rmSync(template, { recursive: true, force: true });
});

// A copy of the template per case: committing in one case never leaks into another.
function withRepo(body) {
  const parent = mkdtempSync(path.join(tmpdir(), 'speclevel-claim-'));
  const dir = path.join(parent, 'repo');
  cpSync(template, dir, { recursive: true });
  try {
    body(dir);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
}

function cli(dir, args, env = {}) {
  const result = spawnSync(process.execPath, [CLI, ...args, '--dir', dir], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, SPECLEVEL_OWNER: '', ...env },
  });
  assert.equal(result.error, undefined, String(result.error));
  return result;
}

function claim(dir, task = '1', owner = 'agent-1') {
  return cli(dir, ['claim', 'demo', task, '--owner', owner]);
}

function read(dir, relative) {
  return readFileSync(path.join(dir, relative), 'utf8');
}

function tasksText(dir) {
  return read(dir, 'specs/demo/tasks.md');
}

function recordFile(dir, task) {
  return path.join(dir, 'specs', 'demo', 'evidence', `${task}.json`);
}

function evidenceExists(dir, task) {
  return existsSync(recordFile(dir, task));
}

function evidence(dir, task) {
  return JSON.parse(read(dir, `specs/demo/evidence/${task}.json`));
}

function head(dir) {
  return git(dir, ['rev-parse', 'HEAD']);
}

function touchedFiles(dir) {
  return git(dir, ['show', '--name-only', '--format=', 'HEAD'])
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .sort();
}

// The state a refusal must leave untouched: the commit, the task file and one
// evidence file. Read before and after the command under test.
function state(dir, task = '1') {
  const file = recordFile(dir, task);
  return {
    head: head(dir),
    text: tasksText(dir),
    record: existsSync(file) ? readFileSync(file, 'utf8') : null,
  };
}

function assertRefused(dir, result, code, exit, before, task = '1') {
  assert.equal(result.status, exit, result.stderr);
  assert.match(result.stderr, new RegExp(`^${code}: `, 'm'));
  assert.deepEqual(state(dir, task), before, 'a refusal wrote nothing');
}

function assertUnchanged(dir, result, stdout, before) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(resultLine(result.stdout), stdout);
  assert.deepEqual(state(dir), before, 'an unchanged answer wrote nothing');
}

// `claim` prints its result line and then the bundle `context` prints; the result line is the first.
function resultLine(stdout) {
  const end = stdout.indexOf('\n');
  return end === -1 ? stdout : stdout.slice(0, end + 1);
}

test('claim marks the task, appends the owner comment and opens the evidence record', () => {
  withRepo((dir) => {
    const initial = head(dir);
    const result = claim(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(resultLine(result.stdout), 'demo#1:   -> ~\n');
    assert.match(tasksText(dir), /^- \[~\] 1\. First task <!-- owner: agent-1 -->$/m);

    const record = evidence(dir, '1');
    assert.equal(record.task, '1');
    assert.equal(record.owner, 'agent-1');
    assert.equal(record.claimCommit, initial);
    assert.match(record.claimedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    assert.equal(record.doneAt, null);
    assert.deepEqual(record.files, []);

    assert.notEqual(head(dir), initial, 'claim created a commit');
    assert.deepEqual(touchedFiles(dir), ['specs/demo/evidence/1.json', 'specs/demo/tasks.md']);
    assert.equal(git(dir, ['status', '--porcelain']), '', 'the tree is clean after the commit');
  });
});

test('claiming twice by the same owner is unchanged and writes nothing', () => {
  withRepo((dir) => {
    assert.equal(claim(dir).status, 0);
    const before = state(dir);

    const second = claim(dir);

    assertUnchanged(dir, second, 'demo#1: ~ -> ~\n', before);
  });
});

test('claiming a task held by another owner is E_TASK_CLAIMED and changes nothing', () => {
  withRepo((dir) => {
    assert.equal(claim(dir, '1', 'agent-1').status, 0);
    const before = state(dir);

    assertRefused(dir, claim(dir, '1', 'agent-2'), 'E_TASK_CLAIMED', 1, before);
  });
});

test('claiming a done task is E_TASK_STATE and changes nothing', () => {
  withRepo((dir) => {
    const before = state(dir, '2');

    assertRefused(dir, claim(dir, '2'), 'E_TASK_STATE', 1, before, '2');
  });
});

test('claiming a manual task is E_TASK_MANUAL and changes nothing', () => {
  withRepo((dir) => {
    const before = state(dir, '3');

    assertRefused(dir, claim(dir, '3'), 'E_TASK_MANUAL', 1, before, '3');
  });
});

test('claiming without an owner is E_NO_OWNER, exit 2', () => {
  withRepo((dir) => {
    const before = state(dir);

    assertRefused(dir, cli(dir, ['claim', 'demo', '1']), 'E_NO_OWNER', 2, before);
    assert.equal(evidenceExists(dir, '1'), false);
  });
});

// Item 2 of the lifecycle cleanup: `done` acts as the owner its own claim recorded, so one claim is
// one flag. An explicit flag still wins, and a task no claim ever wrote keeps the refusal.
test('done without --owner uses the owner the claim recorded', () => {
  withRepo((dir) => {
    assert.equal(claim(dir, '1', 'agent-1').status, 0);

    const result = cli(dir, ['done', 'demo', '1']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'demo#1: ~ -> x\n');
    assert.equal(evidence(dir, '1').owner, 'agent-1');
    assert.match(tasksText(dir), /^- \[x\] 1\. First task$/m);
  });
});

test('done on a task no claim recorded still refuses E_NO_OWNER', () => {
  withRepo((dir) => {
    // A `[~]` line written by hand carries an owner comment but no evidence record to inherit.
    writeFileSync(
      path.join(dir, 'specs', 'demo', 'tasks.md'),
      tasksText(dir).replace('- [ ] 1. First task', '- [~] 1. First task <!-- owner: agent-1 -->'),
    );
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'claimed by hand']);
    const before = state(dir);

    assertRefused(dir, cli(dir, ['done', 'demo', '1']), 'E_NO_OWNER', 2, before);
  });
});

test('an unknown task is E_TASK_NOT_FOUND, exit 2', () => {
  withRepo((dir) => {
    const before = state(dir, '99');

    assertRefused(dir, claim(dir, '99'), 'E_TASK_NOT_FOUND', 2, before, '99');
  });
});

test('claiming a heavy specification earlier than in-progress is E_NOT_STARTED', () => {
  withRepo((dir) => {
    const intent = path.join(dir, 'specs', 'demo', 'intent.md');
    writeFileSync(intent, '---\nstatus: approved\nupdated: 2026-12-12\n---\n');
    const before = state(dir);

    assertRefused(dir, claim(dir), 'E_NOT_STARTED', 1, before);
    assert.equal(evidenceExists(dir, '1'), false);

    // The same claim is allowed once the branch is recorded: the refusal is the status's, not the
    // fixture's.
    writeFileSync(intent, '---\nstatus: in-progress\nbranch: feature/demo\nstarted: 2026-12-12\n'
      + 'updated: 2026-12-12\n---\n');
    const started = claim(dir);
    assert.equal(started.status, 0, started.stderr);
    assert.match(tasksText(dir), /^- \[~\] 1\. First task <!-- owner: agent-1 -->$/m);
  });
});

test('an unknown specification is E_SPEC_NOT_FOUND, exit 2', () => {
  withRepo((dir) => {
    const before = state(dir);

    assertRefused(dir, cli(dir, ['claim', 'absent', '1', '--owner', 'agent-1']), 'E_SPEC_NOT_FOUND', 2, before);
  });
});

// The cleanup gate's item C: a claim is a bookkeeping act that commits its own marker and evidence —
// it never refuses because something else in the tree is uncommitted, and it never commits that work.
test('an edit to tasks.md does not refuse the claim', () => {
  withRepo((dir) => {
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), `${tasksText(dir)}An authoring note.\n`);

    const result = claim(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.match(tasksText(dir), /^- \[~\] 1\. First task <!-- owner: agent-1 -->$/m);
    assert.deepEqual(touchedFiles(dir), ['specs/demo/evidence/1.json', 'specs/demo/tasks.md']);
    assert.equal(evidence(dir, '1').owner, 'agent-1');
  });
});

// A path inside the specification that is not the marker belongs to nobody's claim: it is left
// exactly as it was, uncommitted, and it is never a reason to refuse.
test('a dirty path inside the specification that is not the marker is left uncommitted', () => {
  withRepo((dir) => {
    writeFileSync(path.join(dir, 'specs', 'demo', 'design.md'), '# Design\n');
    writeFileSync(path.join(dir, 'specs', 'demo', 'contracts.md'), 'a contract\n');

    const result = claim(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(touchedFiles(dir), ['specs/demo/evidence/1.json', 'specs/demo/tasks.md']);
    assert.match(
      git(dir, ['status', '--porcelain', '--', 'specs/demo/design.md', 'specs/demo/contracts.md']),
      /design\.md/,
      'the specification file the claim did not write stays where it was',
    );
    assert.match(git(dir, ['status', '--porcelain', '--', 'specs/demo/contracts.md']), /contracts\.md/);
  });
});

// The same rule for a path that is not even inside the specification: the benchmark hit `E_DIRTY`
// three times in one cell on `.claude/` and two application sources, and none of them is the claim's
// business.
test('a dirty path outside the specification does not refuse the claim', () => {
  withRepo((dir) => {
    writeFileSync(path.join(dir, 'outside.txt'), 'unrelated work\n');
    const beforeCommits = head(dir);

    const result = claim(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.match(tasksText(dir), /^- \[~\] 1\. First task <!-- owner: agent-1 -->$/m);
    assert.equal(evidence(dir, '1').owner, 'agent-1');
    assert.notEqual(head(dir), beforeCommits, 'the marker commit landed');
    assert.deepEqual(touchedFiles(dir), ['specs/demo/evidence/1.json', 'specs/demo/tasks.md']);
    assert.match(git(dir, ['status', '--porcelain', '--', 'outside.txt']), /outside\.txt/,
      'the unrelated path is left exactly as it was, committed by nobody');
  });
});

test('an unrelated edit to tasks.md refuses done and release alike', () => {
  withRepo((dir) => {
    assert.equal(claim(dir).status, 0);
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), `${tasksText(dir)}An unrelated note.\n`);
    const before = state(dir);

    assertRefused(dir, cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']), 'E_DIRTY', 1, before);
    assertRefused(dir, cli(dir, ['release', 'demo', '1', '--owner', 'agent-1']), 'E_DIRTY', 1, before);
  });
});

test('claim --no-commit then done succeeds and records the work that is still uncommitted', () => {
  withRepo((dir) => {
    const initial = head(dir);
    const claimed = cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1', '--no-commit']);
    assert.equal(claimed.status, 0, claimed.stderr);
    // The record names what the task changed, whether it was committed or not — and only that: the
    // marker, the state line and the evidence file are bookkeeping, not changed paths.
    mkdirSync(path.join(dir, 'src'), { recursive: true });
    writeFileSync(path.join(dir, 'src', 'wip.js'), 'export const wip = 1;\n');

    const result = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'demo#1: ~ -> x\n');
    assert.match(tasksText(dir), /^- \[x\] 1\. First task$/m);
    assert.doesNotMatch(tasksText(dir), /owner:/);
    const record = evidence(dir, '1');
    assert.equal(record.claimCommit, initial);
    assert.deepEqual(record.files, ['src/wip.js']);
  });
});

test('a second claim --no-commit on a different task writes its own marker and refuses nothing', () => {
  withRepo((dir) => {
    assert.equal(cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1', '--no-commit']).status, 0);

    // `--no-commit` commits nothing, so nothing can carry another claim's pending marker: it writes
    // its own files and leaves task 1's line exactly where it was.
    const second = cli(dir, ['claim', 'demo', '4', '--owner', 'agent-2', '--no-commit']);

    assert.equal(second.status, 0, second.stderr);
    assert.match(tasksText(dir), /^- \[~\] 1\. First task <!-- owner: agent-1 -->$/m);
    assert.match(tasksText(dir), /^- \[~\] 4\. Second open task <!-- owner: agent-2 -->$/m);
    assert.equal(evidence(dir, '4').owner, 'agent-2');
    assert.equal(head(dir), evidence(dir, '1').claimCommit, 'no commit was created');
  });
});

test('a pending marker on another task cannot be swept into this task\'s commit', () => {
  withRepo((dir) => {
    assert.equal(cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1', '--no-commit']).status, 0);
    const before = state(dir, '4');

    // The gate's regression: a *committing* claim of task 4 must not pick up
    // task 1's pending marker line, so it refuses before any write or commit.
    assertRefused(dir, cli(dir, ['claim', 'demo', '4', '--owner', 'agent-2']), 'E_DIRTY', 1, before, '4');
    assert.equal(head(dir), evidence(dir, '1').claimCommit, 'no commit was created');
  });
});

test('a CRLF checkout of tasks.md is not mistaken for an edit', () => {
  withRepo((dir) => {
    // `core.autocrlf` hands the working copy CRLF while the stored blob is LF.
    const file = path.join(dir, 'specs', 'demo', 'tasks.md');
    writeFileSync(file, tasksText(dir).replace(/\n/g, '\r\n'));

    const result = claim(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.match(tasksText(dir), /^- \[~\] 1\. First task <!-- owner: agent-1 -->\r$/m);
  });
});

test('--no-commit writes both files, commits nothing and reports a null commit', () => {
  withRepo((dir) => {
    const initial = head(dir);

    const result = cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1', '--no-commit', '--json']);

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout.trim()), {
      event: 'result',
      command: 'claim',
      spec: 'demo',
      task: '1',
      from: ' ',
      to: '~',
      owner: 'agent-1',
      commit: null,
    });
    assert.match(tasksText(dir), /^- \[~\] 1\. First task <!-- owner: agent-1 -->$/m);
    assert.equal(evidence(dir, '1').claimCommit, initial);
    assert.equal(head(dir), initial, 'no commit was created');
    assert.notEqual(git(dir, ['status', '--porcelain', '--', 'specs/demo/tasks.md']), '');
  });
});

test('done moves a claimed task to done, drops the owner and fills the files from the diff', () => {
  withRepo((dir) => {
    const initial = head(dir);
    assert.equal(claim(dir).status, 0);

    mkdirSync(path.join(dir, 'src'), { recursive: true });
    writeFileSync(path.join(dir, 'src', 'a.js'), 'export const a = 1;\n');
    git(dir, ['add', 'src/a.js']);
    git(dir, ['commit', '-q', '-m', 'work']);
    const beforeDone = head(dir);

    const result = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'demo#1: ~ -> x\n');
    assert.match(tasksText(dir), /^- \[x\] 1\. First task$/m);
    assert.doesNotMatch(tasksText(dir), /owner:/);

    const record = evidence(dir, '1');
    assert.equal(record.owner, 'agent-1');
    assert.equal(record.claimCommit, initial);
    assert.match(record.doneAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    // The work the task produced, and nothing else: the specification's own bookkeeping is not a
    // changed path, which is what keeps a light unit's breadth measurement honest.
    assert.deepEqual(record.files, ['src/a.js']);
    assert.ok(record.files.every((file) => !path.isAbsolute(file)));

    assert.notEqual(head(dir), beforeDone, 'done created a commit');
    assert.deepEqual(touchedFiles(dir), ['specs/demo/evidence/1.json', 'specs/demo/tasks.md']);
  });
});

// Item A of the cleanup gate, from the other side: a task that changed nothing outside the
// specification records no path at all.
test('a done that changed nothing outside the specification records no paths', () => {
  withRepo((dir) => {
    assert.equal(claim(dir).status, 0);

    const result = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(evidence(dir, '1').files, []);
  });
});

test('done on an unchecked task is E_TASK_STATE and changes nothing', () => {
  withRepo((dir) => {
    const before = state(dir);

    assertRefused(dir, cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']), 'E_TASK_STATE', 1, before);
  });
});

test('done on another owner\'s task is E_TASK_FOREIGN and leaves the record untouched', () => {
  withRepo((dir) => {
    assert.equal(claim(dir, '1', 'agent-1').status, 0);
    const before = state(dir);

    assertRefused(dir, cli(dir, ['done', 'demo', '1', '--owner', 'agent-2']), 'E_TASK_FOREIGN', 1, before);
  });
});

test('done with an amendment naming the task still open is E_AMEND_OPEN', () => {
  withRepo((dir) => {
    assert.equal(claim(dir).status, 0);
    const before = state(dir);
    const amendments = path.join(dir, 'specs', 'demo', 'amendments');
    mkdirSync(amendments, { recursive: true });
    writeFileSync(path.join(amendments, '001-widen-scope.md'), [
      '---',
      'status: approved',
      'revision: 1',
      'affects: 1',
      'evidence: docs/amendment.md',
      '---',
      '',
      '## Fragments',
      '',
    ].join('\n'));

    assertRefused(dir, cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']), 'E_AMEND_OPEN', 1, before);
  });
});

test('done with a deviation naming the task still open is E_DEVIATION_OPEN', () => {
  withRepo((dir) => {
    assert.equal(claim(dir).status, 0);
    const before = state(dir);
    writeFileSync(path.join(dir, 'specs', 'demo', 'deviations.md'), [
      `## D1 \u2014 2026-12-07`,
      '',
      '- task: 1',
      '- status: open',
      '- why: the platform field is absent',
      '',
    ].join('\n'));

    assertRefused(dir, cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']), 'E_DEVIATION_OPEN', 1, before);
  });
});

test('release returns a claimed task to open and keeps the evidence file', () => {
  withRepo((dir) => {
    assert.equal(claim(dir).status, 0);
    const beforeRelease = head(dir);
    const record = evidence(dir, '1');

    const result = cli(dir, ['release', 'demo', '1', '--owner', 'agent-1']);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^demo#1: ~ ->\s*$/);
    assert.match(tasksText(dir), /^- \[ \] 1\. First task$/m);
    assert.doesNotMatch(tasksText(dir), /owner:/);
    assert.deepEqual(evidence(dir, '1'), record, 'release does not rewrite the record');
    assert.notEqual(head(dir), beforeRelease, 'release created a commit');
  });
});

test('releasing an unchecked task is unchanged and writes nothing', () => {
  withRepo((dir) => {
    const before = state(dir);

    const result = cli(dir, ['release', 'demo', '1', '--owner', 'agent-1']);

    assertUnchanged(dir, result, 'demo#1:   ->  \n', before);
  });
});

test('releasing a done task is E_TASK_STATE and changes nothing', () => {
  withRepo((dir) => {
    const before = state(dir, '2');

    assertRefused(dir, cli(dir, ['release', 'demo', '2', '--owner', 'agent-1']), 'E_TASK_STATE', 1, before, '2');
  });
});

// The light lane: the brief is the description and `tasks.md` is the work. A move changes that
// task's marker in the plan and rewrites the brief's `State:` line in the same commit, with the
// evidence record `evidence/<n>.json`. The fixture below is a two-task plan across two waves.
const BRIEF = `---
kind: light
type: change
status: in-progress
branch: feature/link
started: 2026-12-07
shipped:
updated: 2026-12-08
verdict:
reviewed:
blockers:
---

# Brief: keep the query string across a redirect

State: open

## Behaviour

A request to a moved page keeps its query string after the redirect.

## Acceptance

1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry the same query string (check: \`test/link.test.js\`).

## Out of Scope

- Redirects between hosts.

## Verification

\`\`\`bash
npm test
\`\`\`
`;

const LIGHT_TASKS = `# Tasks: demo

- [ ] 1. Carry the query string
  - Files: \`src/link.js\`
  - Outputs: \`src/link.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 2. Keep the target parameter
  - Files: \`src/query.js\`
  - Outputs: \`src/query.js\`
  - Inputs: \`src/link.js\`
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]},{"id":1,"tasks":["2"],"dependsOn":[0]}]}
\`\`\`
`;

// A copy of the brief with the named fragments substituted. Every other byte is
// the template's own, which is what makes "only the state line changed" a real
// assertion rather than a comparison of two renderings of the same builder.
function briefWith(replacements) {
  let text = BRIEF;
  for (const [before, after] of replacements) {
    assert.ok(text.includes(before), `the brief fixture carries ${before}`);
    text = text.replace(before, after);
  }
  return text;
}

function withLightRepo(brief, body, tasks = LIGHT_TASKS) {
  const parent = mkdtempSync(path.join(tmpdir(), 'speclevel-claim-light-'));
  const dir = path.join(parent, 'repo');
  mkdirSync(path.join(dir, 'specs', 'demo'), { recursive: true });
  git(dir, ['init', '-q']);
  git(dir, ['config', 'core.autocrlf', 'false']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  writeFileSync(path.join(dir, 'specs', 'demo', 'brief.md'), brief);
  writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), tasks);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'initial']);
  try {
    body(dir);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
}

function briefText(dir) {
  return read(dir, 'specs/demo/brief.md');
}

// The commit, the brief, the plan and the evidence record: a light-lane refusal must leave all four
// as they were, exactly as the heavy-lane `state` proves.
function lightSnapshot(dir, task = '1') {
  const file = recordFile(dir, task);
  return {
    head: head(dir),
    brief: briefText(dir),
    tasks: tasksText(dir),
    record: existsSync(file) ? readFileSync(file, 'utf8') : null,
  };
}

// Every line that differs, paired. "One line changed, every other byte as it
// was" is the acceptance of a state move, so the comparison is literal.
function changedLines(before, after) {
  const left = before.split('\n');
  const right = after.split('\n');
  assert.equal(left.length, right.length, 'the file keeps its line count');
  const changed = [];
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      changed.push({ before: left[index], after: right[index] });
    }
  }
  return changed;
}

test('claim 2 marks that task in the plan and rewrites the state line in the same commit', () => {
  withLightRepo(BRIEF, (dir) => {
    const initial = head(dir);
    const beforeBrief = briefText(dir);
    const beforeTasks = tasksText(dir);

    const result = claim(dir, '2');

    assert.equal(result.status, 0, result.stderr);
    assert.equal(resultLine(result.stdout), 'demo#2:   -> ~\n');
    assert.match(tasksText(dir), /^- \[~\] 2\. Keep the target parameter <!-- owner: agent-1 -->$/m);
    assert.match(tasksText(dir), /^- \[ \] 1\. Carry the query string$/m, 'task 1 is untouched');
    assert.deepEqual(changedLines(beforeTasks, tasksText(dir)), [{
      before: '- [ ] 2. Keep the target parameter',
      after: '- [~] 2. Keep the target parameter <!-- owner: agent-1 -->',
    }]);
    assert.deepEqual(changedLines(beforeBrief, briefText(dir)), [{
      before: 'State: open',
      after: 'State: claimed',
    }]);

    const record = evidence(dir, '2');
    assert.equal(record.task, '2');
    assert.equal(record.owner, 'agent-1');
    assert.equal(record.claimCommit, initial);
    assert.equal(record.doneAt, null);

    assert.notEqual(head(dir), initial, 'claim created a commit');
    assert.deepEqual(touchedFiles(dir), [
      'specs/demo/brief.md',
      'specs/demo/evidence/2.json',
      'specs/demo/tasks.md',
    ]);
    assert.equal(git(dir, ['status', '--porcelain']), '', 'the tree is clean after the commit');
  });
});

test('claim without a number takes the first open task whose dependency is finished', () => {
  withLightRepo(BRIEF, (dir) => {
    const run = () => cli(dir, ['claim', 'demo', '--owner', 'agent-1']);
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    assert.equal(resultLine(first.stdout), 'demo#1:   -> ~\n');
    assert.match(tasksText(dir), /^- \[~\] 1\. Carry the query string <!-- owner: agent-1 -->$/m);
    assert.match(briefText(dir), /^State: claimed$/m);

    // Task 2 waits for task 1, which is still in flight: no claim of task 2 may be implied.
    const blocked = run();
    assert.equal(blocked.status, 1, blocked.stderr);
    assert.match(blocked.stderr, /^E_NO_SUBJECT_TASK: /m);
    assert.match(tasksText(dir), /^- \[ \] 2\. Keep the target parameter$/m, 'task 2 is untouched');

    // Once the dependency is finished, the dependent task is the first open one again.
    assert.equal(cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']).status, 0);
    const second = run();
    assert.equal(second.status, 0, second.stderr);
    assert.equal(resultLine(second.stdout), 'demo#2:   -> ~\n');
    assert.match(tasksText(dir), /^- \[~\] 2\. Keep the target parameter <!-- owner: agent-1 -->$/m);
    assert.match(briefText(dir), /^State: claimed$/m);
  });
});

test('claim without a number skips a task whose dependency is still open', () => {
  const claimed = LIGHT_TASKS.replace('- [ ] 1.', '- [~] 1.');
  withLightRepo(BRIEF, (dir) => {
    const before = lightSnapshot(dir, '2');
    const result = cli(dir, ['claim', 'demo', '--owner', 'agent-1']);

    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^E_NO_SUBJECT_TASK: /m);
    assert.deepEqual(lightSnapshot(dir, '2'), before, 'a refusal wrote nothing');
  }, claimed);
});

test('claim without a number skips the first block whose declared blocker is still open', () => {
  const plan = `# Tasks: demo

- [ ] 1. Carry the query string
  - Files: \`src/link.js\`
  - Outputs: \`src/link.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 2. Keep the target parameter
  - Files: \`src/query.js\`
  - Outputs: \`src/query.js\`
  - Inputs: \`src/link.js\`
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1","2"]}]}
\`\`\`
`;
  const brief = briefWith([['State: open\n', 'State: open\n\n_BlockedBy: demo#2\n']]);
  withLightRepo(brief, (dir) => {
    // The brief's declared id attaches to the first block in wave order; task 2 is still open, so
    // the plan calls that block blocked and the default claim takes the next one instead.
    const result = cli(dir, ['claim', 'demo', '--owner', 'agent-1']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(resultLine(result.stdout), 'demo#2:   -> ~\n');
    assert.match(tasksText(dir), /^- \[ \] 1\. Carry the query string$/m, 'the blocked block is untouched');
    assert.match(tasksText(dir), /^- \[~\] 2\. Keep the target parameter <!-- owner: agent-1 -->$/m);
  }, plan);
});

test('claim without a number refuses E_NO_SUBJECT_TASK when nothing is open', () => {
  const done = LIGHT_TASKS.replace('- [ ] 1.', '- [x] 1.').replace('- [ ] 2.', '- [x] 2.');
  withLightRepo(BRIEF, (dir) => {
    const before = lightSnapshot(dir, '1');
    const result = cli(dir, ['claim', 'demo', '--owner', 'agent-1']);

    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^E_NO_SUBJECT_TASK: /m);
    assert.deepEqual(lightSnapshot(dir, '1'), before, 'a refusal wrote nothing');
  }, done);
});

test('claiming the same task twice is unchanged; another owner is E_TASK_CLAIMED', () => {
  withLightRepo(BRIEF, (dir) => {
    assert.equal(claim(dir, '1').status, 0);
    const before = lightSnapshot(dir, '1');

    const second = claim(dir, '1');
    assert.equal(second.status, 0, second.stderr);
    assert.equal(resultLine(second.stdout), 'demo#1: ~ -> ~\n');
    assert.deepEqual(lightSnapshot(dir, '1'), before, 'an unchanged answer wrote nothing');

    const foreign = claim(dir, '1', 'agent-2');
    assert.equal(foreign.status, 1, foreign.stderr);
    assert.match(foreign.stderr, /^E_TASK_CLAIMED: /m);
    assert.deepEqual(lightSnapshot(dir, '1'), before, 'a refusal wrote nothing');
  });
});

test('done moves the marker to x and recomputes the state line', () => {
  withLightRepo(BRIEF, (dir) => {
    const initial = head(dir);
    assert.equal(claim(dir, '1').status, 0);

    const result = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'demo#1: ~ -> x\n');
    assert.match(tasksText(dir), /^- \[x\] 1\. Carry the query string$/m);
    assert.doesNotMatch(tasksText(dir), /owner:/);
    // Task 2 is still open, so the plan's summary is open again — not "done".
    assert.match(briefText(dir), /^State: open$/m);

    const record = evidence(dir, '1');
    assert.equal(record.claimCommit, initial);
    assert.match(record.doneAt, /^\d{4}-\d{2}-\d{2}T/);
  });
});

test('done on the last open task writes the state line done', () => {
  withLightRepo(BRIEF, (dir) => {
    assert.equal(claim(dir, '1').status, 0);
    assert.equal(cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']).status, 0);
    assert.equal(claim(dir, '2').status, 0);

    const result = cli(dir, ['done', 'demo', '2', '--owner', 'agent-1']);

    assert.equal(result.status, 0, result.stderr);
    assert.match(briefText(dir), /^State: done$/m);
  });
});

test('a light done without --owner uses the owner its claim recorded', () => {
  withLightRepo(BRIEF, (dir) => {
    assert.equal(claim(dir, '1', 'agent-1').status, 0);

    const result = cli(dir, ['done', 'demo', '1']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'demo#1: ~ -> x\n');
    assert.equal(evidence(dir, '1').owner, 'agent-1');
  });
});

test('done and release without a number take the first task this owner claimed', () => {
  withLightRepo(BRIEF, (dir) => {
    assert.equal(claim(dir, '1').status, 0);

    const done = cli(dir, ['done', 'demo', '--owner', 'agent-1']);
    assert.equal(done.status, 0, done.stderr);
    assert.equal(done.stdout, 'demo#1: ~ -> x\n');

    assert.equal(claim(dir, '2').status, 0);
    const released = cli(dir, ['release', 'demo', '--owner', 'agent-1']);
    assert.equal(released.status, 0, released.stderr);
    assert.equal(released.stdout, 'demo#2: ~ ->  \n');
    assert.match(briefText(dir), /^State: open$/m);
  });
});

test('done and release without a number take the claimed block while its dependency is open', () => {
  // Eligibility is `claim`'s rule alone: a block that is already claimed is already in hand, so the
  // `[~]` selector is never filtered by the dependency order (contracts/brief.md, the open task).
  const plan = `# Tasks: demo

- [ ] 0. Write the link module
  - Files: \`src/link.js\`
  - Outputs: \`src/link.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 1. Carry the query string
  - Files: \`src/query.js\`
  - Outputs: \`src/query.js\`
  - Inputs: \`src/link.js\`
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["0"]},{"id":1,"tasks":["1"],"dependsOn":[0]}]}
\`\`\`
`;
  withLightRepo(BRIEF, (dir) => {
    // Task 1 is named explicitly while task 0 is still open, so it is claimed, not eligible.
    assert.equal(claim(dir, '1').status, 0);

    const released = cli(dir, ['release', 'demo', '--owner', 'agent-1']);
    assert.equal(released.status, 0, released.stderr);
    assert.equal(released.stdout, 'demo#1: ~ ->  \n');
    assert.match(tasksText(dir), /^- \[ \] 0\. Write the link module$/m, 'the blocker is untouched');

    assert.equal(claim(dir, '1').status, 0);
    const done = cli(dir, ['done', 'demo', '--owner', 'agent-1']);
    assert.equal(done.status, 0, done.stderr);
    assert.equal(done.stdout, 'demo#1: ~ -> x\n');
    assert.match(tasksText(dir), /^- \[x\] 1\. Carry the query string$/m);
    assert.match(tasksText(dir), /^- \[ \] 0\. Write the link module$/m, 'the blocker is untouched');
  }, plan);
});

test('done and release without a number refuse when no task of the caller is claimed', () => {
  withLightRepo(BRIEF, (dir) => {
    const before = lightSnapshot(dir, '1');

    for (const name of ['done', 'release']) {
      const result = cli(dir, [name, 'demo', '--owner', 'agent-1']);
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /^E_NO_SUBJECT_TASK: /m);
    }
    assert.deepEqual(lightSnapshot(dir, '1'), before, 'a refusal wrote nothing');
  });
});

test('a number the plan does not define is E_TASK_NOT_FOUND, exit 2', () => {
  withLightRepo(BRIEF, (dir) => {
    const before = lightSnapshot(dir, '9');
    const result = claim(dir, '9');

    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /^E_TASK_NOT_FOUND: /m);
    assert.match(result.stderr, /tasks\.md/);
    assert.deepEqual(lightSnapshot(dir, '9'), before, 'a refusal wrote nothing');
  });
});

test('a stale state line over a different plan is recomputed on the first move', () => {
  withLightRepo(briefWith([['State: open', 'State: done']]), (dir) => {
    assert.match(briefText(dir), /^State: done$/m);

    const result = claim(dir, '1');

    assert.equal(result.status, 0, result.stderr);
    assert.match(briefText(dir), /^State: claimed$/m);
  });
});

// The two files a light claim writes are committed whole, so an authoring edit inside them travels
// with the marker; what matters is that neither is a reason to refuse.
test('an edit to the plan or the brief does not refuse the claim', () => {
  withLightRepo(BRIEF, (dir) => {
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), `${tasksText(dir)}An authoring note.\n`);

    const result = claim(dir, '1');

    assert.equal(result.status, 0, result.stderr);
    assert.match(tasksText(dir), /^- \[~\] 1\. Carry the query string <!-- owner: agent-1 -->$/m);
    assert.match(git(dir, ['show', 'HEAD:specs/demo/tasks.md']), /^An authoring note\.$/m);
  });

  withLightRepo(BRIEF, (dir) => {
    writeFileSync(path.join(dir, 'specs', 'demo', 'brief.md'), `${briefText(dir)}An authoring note.\n`);

    const result = claim(dir, '1');

    assert.equal(result.status, 0, result.stderr);
    assert.match(briefText(dir), /^State: claimed$/m);
    assert.match(git(dir, ['show', 'HEAD:specs/demo/brief.md']), /^An authoring note\.$/m);
  });
});

// The cleanup gate's blocker 1: the record holds the work the task changed, never the specification's
// own bookkeeping, so two tasks that touched one file each do not read as six changed paths and the
// light unit stays light.
test('a light unit whose two tasks changed real files is not understated', () => {
  withLightRepo(BRIEF, (dir) => {
    for (const [task, file] of [['1', 'src/link.js'], ['2', 'src/query.js']]) {
      assert.equal(claim(dir, task).status, 0);
      mkdirSync(path.join(dir, 'src'), { recursive: true });
      writeFileSync(path.join(dir, file), 'export const value = 1;\n');
      git(dir, ['add', '-A']);
      git(dir, ['commit', '-q', '-m', `work ${task}`]);
      const done = cli(dir, ['done', 'demo', task]);
      assert.equal(done.status, 0, done.stderr);
    }

    assert.deepEqual(evidence(dir, '1').files, ['src/link.js']);
    assert.deepEqual(evidence(dir, '2').files, ['src/query.js']);

    const checked = cli(dir, ['check', 'specs']);
    assert.doesNotMatch(checked.stdout + checked.stderr, /KIND_UNDERSTATED/,
      'two real paths are not the six paths the bookkeeping used to add');
  });
});

test('claiming a light brief whose status is earlier than in-progress is E_NOT_STARTED', () => {
  withLightRepo(briefWith([['status: in-progress', 'status: approved']]), (dir) => {
    const before = lightSnapshot(dir, '1');

    const result = claim(dir, '1');

    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^E_NOT_STARTED: /m);
    assert.deepEqual(lightSnapshot(dir, '1'), before, 'a refusal wrote nothing');
    assert.equal(evidenceExists(dir, '1'), false);
  });
});

test('claiming a bug brief whose diagnosis block is missing is E_DIAGNOSIS_MISSING', () => {
  withLightRepo(briefWith([['type: change', 'type: bug']]), (dir) => {
    const before = lightSnapshot(dir, '1');

    const result = claim(dir, '1');

    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^E_DIAGNOSIS_MISSING: /m);
    assert.deepEqual(lightSnapshot(dir, '1'), before, 'a refusal wrote nothing');
    assert.equal(evidenceExists(dir, '1'), false);
  });
});

test('claiming a bug brief whose diagnosis records Exit: 0 is E_DIAGNOSIS_MISSING', () => {
  withLightRepo(briefWith([
    ['type: change', 'type: bug'],
    ['## Verification', '## Diagnosis\n\n- Command: `npm test -- test/link.test.js`\n- Exit: 0\n- Observed: `not ok 1`\n\n## Verification'],
  ]), (dir) => {
    const before = lightSnapshot(dir, '1');

    const result = claim(dir, '1');

    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^E_DIAGNOSIS_MISSING: /m);
    assert.deepEqual(lightSnapshot(dir, '1'), before, 'a refusal wrote nothing');
  });
});

test('a bug brief whose diagnosis records a failing command is claimable', () => {
  withLightRepo(briefWith([
    ['type: change', 'type: bug'],
    ['## Verification', '## Diagnosis\n\n- Command: `npm test -- test/link.test.js`\n- Exit: 1\n- Observed: `not ok 1`\n\n## Verification'],
  ]), (dir) => {
    const result = claim(dir, '1');

    assert.equal(result.status, 0, result.stderr);
    assert.match(tasksText(dir), /^- \[~\] 1\. Carry the query string <!-- owner: agent-1 -->$/m);
    assert.match(briefText(dir), /^State: claimed$/m);
  });
});

// Item 3 of the speed loop: `claim` prints the bundle `context` prints for the same task, so the
// executor needs `claim` alone and `context` stays only for re-reading a task later.
test('claim prints the bundle context prints for the same task', () => {
  withRepo((dir) => {
    const claimed = claim(dir, '1');
    assert.equal(claimed.status, 0, claimed.stderr);
    const line = resultLine(claimed.stdout);
    assert.equal(line, 'demo#1:   -> ~\n');
    const bundle = claimed.stdout.slice(line.length);

    const context = cli(dir, ['context', 'demo', '1']);
    assert.equal(context.status, 0, context.stderr);
    assert.equal(bundle, context.stdout, 'the bundle claim prints is byte-identical to context');
    assert.match(bundle, /^## Requirements - specs\/demo\/intent\.md$/m, 'the bundle carries the sections');
  });
});
