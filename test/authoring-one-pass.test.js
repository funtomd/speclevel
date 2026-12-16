// One authoring pass end to end: one block file, one `author` call, one `check --all`, stage walk as
// CLI bookkeeping, then the review gate opens the work. The loop performs no per-stage model call
// and no second check while the tree is unchanged.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = path.join(ROOT, 'bin', 'speclevel.js');

const BRIEF_BODY = `# Brief: keep the query string across a redirect

State: open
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

// Five distinct written paths: under the breadth limit, so the light declaration stays light.
const TASKS_BODY = `# Tasks: demo

- [ ] 1. Carry the query string through the redirect modules

  - Files: \`src/a.js\`, \`src/b.js\`, \`src/c.js\`
  - Outputs: \`src/a.js\`, \`src/b.js\`, \`src/c.js\`
  - Inputs: none
  - The redirect keeps the request query string in the first modules.
  - _Type: backend_
  - _Requirements: 1_
  - _Tests: yes_

- [ ] 2. Keep the query value once

  - Files: \`src/d.js\`, \`src/e.js\`
  - Outputs: \`src/d.js\`, \`src/e.js\`
  - Inputs: none
  - The redirect keeps the request value once.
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

const BLOCKS = `@@brief\n${BRIEF_BODY}\n@@tasks\n${TASKS_BODY}\n`;

const PRINCIPLES = `# Principles

1. **Visible behaviour** \u2014 a criterion states what a caller observes.
   Check: review Does the criterion name an observable effect?

2. **Announced steps** \u2014 a blocking step announces itself.
   Check: review Does the step print its start?

3. **Stated conditions** \u2014 every code names its condition.
   Check: review Does the code carry a condition?

4. **One root** \u2014 a specification lives in the specification root.
   Check: review Does the artifact live outside the root?

5. **One language** \u2014 the repository is written in English.
   Check: review Is the artifact in English?
`;

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-one-pass-'));
  writeFileSync(path.join(dir, 'principles.md'), PRINCIPLES);
  mkdirSync(path.join(dir, 'test'), { recursive: true });
  writeFileSync(
    path.join(dir, 'test', 'link.test.js'),
    "test('keeps query', () => {});\ntest('keeps once', () => {});\n",
  );
  writeFileSync(path.join(dir, 'blocks.txt'), BLOCKS);
  return dir;
}

function cli(dir, args) {
  return spawnSync(process.execPath, [BIN, ...args, '--dir', dir], { encoding: 'utf8' });
}

test('light lane: one block file, one check --all, stage bookkeeping, then start without a second check', () => {
  const dir = project();
  try {
    const created = cli(dir, ['new', 'demo', '--kind', 'light', '--source', 'Keep the query string across a redirect.']);
    assert.equal(created.status, 0, created.stderr);

    const authored = cli(dir, ['author', 'demo', '--file', 'blocks.txt']);
    assert.equal(authored.status, 0, authored.stderr);
    assert.match(authored.stdout, /wrote specs\/demo\/brief\.md/);
    assert.match(authored.stdout, /wrote specs\/demo\/tasks\.md/);

    const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
    assert.equal(checked.status, 0, `check reports ${checked.stdout}\n${checked.stderr}`);
    const report = JSON.parse(
      checked.stdout.split(/\r?\n/).filter((line) => line.startsWith('{')).pop(),
    ).report;
    assert.equal(report.summary.critical, 0, 'the single authoring pass is mechanically green');
    assert.equal(report.checked[0].findings.filter((finding) => finding.severity === 'critical').length, 0);

    // Stage walk is CLI bookkeeping: the human signs requirements in one call, no agent stage call.
    const staged = cli(dir, ['stage', 'demo', 'requirements', '--human', '--note', 'the brief is settled']);
    assert.equal(staged.status, 0, staged.stderr);
    assert.match(readFileSync(path.join(dir, 'specs', 'demo', 'brief.md'), 'utf8'), /^stage-requirements: human$/m);

    // The review door opens the gate; a recorded APPROVED round approves it.
    const review = cli(dir, ['review', 'demo']);
    assert.equal(review.status, 0, review.stderr);
    writeFileSync(path.join(dir, 'specs', 'demo', 'review.md'), [
      '## Round 1 \u2014 2026-12-16 \u2014 reviewer',
      '',
      '- kind: text',
      '- reviewer: e2e',
      '',
      '**Verdict: APPROVED** \u00b7 0 blockers',
      '',
    ].join('\n'));
    const recorded = cli(dir, ['review', 'demo', '--scope', '--agreed-by', 'e2e']);
    assert.equal(recorded.status, 0, recorded.stderr);

    const started = cli(dir, ['start', 'demo', '--branch', 'feature/demo']);
    assert.equal(started.status, 0, started.stderr);
    assert.match(started.stdout, /^demo: approved -> in-progress$/m);
    assert.match(started.stdout, /^wave 0 \u00b7 2 open$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
