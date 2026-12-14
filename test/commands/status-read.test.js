// `status <slug>` (Requirement 11.3, contracts/cli.md "The read-only verbs"): with no state it
// prints the line `list` prints for that specification, byte for byte, and writes nothing; with
// `--json` it prints the `list` object's single element wrapped the way the base `status` payload
// already wraps it. Both commands read the same specification, so the comparison is against their
// own output and never against a restated string: a drift in either one is the failure.
//
// Every case builds a throwaway project in an OS temp directory and calls the command modules, so
// the reading, the schema and the exit codes are exercised without spawning a second process.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { run as listRun } from '../../src/commands/list.js';
import { run as statusRun } from '../../src/commands/transition.js';
import { validate } from '../../src/schema.js';

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

// Every file under the specification root, so a read is proven to write nothing rather than
// assumed to.
function snapshot(dir) {
  const files = {};
  const walk = (absolute, relative) => {
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      const child = path.join(absolute, entry.name);
      const childRelative = relative === '' ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(child, childRelative);
      } else {
        files[childRelative] = readFileSync(child, 'utf8');
      }
    }
  };
  walk(path.join(dir, 'specs'), '');
  return files;
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function command(runner, name, dir, argv = [], json = false) {
  const sink = capture();
  const code = await runner(name, argv, { dir, json, out: sink.out });
  return { code, stdout: sink.lines.join('') };
}

function graph() {
  return `## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]},{"id":1,"tasks":["2"]}]}
\`\`\`
`;
}

function tasks(markers) {
  return `# Tasks: demo

- [${markers[0]}] 1. Write the store
  - Files: \`src/store.js\`
  - Outputs: \`src/store.js\`
  - Inputs: none
  - _Type: backend_
  - _Tests: yes_

- [${markers[1]}] 2. Read the store
  - Files: \`src/read.js\`
  - Outputs: \`src/read.js\`
  - Inputs: \`src/store.js\`
  - _Type: backend_
  - _Tests: yes_

${graph()}`;
}

// A heavy specification in progress — one task done, a branch recorded — and a light brief that
// shipped, so `list` has a real choice of rows to pick from.
function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-status-read-'));
  write(dir, 'specs/demo/intent.md', `---
kind: heavy
status: in-progress
branch: feature/demo
started: 2026-12-08
updated: 2026-12-08
revision: 1
---

# Intent: demo
`);
  write(dir, 'specs/demo/tasks.md', tasks(['x', ' ']));
  write(dir, 'specs/fix-redirect/brief.md', `---
kind: light
type: bug
status: shipped
branch:
started: 2026-12-08
shipped: 0123456
updated: 2026-12-08
verdict: APPROVED
reviewed: 2026-12-08
blockers: 0
---

# Brief: fix-redirect

State: done
`);
  write(dir, 'specs/fix-redirect/tasks.md', tasks(['x', 'x']));
  return dir;
}

cases("status <slug> prints the list line byte for byte and writes nothing (+1)", {
  "status <slug> prints the list line byte for byte and writes nothing": async () => {
  const dir = project();
  try {
    const before = snapshot(dir);
    const listed = await command(listRun, 'list', dir);
    const line = listed.stdout
      .split('\n')
      .find((row) => row.split(/\s{2,}/)[0] === 'specs/demo');
    assert.ok(line, 'list prints a row for the specification');

    const read = await command(statusRun, 'status', dir, ['demo']);
    assert.equal(read.code, 0);
    assert.equal(read.stdout, `${line}\n`, 'the read form is the list line, not a shorter one');
    assert.deepEqual(snapshot(dir), before, 'the read form writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "status <slug> --json is the list element and passes the list schema": async () => {
  const dir = project();
  try {
    const before = snapshot(dir);
    const listed = await command(listRun, 'list', dir, [], true);
    const listPayload = JSON.parse(listed.stdout);
    const element = listPayload.specs.find((row) => row.spec === 'specs/demo');
    assert.ok(element, 'list --json carries the specification');

    const read = await command(statusRun, 'status', dir, ['demo'], true);
    assert.equal(read.code, 0);
    const payload = JSON.parse(read.stdout);
    assert.deepEqual(Object.keys(payload), ['event', 'command', 'specs']);
    assert.equal(payload.command, 'status');
    assert.deepEqual(payload.specs, [element], 'the status element is the list element');
    assert.deepEqual(Object.keys(payload.specs[0]), Object.keys(element), 'the key order is the list row\'s');

    // The element is the `list` row, so the object that schema declares is the one validated, with
    // the same `specs` the status payload printed.
    assert.deepEqual(
      validate('list', { event: 'result', command: 'list', specs: payload.specs }),
      { ok: true },
    );
    assert.deepEqual(snapshot(dir), before, 'the JSON read writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});
