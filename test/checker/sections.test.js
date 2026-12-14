import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { checkSections } from '../../src/checker/sections.js';

const ARTIFACT = Object.freeze({ id: 'exploration', file: 'exploration.md', kind: 'file' });

function check(overrides) {
  return checkSections({ ...ARTIFACT, ...overrides });
}

function codes(findings) {
  return findings.map((finding) => finding.code);
}

cases("all declared sections present yields no findings (+2)", {
  "all declared sections present yields no findings": () => {
  const findings = check({
    sections: ['Goal', 'Decisions'],
    text: '# Title\n\n## Decisions\n\nbody\n\n## Goal\n\nbody\n',
  });

  assert.deepEqual(findings, []);
},
  "a missing declared section is one warn naming it": () => {
  const findings = check({ sections: ['Goal', 'Risks'], text: '# Title\n\n## Goal\n\nbody\n' });

  assert.deepEqual(codes(findings), ['SECTION_MISSING']);
  const [finding] = findings;
  assert.equal(finding.severity, 'warn');
  assert.equal(finding.file, 'exploration.md');
  assert.equal(finding.line, null);
  assert.match(finding.message, /## Risks/);
},
  "only an exact level-two heading satisfies a declared section": () => {
  for (const heading of ['### Goal', '# Goal', '## The Goal']) {
    const findings = check({ sections: ['Goal'], text: `# Title\n\n${heading}\n\nbody\n` });

    assert.deepEqual(codes(findings), ['SECTION_MISSING'], heading);
  }
},
});



cases("a placeholder line is one critical at its line (+2)", {
  "a placeholder line is one critical at its line": () => {
  const findings = check({
    sections: ['Goal'],
    text: '# Title\n\n## Goal\n\ngood\n\nTODO: decide\n',
  });

  assert.deepEqual(codes(findings), ['SECTION_PLACEHOLDER']);
  const [finding] = findings;
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.line, 7);
  assert.match(finding.message, /TODO/);
},
  "a built-in id produces nothing": () => {
  const findings = checkSections({
    id: 'intent',
    file: 'intent.md',
    kind: 'file',
    sections: ['Scope'],
    text: 'no headings here, NEEDS CLARIFICATION',
  });

  assert.deepEqual(findings, []);
},
  "a dir artifact produces nothing": () => {
  const findings = check({ id: 'notes', file: 'notes', kind: 'dir', sections: ['Overview'], text: 'TODO anywhere' });

  assert.deepEqual(findings, []);
},
});



cases("an empty sections list produces nothing (+2)", {
  "an empty sections list produces nothing": () => {
  const findings = check({ sections: [], text: 'TODO anywhere' });

  assert.deepEqual(findings, []);
},
  "a repeated heading is not reported extra": () => {
  const findings = check({ sections: ['Goal'], text: '# Title\n\n## Goal\n\nbody\n\n## Goal\n\nmore body\n' });

  assert.deepEqual(findings, []);
},
  "a heading inside a fence does not satisfy the section": () => {
  const findings = check({ sections: ['Goal'], text: '# Title\n\n```\n## Goal\n```\n\nbody\n' });

  assert.deepEqual(codes(findings), ['SECTION_MISSING']);
  assert.match(findings[0].message, /## Goal/);
},
});



cases("a placeholder inside a fence is not reported (+2)", {
  "a placeholder inside a fence is not reported": () => {
  const findings = check({ sections: ['Goal'], text: '# Title\n\n## Goal\n\n```\nTODO: example\n```\n' });

  assert.deepEqual(findings, []);
},
  "an unclosed fence runs to the end of the text": () => {
  const findings = check({ sections: ['Goal'], text: '# Title\n\n## Goal\n\nbody\n\n```js\nTODO: example\n' });

  assert.deepEqual(findings, []);
},
  "a fenced line with info text does not close the fence": () => {
  const findings = check({
    sections: ['Goal'],
    text: '# Title\n\n```\n## Goal\n```js\n## Goal\n```\n\nTODO: example\n',
  });

  assert.deepEqual(codes(findings), ['SECTION_MISSING', 'SECTION_PLACEHOLDER']);
},
});
