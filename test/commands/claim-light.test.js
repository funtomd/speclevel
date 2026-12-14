// The light lane: markers and the brief state line, claim and done.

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

cases("claim 2 marks that task in the plan and rewrites the state line in the same commit (+2)", {
  "claim 2 marks that task in the plan and rewrites the state line in the same commit": () => {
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
},
  "claim without a number takes the first open task whose dependency is finished": () => {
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
},
  "claim without a number skips a task whose dependency is still open": () => {
  const claimed = LIGHT_TASKS.replace('- [ ] 1.', '- [~] 1.');
  withLightRepo(BRIEF, (dir) => {
    const before = lightSnapshot(dir, '2');
    const result = cli(dir, ['claim', 'demo', '--owner', 'agent-1']);

    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^E_NO_SUBJECT_TASK: /m);
    assert.deepEqual(lightSnapshot(dir, '2'), before, 'a refusal wrote nothing');
  }, claimed);
},
});



cases("claim without a number skips the first block whose declared blocker is still open (+2)", {
  "claim without a number skips the first block whose declared blocker is still open": () => {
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
},
  "claim without a number refuses E_NO_SUBJECT_TASK when nothing is open": () => {
  const done = LIGHT_TASKS.replace('- [ ] 1.', '- [x] 1.').replace('- [ ] 2.', '- [x] 2.');
  withLightRepo(BRIEF, (dir) => {
    const before = lightSnapshot(dir, '1');
    const result = cli(dir, ['claim', 'demo', '--owner', 'agent-1']);

    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^E_NO_SUBJECT_TASK: /m);
    assert.deepEqual(lightSnapshot(dir, '1'), before, 'a refusal wrote nothing');
  }, done);
},
  "claiming the same task twice is unchanged; another owner is E_TASK_CLAIMED": () => {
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
},
});



cases("done moves the marker to x and recomputes the state line (+2)", {
  "done moves the marker to x and recomputes the state line": () => {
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
},
  "done on the last open task writes the state line done": () => {
  withLightRepo(BRIEF, (dir) => {
    assert.equal(claim(dir, '1').status, 0);
    assert.equal(cli(dir, ['done', 'demo', '1', '--owner', 'agent-1']).status, 0);
    assert.equal(claim(dir, '2').status, 0);

    const result = cli(dir, ['done', 'demo', '2', '--owner', 'agent-1']);

    assert.equal(result.status, 0, result.stderr);
    assert.match(briefText(dir), /^State: done$/m);
  });
},
  "a light done without --owner uses the owner its claim recorded": () => {
  withLightRepo(BRIEF, (dir) => {
    assert.equal(claim(dir, '1', 'agent-1').status, 0);

    const result = cli(dir, ['done', 'demo', '1']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'demo#1: ~ -> x\n');
    assert.equal(evidence(dir, '1').owner, 'agent-1');
  });
},
});



cases("done and release without a number take the first task this owner claimed (+2)", {
  "done and release without a number take the first task this owner claimed": () => {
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
},
  "done and release without a number take the claimed block while its dependency is open": () => {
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
},
  "done and release without a number refuse when no task of the caller is claimed": () => {
  withLightRepo(BRIEF, (dir) => {
    const before = lightSnapshot(dir, '1');

    for (const name of ['done', 'release']) {
      const result = cli(dir, [name, 'demo', '--owner', 'agent-1']);
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /^E_NO_SUBJECT_TASK: /m);
    }
    assert.deepEqual(lightSnapshot(dir, '1'), before, 'a refusal wrote nothing');
  });
},
});
