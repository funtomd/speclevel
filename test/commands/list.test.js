// `list` (Requirements 11.1 and 11.6, contracts/cli.md): one line per specification, in name
// order, carrying the relative directory, the lane, the lifecycle status, the done and total task
// counts, the plan's next task and the branch; `--json` prints the `list` object of
// contracts/schemas.md and nothing else; a tree with no specification prints nothing and exits 0.
//
// Every case builds a throwaway project in an OS temp directory and calls the command module, so
// the resolution, the reading and the exit codes are exercised without spawning a second process.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { run as listRun } from '../../src/commands/list.js';
import { run as showRun } from '../../src/commands/show.js';
import { validate } from '../../src/schema.js';
import { runCli } from '../../test-support/cli.js';

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function list(dir, argv = []) {
  const sink = capture();
  const json = argv.includes('--json');
  const code = await listRun('list', argv, { dir, json, out: sink.out });
  return { code, stdout: sink.lines.join('') };
}

// The waves of a two-task plan: task 2 waits on task 1.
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

// A heavy specification in progress with a branch and one task done: the plan hands out task 2.
function heavy(dir) {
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
}

// A light brief that shipped: every task is done, so the plan hands out nothing and the branch is
// the empty field the brief template writes.
function light(dir) {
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
}

// A heavy specification whose intent declares no `kind` at all: discovery reads the lane as heavy.
function plain(dir) {
  write(dir, 'specs/plain/intent.md', `---
status: draft
updated: 2026-12-08
revision: 1
---

# Intent: plain
`);
}

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-list-'));
  heavy(dir);
  light(dir);
  plain(dir);
  return dir;
}

cases("one line per specification, in name order, with lane, status, progress, next and branch (+2)", {
  "one line per specification, in name order, with lane, status, progress, next and branch": async () => {
  const dir = project();
  try {
    const { code, stdout } = await list(dir);
    assert.equal(code, 0);
    const lines = stdout.split('\n').filter((line) => line !== '');
    assert.equal(lines.length, 3, 'one line per specification and no header');
    assert.match(
      lines[0],
      /^specs\/demo\s+heavy\s+in-progress\s+1\/2\s+next 2 Read the store\s+branch feature\/demo$/,
    );
    assert.match(
      lines[1],
      /^specs\/fix-redirect\s+light\s+shipped\s+2\/2\s+next \u2014\s+branch \u2014$/,
    );
    // A lane the frontmatter does not declare reads heavy, and a plan with no task prints 0/0.
    assert.match(lines[2], /^specs\/plain\s+heavy\s+draft\s+0\/0\s+next \u2014\s+branch \u2014$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a tree with no specification prints nothing and exits 0": async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-list-empty-'));
  try {
    const { code, stdout } = await list(dir);
    assert.equal(code, 0);
    assert.equal(stdout, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--json prints the list object, one element per specification, and it validates": async () => {
  const dir = project();
  try {
    const { code, stdout } = await list(dir, ['--json']);
    assert.equal(code, 0);
    const payload = JSON.parse(stdout);
    assert.deepEqual(validate('list', payload), { ok: true });

    assert.equal(payload.command, 'list');
    assert.deepEqual(Object.keys(payload), ['event', 'command', 'specs']);
    assert.deepEqual(payload.specs.map((spec) => spec.spec), [
      'specs/demo', 'specs/fix-redirect', 'specs/plain',
    ]);

    const [demo, briefed, undeclared] = payload.specs;
    assert.deepEqual(Object.keys(demo), ['spec', 'lane', 'status', 'done', 'tasks', 'next', 'branch']);
    assert.deepEqual(demo, {
      spec: 'specs/demo',
      lane: 'heavy',
      status: 'in-progress',
      done: 1,
      tasks: 2,
      next: { number: '2', title: 'Read the store' },
      branch: 'feature/demo',
    });
    assert.deepEqual(briefed.next, null);
    assert.equal(briefed.branch, null);
    assert.equal(undeclared.lane, 'heavy', 'an absent lane reads heavy');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("an empty tree prints the empty list object, not an error (+1)", {
  "an empty tree prints the empty list object, not an error": async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-list-empty-json-'));
  try {
    const { code, stdout } = await list(dir, ['--json']);
    assert.equal(code, 0);
    assert.deepEqual(JSON.parse(stdout), { event: 'result', command: 'list', specs: [] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an empty directory is not a specification: list omits it, list --json stays valid, show refuses it": async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-list-emptydir-'));
  try {
    heavy(dir);
    mkdirSync(path.join(dir, 'specs', 'hollow'), { recursive: true });

    const text = await list(dir);
    assert.equal(text.code, 0);
    assert.equal(
      text.stdout.split('\n').filter((line) => line !== '').length,
      1,
      'the empty directory prints no line',
    );
    assert.doesNotMatch(text.stdout, /specs\/hollow/);

    const json = await list(dir, ['--json']);
    assert.equal(json.code, 0);
    const payload = JSON.parse(json.stdout);
    assert.deepEqual(validate('list', payload), { ok: true });
    assert.deepEqual(payload.specs.map((spec) => spec.spec), ['specs/demo']);

    const sink = capture();
    await assert.rejects(showRun('show', ['specs/hollow'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_SPEC_NOT_FOUND');
      return true;
    });
    assert.equal(sink.lines.join(''), '', 'a refused show has no partial output');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// A directory under the specs root that holds no artifact is a finding, not a specification: `list`
// skips it exactly as `show` and `review` refuse it, so no row and no payload carries the empty
// entry's null status, which the closed status set of `src/schema.js` rejects.

// The boundary refusal: a positional argument or an unknown flag is a usage error, never a
// silent list of the tree.
test('list refuses an unexpected argument and an unknown flag with E_USAGE at exit 2', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-list-usage-'));
  try {
    const extra = runCli(['--dir', dir, 'list', 'bogus'], { cwd: dir });
    assert.equal(extra.status, 2);
    assert.equal(extra.stdout, '');
    assert.match(extra.stderr, /^E_USAGE: unexpected argument 'bogus'$/m);

    const flag = runCli(['--dir', dir, 'list', '--bogus'], { cwd: dir });
    assert.equal(flag.status, 2);
    assert.equal(flag.stdout, '');
    assert.match(flag.stderr, /^E_USAGE: unknown flag '--bogus'$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
