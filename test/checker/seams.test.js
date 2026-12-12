// The seam section's body: one numbered block per boundary, or one `none — <reason>` line
// (specs/seams/contracts/seams.md, "The section" and "The `none` form"). The section's presence is
// the architecture checker's rule; this file judges the body alone.

import test from 'node:test';
import assert from 'node:assert/strict';

import { severityOf } from '../../src/findings.js';
import { checkSeams } from '../../src/checker/seams.js';

const DASH = '\u2014';

const HEAD = ['# Architecture: demo', '', '## Components', '', 'one', '', '## Seams', ''];

function architecture(body) {
  return [...HEAD, ...body, ''].join('\n');
}

function lineOf(text, needle) {
  return text.split('\n').findIndex((line) => line.includes(needle)) + 1;
}

const BLOCK = [
  '### Seam 1: the verb door',
  '',
  '- **Interface.** `speclevel task`.',
  '- **Catches.** a task-shaped request.',
  '- **Misses.** a trigger reachable only through a dependency.',
  '- **Status.** confirmed',
];

test('a well-formed block and the `none` form produce no finding', () => {
  assert.deepEqual(checkSeams({ text: architecture(BLOCK) }), []);
  assert.deepEqual(
    checkSeams({ text: architecture([`none ${DASH} every behaviour is a unit test over a pure function.`]) }),
    [],
  );
});

test('a file with no Seams section is not this checker to report', () => {
  assert.deepEqual(checkSeams({ text: '# Architecture\n\n## Components\n\none\n' }), []);
  assert.deepEqual(checkSeams({ text: '' }), []);
  assert.deepEqual(checkSeams({}), []);
});

test('a block that lacks a field is reported at its heading line', () => {
  const text = architecture(BLOCK.filter((line) => !line.includes('**Misses.')));
  const [finding] = checkSeams({ text });

  assert.equal(finding.code, 'SEAM_INCOMPLETE');
  assert.equal(finding.severity, severityOf('SEAM_INCOMPLETE'));
  assert.equal(finding.severity, 'warn');
  assert.equal(finding.file, 'architecture.md');
  assert.equal(finding.line, lineOf(text, '### Seam 1'));
  assert.match(finding.message, /Misses/);
});

test('a status outside the pair is reported at its heading line', () => {
  const text = architecture(BLOCK.map((line) => line.replace('confirmed', 'settled')));
  const findings = checkSeams({ text });

  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, lineOf(text, '### Seam 1'));
  assert.match(findings[0].message, /settled/);
});

test('a fifth bold-prefixed field is ignored and completes nothing', () => {
  const withExtra = architecture([
    '### Seam 1: the verb door',
    '',
    '- **Interface.** `speclevel task`.',
    '- **Catches.** a task-shaped request.',
    '- **Misses.** a trigger reachable only through a dependency.',
    '- **Status.** confirmed',
    '- **Notes.** a field this rule never reads.',
  ]);
  assert.deepEqual(checkSeams({ text: withExtra }), []);

  const withoutMisses = architecture([
    '### Seam 1: the verb door',
    '',
    '- **Interface.** `speclevel task`.',
    '- **Catches.** a task-shaped request.',
    '- **Notes.** a fifth field is not a misses line.',
    '- **Status.** confirmed',
  ]);
  assert.equal(checkSeams({ text: withoutMisses }).length, 1);
});

test('a broken block beside a valid one is reported once', () => {
  const text = architecture([
    ...BLOCK,
    '',
    '### Seam 2: the trigger table',
    '',
    '- **Interface.** `src/lane/triggers.json`.',
    '- **Catches.** a heavy domain.',
    '- **Misses.** a trigger behind a dependency.',
  ]);
  const findings = checkSeams({ text });

  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, lineOf(text, '### Seam 2'));
});

test('a second block with a number already used is reported at its heading', () => {
  const text = architecture([
    ...BLOCK,
    '',
    '### Seam 1: the same identity again',
    '',
    '- **Interface.** `speclevel raise`.',
    '- **Catches.** a call.',
    '- **Misses.** a boundary.',
    '- **Status.** confirmed',
  ]);
  const findings = checkSeams({ text });

  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, lineOf(text, 'again'));
});

test('a heading off the shape is reported at its own line', () => {
  const offShape = architecture([
    '### Seam one: the verb door',
    '- **Interface.** `speclevel task`.',
    '- **Catches.** a call.',
    '- **Misses.** a boundary.',
    '- **Status.** confirmed',
  ]);
  assert.deepEqual(
    checkSeams({ text: offShape }).map((finding) => finding.line),
    [lineOf(offShape, '### Seam one')],
  );

  const zero = architecture([
    '### Seam 0: no identity',
    '- **Interface.** `speclevel task`.',
    '- **Catches.** a call.',
    '- **Misses.** a boundary.',
    '- **Status.** confirmed',
  ]);
  assert.equal(checkSeams({ text: zero }).length, 1);
  assert.equal(checkSeams({ text: zero })[0].line, lineOf(zero, '### Seam 0'));
});

test('an empty section is reported at the section heading line', () => {
  const text = architecture([]);
  const findings = checkSeams({ text });

  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 7, 'the "## Seams" heading');
});

test('prose with no block is cited at the first offending line, never at the heading', () => {
  const text = architecture([
    'The command prints one answer.',
    'Nothing else is involved.',
  ]);
  const findings = checkSeams({ text });

  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, lineOf(text, 'The command prints one answer.'));
  assert.notEqual(findings[0].line, lineOf(text, '## Seams'));
});

test('a bare `none` and an empty reason each cite their own line', () => {
  for (const body of ['none', `none ${DASH}`]) {
    const text = architecture([body]);
    const findings = checkSeams({ text });

    assert.equal(findings.length, 1, body);
    assert.equal(findings[0].line, lineOf(text, body));
  }
});

test('a `none` line beside seam blocks is cited at its own line', () => {
  const text = architecture([...BLOCK, '', `none ${DASH} no boundary is involved.`]);
  const findings = checkSeams({ text });

  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, lineOf(text, `none ${DASH}`));
});
