import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { severityOf } from '../../src/findings.js';
import { checkTaskBlock, checkBriefBody, checkSetParagraphs, RECORD_KINDS } from '../../src/checker/prose.js';

function block(lines) {
  return lines.join('\n');
}

function outline(findings) {
  return findings.map((finding) => [finding.code, finding.line]);
}

function codes(findings) {
  return findings.map((finding) => finding.code);
}

cases("a path in a criterion is one PROSE_PATH at its line; a path on a carrier line is allowed (+2)", {
  "a path in a criterion is one PROSE_PATH at its line; a path on a carrier line is allowed": () => {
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
},
  "the four negative cases fire nothing": () => {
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
},
  "a backticked path and a bare path fire; a URL and node:fs do not": () => {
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
},
});



cases("each dotted relative form is one path finding at its own line, and the schemes stay clean (+2)", {
  "each dotted relative form is one path finding at its own line, and the schemes stay clean": () => {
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
},
  "a Windows drive path is a path, not a scheme": () => {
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
},
  "a fenced block in a criterion is one PROSE_CODE and its interior is not scanned": () => {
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
},
});



cases("a brief reports a path in Behaviour and in an acceptance item, not in Out of Scope, Verification or a check declaration (+2)", {
  "a brief reports a path in Behaviour and in an acceptance item, not in Out of Scope, Verification or a check declaration": () => {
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
  assert.match(findings[0].message, /outside the verification, diagnosis or check declaration/);
  assert.match(findings[0].message, /src\/link\.js/);
  assert.match(findings[1].message, /src\/value\.js/);
},
  "a fence in Behaviour is one PROSE_CODE; a fence in Verification is silent": () => {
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
},
  "startLine shifts the reported line and file is reported verbatim": () => {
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
},
});



cases("a literal n/a cell is vocabulary, not a path (+2)", {
  "an n/a edge-matrix row in a brief yields no finding": () => {
    const lines = [
      '## Behaviour',
      '',
      'The undo command restores the middle row.',
      '',
      '| operation | empty | exhausted | position | repeat | interleave | failure |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| op | n/a | N/A | 1.1 | n/a | n/a | n/a |',
    ];
    assert.deepEqual(checkBriefBody(block(lines)), []);
  },
  "a real path outside a declaration still fires": () => {
    const lines = [
      '## Behaviour',
      '',
      'The redirect reads some/path.ts before it moves.',
    ];
    const findings = checkBriefBody(block(lines));
    assert.deepEqual(outline(findings), [['PROSE_PATH', 3]]);
    assert.match(findings[0].message, /some\/path\.ts/);
  },
});

test('a plain slash pair is prose while a real path, a tree path or a three-segment path is a path', () => {
  const pairs = ['## Behaviour', '', 'The flag moves between disabled/enabled and open/closed states.'].join('\n');
  assert.deepEqual(checkBriefBody(pairs), [], 'a two-word slash pair without an extension is prose');

  const guide = ['## Behaviour', '', 'The guide lives at docs/guide.'].join('\n');
  assert.deepEqual(checkBriefBody(guide), [], 'without a tree the two-segment path is not judged');
  assert.deepEqual(
    outline(checkBriefBody(guide, { exists: (path) => path === 'docs/guide' })),
    [['PROSE_PATH', 3]],
    'an existing tree path with no extension is a path',
  );
  assert.deepEqual(
    checkBriefBody(guide, { exists: () => false }),
    [],
    'a missing two-segment path with no extension is prose',
  );

  const three = ['## Behaviour', '', 'The page lives at src/app/page.'].join('\n');
  assert.deepEqual(outline(checkBriefBody(three)), [['PROSE_PATH', 3]], 'three segments are a path');

  const extension = ['## Behaviour', '', 'The module lives at app/src/app.ts.'].join('\n');
  assert.deepEqual(outline(checkBriefBody(extension)), [['PROSE_PATH', 3]], 'an extension is a path');

  const task = [
    '- [ ] 1. Keep the pair',
    '  - Files: none',
    '  - Outputs: none',
    '  - Inputs: none',
    '  - The flag is disabled/enabled and the guide is docs/guide.',
    '  - _Type: backend_',
    '  - _Requirements: 1.1_',
    '  - _Tests: mvp_',
  ].join('\n');
  assert.deepEqual(
    outline(checkTaskBlock(task, { exists: (path) => path === 'docs/guide' })),
    [['PROSE_PATH', 5]],
    'the task block carries the exists predicate to the scanner',
  );
});

cases("the checker never throws on malformed input (+2)", {
  "the checker never throws on malformed input": () => {
  assert.deepEqual(checkTaskBlock(null), []);
  assert.deepEqual(checkTaskBlock(undefined), []);
  assert.deepEqual(checkTaskBlock(42), []);
  assert.deepEqual(checkTaskBlock('\n\n\n'), []);
  assert.deepEqual(checkBriefBody(''), []);
  assert.deepEqual(checkBriefBody(null), []);
  assert.deepEqual(checkBriefBody({}), []);
},
  "every finding carries the catalogue severity": () => {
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
},
  "the checker imports no filesystem, child spawn or global object": () => {
  const source = readFileSync(new URL('../../src/checker/prose.js', import.meta.url), 'utf8');
  assert.equal(/from\s+['"]node:(?:fs(?:\/promises)?|child_process|process)['"]/.test(source), false);
  assert.equal(/\bprocess\b/.test(source), false);
  assert.equal(/\brequire\s*\(/.test(source), false);
},
});



cases("a counting paragraph that names nothing is one SET_UNVALUED at the count line, with both remedies (+2)", {
  "a counting paragraph that names nothing is one SET_UNVALUED at the count line, with both remedies": () => {
  const text = block([
    'The scope paragraph is ordinary prose.',
    '',
    'The report settles seven names and prints them.',
  ]);
  const findings = checkSetParagraphs(text, 'intent.md', 'normative');

  assert.deepEqual(outline(findings), [['SET_UNVALUED', 3]]);
  assert.equal(findings[0].file, 'intent.md');
  assert.match(findings[0].message, /a count of seven `names` names no values/);
  assert.match(findings[0].message, /write them as backticked values in this paragraph/);
  assert.match(findings[0].message, /name the array that owns the set/);
},
  "a numeral and one allowed adjective fire once per paragraph, at the first count": () => {
  const text = block([
    'The report settles 7 frozen names, and later another count of nine kinds.',
  ]);
  const findings = checkSetParagraphs(text);

  assert.deepEqual(outline(findings), [['SET_UNVALUED', 1]]);
  assert.match(findings[0].message, /a count of 7 `names`/);
},
  "the same paragraph naming at least as many backticked values as it counts is silent": () => {
  const text = block([
    'The report settles two names: `alpha` and `beta`, and prints them.',
  ]);
  assert.deepEqual(checkSetParagraphs(text, 'intent.md', 'normative'), []);
},
});



test('a paragraph that counts a set and states a closed set names both requirements once', () => {
  const text = block([
    'The report settles three names and the set is frozen.',
  ]);
  const findings = checkSetParagraphs(text, 'intent.md', 'normative');
  assert.deepEqual(outline(findings), [['SET_UNVALUED', 1]]);
  assert.match(findings[0].message, /names no values/);
  assert.match(findings[0].message, /closed set with no binding/);
  assert.match(findings[0].message, /\(check: <test path>\) or \(bound: <path>\)/);
});

cases("a noun outside the list and a preposition after the count are both silent (+2)", {
  "a noun outside the list and a preposition after the count are both silent": () => {
  assert.deepEqual(
    checkSetParagraphs(block(['The run covers three artifacts and two lanes.'])),
    [],
    'a noun outside the frozen list counts objects, not a closed vocabulary',
  );
  assert.deepEqual(
    checkSetParagraphs(block(['The run covers seven of the values it reads.'])),
    [],
    'a preposition after the count ends the run the rule looks for',
  );
},
  "a fence, a table row, a heading and a carrier line are not paragraph text": () => {
  const fenced = block([
    'A sample:',
    '',
    '```',
    'three names',
    '```',
  ]);
  assert.deepEqual(checkSetParagraphs(fenced), [], 'a count inside a fence is a sample, not a claim');
  assert.deepEqual(checkSetParagraphs(block(['| three names | x |'])), [], 'a table row belongs to the binding');
  assert.deepEqual(checkSetParagraphs(block(['### three names'])), [], 'a title counts nothing');
  assert.deepEqual(checkSetParagraphs(block(['  - Files: three names'])), [], 'a list of paths is a list of paths');
  assert.deepEqual(checkSetParagraphs(block(['  - Outputs: three names'])), []);
  assert.deepEqual(checkSetParagraphs(block(['  - Inputs: three names'])), []);
},
  "a record kind is not scanned": () => {
  const text = block(['The grill records three names and prints them.']);

  assert.deepEqual([...RECORD_KINDS], ['grill', 'review', 'deviations'], 'the record set is these three and no other');
  for (const kind of RECORD_KINDS) {
    assert.deepEqual(checkSetParagraphs(text, `${kind}.md`, kind), [], `${kind} is a record and yields nothing`);
  }
  assert.deepEqual(outline(checkSetParagraphs(text, 'intent.md', 'intent')), [['SET_UNVALUED', 1]]);
},
});



test('the finding carries the catalogue warn whatever a caller passes', () => {
  const findings = checkSetParagraphs(block(['The report settles four codes.']));

  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].severity, severityOf('SET_UNVALUED'));
});
