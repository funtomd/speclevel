import test from 'node:test';
import assert from 'node:assert/strict';

import { severityOf } from '../../src/findings.js';
import { checkMojibake, MOJIBAKE_SEQUENCES } from '../../src/checker/encoding.js';

test('U+FFFD and the CP1251/Latin-1 mojibake sequences are ENCODING_MOJIBAKE at critical', () => {
  const artifacts = [
    { file: 'intent.md', text: `one\ntwo \uFFFD three\n` },
    { file: 'architecture.md', text: `a \u0432\u0402" dash\nb \u00D0\u00B0\n` },
  ];
  const findings = checkMojibake({ artifacts });
  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.file, finding.line, finding.severity]),
    [
      ['ENCODING_MOJIBAKE', 'intent.md', 2, 'critical'],
      ['ENCODING_MOJIBAKE', 'architecture.md', 1, 'critical'],
      ['ENCODING_MOJIBAKE', 'architecture.md', 2, 'critical'],
    ],
  );
  assert.equal(severityOf('ENCODING_MOJIBAKE'), 'critical');
  assert.ok(MOJIBAKE_SEQUENCES.every((sequence) => sequence.value.length > 0));
});

test('English spec text produces no ENCODING_MOJIBAKE', () => {
  const artifacts = [{
    file: 'intent.md',
    text: 'WHEN the input is empty THEN THE SYSTEM SHALL print E_EMPTY \u2014 a real em dash.\n',
  }];
  assert.deepEqual(checkMojibake({ artifacts }), []);
});

test('a Cyrillic sentence and a lone Latin-1 letter produce no ENCODING_MOJIBAKE', () => {
  const artifacts = [{
    file: 'intent.md',
    text: 'WHEN the command runs THEN THE TOOL SHALL print Привет, это кириллическое предложение and Ñandú.\n',
  }];
  assert.deepEqual(checkMojibake({ artifacts }), []);
});
