// `check <path>`: the path supplies the root (task 1's block; amendment 001, decision 6).
//
// The ordinary case is a checkout that carries the example and no configured `specs/` root. A path
// that exists resolves the search before the configured root is demanded; a run with no path, and a
// path that supplies no search of its own, still answer `E_NOT_FOUND` when the configured root is
// missing. Every case builds a throwaway project, so the command never reads the repository's own
// specifications.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { run } from '../../src/commands/check.js';
import { CliError } from '../../src/exit.js';

const INTENT = `---
kind: heavy
status: grilled
updated: 2026-12-08
revision: 1
---

# Intent: demo

## Scope

One visible behaviour.

## Non-Goals

Nothing else.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).
`;

function project() {
  return mkdtempSync(path.join(tmpdir(), 'speclevel-check-'));
}

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function check(dir, argv) {
  const sink = capture();
  const code = await run('check', argv, { dir, json: true, out: sink.out });
  const events = sink.lines.map((line) => JSON.parse(line));
  return { code, report: events[events.length - 1].report };
}

async function notFound(argv, dir) {
  await assert.rejects(
    () => run('check', argv, { dir, json: true, out: () => {} }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.code, 'E_NOT_FOUND');
      return true;
    },
  );
}

test('a path that names a project root supplies its own specs directory', async () => {
  const dir = project();
  try {
    write(dir, 'examples/todo-cli/specs/demo/intent.md', INTENT);

    // No `specs/` at the project root, exactly as a clean checkout of this repository has none.
    const { code, report } = await check(dir, ['examples/todo-cli', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked.length, 1);
    assert.equal(report.checked[0].spec, 'specs/demo', 'the example is the root, so the path is short');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a path run ignores --specs-dir and still finds the folder's own specifications", async () => {
  const dir = project();
  try {
    // The subfolder carries its own `specs/` and the project root carries none, exactly as a clean
    // checkout of this repository has none. A path run does not consult the flag at all — the
    // configured root "is demanded only by a run that has no `<path>` to resolve"
    // (`contracts/cli.md`) — so the run still checks the example's own `specs/`.
    write(dir, 'examples/todo-cli/specs/demo/intent.md', INTENT);

    const { code, report } = await check(dir, ['examples/todo-cli', '--specs-dir', 'specs', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked.length, 1);
    assert.equal(report.checked[0].spec, 'specs/demo', 'the subfolder is the root, so the path is short');
    assert.equal(report.summary.specs, 1, 'the specification under the folder root was validated');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a path that names one specification is the target, with no configured root on disk', async () => {
  const dir = project();
  try {
    write(dir, 'examples/todo-cli/specs/demo/intent.md', INTENT);

    const { code, report } = await check(dir, ['examples/todo-cli/specs/demo', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked[0].spec, 'examples/todo-cli/specs/demo');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a path that names a specifications directory is the search', async () => {
  const dir = project();
  try {
    write(dir, 'my-specs/demo/intent.md', INTENT);

    const { code, report } = await check(dir, ['my-specs', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked[0].spec, 'my-specs/demo');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a run with no path still demands the configured root: E_NOT_FOUND', async () => {
  const dir = project();
  try {
    // No `specs/` directory at all, and no positional path to resolve.
    await notFound([], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a path that supplies no search still demands the configured root: E_NOT_FOUND', async () => {
  const dir = project();
  try {
    // The path names the project root and no root is configured. The path resolves to nothing of
    // its own, so the run cannot do without the configured root and refuses exactly as a bare call
    // does — a green report for a tree it never looked at is the defect this case guards.
    await notFound(['.'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a configured root named by --specs-dir that does not exist is E_NOT_FOUND', async () => {
  const dir = project();
  try {
    await notFound(['--specs-dir', 'missing'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a path run ignores --specs-dir that repeats the path and checks the specifications it names', async () => {
  const dir = project();
  try {
    // The reproduction, `check specs --specs-dir specs`. The path names the specifications
    // directory, so it is the search; the flag adds nothing and must not be judged against the path
    // (which read `specs/specs` and refused a root that exists). A path run behaves exactly as if
    // the flag were not given (`contracts/cli.md`: the configured root "is demanded only by a run
    // that has no `<path>` to resolve").
    write(dir, 'specs/demo/intent.md', INTENT);

    const { code, report } = await check(dir, ['specs', '--specs-dir', 'specs', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked.length, 1);
    assert.equal(report.checked[0].spec, 'specs/demo');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a path run ignores --specs-dir naming nothing on disk', async () => {
  const dir = project();
  try {
    // The flag is not consulted on a path run: it may name something that does not exist and the
    // run must still check the tree the path supplies. The refusal the errors table states belongs
    // to a run with no path to resolve (`contracts/cli.md`).
    write(dir, 'examples/todo-cli/specs/demo/intent.md', INTENT);
    const { code, report } = await check(dir, ['examples/todo-cli', '--specs-dir', 'missing', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked.length, 1);
    assert.equal(report.checked[0].spec, 'specs/demo');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a path run reads the specs directory from the project config, not only from --specs-dir', async () => {
  const dir = project();
  try {
    // The project configures another root; `specs/` does not exist, so a run that read only the flag
    // would search an empty tree and answer a green report for specifications it never looked at.
    write(dir, '.speclevel/config.json', '{"version":1,"specsDir":"my-specs"}\n');
    write(dir, 'my-specs/demo/intent.md', INTENT);

    const { code, report } = await check(dir, ['.', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked.length, 1, 'the configured root is the tree the path run checks');
    assert.equal(report.checked[0].spec, 'my-specs/demo');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a path that names a project root reads that project's own configured root", async () => {
  const dir = project();
  try {
    // The path is a project of its own, so the root it holds is the one its own config names. The
    // caller's config is not consulted: reading it would look for `examples/todo-cli/root-specs`,
    // find nothing, and fall through to a container search that reports a name the project does not
    // use. A path run resolves "using that project's own configured root" (`contracts/cli.md`).
    write(dir, '.speclevel/config.json', '{"version":1,"specsDir":"root-specs"}\n');
    write(dir, 'root-specs/other/intent.md', INTENT);
    write(dir, 'examples/todo-cli/.speclevel/config.json', '{"version":1,"specsDir":"my-specs"}\n');
    write(dir, 'examples/todo-cli/my-specs/demo/intent.md', INTENT);

    const { code, report } = await check(dir, ['examples/todo-cli', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked.length, 1);
    assert.equal(report.checked[0].spec, 'my-specs/demo', 'the folder is the root, so the path is short');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a path that does not exist is E_NOT_FOUND', async () => {
  const dir = project();
  try {
    await notFound(['examples/ghost'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
