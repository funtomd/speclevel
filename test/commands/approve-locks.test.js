// The approval locks of the aligned lifecycle (contracts/lifecycle.md, "The review lock";
// contracts/cli.md, the four rows): `status <slug> approved` is earned by the artifacts behind it —
// the grill reached `grilled`, a review round with an `APPROVED` verdict, and a blocker count of
// zero — and `status <slug> grilled` refuses a heavy grill that reports a critical finding. Every
// refusal is asserted twice: the error it raises and the artifact it leaves untouched.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { run } from '../../src/commands/transition.js';

const INTENT_BODY = `# Intent: demo

## Scope

One visible behaviour behind one command.

## Non-Goals

Nothing beyond that behaviour.

## Acceptance

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).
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

const ROUND = `## Round 1 \u2014 2026-12-09

- agent: spec-review
- model: test-model
- date: 2026-12-09
- kind: text
- verdict: APPROVED

**Verdict: APPROVED** \u00b7 0 blockers
`;

function intent(status, overrides = {}) {
  const fields = {
    status,
    branch: '',
    started: '',
    shipped: '',
    archived: '',
    updated: '2026-12-09',
    revision: 1,
    ...overrides,
  };
  const lines = ['---'];
  for (const [key, value] of Object.entries(fields)) {
    lines.push(value === '' ? `${key}:` : `${key}: ${value}`);
  }
  lines.push('---', '');
  return `${lines.join('\n')}${INTENT_BODY}`;
}

// A light brief with the fields its lane reads; `State:` is the brief's own progress word.
function brief(status) {
  return `---
kind: light
type: change
status: ${status}
updated: 2026-12-09
revision: 1
---

# Brief: demo

State: open

## Behaviour

A request to a moved page keeps its query string after the redirect.
`;
}

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function project(status, overrides = {}, options = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-approve-locks-'));
  write(dir, 'specs/demo/intent.md', intent(status, overrides));
  if (options.grill !== false) {
    write(dir, 'specs/demo/grill.md', options.grill ?? GRILL);
  }
  if (options.review !== undefined) {
    write(dir, 'specs/demo/review.md', options.review);
  }
  return dir;
}

function read(dir, file = 'specs/demo/intent.md') {
  return readFileSync(path.join(dir, file), 'utf8');
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

const ATTESTATION = ['--agreed-by', 'alex'];

async function refusal(dir, name, argv, code, pattern) {
  const before = read(dir);
  const sink = capture();
  await assert.rejects(run(name, argv, { dir, out: sink.out }), (error) => {
    assert.equal(error.code, code);
    assert.equal(error.exit, 1);
    assert.match(error.description, pattern);
    return true;
  });
  assert.deepEqual(sink.lines, [], 'the refusal comes before any output');
  assert.equal(read(dir), before, 'the artifact is untouched');
}

cases("approving a draft is R_NOT_GRILLED and names the status command (+2)", {
  "approving a draft is R_NOT_GRILLED and names the status command": async () => {
  const dir = project('draft');
  try {
    await refusal(dir, 'status', ['demo', 'approved', ...ATTESTATION],
      'R_NOT_GRILLED', /speclevel status demo grilled/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "approving with no review round is R_NOT_REVIEWED and names the review verb": async () => {
  const dir = project('grilled');
  try {
    await refusal(dir, 'status', ['demo', 'approved', ...ATTESTATION],
      'R_NOT_REVIEWED', /speclevel review demo/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a review round under a verdict other than APPROVED is R_NOT_REVIEWED": async () => {
  const dir = project('grilled', { verdict: 'CHANGES REQUESTED' }, { review: ROUND });
  try {
    await refusal(dir, 'status', ['demo', 'approved', ...ATTESTATION],
      'R_NOT_REVIEWED', /the frontmatter verdict is "CHANGES REQUESTED", not "APPROVED"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("an open blocker count is R_BLOCKERS (+2)", {
  "an open blocker count is R_BLOCKERS": async () => {
  const dir = project('grilled', { verdict: 'APPROVED', blockers: 2 }, { review: ROUND });
  try {
    await refusal(dir, 'status', ['demo', 'approved', ...ATTESTATION],
      'R_BLOCKERS', /2 blocker\(s\) are open/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an approved round with no blocker approves and records the attestation": async () => {
  const dir = project('grilled', { verdict: 'APPROVED', blockers: 0 }, { review: ROUND });
  try {
    const sink = capture();
    const code = await run('status', ['demo', 'approved', ...ATTESTATION], { dir, out: sink.out });

    assert.equal(code, 0);
    assert.equal(sink.lines.join(''), 'demo: grilled -> approved\n');
    const text = read(dir);
    assert.match(text, /^status: approved$/m);
    assert.match(text, /^agreed_by: alex$/m);
    assert.match(text, /^agreed_at: \d{4}-\d{2}-\d{2}$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a repeated approval is a no-op that reads no lock": async () => {
  const dir = project('approved');
  try {
    const before = read(dir);
    const sink = capture();
    const code = await run('status', ['demo', 'approved', ...ATTESTATION], { dir, out: sink.out });

    assert.equal(code, 0);
    assert.equal(sink.lines.join(''), 'demo: already approved\n');
    assert.equal(read(dir), before, 'the no-op writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("moving to grilled on a critical grill is R_GRILL and names the add verb (+1)", {
  "moving to grilled on a critical grill is R_GRILL and names the add verb": async () => {
  const grill = '# Grill: demo\n\n### Q1. What is printed?\n\n**Answer.** ???\n';
  const dir = project('draft', {}, { grill });
  try {
    await refusal(dir, 'status', ['demo', 'grilled'],
      'R_GRILL', /GRILL_[\w]+: .*speclevel add demo question/s);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a light brief reaches grilled with no grill.md to judge": async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-approve-locks-'));
  try {
    write(dir, 'specs/demo/brief.md', brief('draft'));
    const sink = capture();
    const code = await run('status', ['demo', 'grilled'], { dir, out: sink.out });

    assert.equal(code, 0);
    assert.equal(sink.lines.join(''), 'demo: draft -> grilled\n');
    assert.match(read(dir, 'specs/demo/brief.md'), /^status: grilled$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});
