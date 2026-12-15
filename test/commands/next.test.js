// The deterministic fallback (Requirement 6) and the read-only `status` report (Requirement 11.3).
//
// `status` with no argument prints one line per specification — its lane, its status and its done
// tasks — and writes nothing; the one-slug read form, which is `list`'s own line, is
// `test/commands/status-read.test.js`. `next <slug>` prints the task the plan would give the
// executor, with its wave and its open blockers. Both answer from the files alone, which the last
// test proves against the sources rather than by inspection.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { run as nextRun } from '../../src/commands/next.js';
import { run as statusRun } from '../../src/commands/transition.js';
import { CliError } from '../../src/exit.js';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function command(run, dir, name, argv, json = false) {
  const sink = capture();
  const code = await run(name, argv, { dir, json, out: sink.out });
  return { code, stdout: sink.lines.join('') };
}

// A heavy specification with two waves: task 1 is ready, task 2 waits on it, and task 3 is manual.
function heavyTasks(markers = [' ', ' ', ' ']) {
  return `# Tasks: demo

- [${markers[0]}] 1. Write the store
  - Files: \`src/store.js\`
  - Outputs: \`src/store.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [${markers[1]}] 2. Read the store
  - Files: \`src/read.js\`
  - Outputs: \`src/read.js\`
  - Inputs: \`src/store.js\`
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [${markers[2]}] 3. [M] Sign the account
  - Files: \`docs/account.md\`
  - Outputs: \`docs/account.md\`
  - Inputs: none
  - _Type: docs_
  - _Requirements: 1.1_
  - _Tests: no_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]},{"id":1,"tasks":["2"]},{"id":2,"tasks":["3"]}]}
\`\`\`
`;
}

function intent(status = 'in-progress') {
  return `---
kind: heavy
status: ${status}
branch: feature/demo
started: 2026-12-08
shipped:
archived:
updated: 2026-12-08
revision: 1
---

# Intent: demo

## Scope

One behaviour.

## Non-Goals

Nothing else.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).
`;
}

function lightBrief(status = 'approved', state = 'open', blockedBy = null) {
  return `---
kind: light
type: change
status: ${status}
branch:
started:
shipped:
updated: 2026-12-08
verdict:
reviewed:
blockers:
---

# Brief: fix the redirect

State: ${state}
${blockedBy === null ? '' : `\n_BlockedBy: ${blockedBy}`}

## Behaviour

A moved page keeps its query string.

## Acceptance

1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry it (check: \`test/link.test.js\`).

## Out of Scope

- Redirects between hosts.

## Verification

\`\`\`bash
npm test
\`\`\`
`;
}

const LIGHT_TASKS = `# Tasks: demo

- [ ] 1. Carry the query string
  - Files: \`src/link.js\`
  - Outputs: \`src/link.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]}]}
\`\`\`
`;

function heavyProject(options = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-next-'));
  write(dir, 'specs/demo/intent.md', intent(options.status ?? 'in-progress'));
  write(dir, 'specs/demo/tasks.md', heavyTasks(options.markers));
  return dir;
}

function lightProject() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-next-'));
  write(dir, 'specs/demo/brief.md', lightBrief());
  write(dir, 'specs/demo/tasks.md', LIGHT_TASKS);
  return dir;
}

cases("status with no state prints one line per specification with its lane, status and done tasks (+2)", {
  "status with no state prints one line per specification with its lane, status and done tasks": async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-next-'));
  try {
    write(dir, 'specs/light-lane/intent.md', intent('shipped'));
    write(dir, 'specs/light-lane/tasks.md', heavyTasks(['x', 'x', ' ']));
    write(dir, 'specs/verb-surface/intent.md', intent('grilled'));
    write(dir, 'specs/verb-surface/tasks.md', heavyTasks());
    write(dir, 'specs/fix-redirect/brief.md', lightBrief('approved', 'open'));

    const { code, stdout } = await command(statusRun, dir, 'status', []);
    assert.equal(code, 0);
    assert.deepEqual(stdout.split('\n').filter((line) => line !== ''), [
      'specs/fix-redirect  light  approved     brief open',
      'specs/light-lane    heavy  shipped      2/3 done',
      'specs/verb-surface  heavy  grilled      0/3 done',
    ], 'the names are in name order and the columns are the contract\'s');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "status with no state over an empty tree prints nothing and exits 0": async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-next-'));
  try {
    const { code, stdout } = await command(statusRun, dir, 'status', []);
    assert.equal(code, 0);
    assert.equal(stdout, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "next prints the plan's task with its wave and its open blockers": async () => {
  const dir = heavyProject();
  try {
    const { code, stdout } = await command(nextRun, dir, 'next', ['demo']);
    assert.equal(code, 0);
    assert.equal(stdout, '1 Write the store \u00b7 wave 0 \u00b7 blocked by none\n');

    // The same task, once its output exists: an open marker keeps it ready, so `next` still offers
    // what `claim` accepts (the fix for a task that changes code already in the tree).
    write(dir, 'src/store.js', 'export const value = 1;\n');
    const again = await command(nextRun, dir, 'next', ['demo']);
    assert.equal(again.code, 0);
    assert.equal(again.stdout, '1 Write the store \u00b7 wave 0 \u00b7 blocked by none\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("next answers the same task the plan hands out (+2)", {
  "next answers the same task the plan hands out": async () => {
  for (const markers of [[' ', ' ', ' '], ['x', ' ', ' '], ['~', ' ', ' '], ['x', 'x', ' ']]) {
    const dir = heavyProject({ markers });
    try {
      // `plan` prints its own payload through the boundary, so it is read from the binary here.
      const planned = spawnSync(
        process.execPath,
        [CLI, 'plan', 'demo', '--json', '--dir', dir],
        { encoding: 'utf8' },
      );
      assert.equal(planned.status, 0, planned.stderr);
      const plan = JSON.parse(planned.stdout);

      const next = capture();
      await nextRun('next', ['demo'], { dir, json: true, out: next.out });
      const answered = JSON.parse(next.lines.join(''));

      assert.equal(answered.task, plan.next, JSON.stringify(markers));
      if (plan.next !== null) {
        const row = plan.tasks.find((task) => String(task.number) === plan.next);
        assert.equal(answered.wave, row.wave);
        assert.equal(answered.title, row.title);
        assert.deepEqual(answered.blockedByOpen, []);
        assert.deepEqual(answered.writeSet, row.writeSet);
        assert.equal(answered.parallelSafe, row.parallelSafe);
        assert.equal(answered.conflictGroup, row.conflictGroup);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
},
  "next prints one line and no task when nothing is ready": async () => {
  const dir = heavyProject({ markers: ['x', 'x', ' '] });
  try {
    const { code, stdout } = await command(nextRun, dir, 'next', ['demo']);
    assert.equal(code, 0);
    assert.equal(stdout, 'no task is ready\n');

    const json = capture();
    await nextRun('next', ['demo'], { dir, json: true, out: json.out });
    assert.deepEqual(JSON.parse(json.lines.join('')), {
      event: 'result',
      command: 'next',
      spec: 'demo',
      task: null,
      title: null,
      wave: null,
      blockedByOpen: [],
      writeSet: [],
      parallelSafe: true,
      conflictGroup: null,
      skill: null,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "next reads the light lane by its markers": async () => {
  const dir = lightProject();
  try {
    const { code, stdout } = await command(nextRun, dir, 'next', ['demo']);
    assert.equal(code, 0);
    assert.equal(stdout, '1 Carry the query string \u00b7 wave 0 \u00b7 blocked by none\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// The plan's own task and open subset, answered by `next` for a light brief whose first block
// carries an open declared blocker: the union is read once and the two commands agree on it.
cases("next answers the plan's task and open subset when a declared blocker holds the first block (+2)", {
  "next answers the plan's task and open subset when a declared blocker holds the first block": async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-next-'));
  try {
    write(dir, 'specs/demo/brief.md', lightBrief('approved', 'open', 'demo#2'));
    write(dir, 'specs/demo/tasks.md', `# Tasks: demo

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
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.2_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1","2"]}]}
\`\`\`
`);

    const planned = spawnSync(
      process.execPath,
      [CLI, 'plan', 'demo', '--json', '--dir', dir],
      { encoding: 'utf8' },
    );
    assert.equal(planned.status, 0, planned.stderr);
    const plan = JSON.parse(planned.stdout);
    const first = plan.tasks.find((task) => task.number === 1);
    assert.deepEqual(first.blockedBy, [2]);
    assert.deepEqual(first.blockedByOpen, [2]);
    assert.equal(plan.next, '2');

    const sink = capture();
    await nextRun('next', ['demo'], { dir, json: true, out: sink.out });
    const answered = JSON.parse(sink.lines.join(''));
    assert.equal(answered.task, plan.next);
    const row = plan.tasks.find((task) => String(task.number) === answered.task);
    assert.deepEqual(answered.blockedByOpen, row.blockedByOpen);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "next on an unknown specification is E_SPEC_NOT_FOUND and exits 2": async () => {
  const dir = heavyProject();
  try {
    await assert.rejects(command(nextRun, dir, 'next', ['ghost']), (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.code, 'E_SPEC_NOT_FOUND');
      assert.equal(error.exit, 2);
      return true;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "next takes one specification and a known flag, and nothing else": async () => {
  const dir = heavyProject();
  try {
    await assert.rejects(command(nextRun, dir, 'next', ['demo', 'extra']), (error) => {
      assert.equal(error.code, 'E_USAGE');
      return true;
    });
    await assert.rejects(command(nextRun, dir, 'next', ['demo', '--bogus']), (error) => {
      assert.equal(error.code, 'E_USAGE');
      return true;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// The defect this case exists for: `next` demanded a name in a project that held exactly one
// specification, so the only answer it could give was already the only candidate.
cases("next without a name uses the one specification the project holds (+2)", {
  "next without a name uses the one specification the project holds": async () => {
  const dir = heavyProject();
  try {
    const { code, stdout } = await command(nextRun, dir, 'next', []);
    assert.equal(code, 0);
    assert.equal(stdout, '1 Write the store \u00b7 wave 0 \u00b7 blocked by none\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "next without a name refuses for two specifications and lists them": async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-next-'));
  try {
    write(dir, 'specs/demo/intent.md', intent());
    write(dir, 'specs/demo/tasks.md', heavyTasks());
    write(dir, 'specs/second/brief.md', lightBrief());
    write(dir, 'specs/second/tasks.md', LIGHT_TASKS);

    await assert.rejects(command(nextRun, dir, 'next', []), (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.code, 'E_USAGE');
      assert.match(error.description, /missing <spec>/);
      assert.match(error.description, /demo/);
      assert.match(error.description, /second/);
      return true;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "neither command can reach a model or a network": () => {
  for (const file of ['commands/next.js', 'commands/transition.js', 'lifecycle.js']) {
    const text = readFileSync(path.join(SRC, file), 'utf8');
    for (const forbidden of ['node:http', 'node:https', 'node:net', 'node:dgram', 'fetch(', 'child_process']) {
      assert.equal(text.includes(forbidden), false, `${file} imports ${forbidden}`);
    }
  }
},
});


// Requirement 6.3: neither command may call a model or open a network connection. The proof is the
// module's own import graph, read from the sources: no HTTP client, no socket, no child process that
// could host one.
