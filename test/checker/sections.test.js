import test from 'node:test';
import assert from 'node:assert/strict';

import { checkSections } from '../../src/checker/sections.js';

const ARTIFACT = Object.freeze({ id: 'exploration', file: 'exploration.md', kind: 'file' });

function codes(findings) {
  return findings.map((finding) => finding.code);
}

test('all declared sections present yields no findings', () => {
  const findings = checkSections({
    ...ARTIFACT,
    sections: ['Goal', 'Decisions'],
    text: '# Title\n\n## Decisions\n\nbody\n\n## Goal\n\nbody\n',
  });

  assert.deepEqual(findings, []);
});

test('a missing declared section is one warn naming it', () => {
  const findings = checkSections({
    ...ARTIFACT,
    sections: ['Goal', 'Risks'],
    text: '# Title\n\n## Goal\n\nbody\n',
  });

  assert.deepEqual(codes(findings), ['SECTION_MISSING']);
  const [finding] = findings;
  assert.equal(finding.severity, 'warn');
  assert.equal(finding.file, 'exploration.md');
  assert.equal(finding.line, null);
  assert.match(finding.message, /## Risks/);
});

test('a ### heading does not satisfy a declared section', () => {
  const findings = checkSections({
    ...ARTIFACT,
    sections: ['Goal'],
    text: '# Title\n\n### Goal\n\nbody\n',
  });

  assert.deepEqual(codes(findings), ['SECTION_MISSING']);
});

test('a # heading does not satisfy a declared section', () => {
  const findings = checkSections({
    ...ARTIFACT,
    sections: ['Goal'],
    text: '# Title\n\n# Goal\n\nbody\n',
  });

  assert.deepEqual(codes(findings), ['SECTION_MISSING']);
});

test('a heading with extra wording does not satisfy a declared section', () => {
  const findings = checkSections({
    ...ARTIFACT,
    sections: ['Goal'],
    text: '# Title\n\n## The Goal\n\nbody\n',
  });

  assert.deepEqual(codes(findings), ['SECTION_MISSING']);
});

test('a placeholder line is one critical at its line', () => {
  const findings = checkSections({
    ...ARTIFACT,
    sections: ['Goal'],
    text: '# Title\n\n## Goal\n\ngood\n\nTODO: decide\n',
  });

  assert.deepEqual(codes(findings), ['SECTION_PLACEHOLDER']);
  const [finding] = findings;
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.line, 7);
  assert.match(finding.message, /TODO/);
});

test('a built-in id produces nothing', () => {
  const findings = checkSections({
    id: 'intent',
    file: 'intent.md',
    kind: 'file',
    sections: ['Scope'],
    text: 'no headings here, NEEDS CLARIFICATION',
  });

  assert.deepEqual(findings, []);
});

test('a dir artifact produces nothing', () => {
  const findings = checkSections({
    id: 'notes',
    file: 'notes',
    kind: 'dir',
    sections: ['Overview'],
    text: 'TODO anywhere',
  });

  assert.deepEqual(findings, []);
});

test('an empty sections list produces nothing', () => {
  const findings = checkSections({
    ...ARTIFACT,
    sections: [],
    text: 'TODO anywhere',
  });

  assert.deepEqual(findings, []);
});

test('a repeated heading is not reported extra', () => {
  const findings = checkSections({
    ...ARTIFACT,
    sections: ['Goal'],
    text: '# Title\n\n## Goal\n\nbody\n\n## Goal\n\nmore body\n',
  });

  assert.deepEqual(findings, []);
});