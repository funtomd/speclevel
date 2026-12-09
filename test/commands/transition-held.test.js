// The held-run line `status` prints ahead of the state line (Requirement 25.4).
//
// A live lock is held through `begin`, and the output is observed from the
// installed binary so the text a caller sees is what is asserted; releasing the
// lock and then writing a dead-pid header prove the line disappears.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { RUN_FILE, begin, end } from '../../src/runstate.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');

const INTENT = `---
status: grilled
branch:
started:
shipped:
archived:
updated: 2026-12-06
revision: 1
verdict: APPROVED
reviewed: 2026-12-06
blockers: 0
---

# Intent: demo

## Scope

One visible behaviour behind one command.

## Non-Goals

Nothing beyond that behaviour.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).
`;

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-transition-held-'));
  mkdirSync(path.join(dir, 'specs', 'demo'), { recursive: true });
  writeFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), INTENT);
  // The round an approval is earned by (contracts/lifecycle.md, "The review lock").
  writeFileSync(path.join(dir, 'specs', 'demo', 'review.md'),
    '## Round 1 \u2014 2026-12-06 \u2014 spec-review\n\n- verdict: APPROVED\n\n'
    + '**Verdict: APPROVED** \u00b7 0 blockers\n');
  return dir;
}

function status(dir) {
  return spawnSync(
    process.execPath,
    [CLI, 'status', 'demo', 'approved', '--agreed-by', 'alex', '--agreed-words', 'I agree', '--dir', dir],
    { cwd: dir, encoding: 'utf8' },
  );
}

test('a live lock prints the held line before the state line and nothing after it ends', () => {
  const dir = project();
  const specDir = path.join(dir, 'specs', 'demo');
  try {
    begin(specDir, { command: 'check', now: new Date(2026, 0, 2, 3, 4) });
    const held = status(dir);
    assert.equal(held.status, 0, held.stderr);
    const lines = held.stdout.split('\n').filter((line) => line !== '');
    assert.match(lines[0], /^reviewing since \d{2}:\d{2}$/);
    assert.equal(lines[0], 'reviewing since 03:04');
    assert.equal(lines[1], 'demo: grilled -> approved');
    assert.equal(lines.length, 2);

    end(specDir);
    const released = status(dir);
    assert.equal(released.status, 0, released.stderr);
    assert.equal(released.stdout, 'demo: approved -> approved\n');

    writeFileSync(
      path.join(specDir, RUN_FILE),
      JSON.stringify({ command: 'old', startedAt: '2000-01-01T00:00:00.000Z', pid: -1, args: [] }),
    );
    const dead = status(dir);
    assert.equal(dead.status, 0, dead.stderr);
    assert.equal(dead.stdout, 'demo: approved -> approved\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
