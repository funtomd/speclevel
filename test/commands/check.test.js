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

test('a path that names a project root resolves --specs-dir against that folder', async () => {
  const dir = project();
  try {
    // The subfolder carries its own `specs/` and the project root carries none, exactly as a clean
    // checkout of this repository has none. `--specs-dir specs` therefore names the subfolder's own
    // directory: judged against the project root instead, the run would be refused although the path
    // supplies the search and the configured root is demanded only by a run with none
    // (`contracts/cli.md`, the errors table).
    write(dir, 'examples/todo-cli/specs/demo/intent.md', INTENT);

    const { code, report } = await check(dir, ['examples/todo-cli', '--specs-dir', 'specs', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked.length, 1);
    assert.equal(report.checked[0].spec, 'specs/demo', 'the subfolder is the root, so the path is short');
    assert.equal(report.summary.specs, 1, 'the specification under the flag-named root was validated');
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

test('a path run with --specs-dir naming nothing on disk is E_NOT_FOUND', async () => {
  const dir = project();
  try {
    // The path supplies a root of its own, so a typo in the flag used to be skipped silently and the
    // run reported on a tree the user never named. The flag names a root on disk or the run refuses:
    // "`--specs-dir` naming a missing root stays `E_NOT_FOUND`" (`contracts/cli.md`).
    write(dir, 'examples/todo-cli/specs/demo/intent.md', INTENT);
    await notFound(['examples/todo-cli', '--specs-dir', 'missing'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a --specs-dir value that names nothing inside the path is E_NOT_FOUND, not a container search', async () => {
  const dir = project();
  try {
    // The reproduction: the flag was written relative to the project root, so judged against the
    // path it names `sub/sub/specs`, which is not on disk. The run fell through to a container
    // search and answered `0 specs, 0 critical` — a green report over a tree nobody read. The value
    // is judged against the path, and a value that names nothing there is the same `E_NOT_FOUND`
    // a bare run answers for a missing configured root (`contracts/cli.md`, the errors table).
    write(dir, 'sub/specs/demo/intent.md', INTENT);
    const lines = [];
    await assert.rejects(
      () => run('check', ['sub', '--specs-dir', 'sub/specs'], { dir, json: true, out: (text) => lines.push(text) }),
      (error) => {
        assert.ok(error instanceof CliError);
        assert.equal(error.code, 'E_NOT_FOUND');
        assert.equal(error.exit, 2);
        return true;
      },
    );
    assert.deepEqual(lines, [], 'the refusal prints no report');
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

test('a path that does not exist is E_NOT_FOUND', async () => {
  const dir = project();
  try {
    await notFound(['examples/ghost'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
