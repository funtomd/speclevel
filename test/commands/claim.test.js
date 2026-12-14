// The heavy lane: claiming, done and release markers, owner comments and evidence.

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

cases("claim marks the task, appends the owner comment and opens the evidence record (+2)", {
  "claim marks the task, appends the owner comment and opens the evidence record": () => {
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
},
  "claiming twice by the same owner is unchanged and writes nothing": () => {
  withRepo((dir) => {
    assert.equal(claim(dir).status, 0);
    const before = state(dir);

    const second = claim(dir);

    assertUnchanged(dir, second, 'demo#1: ~ -> ~\n', before);
  });
},
  "claiming a task held by another owner is E_TASK_CLAIMED and changes nothing": () => {
  withRepo((dir) => {
    assert.equal(claim(dir, '1', 'agent-1').status, 0);
    const before = state(dir);

    assertRefused(dir, claim(dir, '1', 'agent-2'), 'E_TASK_CLAIMED', 1, before);
  });
},
});



cases("claiming a done task is E_TASK_STATE and changes nothing (+2)", {
  "claiming a done task is E_TASK_STATE and changes nothing": () => {
  withRepo((dir) => {
    const before = state(dir, '2');

    assertRefused(dir, claim(dir, '2'), 'E_TASK_STATE', 1, before, '2');
  });
},
  "claiming a manual task is E_TASK_MANUAL and changes nothing": () => {
  withRepo((dir) => {
    const before = state(dir, '3');

    assertRefused(dir, claim(dir, '3'), 'E_TASK_MANUAL', 1, before, '3');
  });
},
  "claiming without an owner is E_NO_OWNER, exit 2": () => {
  withRepo((dir) => {
    const before = state(dir);

    assertRefused(dir, cli(dir, ['claim', 'demo', '1']), 'E_NO_OWNER', 2, before);
    assert.equal(evidenceExists(dir, '1'), false);
  });
},
});



// Item 2 of the flow/papercuts unit: a harness that starts a fresh shell per command cannot export
// `SPECLEVEL_OWNER` to the next call, so the third answer is the owner the project's own history
// recorded, announced once. The first two answers still win over it.
//
// Item 1 of the flow/trim unit: the note travels on stdout. A shell turns a native command's stderr
// write into a failure even when the exit code is 0, so a claim that committed read as a failed one.
cases("with neither --owner nor the variable, the run inherits the owner the history recorded and says so on stdout (+2)", {
  "with neither --owner nor the variable, the run inherits the owner the history recorded and says so on stdout": () => {
  withRepo((dir) => {
    assert.equal(claim(dir, '1', 'agent-1').status, 0);

    const inherited = cli(dir, ['claim', 'demo', '4']);

    assert.equal(inherited.status, 0, inherited.stderr);
    assert.equal(inherited.stderr, '', 'an informational note never reaches stderr');
    assert.match(inherited.stdout, /^owner agent-1 \(from the project's history\)$/m);
    assert.match(tasksText(dir), /^- \[~\] 4\. Second open task <!-- owner: agent-1 -->$/m);
    assert.equal(evidence(dir, '4').owner, 'agent-1');
  });
},
  "--json carries the inherited owner in the payload and prints nothing else": () => {
  withRepo((dir) => {
    assert.equal(claim(dir, '1', 'agent-1').status, 0);

    const inherited = cli(dir, ['claim', 'demo', '4', '--json']);

    assert.equal(inherited.status, 0, inherited.stderr);
    assert.equal(inherited.stderr, '');
    assert.equal(inherited.stdout.trim().split('\n').length, 1, 'the payload is the only line');
    const payload = JSON.parse(inherited.stdout.trim());
    assert.equal(payload.command, 'claim');
    assert.equal(payload.task, '4');
    assert.equal(payload.owner, 'agent-1', 'the payload names the owner the note would have announced');
    assert.match(payload.commit, /^[0-9a-f]{7,40}$/);
    assert.equal(evidence(dir, '4').owner, 'agent-1');
  });
},
  "--owner and SPECLEVEL_OWNER win over the owner the history recorded": () => {
  withRepo((dir) => {
    assert.equal(claim(dir, '1', 'agent-1').status, 0);

    const fromFlag = cli(dir, ['claim', 'demo', '4', '--owner', 'agent-2']);
    assert.equal(fromFlag.status, 0, fromFlag.stderr);
    assert.doesNotMatch(fromFlag.stdout + fromFlag.stderr, /from the project's history/);
    assert.equal(evidence(dir, '4').owner, 'agent-2');

    assert.equal(cli(dir, ['release', 'demo', '4', '--owner', 'agent-2']).status, 0);
    const fromEnv = cli(dir, ['claim', 'demo', '4'], { SPECLEVEL_OWNER: 'agent-3' });
    assert.equal(fromEnv.status, 0, fromEnv.stderr);
    assert.doesNotMatch(fromEnv.stdout + fromEnv.stderr, /from the project's history/);
    assert.equal(evidence(dir, '4').owner, 'agent-3');
  });
},
});



// Item 2 of the lifecycle cleanup: `done` acts as the owner its own claim recorded, so one claim is
// one flag. An explicit flag still wins, and a task no claim ever wrote keeps the refusal.
cases("done without --owner uses the owner the claim recorded (+2)", {
  "done without --owner uses the owner the claim recorded": () => {
  withRepo((dir) => {
    assert.equal(claim(dir, '1', 'agent-1').status, 0);

    const result = cli(dir, ['done', 'demo', '1']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'demo#1: ~ -> x\n');
    assert.equal(evidence(dir, '1').owner, 'agent-1');
    assert.match(tasksText(dir), /^- \[x\] 1\. First task$/m);
  });
},
  "done on a task no claim recorded still refuses E_NO_OWNER": () => {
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
},
  "an unknown task is E_TASK_NOT_FOUND, exit 2": () => {
  withRepo((dir) => {
    const before = state(dir, '99');

    assertRefused(dir, claim(dir, '99'), 'E_TASK_NOT_FOUND', 2, before, '99');
  });
},
});



cases("claiming a heavy specification earlier than in-progress is E_NOT_STARTED (+2)", {
  "claiming a heavy specification earlier than in-progress is E_NOT_STARTED": () => {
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
},
  "an unknown specification is E_SPEC_NOT_FOUND, exit 2": () => {
  withRepo((dir) => {
    const before = state(dir);

    assertRefused(dir, cli(dir, ['claim', 'absent', '1', '--owner', 'agent-1']), 'E_SPEC_NOT_FOUND', 2, before);
  });
},
  "an edit to tasks.md does not refuse the claim": () => {
  withRepo((dir) => {
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), `${tasksText(dir)}An authoring note.\n`);

    const result = claim(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.match(tasksText(dir), /^- \[~\] 1\. First task <!-- owner: agent-1 -->$/m);
    assert.deepEqual(touchedFiles(dir), ['specs/demo/evidence/1.json', 'specs/demo/tasks.md']);
    assert.equal(evidence(dir, '1').owner, 'agent-1');
  });
},
});


// The cleanup gate's item C: a claim is a bookkeeping act that commits its own marker and evidence —
// it never refuses because something else in the tree is uncommitted, and it never commits that work.

// A path inside the specification that is not the marker belongs to nobody's claim: it is left
// exactly as it was, uncommitted, and it is never a reason to refuse.
