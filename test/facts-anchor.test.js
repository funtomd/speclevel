// Fact Register anchors: a fact is pinned to a file and a symbol or token, not to a line number,
// so a later edit that shifts lines leaves the citation valid. The legacy `path:line` shape still
// resolves, and a missing symbol or missing fact token is still reported.

import test from 'node:test';
import assert from 'node:assert/strict';

import { checkFacts } from '../src/checker/closure.js';
import { createMemoryTree } from '../src/tree.js';

const SOURCE = "export const GUARD_STEPS = Object.freeze(['plan', 'review']);\n";

function register(rows) {
  return [
    '---',
    'kind: heavy',
    '---',
    '',
    '# Intent: demo',
    '',
    '## Fact Register',
    '',
    '| fact | source |',
    '| --- | --- |',
    ...rows,
    '',
    '## Scope',
    '',
    'One visible behaviour.',
    '',
  ].join('\n');
}

const GRILL = [
  '# Grill: demo',
  '',
  '### Q1. What is guarded?',
  '',
  '**Answer.** The guard steps.',
  '',
  '**Change.** Requirement 1 names them.',
  '',
].join('\n');

function findingsFor(rows, grill = GRILL) {
  const tree = createMemoryTree({
    'src/guards.js': SOURCE,
    'specs/demo/grill.md': grill,
  });
  return checkFacts({
    text: register(rows),
    file: 'intent.md',
    tree,
    grill,
  });
}

test('symbol anchors resolve by file and symbol, and every source shape is accepted', () => {
  const rows = [
    '| the guard list is exported as `GUARD_STEPS` | `src/guards.js#GUARD_STEPS` |',
    '| the guard test runs the step list | cmd: node --test test/guards.test.js |',
    '| the owner confirmed the step names | grill: Q1 |',
    '| no codebase index is checked in | unknown: the fixture has no index directory |',
    '| the guard list keeps its frozen shape | `src/guards.js:1` |',
  ];
  assert.deepEqual(findingsFor(rows), []);
});

test('an absent symbol under a valid anchor is FACT_CITATION_UNRESOLVED naming the symbol', () => {
  const findings = findingsFor([
    '| the guard list is exported under this name | `src/guards.js#MISSING_SYMBOL` |',
  ]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'FACT_CITATION_UNRESOLVED');
  assert.match(findings[0].message, /MISSING_SYMBOL/);
});

test('a fact token absent from the anchored file is FACT_CITATION_UNSUPPORTED', () => {
  const findings = findingsFor([
    '| the guard list is built from `NOT_PRESENT` | `src/guards.js#GUARD_STEPS` |',
  ]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'FACT_CITATION_UNSUPPORTED');
  assert.match(findings[0].message, /NOT_PRESENT/);
  assert.match(findings[0].message, /src\/guards\.js/);
});

test('a symbol anchor in a file the tasks edited is skipped at closing; an untouched file still reports', () => {
  const rows = [
    '| the implementation renamed `newSymbol` after authoring | `src/app.html#newSymbol` |',
    '| an untouched file names `OtherThing` | `src/other.js#OtherThing` |',
  ];
  const tree = createMemoryTree({
    'src/app.html': 'export function orderedItems() { return []; }\n',
    'src/other.js': 'export const unrelated = 1;\n',
  });
  const findings = checkFacts({
    text: register(rows),
    file: 'intent.md',
    tree,
    grill: GRILL,
    modifiedPaths: ['src/app.html'],
  });
  assert.deepEqual(findings.map((finding) => finding.code), ['FACT_CITATION_UNRESOLVED']);
  assert.match(findings[0].message, /OtherThing/);

  const strict = checkFacts({ text: register(rows), file: 'intent.md', tree, grill: GRILL });
  assert.equal(strict.filter((finding) => finding.code === 'FACT_CITATION_UNRESOLVED').length, 2);
});

test('an anchor naming a missing file is FACT_CITATION_UNRESOLVED and no section reports nothing', () => {
  const missing = findingsFor([
    '| the guard list lives in `src/other.js` | `src/other.js#GUARD_STEPS` |',
  ]);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].code, 'FACT_CITATION_UNRESOLVED');
  assert.match(missing[0].message, /does not exist/);

  const noRegister = checkFacts({
    text: '# Intent: demo\n\n## Scope\n\nOne visible behaviour.\n',
    file: 'intent.md',
    tree: createMemoryTree({}),
  });
  assert.deepEqual(noRegister, []);
});
