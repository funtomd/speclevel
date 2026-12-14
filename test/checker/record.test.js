// The recorded scope against the set the specification implies (contracts/record.md, "What the
// scope must cover"). Every case is an in-memory tree, so the comparison is proved without a
// temporary directory: the checker reads no disk of its own.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { checkRecord } from '../../src/checker/record.js';
import { createMemoryTree } from '../../src/tree.js';

function intent(scope) {
  const lines = ['---', 'status: approved', 'verdict: APPROVED', 'reviewed: 2026-12-09', 'blockers: 0'];
  if (scope !== null) {
    lines.push(`scope: ${scope}`);
  }
  lines.push('---', '', '# Intent: demo', '');
  return lines.join('\n');
}

function tree(scope) {
  return createMemoryTree({
    'specs/demo/intent.md': intent(scope),
    'specs/demo/tasks.md': ['# Plan', '', '- [x] 1. A task', '  - Files: `src/a.js`, `test/a.test.js`', ''].join('\n'),
    'specs/demo/contracts/cli.md': '# Contract: cli\n',
    'specs/demo/contracts/whole.md': '# Contract: whole\n',
    'specs/demo/amendments/001-fragment.md': ['# Amendment 001', '', '### `contracts/whole.md` - a fragment', ''].join('\n'),
    'src/a.js': 'export const a = 1;\n',
    'test/a.test.js': 'test("a", () => {});\n',
  });
}

const FULL = 'intent.md, contracts/cli.md, contracts/whole.md, tasks.md, src/a.js, test/a.test.js';

function codes(scope) {
  return checkRecord({ dir: 'specs/demo', tree: tree(scope) }).map((finding) => finding.code);
}

cases("a scope that covers every implied path reports nothing (+2)", {
  "a scope that covers every implied path reports nothing": () => {
  assert.deepEqual(codes(FULL), []);
},
  "a scope missing an artifact is RECORD_SCOPE_NARROW naming it": () => {
  const scope = FULL.split(', ').filter((entry) => entry !== 'contracts/cli.md').join(', ');
  const findings = checkRecord({ dir: 'specs/demo', tree: tree(scope) });
  assert.deepEqual(findings.map((finding) => finding.code), ['RECORD_SCOPE_NARROW']);
  assert.equal(findings[0].severity, 'critical');
  assert.match(findings[0].message, /contracts\/cli\.md/);
},
  "a scope covering the artifacts and contracts is complete even when a task wrote a file": () => {
  const scope = 'intent.md, contracts/cli.md, contracts/whole.md, tasks.md';
  assert.deepEqual(codes(scope), []);
},
});


// Item G of the lifecycle cleanup: a file a task created after the round is not a required read — the
// record is about the artifacts and the contracts, and the task's own output is guarded by `done` and
// its evidence record. A correct review must not be called narrow by the code it led to.

cases("a task path is never required, whether or not the tree holds it (+2)", {
  "a task path is never required, whether or not the tree holds it": () => {
  // A pre-implementation round cannot open a file the tasks have not written, and a file the task wrote
  // afterwards is the task's own business: neither is a scope entry.
  const spec = createMemoryTree({
    'specs/demo/intent.md': intent('intent.md, contracts/cli.md, contracts/whole.md, tasks.md'),
    'specs/demo/tasks.md': ['# Plan', '', '- [ ] 1. A task', '  - Files: `src/ghost.js`', ''].join('\n'),
    'specs/demo/contracts/cli.md': '# Contract: cli\n',
    'specs/demo/contracts/whole.md': '# Contract: whole\n',
    'src/ghost.js': 'export const ghost = 1;\n',
  });
  assert.deepEqual(checkRecord({ dir: 'specs/demo', tree: spec }), []);
},
  "a scope missing an amendment fragment is RECORD_SCOPE_NARROW naming it": () => {
  const scope = FULL.split(', ').filter((entry) => entry !== 'contracts/whole.md').join(', ');
  const findings = checkRecord({ dir: 'specs/demo', tree: tree(scope) });
  assert.deepEqual(findings.map((finding) => finding.code), ['RECORD_SCOPE_NARROW']);
  assert.match(findings[0].message, /contracts\/whole\.md/);
},
  "a project-relative scope path covers its specification-relative artifact": () => {
  const scope = FULL.split(', ')
    .map((entry) => `specs/demo/${entry}`)
    .join(', ');
  assert.deepEqual(codes(scope), []);
},
});



cases("a specification with no recorded scope reports nothing (+1)", {
  "a specification with no recorded scope reports nothing": () => {
  assert.deepEqual(codes(null), []);
},
  "the review ledger is never required in the scope it records": () => {
  const spec = createMemoryTree({
    'specs/demo/intent.md': intent('intent.md, contracts/cli.md, tasks.md, src/a.js'),
    'specs/demo/tasks.md': ['# Plan', '', '- [x] 1. A task', '  - Files: `src/a.js`', ''].join('\n'),
    'specs/demo/contracts/cli.md': '# Contract: cli\n',
    'specs/demo/review.md': '# Review\n\n### Round 1\n',
    'src/a.js': 'export const a = 1;\n',
  });
  assert.deepEqual(checkRecord({ dir: 'specs/demo', tree: spec }), []);
},
});
