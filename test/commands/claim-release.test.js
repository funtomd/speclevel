// The heavy lane: refusals, --no-commit, CRLF, amendments and release.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  TASKS, BRIEF, LIGHT_TASKS, BLOCKED_TASKS, briefWith, withRepo, withLightRepo, cli, claim, claimNext,
  read, tasksText, evidence, evidenceExists, recordFile, state, assertRefused, assertUnchanged,
  resultLine, briefText, lightSnapshot, changedLines, git, head, touchedFiles,
} from '../../test-support/claim-fixtures.js';

cases("a dirty path inside the specification that is not the marker is left uncommitted (+2)", {
  "a dirty path inside the specification that is not the marker is left uncommitted": () => {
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
},
  "a dirty path outside the specification does not refuse the claim": () => {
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
},
  "an unrelated edit to tasks.md refuses done and release alike": () => {
  withRepo((dir) => {
    assert.equal(claim(dir).status, 0);
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), `${tasksText(dir)}An unrelated note.\n`);
    const before = state(dir);

    assertRefused(dir, cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']), 'E_DIRTY', 1, before);
    assertRefused(dir, cli(dir, ['release', 'demo', '1', '--owner', 'agent-1']), 'E_DIRTY', 1, before);
  });
},
});

// The same rule for a path that is not even inside the specification: the benchmark hit `E_DIRTY`
// three times in one cell on `.claude/` and two application sources, and none of them is the claim's
// business.


cases("claim --no-commit then done succeeds and records the work that is still uncommitted (+2)", {
  "claim --no-commit then done succeeds and records the work that is still uncommitted": () => {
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
},
  "a second claim --no-commit on a different task writes its own marker and refuses nothing": () => {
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
},
  "a pending marker on another task cannot be swept into this task's commit": () => {
  withRepo((dir) => {
    assert.equal(cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1', '--no-commit']).status, 0);
    const before = state(dir, '4');

    // The gate's regression: a *committing* claim of task 4 must not pick up
    // task 1's pending marker line, so it refuses before any write or commit.
    assertRefused(dir, cli(dir, ['claim', 'demo', '4', '--owner', 'agent-2']), 'E_DIRTY', 1, before, '4');
    assert.equal(head(dir), evidence(dir, '1').claimCommit, 'no commit was created');
  });
},
});



cases("a CRLF checkout of tasks.md is not mistaken for an edit (+2)", {
  "a CRLF checkout of tasks.md is not mistaken for an edit": () => {
  withRepo((dir) => {
    // `core.autocrlf` hands the working copy CRLF while the stored blob is LF.
    const file = path.join(dir, 'specs', 'demo', 'tasks.md');
    writeFileSync(file, tasksText(dir).replace(/\n/g, '\r\n'));

    const result = claim(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.match(tasksText(dir), /^- \[~\] 1\. First task <!-- owner: agent-1 -->\r$/m);
  });
},
  "--no-commit writes both files, commits nothing and reports a null commit": () => {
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
},
  "done moves a claimed task to done, drops the owner and fills the files from the diff": () => {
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
},
});



// Item A of the cleanup gate, from the other side: a task that changed nothing outside the
// specification records no path at all.
cases("a done that changed nothing outside the specification records no paths (+2)", {
  "a done that changed nothing outside the specification records no paths": () => {
  withRepo((dir) => {
    assert.equal(claim(dir).status, 0);

    const result = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(evidence(dir, '1').files, []);
  });
},
  "done on an unchecked task is E_TASK_STATE and changes nothing": () => {
  withRepo((dir) => {
    const before = state(dir);

    assertRefused(dir, cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']), 'E_TASK_STATE', 1, before);
  });
},
  "done on another owner's task is E_TASK_FOREIGN and leaves the record untouched": () => {
  withRepo((dir) => {
    assert.equal(claim(dir, '1', 'agent-1').status, 0);
    const before = state(dir);

    assertRefused(dir, cli(dir, ['done', 'demo', '1', '--owner', 'agent-2']), 'E_TASK_FOREIGN', 1, before);
  });
},
});



cases("done with an amendment naming the task still open is E_AMEND_OPEN (+2)", {
  "done with an amendment naming the task still open is E_AMEND_OPEN": () => {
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
},
  "done with a deviation naming the task still open is E_DEVIATION_OPEN": () => {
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
},
  "E_DEVIATION_OPEN names the status that closes the deviation": () => {
  withRepo((dir) => {
    assert.equal(claim(dir).status, 0);
    const deviations = path.join(dir, 'specs', 'demo', 'deviations.md');
    const entry = (status) => [
      `## D1 \u2014 2026-12-07`,
      '',
      '- task: 1',
      `- status: ${status}`,
      '- why: the platform field is absent',
      '',
    ].join('\n');
    writeFileSync(deviations, entry('open'));

    const refused = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /^E_DEVIATION_OPEN: /);
    assert.match(refused.stderr, /set status applied/, 'the message names the value instead of leaving it to guess');

    // The value the message names is the one the command accepts: the same call closes once it is set.
    writeFileSync(deviations, entry('applied'));
    assert.equal(cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']).status, 0);
  });
},
});


// The refusal named no value, so the agent guessed one from the checker. It now names the status that
// settles the entry — and the same call closes the task once that status is written.
