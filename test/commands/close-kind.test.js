// Close and the shared close/check predicate: KIND_UNDERSTATED from breadth the implementation
// evidence introduced is reported as ignored, never blocks close, and retrying close on an
// already-done specification is idempotent.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { run as closeRun } from '../../src/commands/close.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BIN = path.join(ROOT, 'bin', 'speclevel.js');

const PRINCIPLES = `# Principles

1. **Visible behaviour** - a criterion states what a caller observes.
   Check: review Does the criterion name an observable effect?

2. **One language** - the repository is written in English.
   Check: review Is the artifact in English?
`;

const BRIEF = (status) => `---
kind: light
type: change
status: ${status}
agreed_by: e2e
agreed_at: 2026-12-09
branch: feature/demo
started: 2026-12-01
shipped:
updated: 2026-12-10
verdict: APPROVED
reviewed: 2026-12-09
blockers: 0
stage-requirements: human
---

# Brief: keep the query string across a redirect

State: ${status === 'done' ? 'done' : 'open'}
Questions: none \u2014 the files settle every boundary and the change is one line.

## Behaviour

A request to a moved page keeps its query string, so a filtered list stays filtered after
the redirect.

## Acceptance

1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry the
   same query string (check: \`test/link.test.js\` > keeps query).
2. WHEN the target page already carries the same parameter THEN THE REDIRECT SHALL keep the
   request value once (check: \`test/link.test.js\` > keeps once).

## Out of Scope

- Redirects between hosts.

## Verification

\`\`\`bash
npm test
\`\`\`
`;

// Six distinct written paths across two three-path blocks: the plan and the evidence fit the light
// lane at authoring time, and the breadth trigger fires once the work is measured at close.
const TASKS = `# Tasks: demo

- [x] 1. Carry the query string through the first modules

  - Files: \`src/a.js\`, \`src/b.js\`, \`src/c.js\`
  - Outputs: \`src/a.js\`, \`src/b.js\`, \`src/c.js\`
  - Inputs: none
  - The redirect keeps the request query string in the first modules.
  - _Type: backend_
  - _Requirements: 1_
  - _Tests: yes_

- [x] 2. Carry the query string through the remaining modules

  - Files: \`src/d.js\`, \`src/e.js\`, \`src/f.js\`
  - Outputs: \`src/d.js\`, \`src/e.js\`, \`src/f.js\`
  - Inputs: none
  - The redirect keeps the request query string in the remaining modules.
  - _Type: backend_
  - _Requirements: 2_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{
  "waves": [ { "id": 0, "tasks": ["1", "2"], "dependsOn": [] } ],
  "after": {}
}
\`\`\`

## Constitution Check

- 1. pass
- 3. pass
- 4. pass
`;

const REVIEW = `# Review: demo

## Round 1 - 2026-12-09 - reviewer

- kind: text
- reviewer: reviewer

**Verdict: APPROVED** \u00b7 0 blockers

## Round 2 - 2026-12-10 - reviewer

- kind: close
- reviewer: reviewer

**Verdict: APPROVED** \u00b7 0 blockers
`;

function project(status = 'in-progress') {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-close-kind-'));
  const put = (file, text) => {
    const full = path.join(dir, ...file.split('/'));
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  };
  put('principles.md', PRINCIPLES);
  put('test/link.test.js', "test('keeps query', () => {});\ntest('keeps once', () => {});\n");
  put('specs/demo/brief.md', BRIEF(status));
  put('specs/demo/tasks.md', TASKS);
  for (const number of ['1', '2']) {
    put(`specs/demo/evidence/${number}.json`, JSON.stringify({
      task: number,
      owner: 'alex',
      claimedAt: '2026-12-09T10:00:00.000Z',
      claimCommit: 'abcdef1',
      doneAt: '2026-12-09T11:00:00.000Z',
      files: ['src/a.js'],
      commitPaths: ['src/a.js'],
    }, null, 2));
  }
  put('specs/demo/review.md', REVIEW);
  return dir;
}

function cli(dir, args) {
  return spawnSync(process.execPath, [BIN, ...args, '--dir', dir], { encoding: 'utf8' });
}

test('check --all still reports KIND_UNDERSTATED from the six-path plan', () => {
  const dir = project();
  try {
    const result = cli(dir, ['check', 'specs/demo', '--all', '--json']);
    assert.equal(result.status, 1, 'check keeps its own critical exit');
    const report = JSON.parse(
      result.stdout.trim().split('\n').filter((line) => line.startsWith('{')).pop(),
    ).report;
    const findings = [
      ...report.checked.flatMap((entry) => entry.findings),
      ...(report.global ?? []),
    ];
    const understated = findings.filter((finding) => finding.code === 'KIND_UNDERSTATED');
    assert.equal(understated.length, 1);
    assert.equal(understated[0].severity, 'critical');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('close exits 0 and records done when the only critical is ignored KIND_UNDERSTATED', () => {
  const dir = project();
  try {
    const result = cli(dir, ['close', 'demo']);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /^demo: in-progress -> done$/m);
    assert.match(result.stdout, /^ignored: brief\.md KIND_UNDERSTATED: /m);
    const brief = readFileSync(path.join(dir, 'specs', 'demo', 'brief.md'), 'utf8');
    assert.match(brief, /^status: done$/m);
    assert.match(brief, /^State: done$/m);

    // Retry on an already-done specification is idempotent: exit 0, no duplicate round.
    const again = cli(dir, ['close', 'demo']);
    assert.equal(again.status, 0, `${again.stdout}\n${again.stderr}`);
    assert.match(again.stdout, /^demo: done -> done$/m);
    assert.equal(readFileSync(path.join(dir, 'specs', 'demo', 'review.md'), 'utf8'), REVIEW);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('close done already and APPROVED is idempotent through the command too', async () => {
  const dir = project('done');
  try {
    const lines = [];
    const code = await closeRun('close', ['demo'], { dir, out: (text) => lines.push(text) });
    assert.equal(code, 0);
    assert.match(lines.join(''), /^demo: done -> done$/m);
    assert.match(lines.join(''), /^ignored: brief\.md KIND_UNDERSTATED: /m);
    assert.match(readFileSync(path.join(dir, 'specs', 'demo', 'brief.md'), 'utf8'), /^status: done$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
