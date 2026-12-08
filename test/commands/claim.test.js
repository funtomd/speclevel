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
  assert.equal(result.stdout, stdout);
  assert.deepEqual(state(dir), before, 'an unchanged answer wrote nothing');
}

test('claim marks the task, appends the owner comment and opens the evidence record', () => {
  withRepo((dir) => {
    const initial = head(dir);
    const result = claim(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'demo#1:   -> ~\n');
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

test('an unknown task is E_TASK_NOT_FOUND, exit 2', () => {
  withRepo((dir) => {
    const before = state(dir, '99');

    assertRefused(dir, claim(dir, '99'), 'E_TASK_NOT_FOUND', 2, before, '99');
  });
});

test('an unknown specification is E_SPEC_NOT_FOUND, exit 2', () => {
  withRepo((dir) => {
    const before = state(dir);

    assertRefused(dir, cli(dir, ['claim', 'absent', '1', '--owner', 'agent-1']), 'E_SPEC_NOT_FOUND', 2, before);
  });
});

test('an unrelated edit to tasks.md is E_DIRTY and leaves the file as it was', () => {
  withRepo((dir) => {
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), `${tasksText(dir)}An unrelated note.\n`);
    const before = state(dir);

    assertRefused(dir, claim(dir), 'E_DIRTY', 1, before);
    assert.equal(evidenceExists(dir, '1'), false);
  });
});

test('an unrelated edit to tasks.md refuses claim, done and release alike', () => {
  withRepo((dir) => {
    assert.equal(claim(dir).status, 0);
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), `${tasksText(dir)}An unrelated note.\n`);
    const before = state(dir);

    assertRefused(dir, claim(dir, '4', 'agent-2'), 'E_DIRTY', 1, before);
    assertRefused(dir, cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']), 'E_DIRTY', 1, before);
    assertRefused(dir, cli(dir, ['release', 'demo', '1', '--owner', 'agent-1']), 'E_DIRTY', 1, before);
  });
});

test('claim --no-commit then done succeeds and files hold only committed paths', () => {
  withRepo((dir) => {
    const initial = head(dir);
    const claimed = cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1', '--no-commit']);
    assert.equal(claimed.status, 0, claimed.stderr);
    // Uncommitted work must not be reported as delivered: the contract reads
    // `git diff --name-only <claimCommit>..HEAD`.
    mkdirSync(path.join(dir, 'src'), { recursive: true });
    writeFileSync(path.join(dir, 'src', 'wip.js'), 'export const wip = 1;\n');

    const result = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'demo#1: ~ -> x\n');
    assert.match(tasksText(dir), /^- \[x\] 1\. First task$/m);
    assert.doesNotMatch(tasksText(dir), /owner:/);
    const record = evidence(dir, '1');
    assert.equal(record.claimCommit, initial);
    assert.deepEqual(record.files, [], 'no commit happened between claim and done');
  });
});

test('a second claim --no-commit on a different task is refused by the first one\'s pending line', () => {
  withRepo((dir) => {
    assert.equal(cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1', '--no-commit']).status, 0);
    const before = state(dir, '4');

    // A pending marker line on task 1 is "any other uncommitted change" for a
    // command acting on task 4 (contracts/cli.md): sweeping it into task 4's
    // commit is forbidden, so the second claim is E_DIRTY and writes nothing.
    assertRefused(dir, cli(dir, ['claim', 'demo', '4', '--owner', 'agent-2', '--no-commit']), 'E_DIRTY', 1, before, '4');
    assert.equal(evidenceExists(dir, '4'), false);

    // The exception exists for the same task: `done` on task 1 finds its own
    // pending claimed line and completes it, leaving task 4 untouched.
    const result = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(tasksText(dir), /^- \[x\] 1\. First task$/m);
    assert.match(tasksText(dir), /^- \[ \] 4\. Second open task$/m);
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
    assert.ok(record.files.includes('src/a.js'), `files: ${JSON.stringify(record.files)}`);
    assert.ok(record.files.every((file) => !path.isAbsolute(file)));

    assert.notEqual(head(dir), beforeDone, 'done created a commit');
    assert.deepEqual(touchedFiles(dir), ['specs/demo/evidence/1.json', 'specs/demo/tasks.md']);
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

// The light lane: one brief is one task, its state line is its marker, and the
// evidence record is `evidence/1.json`. The brief below is the whole fixture; a
// case that needs another status, type or state substitutes exactly that text,
// so a byte comparison around the moved line is meaningful.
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

function withLightRepo(brief, body) {
  const parent = mkdtempSync(path.join(tmpdir(), 'speclevel-claim-light-'));
  const dir = path.join(parent, 'repo');
  mkdirSync(path.join(dir, 'specs', 'demo'), { recursive: true });
  git(dir, ['init', '-q']);
  git(dir, ['config', 'core.autocrlf', 'false']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  writeFileSync(path.join(dir, 'specs', 'demo', 'brief.md'), brief);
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

// The commit, the brief and the evidence record: a light-lane refusal must leave
// all three as they were, exactly as the heavy-lane `state` proves.
function lightSnapshot(dir) {
  const file = recordFile(dir, '1');
  return {
    head: head(dir),
    text: briefText(dir),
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

test('claim on a light brief marks the state line, adds the owner and opens evidence/1.json', () => {
  withLightRepo(BRIEF, (dir) => {
    const initial = head(dir);
    const before = briefText(dir);

    const result = claim(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'demo#1: open -> claimed\n');
    assert.match(briefText(dir), /^State: claimed <!-- owner: agent-1 -->$/m);
    assert.deepEqual(changedLines(before, briefText(dir)), [{
      before: 'State: open',
      after: 'State: claimed <!-- owner: agent-1 -->',
    }]);

    const record = evidence(dir, '1');
    assert.equal(record.task, '1');
    assert.equal(record.owner, 'agent-1');
    assert.equal(record.claimCommit, initial);
    assert.equal(record.doneAt, null);
    assert.deepEqual(record.files, []);

    assert.notEqual(head(dir), initial, 'claim created a commit');
    assert.deepEqual(touchedFiles(dir), ['specs/demo/brief.md', 'specs/demo/evidence/1.json']);
    assert.equal(git(dir, ['status', '--porcelain']), '', 'the tree is clean after the commit');
  });
});

test('claiming a light brief twice is unchanged; another owner is E_TASK_CLAIMED', () => {
  withLightRepo(BRIEF, (dir) => {
    assert.equal(claim(dir).status, 0);
    const before = lightSnapshot(dir);

    const second = claim(dir);

    assert.equal(second.status, 0, second.stderr);
    assert.equal(second.stdout, 'demo#1: claimed -> claimed\n');
    assert.deepEqual(lightSnapshot(dir), before, 'an unchanged answer wrote nothing');

    const foreign = claim(dir, '1', 'agent-2');
    assert.equal(foreign.status, 1, foreign.stderr);
    assert.match(foreign.stderr, /^E_TASK_CLAIMED: /m);
    assert.deepEqual(lightSnapshot(dir), before, 'a refusal wrote nothing');
  });
});

test('done on a light brief writes done, drops the owner and fills the record from the diff', () => {
  withLightRepo(BRIEF, (dir) => {
    const initial = head(dir);
    assert.equal(claim(dir).status, 0);

    mkdirSync(path.join(dir, 'src'), { recursive: true });
    writeFileSync(path.join(dir, 'src', 'a.js'), 'export const a = 1;\n');
    git(dir, ['add', 'src/a.js']);
    git(dir, ['commit', '-q', '-m', 'work']);
    const beforeDone = head(dir);
    const before = briefText(dir);

    const result = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'demo#1: claimed -> done\n');
    assert.match(briefText(dir), /^State: done$/m);
    assert.doesNotMatch(briefText(dir), /owner:/);
    assert.deepEqual(changedLines(before, briefText(dir)), [{
      before: 'State: claimed <!-- owner: agent-1 -->',
      after: 'State: done',
    }]);

    const record = evidence(dir, '1');
    assert.equal(record.owner, 'agent-1');
    assert.equal(record.claimCommit, initial);
    assert.match(record.doneAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    assert.ok(record.files.includes('src/a.js'), `files: ${JSON.stringify(record.files)}`);

    assert.notEqual(head(dir), beforeDone, 'done created a commit');
    assert.deepEqual(touchedFiles(dir), ['specs/demo/brief.md', 'specs/demo/evidence/1.json']);
  });
});

test('release on a light brief returns the state line to open and keeps the evidence file', () => {
  withLightRepo(BRIEF, (dir) => {
    assert.equal(claim(dir).status, 0);
    const beforeRelease = head(dir);
    const record = evidence(dir, '1');
    const before = briefText(dir);

    const result = cli(dir, ['release', 'demo', '1', '--owner', 'agent-1']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'demo#1: claimed -> open\n');
    assert.match(briefText(dir), /^State: open$/m);
    assert.deepEqual(changedLines(before, briefText(dir)), [{
      before: 'State: claimed <!-- owner: agent-1 -->',
      after: 'State: open',
    }]);
    assert.deepEqual(evidence(dir, '1'), record, 'release does not rewrite the record');
    assert.notEqual(head(dir), beforeRelease, 'release created a commit');
  });
});

test('claiming a light brief whose status is earlier than in-progress is E_NOT_STARTED', () => {
  withLightRepo(briefWith([['status: in-progress', 'status: approved']]), (dir) => {
    const before = lightSnapshot(dir);

    const result = claim(dir);

    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^E_NOT_STARTED: /m);
    assert.deepEqual(lightSnapshot(dir), before, 'a refusal wrote nothing');
    assert.equal(evidenceExists(dir, '1'), false);
  });
});

test('claiming a bug brief whose diagnosis block is missing is E_DIAGNOSIS_MISSING', () => {
  withLightRepo(briefWith([['type: change', 'type: bug']]), (dir) => {
    const before = lightSnapshot(dir);

    const result = claim(dir);

    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^E_DIAGNOSIS_MISSING: /m);
    assert.deepEqual(lightSnapshot(dir), before, 'a refusal wrote nothing');
    assert.equal(evidenceExists(dir, '1'), false);
  });
});

test('claiming a bug brief whose diagnosis records Exit: 0 is E_DIAGNOSIS_MISSING', () => {
  withLightRepo(briefWith([
    ['type: change', 'type: bug'],
    ['## Verification', '## Diagnosis\n\n- Command: `npm test -- test/link.test.js`\n- Exit: 0\n- Observed: `not ok 1`\n\n## Verification'],
  ]), (dir) => {
    const before = lightSnapshot(dir);

    const result = claim(dir);

    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^E_DIAGNOSIS_MISSING: /m);
    assert.deepEqual(lightSnapshot(dir), before, 'a refusal wrote nothing');
  });
});

test('a bug brief whose diagnosis records a failing command is claimable', () => {
  withLightRepo(briefWith([
    ['type: change', 'type: bug'],
    ['## Verification', '## Diagnosis\n\n- Command: `npm test -- test/link.test.js`\n- Exit: 1\n- Observed: `not ok 1`\n\n## Verification'],
  ]), (dir) => {
    const result = claim(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.match(briefText(dir), /^State: claimed <!-- owner: agent-1 -->$/m);
  });
});
