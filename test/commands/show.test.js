// `show` (Requirements 11.2 and 11.7, contracts/cli.md): four blocks — the primary artifact's path,
// that file's text unchanged, the contract paths in name order and the task state with `next` —
// and an unknown name answers the base `E_SPEC_NOT_FOUND` with no partial output. `--json` prints
// the `show` object of contracts/schemas.md, whose `text` is the file on disk byte for byte.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { run as showRun } from '../../src/commands/show.js';
import { validate } from '../../src/schema.js';

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function show(dir, argv) {
  const sink = capture();
  const json = argv.includes('--json');
  const code = await showRun('show', argv, { dir, json, out: sink.out });
  return { code, stdout: sink.lines.join('') };
}

const INTENT = `---
kind: heavy
status: in-progress
branch: feature/demo
started: 2026-12-08
updated: 2026-12-08
revision: 1
---

# Intent: demo

## Scope

One behaviour.
`;

const TASKS = `# Tasks: demo

- [x] 1. Write the store
  - Files: \`src/store.js\`
  - Outputs: \`src/store.js\`
  - Inputs: none
  - _Type: backend_
  - _Tests: yes_

- [ ] 2. Read the store
  - Files: \`src/read.js\`
  - Outputs: \`src/read.js\`
  - Inputs: \`src/store.js\`
  - _Type: backend_
  - _Tests: yes_

- [~] 3. Publish the store
  - Files: \`src/publish.js\`
  - Outputs: \`src/publish.js\`
  - Inputs: none
  - _Type: backend_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]},{"id":1,"tasks":["2"]},{"id":2,"tasks":["3"]}]}
\`\`\`
`;

// One heavy specification with two contracts, a done, an open and a claimed task; the plan hands
// out task 2. The IDs are written in name order by the reader, not by their creation order.
function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-show-'));
  write(dir, 'specs/demo/intent.md', INTENT);
  write(dir, 'specs/demo/tasks.md', TASKS);
  write(dir, 'specs/demo/contracts/schemas.md', '# Contract: schemas\n');
  write(dir, 'specs/demo/contracts/cli.md', '# Contract: cli\n');
  write(dir, 'specs/fix-redirect/brief.md', `---
kind: light
type: bug
status: approved
branch:
updated: 2026-12-08
---

# Brief: fix-redirect

State: open
`);
  return dir;
}

cases("the four blocks: the artifact path and text, the contracts and the task state (+2)", {
  "the four blocks: the artifact path and text, the contracts and the task state": async () => {
  const dir = project();
  try {
    const { code, stdout } = await show(dir, ['demo']);
    assert.equal(code, 0);
    const lines = stdout.split('\n');
    assert.equal(lines[0], 'specs/demo/intent.md');
    assert.ok(stdout.includes(INTENT), 'the artifact text is printed unchanged');
    assert.match(stdout, /^contracts:\ncontracts\/cli\.md\ncontracts\/schemas\.md\n/m);
    assert.match(stdout, /^tasks: 1\/3 done, 1 claimed, 1 open$/m);
    assert.match(stdout, /^next: 2 Read the store$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a light specification shows its brief, and a lane with no contract says so": async () => {
  const dir = project();
  try {
    const { code, stdout } = await show(dir, ['fix-redirect']);
    assert.equal(code, 0);
    assert.equal(stdout.split('\n')[0], 'specs/fix-redirect/brief.md');
    assert.match(stdout, /^contracts: none$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an unknown name answers E_SPEC_NOT_FOUND at exit 2 and prints nothing": async () => {
  const dir = project();
  try {
    const sink = capture();
    await assert.rejects(showRun('show', ['nope'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_SPEC_NOT_FOUND');
      assert.equal(error.exit, 2);
      return true;
    });
    assert.equal(sink.lines.join(''), '', 'a refused show has no partial output');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("--json prints the show object: the text byte for byte, the contracts, the counts and next (+1)", {
  "--json prints the show object: the text byte for byte, the contracts, the counts and next": async () => {
  const dir = project();
  try {
    const { code, stdout } = await show(dir, ['demo', '--json']);
    assert.equal(code, 0);
    const payload = JSON.parse(stdout);
    assert.deepEqual(validate('show', payload), { ok: true });
    assert.deepEqual(Object.keys(payload), [
      'event', 'command', 'spec', 'artifact', 'text', 'contracts', 'tasks', 'next',
    ]);
    assert.equal(payload.spec, 'specs/demo');
    assert.equal(payload.artifact, 'specs/demo/intent.md');
    assert.equal(payload.text, readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8'));
    assert.deepEqual(payload.contracts, ['contracts/cli.md', 'contracts/schemas.md']);
    assert.deepEqual(payload.tasks, { done: 1, claimed: 1, open: 1, total: 3 });
    assert.deepEqual(payload.next, { number: '2', title: 'Read the store' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--json on a specification with nothing to hand out and no contract": async () => {
  const dir = project();
  try {
    const { code, stdout } = await show(dir, ['fix-redirect', '--json']);
    assert.equal(code, 0);
    const payload = JSON.parse(stdout);
    assert.deepEqual(validate('show', payload), { ok: true });
    assert.deepEqual(payload.contracts, []);
    assert.deepEqual(payload.tasks, { done: 0, claimed: 0, open: 0, total: 0 });
    assert.equal(payload.next, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});
