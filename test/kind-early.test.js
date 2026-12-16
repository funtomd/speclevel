// The lane verdict is decided at authoring time, not after the work is done: a light declaration
// whose plan already writes more than five paths is refused before any task runs, so the fix costs
// one author edit (widen the artifacts or raise the lane) instead of reopening every closed task.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = path.join(ROOT, 'bin', 'speclevel.js');

const BRIEF = `---
kind: light
type: change
status: approved
agreed_by: e2e
agreed_at: 2026-12-09
branch:
started: 2026-12-01
shipped:
updated: 2026-12-09
verdict: APPROVED
reviewed: 2026-12-09
blockers: 0
stage-requirements: human
---

# Brief: keep the query string across a redirect

State: open
Questions: none \u2014 the change is two lines of a command and the owner's table settled both.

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
- The status code of the redirect.

## Verification

\`\`\`bash
npm test
\`\`\`
`;

// Six distinct written paths across two three-path blocks: a light declaration that has already
// grown past the breadth limit.
const TASKS = `# Tasks: demo

- [ ] 1. Carry the query string through the first modules

  - Files: \`src/a.js\`, \`src/b.js\`, \`src/c.js\`
  - Outputs: \`src/a.js\`, \`src/b.js\`, \`src/c.js\`
  - Inputs: none
  - The redirect keeps the request query string in the first modules.
  - _Type: backend_
  - _Requirements: 1_
  - _Tests: yes_

- [ ] 2. Carry the query string through the remaining modules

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

const PRINCIPLES = `# Principles

1. **Visible behaviour** \u2014 a criterion states what a caller observes.
   Check: review Does the criterion name an observable effect?

2. **One language** \u2014 the repository is written in English.
   Check: review Is the artifact in English?
`;

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-kind-early-'));
  const put = (file, text) => {
    const full = path.join(dir, ...file.split('/'));
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  };
  put('principles.md', PRINCIPLES);
  put('specs/demo/brief.md', BRIEF);
  put('specs/demo/tasks.md', TASKS);
  put('test/link.test.js', "test('keeps query', () => {});\ntest('keeps once', () => {});\n");
  return dir;
}

function cli(dir, args) {
  return spawnSync(process.execPath, [BIN, ...args, '--dir', dir], { encoding: 'utf8' });
}

function lastJson(stdout) {
  const lines = String(stdout ?? '').split(/\r?\n/).filter((line) => line.startsWith('{'));
  return lines.length === 0 ? null : JSON.parse(lines[lines.length - 1]);
}

function findingsOf(stdout) {
  const report = lastJson(stdout)?.report;
  assert.ok(report, 'the command printed a report');
  return [
    ...report.checked.flatMap((entry) => entry.findings),
    ...(report.global ?? []),
  ];
}

test('check --all reports KIND_UNDERSTATED from the plan before any evidence record exists', () => {
  const dir = project();
  try {
    const result = cli(dir, ['check', 'specs/demo', '--all', '--json']);
    assert.equal(result.status, 1, result.stderr);
    const findings = findingsOf(result.stdout);
    const understated = findings.filter((finding) => finding.code === 'KIND_UNDERSTATED');
    assert.equal(understated.length, 1);
    assert.equal(understated[0].severity, 'critical');
    assert.match(understated[0].message, /breadth/);
    assert.equal(findings.some((finding) => finding.code === 'EVIDENCE_MISSING'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('start refuses a light specification with a wide plan before any task is claimed', () => {
  const dir = project();
  try {
    const result = cli(dir, ['start', 'demo', '--branch', 'feature/demo']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /R_CHECK/);
    assert.match(result.stderr, /KIND_UNDERSTATED/);
    assert.match(result.stderr, /breadth/);

    const brief = readFileSync(path.join(dir, 'specs', 'demo', 'brief.md'), 'utf8');
    assert.match(brief, /^status: approved$/m, 'a refused start writes no lifecycle move');
    assert.match(brief, /^State: open$/m, 'a refused start claims no task');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('lane reports the breadth trigger from the plan source, with no evidence record', () => {
  const dir = project();
  try {
    const result = cli(dir, ['lane', 'demo', '--json']);
    assert.equal(result.status, 0, result.stderr);
    const payload = lastJson(result.stdout);
    assert.equal(payload.verdict, 'heavy');
    const breadth = payload.triggers.find((trigger) => trigger.id === 'breadth');
    assert.ok(breadth, 'breadth fired');
    assert.equal(breadth.source, 'plan');
    assert.equal(breadth.fact, '6 paths');
    assert.ok(payload.facts.paths.includes('src/f.js'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
