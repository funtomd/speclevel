import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { severityOf } from '../../src/findings.js';
import { createMemoryTree } from '../../src/tree.js';
import { REF_PATTERN, scanTree, checkRefs } from '../../src/checker/refs.js';

const SPECS = [
  { name: 'alpha', status: 'approved' },
  { name: 'old', status: 'archived' },
];

function codes(findings) {
  return findings.map((finding) => finding.code);
}

function pairs(findings) {
  return findings.map((finding) => [finding.code, finding.file, finding.line]);
}

cases("REF_PATTERN captures the slug of a marker (+2)", {
  "REF_PATTERN captures the slug of a marker": () => {
  assert.equal(REF_PATTERN.exec('// spec: store-admin')[1], 'store-admin');
  assert.equal(REF_PATTERN.exec('/* spec: ab */')[1], 'ab');
  assert.equal(REF_PATTERN.test('myspec: alpha'), false);
  assert.equal(REF_PATTERN.test('spec: Alpha'), false);
  assert.equal(REF_PATTERN.test('spec: '), false);
},
  "scanTree reports every marker with its 1-based line and skips excluded paths": () => {
  const tree = createMemoryTree({
    'src/a.js': '// spec: alpha\n\nconst x = 1; // spec: ghost\n',
    'src/b.js': 'const y = 2;\n// spec: old\n',
    'specs/alpha/intent.md': '// spec: ghost\n',
    'specs/alpha/contracts/x.md': '// spec: ghost\n',
    '.hidden/x.js': '// spec: ghost\n',
    '.git/hooks/x.js': '// spec: ghost\n',
    'node_modules/pkg/index.js': '// spec: ghost\n',
    'dist/out.js': '// spec: ghost\n',
    'build/out.js': '// spec: ghost\n',
    'assets/logo.bin': 'PNG\u0000// spec: ghost\n',
    'dist.js': '// spec: old\n',
  });

  assert.deepEqual(scanTree(tree), [
    { file: 'dist.js', line: 1, name: 'old' },
    { file: 'src/a.js', line: 1, name: 'alpha' },
    { file: 'src/a.js', line: 3, name: 'ghost' },
    { file: 'src/b.js', line: 2, name: 'old' },
  ]);
},
  "a marker naming no specification is REF_UNKNOWN_SPEC at critical": () => {
  const tree = createMemoryTree({ 'src/a.js': 'const a = 1;\n// spec: ghost\n' });
  const findings = checkRefs({ tree, specs: SPECS });

  assert.deepEqual(pairs(findings), [['REF_UNKNOWN_SPEC', 'src/a.js', 2]]);
  assert.equal(findings[0].severity, 'critical');
},
});



cases("a marker naming an archived specification is REF_ARCHIVED_SPEC at warn (+2)", {
  "a marker naming an archived specification is REF_ARCHIVED_SPEC at warn": () => {
  const tree = createMemoryTree({ 'src/a.js': '// spec: old\n' });
  const findings = checkRefs({ tree, specs: SPECS });

  assert.deepEqual(codes(findings), ['REF_ARCHIVED_SPEC']);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].file, 'src/a.js');
  assert.equal(findings[0].line, 1);
},
  "a marker naming a live specification yields nothing": () => {
  const tree = createMemoryTree({ 'src/a.js': '// spec: alpha\n' });
  assert.deepEqual(checkRefs({ tree, specs: SPECS }), []);
},
  "the same marker in two files yields two findings ordered by file then line": () => {
  const tree = createMemoryTree({
    'src/z.js': '// spec: ghost\n',
    'src/a.js': 'const a = 1;\n// spec: ghost\n',
  });

  assert.deepEqual(pairs(checkRefs({ tree, specs: SPECS })), [
    ['REF_UNKNOWN_SPEC', 'src/a.js', 2],
    ['REF_UNKNOWN_SPEC', 'src/z.js', 1],
  ]);
},
});



cases("line numbers are the marker line inside each file (+2)", {
  "line numbers are the marker line inside each file": () => {
  const tree = createMemoryTree({
    'src/a.js': 'one\ntwo\n// spec: ghost\n',
    'src/b.js': '// spec: old\n',
  });

  assert.deepEqual(pairs(checkRefs({ tree, specs: SPECS })), [
    ['REF_UNKNOWN_SPEC', 'src/a.js', 3],
    ['REF_ARCHIVED_SPEC', 'src/b.js', 1],
  ]);
},
  "a marker under specs/ is never a source reference": () => {
  const only = createMemoryTree({ 'specs/alpha/tasks.md': '// spec: ghost\n' });
  assert.deepEqual(codes(checkRefs({ tree: only, specs: SPECS })), ['REF_NONE_FOUND']);

  const mixed = createMemoryTree({
    'specs/alpha/tasks.md': '// spec: ghost\n',
    'src/a.js': '// spec: alpha\n',
  });
  assert.deepEqual(checkRefs({ tree: mixed, specs: SPECS }), []);
},
  "a marker in a dot-directory is skipped": () => {
  const tree = createMemoryTree({
    '.hidden/x.js': '// spec: ghost\n',
    'src/a.js': '// spec: alpha\n',
  });
  assert.deepEqual(checkRefs({ tree, specs: SPECS }), []);
},
});



cases("a binary file holding the marker text is skipped (+2)", {
  "a binary file holding the marker text is skipped": () => {
  const tree = createMemoryTree({ 'src/logo.js': 'sphere\u0000// spec: ghost\n' });
  assert.deepEqual(codes(checkRefs({ tree, specs: SPECS })), ['REF_NONE_FOUND']);
},
  "an empty tree reports REF_NONE_FOUND at info with no file and no line": () => {
  const findings = checkRefs({ tree: createMemoryTree(), specs: SPECS });

  assert.deepEqual(codes(findings), ['REF_NONE_FOUND']);
  assert.equal(findings[0].severity, 'info');
  assert.equal(findings[0].file, null);
  assert.equal(findings[0].line, null);
},
  "the discover result is accepted in place of the specs array": () => {
  const tree = createMemoryTree({ 'src/a.js': '// spec: old\n' });
  const discoverResult = { specs: SPECS, ignored: [], findings: [] };

  assert.deepEqual(codes(checkRefs({ tree, specs: discoverResult })), ['REF_ARCHIVED_SPEC']);
  assert.deepEqual(codes(checkRefs({ tree, specs: [] })), ['REF_UNKNOWN_SPEC']);
},
});



test('every finding takes its severity from the catalogue', () => {
  const tree = createMemoryTree({
    'src/a.js': '// spec: ghost\n// spec: old\n',
  });
  const findings = checkRefs({ tree, specs: SPECS });

  assert.equal(findings.length, 2);
  for (const finding of findings) {
    assert.equal(finding.severity, severityOf(finding.code));
  }
});
