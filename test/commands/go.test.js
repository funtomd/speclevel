// `go` (contracts/cli.md, "The door"): the door to the executor skill. It measures the two facts the
// row's precondition names — the status of the primary artifact and the ready task the plan hands
// out — and prints the line that loads `speclevel-execute` only when both hold. A refusal names the
// reason and the verb that fixes it, exits 1 and writes nothing; `implement` is the same command
// under its alias, so it reaches the same door rather than a second row.
//
// Every case builds a throwaway project in an OS temp directory and calls the command module, except
// the alias, which is proved through the real binary because the alias is the dispatch's own word.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { run as goRun } from '../../src/commands/go.js';

const CLI = fileURLToPath(new URL('../../bin/speclevel.js', import.meta.url));

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function go(dir, argv) {
  const sink = capture();
  const code = await goRun('go', argv, { dir, out: sink.out });
  return { code, stdout: sink.lines.join('') };
}

function intent(status) {
  return `---
kind: heavy
status: ${status}
branch: feature/demo
started: 2026-12-08
updated: 2026-12-08
revision: 1
---

# Intent: demo
`;
}

// Two waves: task 1 is ready and task 2 waits on it, so the plan hands out task 1. All markers `x`
// leave nothing to hand out.
function tasks(markers = [' ', ' ']) {
  return `# Tasks: demo

- [${markers[0]}] 1. Write the store
  - Files: \`src/store.js\`
  - Outputs: \`src/store.js\`
  - Inputs: none
  - _Type: backend_

- [${markers[1]}] 2. Read the store
  - Files: \`src/read.js\`
  - Outputs: \`src/read.js\`
  - Inputs: \`src/store.js\`
  - _Type: backend_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]},{"id":1,"tasks":["2"]}]}
\`\`\`
`;
}

function project(status, markers) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-go-'));
  write(dir, 'specs/demo/intent.md', intent(status));
  write(dir, 'specs/demo/tasks.md', tasks(markers));
  return dir;
}

cases("an approved specification with a ready task prints the line that loads the executor skill (+2)", {
  "an approved specification with a ready task prints the line that loads the executor skill": async () => {
  const dir = project('approved', [' ', ' ']);
  try {
    const { code, stdout } = await go(dir, ['demo']);
    assert.equal(code, 0);
    assert.equal(stdout, 'go demo \u00b7 load speclevel-execute\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a specification that is not approved is R_APPROVED at exit 1, naming review": async () => {
  const dir = project('grilled', [' ', ' ']);
  try {
    const sink = capture();
    await assert.rejects(goRun('go', ['demo'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'R_APPROVED');
      assert.equal(error.exit, 1);
      assert.match(error.description, /not approved/);
      assert.match(error.description, /run: speclevel review demo/);
      return true;
    });
    assert.equal(sink.lines.join(''), '', 'a refusal writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an approved specification whose plan hands out no task is R_NO_READY_TASK at exit 1": async () => {
  const dir = project('approved', ['x', 'x']);
  try {
    const sink = capture();
    await assert.rejects(goRun('go', ['demo'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'R_NO_READY_TASK');
      assert.equal(error.exit, 1);
      assert.match(error.description, /no ready task/);
      return true;
    });
    assert.equal(sink.lines.join(''), '', 'a refusal writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



test('implement reaches the same door through the dispatch', () => {
  const dir = project('grilled', [' ', ' ']);
  try {
    const result = runCli(['--dir', dir, 'implement', 'demo'], { cwd: dir });
    assert.equal(result.status, 1, 'the alias exits where the go door refuses');
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^R_APPROVED: /);
    assert.match(result.stderr, /run: speclevel review demo/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
