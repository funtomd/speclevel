// The light lane refusals and the claim --next loop.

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

cases("a number the plan does not define is E_TASK_NOT_FOUND, exit 2 (+2)", {
  "a number the plan does not define is E_TASK_NOT_FOUND, exit 2": () => {
  withLightRepo(BRIEF, (dir) => {
    const before = lightSnapshot(dir, '9');
    const result = claim(dir, '9');

    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /^E_TASK_NOT_FOUND: /m);
    assert.match(result.stderr, /tasks\.md/);
    assert.deepEqual(lightSnapshot(dir, '9'), before, 'a refusal wrote nothing');
  });
},
  "a stale state line over a different plan is recomputed on the first move": () => {
  withLightRepo(briefWith([['State: open', 'State: done']]), (dir) => {
    assert.match(briefText(dir), /^State: done$/m);

    const result = claim(dir, '1');

    assert.equal(result.status, 0, result.stderr);
    assert.match(briefText(dir), /^State: claimed$/m);
  });
},
  "an edit to the plan or the brief does not refuse the claim": () => {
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
},
});


// The two files a light claim writes are committed whole, so an authoring edit inside them travels
// with the marker; what matters is that neither is a reason to refuse.

// The cleanup gate's blocker 1: the record holds the work the task changed, never the specification's
// own bookkeeping, so two tasks that touched one file each do not read as six changed paths and the
// light unit stays light.
cases("a light unit whose two tasks changed real files is not understated (+2)", {
  "a light unit whose two tasks changed real files is not understated": () => {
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
},
  "claiming a light brief whose status is earlier than in-progress is E_NOT_STARTED": () => {
  withLightRepo(briefWith([['status: in-progress', 'status: approved']]), (dir) => {
    const before = lightSnapshot(dir, '1');

    const result = claim(dir, '1');

    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^E_NOT_STARTED: /m);
    assert.deepEqual(lightSnapshot(dir, '1'), before, 'a refusal wrote nothing');
    assert.equal(evidenceExists(dir, '1'), false);
  });
},
  "claiming a bug brief whose diagnosis block is missing is E_DIAGNOSIS_MISSING": () => {
  withLightRepo(briefWith([['type: change', 'type: bug']]), (dir) => {
    const before = lightSnapshot(dir, '1');

    const result = claim(dir, '1');

    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^E_DIAGNOSIS_MISSING: /m);
    assert.deepEqual(lightSnapshot(dir, '1'), before, 'a refusal wrote nothing');
    assert.equal(evidenceExists(dir, '1'), false);
  });
},
});



cases("claiming a bug brief whose diagnosis records Exit: 0 is E_DIAGNOSIS_MISSING (+2)", {
  "claiming a bug brief whose diagnosis records Exit: 0 is E_DIAGNOSIS_MISSING": () => {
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
},
  "a bug brief whose diagnosis records a failing command is claimable": () => {
  withLightRepo(briefWith([
    ['type: change', 'type: bug'],
    ['## Verification', '## Diagnosis\n\n- Command: `npm test -- test/link.test.js`\n- Exit: 1\n- Observed: `not ok 1`\n\n## Verification'],
  ]), (dir) => {
    const result = claim(dir, '1');

    assert.equal(result.status, 0, result.stderr);
    assert.match(tasksText(dir), /^- \[~\] 1\. Carry the query string <!-- owner: agent-1 -->$/m);
    assert.match(briefText(dir), /^State: claimed$/m);
  });
},
  "claim prints the bundle context prints for the same task": () => {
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
},
});


// Item 3 of the speed loop: `claim` prints the bundle `context` prints for the same task, so the
// executor needs `claim` alone and `context` stays only for re-reading a task later.

// --- `claim --next`, the attempts and the reason a release leaves ----------------------------------
//
// The plan is read once at the start of a run; after that one call names the task, so the loop asks
// the plan for 127 bytes instead of 763 and never after a `done`.

cases("claim --next takes the task next reports, in one call (+2)", {
  "claim --next takes the task next reports, in one call": () => {
  withRepo((dir) => {
    const answered = cli(dir, ['next', 'demo', '--json']);
    assert.equal(answered.status, 0, answered.stderr);
    const reported = JSON.parse(answered.stdout.trim().split('\n').pop());
    assert.equal(reported.task, '1');

    const result = claimNext(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(resultLine(result.stdout), 'demo#1:   -> ~\n');
    assert.match(result.stdout, /^## Task - specs\/demo\/tasks\.md$/m, 'the claim prints the bundle too');
    assert.match(tasksText(dir), /^- \[~\] 1\. First task <!-- owner: agent-1 -->$/m);
  });
},
  "claim --next takes the light plan next names as well": () => {
  withLightRepo(BRIEF, (dir) => {
    const result = claimNext(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(resultLine(result.stdout), 'demo#1:   -> ~\n');
    assert.match(tasksText(dir), /^- \[~\] 1\. Carry the query string <!-- owner: agent-1 -->$/m);
    assert.match(briefText(dir), /^State: claimed$/m);
  });
},
  "claim --next with a task number is a usage error and writes nothing": () => {
  withRepo((dir) => {
    const before = state(dir);
    const result = cli(dir, ['claim', 'demo', '1', '--next', '--owner', 'agent-1']);

    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_USAGE: '--next' takes no <task>; /m);
    assert.deepEqual(state(dir), before, 'the usage refusal wrote nothing');
  });
},
});



cases("claim --next with nothing ready is D_NOT_READY, names the open tasks and writes nothing (+2)", {
  "claim --next with nothing ready is D_NOT_READY, names the open tasks and writes nothing": () => {
  withRepo((dir) => {
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), BLOCKED_TASKS);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'a plan with nothing ready']);
    const before = state(dir);

    const result = claimNext(dir);

    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^D_NOT_READY: the plan has no ready task; still open: 2, 3$/m);
    assert.deepEqual(state(dir), before, 'the refusal wrote nothing');
    assert.equal(existsSync(path.join(dir, 'specs', 'demo', 'evidence')), false);
  });
},
  "a claim after a release prints the prior attempts and the release reason": () => {
  withRepo((dir) => {
    assert.equal(claim(dir).status, 0);
    const released = cli(dir, ['release', 'demo', '1', '--owner', 'agent-1', '--reason', 'the store was down']);
    assert.equal(released.status, 0, released.stderr);

    const result = claim(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^attempt 1: claimed \d{4}-\d{2}-\d{2} by agent-1$/m);
    assert.match(result.stdout, /^attempt 2: released \d{4}-\d{2}-\d{2} by agent-1 - the store was down$/m);
    assert.ok(
      result.stdout.indexOf('attempt 2:') < result.stdout.indexOf('## Task - '),
      'the attempts come before the bundle',
    );
    assert.deepEqual(
      evidence(dir, '1').attempts.map((attempt) => attempt.outcome),
      ['claimed', 'released', 'claimed'],
    );
  });
},
  "a release with no --reason records that nobody gave one": () => {
  withRepo((dir) => {
    assert.equal(claim(dir).status, 0);
    assert.equal(cli(dir, ['release', 'demo', '1', '--owner', 'agent-1']).status, 0);

    const record = evidence(dir, '1');

    assert.equal(record.attempts[1].outcome, 'released');
    assert.equal(record.attempts[1].reason, 'no reason given');
  });
},
});

// A released task used to lose why it was released: the next run paid for the same failure again.
// The claim prints the history before the bundle, one line per attempt.


cases("a task closed after a release carries the whole history and closes (+1)", {
  "a task closed after a release carries the whole history and closes": () => {
  withRepo((dir) => {
    assert.equal(claim(dir).status, 0);
    assert.equal(cli(dir, ['release', 'demo', '1', '--owner', 'agent-1', '--reason', 'the suite was red']).status, 0);
    assert.equal(claim(dir).status, 0);
    mkdirSync(path.join(dir, 'src'), { recursive: true });
    writeFileSync(path.join(dir, 'src', 'one.js'), 'export const one = 1;\n');
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'the work']);

    const done = cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']);

    assert.equal(done.status, 0, done.stderr);
    assert.match(tasksText(dir), /^- \[x\] 1\. First task$/m);
    assert.deepEqual(
      evidence(dir, '1').attempts.map((attempt) => attempt.outcome),
      ['claimed', 'released', 'claimed', 'done'],
    );
  });
},
  "a configured specsDir is the root claim and next read": () => {
  withRepo((dir) => {
    mkdirSync(path.join(dir, 'specs-v2'), { recursive: true });
    cpSync(path.join(dir, 'specs', 'demo'), path.join(dir, 'specs-v2', 'demo'), { recursive: true });
    rmSync(path.join(dir, 'specs'), { recursive: true, force: true });
    mkdirSync(path.join(dir, 'specs', 'stray'), { recursive: true });
    writeFileSync(path.join(dir, 'specs', 'stray', 'tasks.md'), TASKS);
    mkdirSync(path.join(dir, '.speclevel'), { recursive: true });
    writeFileSync(
      path.join(dir, '.speclevel', 'config.json'),
      '{"version":1,"specsDir":"specs-v2","agents":["opencode"]}\n',
    );
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'the root is specs-v2']);

    const next = cli(dir, ['next', 'demo']);
    assert.equal(next.status, 0, next.stderr);

    const claimed = cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1']);
    assert.equal(claimed.status, 0, claimed.stderr);
    assert.match(read(dir, 'specs-v2/demo/tasks.md'), /^- \[~\] 1\. First task <!-- owner: agent-1 -->$/m);
    assert.equal(existsSync(path.join(dir, 'specs-v2', 'demo', 'evidence', '1.json')), true);
    assert.equal(existsSync(path.join(dir, 'specs', 'stray', 'evidence', '1.json')), false);
  });
},
});

// The root is the project's own: a project configured with `specs-v2` reports the next task and
// claims there, exactly as one with `specs` does — the stray `specs/` directory is not the root.
