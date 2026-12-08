import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { severityOf } from '../../src/findings.js';
import { checkTaskBlock, checkBriefBody } from '../../src/checker/prose.js';

function block(lines) {
  return lines.join('\n');
}

function outline(findings) {
  return findings.map((finding) => [finding.code, finding.line]);
}

function codes(findings) {
  return findings.map((finding) => finding.code);
}

test('a path in a criterion is one PROSE_PATH at its line; a path on a carrier line is allowed', () => {
  const lines = [
    '- [ ] 1. Keep the redirect',
    '  - Files: `src/link.js`',
    '  - Outputs: `src/link.js`',
    '  - Inputs: `src/link.js`',
    '  - The redirect reads src/link.js before it moves.',
    '  - _Type: backend_',
    '  - _Requirements: 4.6_',
    '  - _Tests: mvp_',
  ];
  const findings = checkTaskBlock(block(lines));

  assert.deepEqual(outline(findings), [['PROSE_PATH', 5]]);
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findings[0].file, 'tasks.md');
  assert.match(findings[0].message, /src\/link\.js/);
  assert.match(findings[0].message, /outside a file, output or input line/);
});

test('the four negative cases fire nothing', () => {
  const lines = [
    '- [ ] 1. Negative cases',
    '  - Files: `src/a.js`',
    '  - Outputs: none',
    '  - Inputs: none',
    '  - Requirement 4.6, version v1.2.3, abbreviation e.g. and the extension .md are ordinary words.',
    '  - _Type: backend_',
    '  - _Requirements: 1.1_',
    '  - _Tests: mvp_',
  ];
  assert.deepEqual(checkTaskBlock(block(lines)), []);
});

test('a backticked path and a bare path fire; a URL and node:fs do not', () => {
  const lines = [
    '- [ ] 1. Mixed',
    '  - Files: none',
    '  - Outputs: none',
    '  - Inputs: none',
    '  - The `src/a.js` and the bare src/b.js both fire, but https://example.com and node:fs do not.',
    '  - _Type: backend_',
    '  - _Requirements: 1.1_',
    '  - _Tests: mvp_',
  ];
  const findings = checkTaskBlock(block(lines));

  assert.deepEqual(outline(findings), [
    ['PROSE_PATH', 5],
    ['PROSE_PATH', 5],
  ]);
  assert.match(findings[0].message, /src\/a\.js/);
  assert.match(findings[1].message, /src\/b\.js/);
});

test('each dotted relative form is one path finding at its own line, and the schemes stay clean', () => {
  const lines = [
    '- [ ] 1. Dotted relative forms',
    '  - Files: none',
    '  - Outputs: none',
    '  - Inputs: none',
    '  - The first criterion names ./src/link.',
    '  - The second names ../link.js.',
    '  - The third names ~/notes.md.',
    '  - Meanwhile node:fs, https://example.com/x and spec:name are schemes, not paths.',
    '  - _Type: backend_',
    '  - _Requirements: 1.1_',
    '  - _Tests: mvp_',
  ];
  const findings = checkTaskBlock(block(lines));

  assert.deepEqual(outline(findings), [
    ['PROSE_PATH', 5],
    ['PROSE_PATH', 6],
    ['PROSE_PATH', 7],
  ]);
  assert.match(findings[0].message, /\.\/src\/link/);
  assert.match(findings[1].message, /\.\.\/link\.js/);
  assert.match(findings[2].message, /~\/notes\.md/);
});

test('a Windows drive path is a path, not a scheme', () => {
  const lines = [
    '- [ ] 1. Drive path',
    '  - Files: none',
    '  - Outputs: none',
    '  - Inputs: none',
    '  - The artefact sits at C:\\repo\\src\\link.js for now.',
    '  - _Type: backend_',
    '  - _Requirements: 1.1_',
    '  - _Tests: mvp_',
  ];
  const findings = checkTaskBlock(block(lines));

  assert.deepEqual(outline(findings), [['PROSE_PATH', 5]]);
  assert.match(findings[0].message, /C:\\repo\\src\\link\.js/);
});

test('a fenced block in a criterion is one PROSE_CODE and its interior is not scanned', () => {
  const lines = [
    '- [ ] 1. Fence in prose',
    '  - Files: none',
    '  - Outputs: none',
    '  - Inputs: none',
    '  - See this:',
    '  ```js',
    '  const target = src/a.js;',
    '  ```',
    '  - _Type: backend_',
    '  - _Requirements: 1.1_',
    '  - _Tests: mvp_',
  ];
  const findings = checkTaskBlock(block(lines));

  assert.deepEqual(outline(findings), [['PROSE_CODE', 6]]);
  assert.equal(findings[0].severity, 'critical');
  assert.match(findings[0].message, /fenced block/);
});

test('a brief reports a path in Behaviour and in an acceptance item, not in Out of Scope, Verification or a check reference', () => {
  const lines = [
    '# Brief: keep the query string',
    '',
    'State: open',
    '',
    '## Behaviour',
    '',
    'The redirect reads src/link.js and keeps the query string.',
    '',
    '## Acceptance',
    '',
    '1. WHEN a request reaches a moved page THE REDIRECT SHALL carry the query string (check: `test/link.test.js`).',
    '2. WHEN the target page already carries the parameter THE REDIRECT SHALL keep src/value.js once (check: `test/link.test.js`).',
    '',
    '## Out of Scope',
    '',
    '- Redirects touching src/other.js.',
    '',
    '## Verification',
    '',
    '```bash',
    'npm test -- src/link.js',
    '```',
  ];
  const findings = checkBriefBody(block(lines));

  assert.deepEqual(outline(findings), [
    ['PROSE_PATH', 7],
    ['PROSE_PATH', 12],
  ]);
  assert.match(findings[0].message, /outside the verification, diagnosis or check reference/);
  assert.match(findings[0].message, /src\/link\.js/);
  assert.match(findings[1].message, /src\/value\.js/);
});

test('a fence in Behaviour is one PROSE_CODE; a fence in Verification is silent', () => {
  const lines = [
    '# Brief: fences',
    '',
    'State: open',
    '',
    '## Behaviour',
    '',
    'Here is a fence:',
    '',
    '```js',
    'const x = 1;',
    '```',
    '',
    '## Verification',
    '',
    '```bash',
    'npm test',
    '```',
  ];
  assert.deepEqual(outline(checkBriefBody(block(lines))), [['PROSE_CODE', 9]]);
});

test('startLine shifts the reported line and file is reported verbatim', () => {
  const lines = [
    '- [ ] 1. Keep the redirect',
    '  - Files: none',
    '  - Outputs: none',
    '  - Inputs: none',
    '  - The redirect reads src/link.js before it moves.',
    '  - _Type: backend_',
    '  - _Requirements: 1.1_',
    '  - _Tests: mvp_',
  ];
  const findings = checkTaskBlock(block(lines), { file: 'specs/demo/tasks.md', startLine: 40 });

  assert.deepEqual(outline(findings), [['PROSE_PATH', 44]]);
  assert.equal(findings[0].file, 'specs/demo/tasks.md');
});

test('the checker never throws on malformed input', () => {
  assert.deepEqual(checkTaskBlock(null), []);
  assert.deepEqual(checkTaskBlock(undefined), []);
  assert.deepEqual(checkTaskBlock(42), []);
  assert.deepEqual(checkTaskBlock('\n\n\n'), []);
  assert.deepEqual(checkBriefBody(''), []);
  assert.deepEqual(checkBriefBody(null), []);
  assert.deepEqual(checkBriefBody({}), []);
});

test('every finding carries the catalogue severity', () => {
  const text = block([
    '- [ ] 1. Mixed',
    '  - Files: none',
    '  - Outputs: none',
    '  - Inputs: none',
    '  - A criterion reads src/a.js.',
    '  ```js',
    '  const x = 1;',
    '  ```',
  ]);
  const findings = checkTaskBlock(text);
  assert.deepEqual(codes(findings), ['PROSE_PATH', 'PROSE_CODE']);
  for (const finding of findings) {
    assert.equal(finding.severity, severityOf(finding.code));
  }
});

test('the checker imports no filesystem, child spawn or global object', () => {
  const source = readFileSync(new URL('../../src/checker/prose.js', import.meta.url), 'utf8');
  assert.equal(/from\s+['"]node:(?:fs(?:\/promises)?|child_process|process)['"]/.test(source), false);
  assert.equal(/\bprocess\b/.test(source), false);
  assert.equal(/\brequire\s*\(/.test(source), false);
});
