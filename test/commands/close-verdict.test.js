// The sixth close refusal: the closing round exists and names a reviewer, but its verdict is not
// `APPROVED` (contracts/lifecycle.md, "The close lock and the state `done`"; contracts/cli.md
// `E_CLOSE_VERDICT`). A round with `CHANGES REQUESTED`, `BLOCKED` or no verdict at all closes
// nothing, and the refusal leaves every byte of the primary artifact untouched.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { run as closeRun } from '../../src/commands/close.js';

const PRINCIPLES = `# Principles

1. **Visible behaviour** - a criterion states what a caller observes.
   Check: review Does the criterion name an observable effect?

2. **Announced steps** - a blocking step announces itself.
   Check: review Does the step print its start?

3. **Stated conditions** - every code names its condition.
   Check: review Does the code carry a condition?

4. **One root** - a specification lives in the specification root.
   Check: review Does the artifact live outside the root?

5. **One language** - the repository is written in English.
   Check: review Is the artifact in English?
`;

const INTENT = `---
kind: heavy
status: in-progress
agreed_by: alex
agreed_at: 2026-12-08
branch: feature/demo
started: 2026-12-08
shipped:
archived:
updated: 2026-12-08
revision: 1
---

# Intent: demo

## Scope

One visible behaviour behind one command.

## Non-Goals

Nothing beyond that behaviour.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).
2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: test/demo.test.js).
`;

const ARCHITECTURE = `# Architecture: demo

## Components

One command module.

## Data Model

No stored data.

## Error Model

One error code.

## CLI Surface

One command.

## Testing

The demo test.

The command is specified in \`contracts/core.md\`.
`;

const CONTRACT = `# Contract: core

## Interface

One command that prints an answer.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| \`input\` | string | The text to answer |

## Outputs

One line.

## Errors

| Code | Condition |
| --- | --- |
| \`E_EMPTY\` | The input is empty |
`;

const GRILL = `# Grill: demo

### Q1. What is printed?

**Answer.** The answer line.

**Change.** The command prints one line.

### Q2. What happens on empty input?

**Answer.** The empty-input code is printed.

**Change.** The error table gained the code.

### Q3. Where does the contract live?

**Answer.** Under the contracts directory.

**Change.** The architecture names the path.
`;

const TASKS_DONE = `# Tasks: demo

- [x] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - The command prints the answer or the empty-input error.
  - _Type: backend_
  - _Requirements: 1.1, 1.2_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":1,"tasks":["1"]}]}
\`\`\`
`;

const EVIDENCE = `${JSON.stringify({
  task: '1',
  owner: 'alex',
  claimedAt: '2026-12-08T10:00:00.000Z',
  claimCommit: 'abcdef1',
  doneAt: '2026-12-08T11:00:00.000Z',
  files: ['src/demo.js', 'specs/demo/tasks.md'],
}, null, 2)}\n`;

// A closing round in the contract's shape, with whatever verdict the case wants: the field form, the
// base `**Verdict: <V>**` line, or both. A round carrying neither is refused earlier, by `check`.
function review({ field, line }) {
  const fields = [
    '- agent: spec-review',
    '- model: test',
    '- date: 2026-12-09',
    '- kind: close',
    '- reviewer: agent-3',
  ];
  if (field !== undefined) {
    fields.push(`- verdict: ${field}`);
  }
  const body = line === undefined ? '' : `\n**Verdict: ${line}** \u00b7 1 blocker\n`;
  return `# Review: demo

## Round 1 \u2014 2026-12-09 \u2014 spec-review

${fields.join('\n')}
${body}`;
}

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

// A specification that passes the five existing closing checks, so the only thing a case can plant
// is the closing round's verdict.
function project(reviewText) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-close-verdict-'));
  write(dir, 'principles.md', PRINCIPLES);
  write(dir, 'specs/demo/intent.md', INTENT);
  write(dir, 'specs/demo/architecture.md', ARCHITECTURE);
  write(dir, 'specs/demo/grill.md', GRILL);
  write(dir, 'specs/demo/contracts/core.md', CONTRACT);
  write(dir, 'specs/demo/tasks.md', TASKS_DONE);
  write(dir, 'specs/demo/evidence/1.json', EVIDENCE);
  write(dir, 'specs/demo/review.md', reviewText);
  return dir;
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function refusal(reviewText, named) {
  const dir = project(reviewText);
  try {
    const before = readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8');
    const sink = capture();
    await assert.rejects(closeRun('close', ['demo'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_CLOSE_VERDICT');
      assert.equal(error.exit, 1);
      assert.ok(error.description.includes(named), `the message names ${named}: ${error.description}`);
      // The verdict of a closing round is the reviewing agent's, and the round already exists, so
      // `review --close` would be refused: the line names the skill that appends the verdict.
      assert.match(error.description, /run: \/speclevel-review demo$/);
      return true;
    });
    assert.deepEqual(sink.lines, [], 'the refusal comes before any output');
    assert.equal(readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8'), before,
      'a refused close writes nothing');
    assert.match(before, /^status: in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

cases("close refuses a closing round with CHANGES REQUESTED, naming the verdict (+2)", {
  "close refuses a closing round with CHANGES REQUESTED, naming the verdict": async () => {
  await refusal(review({ field: 'CHANGES REQUESTED', line: 'CHANGES REQUESTED' }), 'CHANGES REQUESTED');
},
  "close refuses a closing round whose only verdict is the base verdict line": async () => {
  await refusal(review({ line: 'BLOCKED' }), 'BLOCKED');
},
  "close closes on an APPROVED closing round, in either verdict form": async () => {
  for (const log of [
    review({ field: 'APPROVED', line: 'APPROVED' }),
    review({ line: 'APPROVED' }),
  ]) {
    const dir = project(log);
    try {
      const sink = capture();
      const code = await closeRun('close', ['demo'], { dir, out: sink.out });
      assert.equal(code, 0);
      assert.match(sink.lines.join(''), /^demo: in-progress -> done$/m);
      assert.match(readFileSync(path.join(dir, 'specs/demo/intent.md'), 'utf8'), /^status: done$/m);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
},
});
