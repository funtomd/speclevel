// Text-only proof of the authoring-closure documentation: the Fact Register source shapes, the six
// closure finding codes, the authoring-defect sentence, the Fact Register opt-in rule and the
// pre-registered measurement fields with their recorded baselines.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function read(relative) {
  return readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8').replace(/\r\n/g, '\n');
}

function flat(text) {
  return text.replace(/\s+/g, ' ');
}

const authoring = read('docs/business/03-authoring.md');
const gates = read('docs/business/08-gates-and-enforcement.md');
const bench = read('docs/authoring-closure-bench.md');

const flatAuthoring = flat(authoring);
const flatGates = flat(gates);
const flatBench = flat(bench);

const SOURCE_SHAPES = ['path#<symbol>', 'path:line', 'cmd: <command>', 'grill: Q<n>', 'unknown: <reason>'];
const CLOSURE_CODES = [
  ['FACT_CITATION_UNRESOLVED', 'critical'],
  ['CLOSED_SET_BINDING_MISMATCH', 'critical'],
  ['CLOSED_SET_UNCHECKED', 'warn'],
  ['STALE_CRITERION_REFERENCE', 'critical'],
  ['CONTRACT_SYMBOL_UNOWNED', 'critical'],
  ['NOOP_SIDE_EFFECT_CONFLICT', 'critical'],
];

test('documentation claims: source shapes, closure codes, authoring defect sentence and measurement fields', () => {
  for (const [name, text] of [['authoring', authoring], ['gates', gates]]) {
    for (const shape of SOURCE_SHAPES) {
      assert.ok(text.includes(shape), `${name} names the Fact Register source shape ${shape}`);
    }
    for (const [code] of CLOSURE_CODES) {
      assert.ok(text.includes(code), `${name} names the closure finding code ${code}`);
    }
    assert.ok(text.includes('review blocker is authoring defect'), `${name} carries the exact authoring-defect phrase`);
  }
  for (const [code, severity] of CLOSURE_CODES) {
    assert.match(flatGates, new RegExp(`\`${code}\` at ${severity}`), `gates page gives ${code} its ${severity} severity`);
  }

  assert.match(flatAuthoring, /codebase indexing tool when one is available/);
  assert.match(flatAuthoring, /direct `file:line` reads, tests or CLI help/);
  assert.match(flatAuthoring, /every claim carries its citation/);
  assert.match(flatAuthoring, /pre-review closure audit/);
  for (const word of ['guards', 'check ids', 'events', 'statuses']) {
    assert.ok(authoring.includes(word), `authoring page names the closed-set class ${word}`);
  }
  assert.match(flatAuthoring, /no-op promise against a side-effecting statement/);
  assert.match(flatAuthoring, /task ownership of new parsers, fields and entities/);
  assert.match(flatAuthoring, /code-fact citations/);
  assert.match(flatAuthoring, /stale references after edits/);
  assert.match(flatAuthoring, /authoring-closure-bench\.md/);
  assert.match(flatAuthoring, /measurement fields/);

  assert.match(
    flatGates,
    /a specification whose `intent\.md` has no `## Fact Register` heading receives no closure finding/,
  );
  assert.match(flatAuthoring, /opt-in: it is off by default for ordinary feature specifications/);
  assert.match(flatAuthoring, /anchors its fact by file and symbol or token, not by line\nnumber|anchors its fact by file and symbol or token, not by line number/);
  assert.match(flatGates, /off by default for ordinary features and light briefs/);
  assert.match(flatGates, /anchors its fact by file and symbol or token rather than by line number/);
  assert.match(flatGates, /the review skill and its verdict grammar are unchanged/);

  assert.ok(bench.includes('measurement fields'), 'the bench document labels its measurement fields section');
  assert.ok(bench.includes('review blocker is authoring defect'), 'the bench document carries the exact authoring-defect phrase');
  for (const field of ['review rounds', 'blockers', 'wall-clock minutes', 'token cost', 'finding class']) {
    assert.ok(bench.includes(field), `the bench document pre-registers the ${field} field`);
  }
  assert.match(flatBench, /first review round is `APPROVED` with zero review blockers/);
  assert.ok(bench.includes('6, 5, 0'), 'flow-harness baseline: 6, 5, 0 blockers');
  assert.ok(bench.includes('6, 2, 3, 0, 1, 0'), 'blocked-frontier baseline: 6, 2, 3, 0, 1, 0 blockers');
  assert.ok(bench.includes('4, 3, 4, 2, 2, 1, 1, 2, 2, 3, 1, 0, 0'), 'task-width baseline: 13 rounds of blocker counts');
  assert.match(flatBench, /next fresh specification/);
  assert.match(flatBench, /placeholder: filled by the conductor after the measurement runs/);
});

const SECOND_ROUND_CODES = [
  'FACT_CITATION_UNSUPPORTED',
  'JSON_KEY_SET_MISMATCH',
  'INPUT_RESOLUTION_UNSTATED',
  'VERB_ROW_UNDERSTATED',
  'TASK_UNKNOWN_CRITERION',
  'COVERAGE_UNCOVERED_CRITERION',
];

test('second measurement: second-round closure docs, baseline numbers and pre-registered record', () => {
  for (const code of SECOND_ROUND_CODES) {
    assert.ok(gates.includes(code), `gates page names the second-round finding code ${code}`);
  }

  const auditQuestions = [
    /verify each Fact Register cited symbol or token really says what the fact claims/,
    /check every JSON key set names all keys and binds to its owning object or array/,
    /check every input placeholder states its resolution rule/,
    /check every CLI behaviour claim cites the deciding code or test line/,
    /check every new verb-table row names its neighbour position and every row field/,
    /check task references and acceptance criteria cover each other both ways/,
  ];
  for (const question of auditQuestions) {
    assert.match(flatAuthoring, question, `authoring page names the second-round audit question ${question}`);
  }
  assert.match(flatAuthoring, /grill round asks it and records it as a decision/);
  assert.match(flatAuthoring, /no rule is invented/);

  assert.match(
    flatGates,
    /`close` judges the named specification's checked-entry critical findings plus global findings whose `file` equals or sits under the specification directory/,
  );
  assert.match(flatGates, /unrelated project-level global findings are ignored/);

  assert.match(flatBench, /Round 1 `CHANGES REQUESTED`, Round 2 `APPROVED`/);
  assert.match(flatBench, /review rounds \| 2:/);
  assert.match(flatBench, /Round 1: 6 blockers/);
  assert.match(flatBench, /Round 2: 0 blockers/);
  assert.match(flatBench, /hard threshold is NOT met/);

  const heading = /^## Second fresh specification record$/m;
  assert.match(bench, heading, 'the bench document carries the second fresh specification record section');
  const section = bench.split(heading)[1].split(/\n## /)[0];
  for (const field of ['review rounds', 'blockers', 'wall-clock minutes', 'token cost', 'finding class']) {
    assert.ok(section.includes(field), `the second record names the ${field} field`);
  }
  assert.match(flat(section), /the first review round is `APPROVED` with zero blockers/);
  assert.match(section, /outcome\s*[:|]\s*(met|not met|pending)/);
});
