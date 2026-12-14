import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { severityOf } from '../../src/findings.js';
import { createMemoryTree } from '../../src/tree.js';
import {
  PLACEHOLDER_MARKERS,
  VAGUE_TERMS,
  checkIntent,
  parseCheckTarget,
  parseRequirements,
} from '../../src/checker/intent.js';

const CLEAN = `---
status: draft
updated: 2026-12-06
---

# Intent: demo

## Scope

The tool checks one specification.

## Non-Goals

It never edits a file.

### Requirement 1: One check

#### Acceptance Criteria

1. WHEN the check runs THEN it SHALL report a finding (check: \`test/a.test.js\` > a finding at the failing line).

### Requirement 2: Another check

#### Acceptance Criteria

1. WHEN the check runs THEN it SHALL exit 0 (check: \`test/b.test.js\` > exit 0).
`;

const REAL_INTENT = new URL('../../specs/speclevel-mvp/intent.md', import.meta.url);

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so the real-intent test skips with the missing path instead of failing the suite.
const LIVE_INTENT = (() => {
  try {
    return { text: readFileSync(REAL_INTENT, 'utf8'), missing: null };
  } catch {
    return { text: null, missing: 'the live specification is absent: specs/speclevel-mvp/intent.md' };
  }
})();

const pairs = (findings) => findings.map((finding) => [finding.code, finding.line]);

const only = (findings, code) => pairs(findings.filter((finding) => finding.code === code));

function replaced(fixture, from, to) {
  const text = fixture.replace(from, to);
  assert.notEqual(text, fixture, `fixture replacement "${from}" did not apply`);
  return text;
}

cases("a clean intent.md produces no finding (+2)", {
  "a clean intent.md produces no finding": () => {
  assert.deepEqual(checkIntent({ text: CLEAN }), []);
},
  "INTENT_MISSING: absent or empty text, at no line": () => {
  for (const text of [undefined, null, '', '  \n\n']) {
    assert.deepEqual(pairs(checkIntent({ text })), [['INTENT_MISSING', null]]);
  }
},
  "INTENT_NO_SCOPE: no \"## Scope\" heading": () => {
  const text = replaced(CLEAN, '## Scope', '## Goal');
  assert.deepEqual(pairs(checkIntent({ text })), [['INTENT_NO_SCOPE', null]]);
},
});



cases("INTENT_NO_NON_GOALS: no \"## Non-Goals\" heading (+2)", {
  "INTENT_NO_NON_GOALS: no \"## Non-Goals\" heading": () => {
  const text = replaced(CLEAN, '## Non-Goals', '## Exclusions');
  assert.deepEqual(pairs(checkIntent({ text })), [['INTENT_NO_NON_GOALS', null]]);
},
  "INTENT_PLACEHOLDER: one finding per line, frontmatter included": () => {
  const frontmatter = `---\nnote: TBD\n---\n${CLEAN}`;
  assert.deepEqual(only(checkIntent({ text: frontmatter }), 'INTENT_PLACEHOLDER'), [['INTENT_PLACEHOLDER', 2]]);
  assert.deepEqual(only(checkIntent({ text: '# Intent\n\nTODO and FIXME\n' }), 'INTENT_PLACEHOLDER'), [['INTENT_PLACEHOLDER', 3]]);
},
  "INTENT_VAGUE_TERM: once per line and never on a line with a digit": () => {
  const text = '## Scope\n\nfast\n\nrobust and seamless\n\nThe fast path has 3 steps.\n\n## Non-Goals\n';
  assert.deepEqual(only(checkIntent({ text }), 'INTENT_VAGUE_TERM'), [['INTENT_VAGUE_TERM', 3], ['INTENT_VAGUE_TERM', 5]]);
},
});



cases("INTENT_NONE_FOUND: no \"### Requirement <N>: <title>\" heading at all (+2)", {
  "INTENT_NONE_FOUND: no \"### Requirement <N>: <title>\" heading at all": () => {
  const text = '# Intent\n\n## Scope\n\nA tool.\n\n## Non-Goals\n\nNone.\n';
  assert.deepEqual(pairs(checkIntent({ text })), [['INTENT_NONE_FOUND', null]]);
},
  "INTENT_NO_AC: an empty or absent Acceptance Criteria section": () => {
  const text = `## Scope
x

## Non-Goals
y

### Requirement 1: Empty

#### Acceptance Criteria

### Requirement 2: Absent

Some prose.

### Requirement 3: Fine

#### Acceptance Criteria

1. WHEN it runs THEN it SHALL exit 0 (check: \`test/a.test.js\`).
`;
  assert.deepEqual(only(checkIntent({ text }), 'INTENT_NO_AC'), [['INTENT_NO_AC', 7], ['INTENT_NO_AC', 11]]);
},
  "INTENT_AC_UNTESTABLE: a criterion without a check reference": () => {
  const text = `## Scope
x

## Non-Goals
y

### Requirement 1: Checked

#### Acceptance Criteria

1. WHEN it runs THEN it SHALL exit 0.
2. WHEN it fails THEN it SHALL print E_USAGE (check: \`test/a.test.js\`).
3. WHEN it is empty THEN it SHALL do nothing (check: ).
`;
  assert.deepEqual(only(checkIntent({ text }), 'INTENT_AC_UNTESTABLE'), [['INTENT_AC_UNTESTABLE', 11], ['INTENT_AC_UNTESTABLE', 13]]);
},
});



cases("both lists match case-insensitively and only as whole words (+2)", {
  "both lists match case-insensitively and only as whole words": () => {
  assert.equal(only(checkIntent({ text: 'tbd\n' }), 'INTENT_PLACEHOLDER').length, 1);
  assert.deepEqual(only(checkIntent({ text: 'The tool is FAST.\n' }), 'INTENT_VAGUE_TERM'), [['INTENT_VAGUE_TERM', 1]]);
  assert.deepEqual(only(checkIntent({ text: '\u0411\u044B\u0441\u0442\u0440\u043E\n' }), 'INTENT_VAGUE_TERM'), [['INTENT_VAGUE_TERM', 1]]);
  assert.deepEqual(only(checkIntent({ text: 'examples/todo-cli/specs\n' }), 'INTENT_PLACEHOLDER'), []);
  assert.deepEqual(only(checkIntent({ text: 'The check is insecure.\n' }), 'INTENT_VAGUE_TERM'), []);
  assert.deepEqual(only(checkIntent({ text: 'Open ??? here.\n' }), 'INTENT_PLACEHOLDER'), [['INTENT_PLACEHOLDER', 1]]);
},
  "findings come sorted by line, null first, then by code": () => {
  const text = 'TBD\n\nThe tool is fast.\n';
  assert.deepEqual(pairs(checkIntent({ text })), [
    ['INTENT_NONE_FOUND', null],
    ['INTENT_NO_NON_GOALS', null],
    ['INTENT_NO_SCOPE', null],
    ['INTENT_PLACEHOLDER', 1],
    ['INTENT_VAGUE_TERM', 3],
  ]);
},
  "severity comes from the catalogue and the file argument is reported": () => {
  const [finding] = checkIntent({ text: '', file: 'specs/x/intent.md' });
  assert.equal(finding.file, 'specs/x/intent.md');
  assert.equal(finding.severity, severityOf('INTENT_MISSING'));
  assert.equal(finding.severity, 'critical');
  assert.equal(severityOf('INTENT_NO_SCOPE'), 'warn');
  assert.equal(severityOf('INTENT_VAGUE_TERM'), 'info');
},
});



cases("parseRequirements reads numbers as strings, 1-based lines, references and headings (+2)", {
  "parseRequirements reads numbers as strings, 1-based lines, references and headings": () => {
  const { requirements, headings } = parseRequirements(CLEAN);
  assert.deepEqual(headings, { scope: 8, nonGoals: 12, outOfScope: null });
  assert.deepEqual(
    requirements.map((requirement) => [requirement.number, requirement.title, requirement.line]),
    [['1', 'One check', 16], ['2', 'Another check', 22]],
  );
  assert.deepEqual(
    requirements[0].criteria.map((criterion) => [criterion.line, criterion.checkRef, criterion.hasNumber]),
    [[20, '`test/a.test.js` > a finding at the failing line', true]],
  );
},
  "a criterion block ends at the next heading and numbered prose outside it is ignored": () => {
  const text = `### Requirement 1: One

#### Acceptance Criteria

1. WHEN it runs THEN it SHALL exit 0 (check: \`test/a.test.js\`).

#### Notes

2. This numbered note is not a criterion.

## Scope

3. Not a criterion either.

## Non-Goals
`;
  const { requirements } = parseRequirements(text);
  assert.equal(requirements.length, 1);
  assert.deepEqual(requirements[0].criteria.map((criterion) => criterion.line), [5]);
},
  "a wrapped (check:) on the criterion continuation line is that criterion's check": () => {
  const text = `## Scope
x

## Non-Goals
y

### Requirement 1: Wrapped

#### Acceptance Criteria

1. WHEN the run starts THEN it SHALL print one line, and the line SHALL name
   the specification it read (check: \`test/a.test.js\` > the name).
`;
  assert.deepEqual(only(checkIntent({ text }), 'INTENT_AC_UNTESTABLE'), []);
  const { requirements } = parseRequirements(text);
  assert.equal(requirements[0].criteria[0].checkRef, '`test/a.test.js` > the name');
},
});


// A criterion wrapped over two lines carries its proof on the continuation, and the parser now reads
// the whole block. The boundary is the next item, so the next criterion's check is never stolen.

cases("a check written under the next criterion belongs to that criterion, never to the previous one (+2)", {
  "a check written under the next criterion belongs to that criterion, never to the previous one": () => {
  const text = `## Scope
x

## Non-Goals
y

### Requirement 1: Two criteria

#### Acceptance Criteria

1. WHEN it runs THEN it SHALL exit 0.
   - the run names its specification
2. WHEN it fails THEN it SHALL print E_USAGE (check: \`test/a.test.js\`).
`;
  // The previous criterion's block ends at the next item, so its list item steals nothing and it still
  // names no proof of its own.
  assert.deepEqual(only(checkIntent({ text }), 'INTENT_AC_UNTESTABLE'), [['INTENT_AC_UNTESTABLE', 11]]);
  const { requirements } = parseRequirements(text);
  assert.deepEqual(
    requirements[0].criteria.map((criterion) => [criterion.line, criterion.checkRef]),
    [[11, null], [13, '`test/a.test.js`']],
  );
},
  "two criteria each carrying a check on its own continuation line both pass": () => {
  const text = `## Scope
x

## Non-Goals
y

### Requirement 1: Two proofs

#### Acceptance Criteria

1. WHEN the run starts THEN it SHALL print one line,
   and that line SHALL name the specification (check: \`test/a.test.js\` > the name).
2. WHEN the run fails THEN it SHALL print E_USAGE,
   with the failing flag on the same line (check: test/b.test.js > E_USAGE).
`;
  assert.deepEqual(only(checkIntent({ text }), 'INTENT_AC_UNTESTABLE'), []);
},
  "a criterion with no check anywhere in its block still fails": () => {
  const text = `## Scope
x

## Non-Goals
y

### Requirement 1: Unproved

#### Acceptance Criteria

1. WHEN the run starts THEN it SHALL print one line,
   and that line SHALL name the specification.
`;
  assert.deepEqual(only(checkIntent({ text }), 'INTENT_AC_UNTESTABLE'), [['INTENT_AC_UNTESTABLE', 11]]);
},
});



cases("the two word lists are frozen and hold the contract tokens (+2)", {
  "the two word lists are frozen and hold the contract tokens": () => {
  assert.equal(Object.isFrozen(PLACEHOLDER_MARKERS), true);
  assert.equal(Object.isFrozen(VAGUE_TERMS), true);
  assert.deepEqual([...PLACEHOLDER_MARKERS], ['NEEDS CLARIFICATION', 'TBD', 'TODO', 'FIXME', '???']);
  assert.equal(VAGUE_TERMS.length, 25);
  assert.equal(new Set(VAGUE_TERMS).size, 25);
  for (const term of ['fast', 'user-friendly', 'performant']) {
    assert.equal(VAGUE_TERMS.includes(term), true);
  }
},
  "parseCheckTarget splits the file from the test-name fragment and strips backticks": () => {
  assert.deepEqual(parseCheckTarget('`test/a.test.js` > a finding'), { file: 'test/a.test.js', test: 'a finding' });
  assert.deepEqual(parseCheckTarget('test/a.test.js'), { file: 'test/a.test.js', test: null });
  assert.deepEqual(parseCheckTarget('test/a.test.js >'), { file: 'test/a.test.js', test: null });
  assert.equal(parseCheckTarget(null), null);
},
  "a Windows-written or ./-prefixed check path resolves to the same file": () => {
  assert.deepEqual(parseCheckTarget('`.\\test\\a.test.js` > a finding'), {
    file: 'test/a.test.js',
    test: 'a finding',
  });
  assert.deepEqual(parseCheckTarget('./test/a.test.js > a finding'), {
    file: 'test/a.test.js',
    test: 'a finding',
  });

  const dotted = replaced(CLEAN, '`test/a.test.js`', '`./test/a.test.js`');
  assert.deepEqual(checkIntent({ text: dotted, tree: CHECK_TREE }), []);

  const windows = replaced(CLEAN, '`test/a.test.js`', '`.\\test\\a.test.js`');
  assert.deepEqual(checkIntent({ text: windows, tree: CHECK_TREE }), []);
},
});

const CHECK_TREE = createMemoryTree({
  'specs/demo/intent.md': CLEAN,
  'test/a.test.js': "test('a finding at the failing line', () => {});\n",
  'test/b.test.js': "test('exit 0', () => {});\n",
});



cases("a fragment that names a real test makes the criterion pass through the tree (+2)", {
  "a fragment that names a real test makes the criterion pass through the tree": () => {
  assert.deepEqual(checkIntent({ text: CLEAN, tree: CHECK_TREE }), []);
},
  "INTENT_CHECK_UNNAMED: a check that names a file but no test, at warn": () => {
  const text = replaced(
    CLEAN,
    '(check: `test/a.test.js` > a finding at the failing line)',
    '(check: `test/a.test.js`)',
  );
  assert.deepEqual(only(checkIntent({ text }), 'INTENT_CHECK_UNNAMED'), [['INTENT_CHECK_UNNAMED', 20]]);
  assert.equal(severityOf('INTENT_CHECK_UNNAMED'), 'warn');
},
  "INTENT_CHECK_FILE_MISSING: the named check file does not exist, at critical": () => {
  const text = replaced(CLEAN, '`test/a.test.js`', '`test/missing.test.js`');
  assert.deepEqual(
    only(checkIntent({ text, tree: CHECK_TREE }), 'INTENT_CHECK_FILE_MISSING'),
    [['INTENT_CHECK_FILE_MISSING', 20]],
  );
  assert.equal(severityOf('INTENT_CHECK_FILE_MISSING'), 'critical');
},
});



cases("a criterion whose file an open task will write is silent, and critical once the task is done (+2)", {
  "a criterion whose file an open task will write is silent, and critical once the task is done": () => {
  const text = replaced(CLEAN, '`test/a.test.js`', '`test/future.test.js`');

  assert.deepEqual(
    checkIntent({ text, tree: CHECK_TREE, tasks: [{ outputs: ['test/future.test.js'], done: false }] }),
    [],
  );
  assert.deepEqual(
    only(
      checkIntent({ text, tree: CHECK_TREE, tasks: [{ outputs: ['test/future.test.js'], done: true }] }),
      'INTENT_CHECK_FILE_MISSING',
    ),
    [['INTENT_CHECK_FILE_MISSING', 20]],
  );
},
  "a check file no open task declares is INTENT_CHECK_FILE_MISSING at once": () => {
  const text = replaced(CLEAN, '`test/a.test.js`', '`test/future.test.js`');
  assert.deepEqual(
    only(
      checkIntent({ text, tree: CHECK_TREE, tasks: [{ outputs: ['test/other.js'], done: false }] }),
      'INTENT_CHECK_FILE_MISSING',
    ),
    [['INTENT_CHECK_FILE_MISSING', 20]],
  );
},
  "an existing file whose test an open task will add is silent, and TEST_MISSING once the task is done": () => {
  const text = replaced(CLEAN, '> exit 0', '> a test the task will add');

  assert.deepEqual(
    checkIntent({ text, tree: CHECK_TREE, tasks: [{ outputs: ['test/b.test.js'], done: false }] }),
    [],
  );
  assert.deepEqual(
    only(
      checkIntent({ text, tree: CHECK_TREE, tasks: [{ outputs: ['test/b.test.js'], done: true }] }),
      'INTENT_CHECK_TEST_MISSING',
    ),
    [['INTENT_CHECK_TEST_MISSING', 26]],
  );
},
});



cases("an existing file no task declares whose test is absent is TEST_MISSING at once (+2)", {
  "an existing file no task declares whose test is absent is TEST_MISSING at once": () => {
  const text = replaced(CLEAN, '> exit 0', '> a test that is not there');
  assert.deepEqual(
    only(
      checkIntent({ text, tree: CHECK_TREE, tasks: [{ outputs: ['test/other.js'], done: false }] }),
      'INTENT_CHECK_TEST_MISSING',
    ),
    [['INTENT_CHECK_TEST_MISSING', 26]],
  );
},
  "INTENT_CHECK_TEST_MISSING: the named text is absent from the file, at critical": () => {
  const text = replaced(CLEAN, '> a finding at the failing line', '> a test that is not there');
  assert.deepEqual(
    only(checkIntent({ text, tree: CHECK_TREE }), 'INTENT_CHECK_TEST_MISSING'),
    [['INTENT_CHECK_TEST_MISSING', 20]],
  );
  assert.equal(severityOf('INTENT_CHECK_TEST_MISSING'), 'critical');
},
  "a command check, (check: cmd: ...), names no file and no test": () => {
  assert.deepEqual(parseCheckTarget('cmd: npm test'), { command: 'npm test', file: null, test: null });

  const text = replaced(
    CLEAN,
    '(check: `test/a.test.js` > a finding at the failing line)',
    '(check: cmd: npm test)',
  );
  assert.deepEqual(checkIntent({ text, tree: CHECK_TREE }), []);
},
});



test('a cmd: check that names no command is INTENT_CHECK_UNNAMED', () => {
  const text = replaced(
    CLEAN,
    '(check: `test/a.test.js` > a finding at the failing line)',
    '(check: cmd: )',
  );
  assert.deepEqual(only(checkIntent({ text }), 'INTENT_CHECK_UNNAMED'), [['INTENT_CHECK_UNNAMED', 20]]);
});

test('the real intent.md of this specification produces none of the eight findings', { skip: LIVE_INTENT.missing || false }, () => {
  const text = LIVE_INTENT.text;
  assert.ok(text.length > 1000, 'the fixture is the specification this task implements');
  assert.deepEqual(checkIntent({ text, file: 'specs/speclevel-mvp/intent.md' }), []);
});
