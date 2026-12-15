// The three text shapes, the declaration resolver and the cut-off of
// specs/spec-normal-form/contracts/normal-form.md, proved against memory trees.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  EXEMPT,
  SINCE,
  checkNormalForm,
  glossaryTermsOf,
  paragraphsOf,
  spansOf,
  valueRunsOf,
} from '../../src/checker/normform.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const TREE = {
  has: (path) => ['src/checker/normform.js', 'test/checker/normform.test.js'].includes(path),
  exportsOf: (path) => (path === 'src/checker/normform.js' ? ['SINCE', 'EXEMPT', 'checkNormalForm'] : null),
};

const OPEN_TREE = { has: () => true, exportsOf: () => null };

function run(text, overrides = {}) {
  return checkNormalForm({
    artifacts: [{ file: 'contracts/sample.md', text }],
    plan: null,
    glossary: null,
    unit: { name: 'sample', started: SINCE },
    tree: TREE,
    ...overrides,
  });
}

function marks(findings) {
  return findings.map((finding) => `${finding.code}@${finding.line}`);
}

test('a counted set with a frozen claim and no binding is one combined finding', () => {
  const findings = run('The report settles three names and the set is frozen.');
  assert.deepEqual(marks(findings), ['SET_UNVALUED@1']);
  assert.match(findings[0].message, /names no values/);
  assert.match(findings[0].message, /closed set with no binding/);
});

cases("a frozen claim fires once at its paragraph start and a span silences it (+2)", {
  "a frozen claim fires once at its paragraph start and a span silences it": () => {
  assert.deepEqual(
    marks(run('The suite is frozen and the values are `one`, `two` and `three`.')),
    ['CLAIM_UNBOUND@1'],
  );
  assert.deepEqual(
    run('The suite is frozen and the values are `one`, `two` and `three` (bound: `test/checker/normform.test.js`).'),
    [],
  );
},
  "a claim written across three lines is one claim": () => {
  const text = ['The set of `a`,', '`b` and', '`c` is frozen.'].join('\n');
  assert.deepEqual(marks(run(text)), ['CLAIM_UNBOUND@1']);
},
  "a run ended by a word that is not the conjunction ends the run": () => {
  assert.deepEqual(run('The set of `a` then `b` is frozen.'), []);
  assert.deepEqual(
    marks(run('The set of `a` and `b` then `c` is frozen.')),
    ['CLAIM_UNBOUND@1'],
  );
},
});



test('a claim whose values are anchored by a carrier paragraph of the same artifact passes', () => {
  const anchored = [
    'The priority is a closed set of `low`, `normal` and `high`.',
    '',
    'Priority accepts `low`, `normal` and `high` (bound: `test/checker/normform.test.js`).',
  ].join('\n');
  assert.deepEqual(run(anchored), []);

  const checked = [
    'The priority is a closed set of `low`, `normal` and `high`.',
    '',
    'Priority accepts `low`, `normal` and `high` (check: `test/checker/normform.test.js`).',
  ].join('\n');
  assert.deepEqual(run(checked), []);
});

test('unrelated backticked method names do not defeat an anchored closed-set run', () => {
  const withMethods = [
    'The priority is a closed set of `low`, `normal` and `high`, and the methods `setPriority`, `items` and `list` take it.',
    '',
    'Priority accepts `low`, `normal` and `high` (bound: `test/checker/normform.test.js`).',
  ].join('\n');
  assert.deepEqual(run(withMethods), []);

  const unanchoredValues = [
    'The priority is a closed set of `low`, `normal` and `critical`, and the methods `setPriority`, `items` and `list` take it.',
    '',
    'Priority accepts `low`, `normal` and `high` (bound: `test/checker/normform.test.js`).',
  ].join('\n');
  assert.deepEqual(marks(run(unanchoredValues)), ['CLAIM_UNBOUND@1']);
});

test('a claim stays unbound when its values are not anchored anywhere in the artifact', () => {
  const unanchored = 'The priority is a closed set of `low`, `normal` and `high`.\n';
  assert.deepEqual(marks(run(unanchored)), ['CLAIM_UNBOUND@1']);

  const otherValues = [
    'The priority is a closed set of `low`, `normal` and `high`.',
    '',
    'Priority accepts `alpha` and `beta` (bound: `test/checker/normform.test.js`).',
  ].join('\n');
  assert.deepEqual(marks(run(otherValues)), ['CLAIM_UNBOUND@1']);
});

cases("a placeholder declares nothing and a record is never read (+2)", {
  "a placeholder declares nothing and a record is never read": () => {
  const placeholder = 'A sentence about the grammar carries (bound: <path>) and the set of `a` and `b`.';
  assert.deepEqual(marks(run(placeholder)), ['CLAIM_UNBOUND@1']);
  assert.deepEqual(
    run(placeholder, { artifacts: [{ file: 'grilled.md', text: placeholder, kind: 'record' }] }),
    [],
  );
},
  "an absent path and an absent symbol are the critical while a task output resolves": () => {
  assert.deepEqual(marks(run('Prose (bound: `src/missing.js::run`).')), ['BINDING_UNRESOLVED@1']);
  assert.deepEqual(
    marks(run('Prose (bound: `src/checker/normform.js::gone`).')),
    ['BINDING_UNRESOLVED@1'],
  );

  const plan = [
    '- [ ] 1. Write the test',
    '  - Files: `test/checker/future.test.js`',
    '  - Outputs: `test/checker/future.test.js`',
  ].join('\n');
  const findings = checkNormalForm({
    artifacts: [{ file: 'contracts/sample.md', text: 'Prose (check: `test/checker/future.test.js`).' }],
    plan,
    tree: TREE,
    unit: { name: 'sample', started: SINCE },
  });
  assert.deepEqual(findings, []);
},
  "the three criterion carriers fire and no fourth is read": () => {
  const intent = '## Acceptance Criteria\n1. The run reports no warn.\n';
  assert.deepEqual(
    marks(run(intent, { artifacts: [{ file: 'intent.md', text: intent }] })),
    ['CRITERION_ABSOLUTE@2'],
  );

  const architecture = '## Verification\n\nThe run reports no warn.\n';
  assert.deepEqual(
    marks(run(architecture, { artifacts: [{ file: 'architecture.md', text: architecture }] })),
    ['CRITERION_ABSOLUTE@3'],
  );

  const plan = '- [ ] 1. Do it\n  - Files: `src/a.js`\n  - The run reports no warn.\n';
  assert.deepEqual(marks(run('', { plan })), ['CRITERION_ABSOLUTE@3']);

  const contract = '## Verification\n\nThe run reports no warn.\n';
  assert.deepEqual(run(contract, { artifacts: [{ file: 'contracts/x.md', text: contract }] }), []);
},
});



cases("a baseline clause silences the criterion and a direction outside the three words does not (+2)", {
  "a baseline clause silences the criterion and a direction outside the three words does not": () => {
  const head = '## Verification\n\nThe run reports no warn ';
  const quiet = `${head}(check: \`test/x.test.js\`; baseline 3 on 2026-12-11 at-most).\n`;
  assert.deepEqual(
    run(quiet, { artifacts: [{ file: 'architecture.md', text: quiet }], tree: OPEN_TREE }),
    [],
  );

  const outside = `${head}(check: \`test/x.test.js\`; baseline 3 on 2026-12-11 at-most-ish).\n`;
  assert.deepEqual(
    marks(run(outside, { artifacts: [{ file: 'architecture.md', text: outside }], tree: OPEN_TREE })),
    ['CRITERION_ABSOLUTE@3'],
  );
},
  "a paragraph that is both a frozen claim and an absolute criterion reports the criterion alone": () => {
  const text = '## Acceptance Criteria\n\n1. This is frozen and names `a` and `b`; the run reports no warn.\n';
  assert.deepEqual(
    marks(run(text, { artifacts: [{ file: 'intent.md', text }] })),
    ['CRITERION_ABSOLUTE@3'],
  );
},
  "four steps fire and three do not": () => {
  assert.deepEqual(
    marks(run('1. First\n2. Second\n3. Third\n4. Fourth\n')),
    ['ALGORITHM_IN_PROSE@1'],
  );
  assert.deepEqual(run('1. First\n2. Second\n3. Third\n'), []);
},
});



cases("a declared block is silent and an unresolvable declaration is the only finding (+2)", {
  "a declared block is silent and an unresolvable declaration is the only finding": () => {
  const steps = '1. One\n2. Two\n3. Three\n4. Four\n';
  assert.deepEqual(run(`(bound: \`src/checker/normform.js::SINCE\`)\n${steps}`), []);
  assert.deepEqual(
    marks(run(`(bound: \`src/checker/normform.js::gone\`)\n${steps}`)),
    ['BINDING_UNRESOLVED@1'],
  );
},
  "a numbered run inside a fence fires while a fenced tree, code sample and JSON do not": () => {
  assert.deepEqual(
    marks(run('```\n1. One\n2. Two\n3. Three\n4. Four\n```\n')),
    ['ALGORITHM_IN_PROSE@2'],
  );
  assert.deepEqual(run('```\nsrc/\n  checker/\n    normform.js\n```\n'), []);
  assert.deepEqual(run('```js\nconst a = 1;\nconst b = 2;\n```\n'), []);
  assert.deepEqual(run('```json\n{ "waves": [ { "id": 0, "tasks": ["1", "2"] } ] }\n```\n'), []);
},
  "a numbered run under an acceptance heading is excluded": () => {
  const criteria = '## Acceptance Criteria\n1. One\n2. Two\n3. Three\n4. Four\n\n## Notes\n';
  assert.deepEqual(run(criteria, { artifacts: [{ file: 'intent.md', text: criteria }] }), []);

  const acceptance = '## Acceptance\n1. One\n2. Two\n3. Three\n4. Four\n';
  assert.deepEqual(run(acceptance, { artifacts: [{ file: 'intent.md', text: acceptance }] }), []);
  assert.deepEqual(run(acceptance, { artifacts: [{ file: 'brief.md', text: acceptance }] }), []);
},
});



cases("a vocabulary section and a definitional line fire while an absent term and an absent glossary are silent (+2)", {
  "a vocabulary section and a definitional line fire while an absent term and an absent glossary are silent": () => {
  const glossary = [
    '| Term | Meaning | Owner |',
    '| --- | --- | --- |',
    '| finding | one reported defect and its level | `src/findings.js` |',
  ].join('\n');

  assert.deepEqual(marks(run('## Vocabulary\n\nSome prose.\n', { glossary })), ['TERM_REDEFINED@1']);
  assert.deepEqual(marks(run('finding: a defect the report carries\n', { glossary })), ['TERM_REDEFINED@1']);
  assert.deepEqual(run('problem: nothing the glossary holds\n', { glossary }), []);
  assert.deepEqual(run('## Vocabulary\n\nSome prose.\n', { glossary: null }), []);
},
  "a term opening a statement defines it, while a wrapped continuation is prose": () => {
  const glossary = [
    '| Term | Meaning | Owner |',
    '| --- | --- | --- |',
    '| finding | one reported defect and its level | `src/findings.js` |',
  ].join('\n');

  const wrapped = 'The sentence this rule reads is not the definition of a\nfinding is still global.\n';
  assert.deepEqual(run(wrapped, { glossary }), []);

  const defined = 'One sentence ends here.\nfinding is one reported defect.\n';
  assert.deepEqual(marks(run(defined, { glossary })), ['TERM_REDEFINED@2']);
},
  "the cut-off judges the constant day and later, exempts an earlier start, and a row of EXEMPT is silent": () => {
  const text = 'The suite is frozen and the values are `one` and `two`.\n';
  assert.deepEqual(run(text, { unit: { name: 'old', started: '2026-12-10' } }), []);
  assert.deepEqual(marks(run(text, { unit: { name: 'new', started: SINCE } })), ['CLAIM_UNBOUND@1']);
  assert.deepEqual(marks(run(text, { unit: { name: 'new', started: '2026-12-20' } })), ['CLAIM_UNBOUND@1']);
  assert.deepEqual(marks(run(text, { unit: { name: 'new', started: null } })), ['CLAIM_UNBOUND@1']);
  assert.deepEqual(run(text, { unit: { name: 'seams', started: null } }), []);
},
});



cases("a brief keeps only the claims rules and drops the structural ones (+2)", {
  "a brief suppresses ALGORITHM_IN_PROSE while intent keeps it": () => {
    const steps = '## Behaviour\n\n1. First step.\n2. Second step.\n3. Third step.\n4. Fourth step.\n';
    assert.deepEqual(run(steps, { artifacts: [{ file: 'brief.md', text: steps }] }), []);
    assert.deepEqual(
      marks(run(steps, { artifacts: [{ file: 'intent.md', text: steps }] })),
      ['ALGORITHM_IN_PROSE@3'],
    );
  },
  "a brief keeps the unbound claim rules": () => {
    const text = '## Behaviour\n\nThe suite is frozen and the values are `one`, `two` and `three`.\n';
    assert.deepEqual(
      marks(run(text, { artifacts: [{ file: 'brief.md', text }] })),
      ['CLAIM_UNBOUND@3'],
    );
  },
});

test('a planned output symbol binds at authoring while an existing module still needs its export', () => {
  const plan = [
    '- [ ] 1. Write the module',
    '  - Files: `src/planned.js`',
    '  - Outputs: `src/planned.js`',
  ].join('\n');
  const planned = checkNormalForm({
    artifacts: [{ file: 'contracts/sample.md', text: 'Prose (bound: `src/planned.js::run`).' }],
    plan,
    tree: TREE,
    unit: { name: 'sample', started: SINCE },
  });
  assert.deepEqual(planned, []);

  const existingPlan = [
    '- [ ] 1. Touch the module',
    '  - Files: `src/checker/normform.js`',
    '  - Outputs: `src/checker/normform.js`',
  ].join('\n');
  const existing = checkNormalForm({
    artifacts: [{ file: 'contracts/sample.md', text: 'Prose (bound: `src/checker/normform.js::gone`).' }],
    plan: existingPlan,
    tree: TREE,
    unit: { name: 'sample', started: SINCE },
  });
  assert.deepEqual(marks(existing), ['BINDING_UNRESOLVED@1']);

  assert.deepEqual(marks(run('Prose (bound: `src/unplanned.js::run`).')), ['BINDING_UNRESOLVED@1']);
});

test('every EXEMPT row names a directory in the tree, a date before the constant and a reason', (t) => {
  for (const row of EXEMPT) {
    assert.ok(typeof row.unit === 'string' && row.unit.trim() !== '');
    assert.match(row.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(row.date < SINCE, `${row.unit} entered on ${row.date}, which must be before ${SINCE}`);
    assert.ok(typeof row.reason === 'string' && row.reason.trim() !== '');
  }
  assert.equal(new Set(EXEMPT.map((row) => row.unit)).size, EXEMPT.length);

  const specs = join(ROOT, 'specs');
  if (!existsSync(specs)) {
    t.skip('the checkout carries no specification directory');
    return;
  }
  for (const row of EXEMPT) {
    assert.ok(existsSync(join(specs, row.unit)), `specs/${row.unit} is gone`);
  }
});

test('the constant equals the date the contract states', (t) => {
  const contract = join(ROOT, 'specs/spec-normal-form/contracts/normal-form.md');
  if (!existsSync(contract)) {
    t.skip('the contract is not in this checkout');
    return;
  }
  const line = readFileSync(contract, 'utf8').split(/\r?\n/).find((text) => text.includes('`SINCE`'));
  assert.ok(line !== undefined, 'the contract no longer names SINCE');
  const [date] = line.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
  assert.equal(SINCE, date);
});

cases("the span parser reads a baseline clause and ignores the grammar samples (+2)", {
  "the span parser reads a baseline clause and ignores the grammar samples": () => {
  const [span] = spansOf('x (check: `test/x.test.js`; baseline 2 on 2026-12-11 at-least) y');
  assert.equal(span.kind, 'check');
  assert.equal(span.path, 'test/x.test.js');
  assert.equal(span.symbol, null);
  assert.deepEqual(span.baseline, { date: '2026-12-11', direction: 'at-least' });

  const [bound] = spansOf('(bound: `src/x.js::run`)');
  assert.equal(bound.kind, 'bound');
  assert.equal(bound.path, 'src/x.js');
  assert.equal(bound.symbol, 'run');

  assert.deepEqual(spansOf('(bound: <path>)'), []);
  assert.deepEqual(spansOf('(bound: `src/x.js`; baseline soon)'), []);
},
  "a bound declaration accepts a bare path as well as a backticked one": () => {
  const claim = 'The set of `a` and `b` is frozen';
  for (const form of ['(bound: app/x.ts)', '(bound: `app/x.ts`)']) {
    assert.deepEqual(run(`${claim} ${form}.`, { tree: OPEN_TREE }), [], `${form} binds the claim`);
  }
  assert.deepEqual(marks(run(`${claim}.`)), ['CLAIM_UNBOUND@1'], 'an unbound claim still fires');

  const [bare] = spansOf('(bound: app/x.ts::run)');
  assert.equal(bare.kind, 'bound');
  assert.equal(bare.path, 'app/x.ts');
  assert.equal(bare.symbol, 'run');
  assert.deepEqual(spansOf('(check: app/x.ts)'), [], 'a bare check is not a declaration');
},
  "the paragraph walk and the value-run reader split at list items and conjunctions": () => {
  assert.deepEqual(
    paragraphsOf('one\ntwo\n- a\n- b\n\nthree\n').map((paragraph) => paragraph.start),
    [1, 3, 4, 6],
  );
  assert.deepEqual(valueRunsOf('`a`, `b` and `c` then `d`').map((run) => run.length), [3, 1]);
},
});

// The defect the message exposed: it told the author to write `(bound: <path>)`, the parser required
// backticks, so the author's bare path was rejected as an unbound claim. Both forms bind now.


test('the glossary reader takes the first column and skips its header and separator', () => {
  const glossary = [
    '| Term | Meaning | Owner |',
    '| --- | --- | --- |',
    '| frozen claim | a claim about a closed set | `src/checker/normform.js::CLAIM_WORDS` |',
  ].join('\n');
  assert.deepEqual(glossaryTermsOf(glossary), ['frozen claim']);
  assert.deepEqual(glossaryTermsOf(''), []);
});
