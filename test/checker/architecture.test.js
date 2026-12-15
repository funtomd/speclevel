import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { severityOf } from '../../src/findings.js';
import { createMemoryTree } from '../../src/tree.js';
import {
  HEAVY_SECTIONS,
  REQUIRED_SECTIONS,
  checkArchitecture,
  parseContractRefs,
  parseSections,
} from '../../src/checker/architecture.js';

// Every required section, with the "Testing" prefix rule exercised by
// "Testing Strategy" and no contract reference at all.
const ALL_SECTIONS = [
  '## Components',
  'components body',
  '## Data Model',
  'model body',
  '## Error Model',
  'errors body',
  '## Verification',
  'verification body',
  '## CLI Surface',
  'cli body',
  '## Testing Strategy',
  'testing body',
].join('\n');

function codesOf(findings) {
  return findings.map((finding) => finding.code);
}

cases("parseSections returns level-two headings with their lines and bodies (+2)", {
  "parseSections returns level-two headings with their lines and bodies": () => {
  const text = [
    '# Architecture',
    '',
    '## Overview',
    'intro',
    '',
    '## Components at a glance',
    'one',
    '### Nested',
    '## Testing Strategy',
    'last',
  ].join('\n');

  assert.deepEqual(parseSections(text), [
    { title: 'Overview', line: 3, body: 'intro\n' },
    { title: 'Components at a glance', line: 6, body: 'one\n### Nested' },
    { title: 'Testing Strategy', line: 9, body: 'last' },
  ]);

  assert.deepEqual(parseSections(''), []);
},
  "parseContractRefs returns unique flat contracts paths in first-appearance order": () => {
  const text = [
    'See `contracts/cli.md` and `contracts/cli.md` again.',
    'Also `contracts/sub/x.md`, `contracts/../cli.md`, `docs/notes.md`, `contracts/noext`, `plain`.',
  ].join('\n');

  assert.deepEqual(parseContractRefs(text), ['contracts/cli.md']);
  assert.deepEqual(parseContractRefs('nothing ticked here'), []);
},
  "a clean fixture with every section and one present referenced contract has no findings": () => {
  const text = `${ALL_SECTIONS}\n\n## Contracts\n\n` + '`contracts/cli.md`\n';
  const tree = createMemoryTree({
    'specs/x/architecture.md': text,
    'specs/x/contracts/cli.md': '# CLI\n',
  });

  assert.deepEqual(checkArchitecture({ text, tree, dir: 'specs/x' }), []);
},
});



cases("an absent architecture file is ARCH_MISSING at critical (+2)", {
  "an absent architecture file is ARCH_MISSING at critical": () => {
  for (const text of ['', null, undefined, 42, { kind: 'object' }]) {
    const findings = checkArchitecture({ text, tree: createMemoryTree({}), dir: 'specs/x' });
    assert.equal(findings.length, 1);
    const [finding] = findings;
    assert.equal(finding.code, 'ARCH_MISSING');
    assert.equal(finding.line, null);
    assert.equal(finding.severity, 'critical');
    assert.equal(finding.file, 'architecture.md');
    assert.ok(finding.message.length > 0);
  }
},
  "required sections match by heading prefix and are case sensitive": () => {
  const prefixText = [
    '## Components in detail',
    '## Data Model',
    '## Error Model',
    '## CLI Surface',
    '## Testing Strategy',
  ].join('\n');
  assert.deepEqual(
    checkArchitecture({ text: prefixText, tree: createMemoryTree({}), dir: 'specs/x' }),
    [],
  );

  const lowerText = prefixText.replace('## Components in detail', '## components');
  const findings = checkArchitecture({ text: lowerText, tree: createMemoryTree({}), dir: 'specs/x' });
  assert.deepEqual(codesOf(findings), ['ARCH_MISSING_SECTION']);
  assert.equal(findings[0].code, 'ARCH_MISSING_SECTION');
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].line, null);
  assert.deepEqual(REQUIRED_SECTIONS, [
    'Components',
    'Data Model',
    'Error Model',
    'Testing',
  ]);
  assert.deepEqual(HEAVY_SECTIONS, [...REQUIRED_SECTIONS, 'Verification', 'Seams']);
},
  "the command surface is optional and the verification section is demanded of a heavy one": () => {
  const tree = createMemoryTree({});
  const noCli = [
    '## Components',
    '## Data Model',
    '## Error Model',
    '## Verification',
    '## Testing',
    '## Seams',
  ].join('\n');
  assert.deepEqual(
    checkArchitecture({ text: noCli, tree, dir: 'specs/x', declared: 'heavy' }),
    [],
    'a heavy architecture with Verification and no CLI Surface passes',
  );

  const cliNoVerification = [
    '## Components',
    '## Data Model',
    '## Error Model',
    '## CLI Surface',
    '## Testing',
    '## Seams',
  ].join('\n');
  assert.deepEqual(
    checkArchitecture({ text: cliNoVerification, tree, dir: 'specs/x', declared: 'heavy' })
      .map((finding) => [finding.code, finding.message]),
    [['ARCH_MISSING_SECTION', 'architecture.md has no "Verification" section']],
    'a command surface does not stand in for the section that proves the work',
  );
},
});



cases("the seam section is demanded only when the primary artifact declares kind: heavy (+2)", {
  "the seam section is demanded only when the primary artifact declares kind: heavy": () => {
  const text = ALL_SECTIONS;
  const tree = createMemoryTree({});

  const heavy = checkArchitecture({ text, tree, dir: 'specs/x', declared: 'heavy' });
  assert.deepEqual(codesOf(heavy), ['ARCH_MISSING_SECTION']);
  assert.equal(heavy[0].message, 'architecture.md has no "Seams" section');
  assert.equal(heavy[0].line, null);
  assert.equal(heavy[0].severity, 'warn');

  // An absent, light or invalid declaration keeps the base five-section set: the lane a run
  // resolves is never the input, or the frozen base specification would gain a warn.
  for (const declared of [null, 'light', 'medieval', '']) {
    assert.deepEqual(
      checkArchitecture({ text, tree, dir: 'specs/x', declared }),
      [],
      `declared: ${String(declared)}`,
    );
  }
},
  "a heavy architecture that carries the section satisfies the extended set": () => {
  const text = `${ALL_SECTIONS}\n\n## Seams\n\nnone \u2014 every behaviour is a unit test over a pure function.`;

  assert.deepEqual(checkArchitecture({ text, tree: createMemoryTree({}), dir: 'specs/x', declared: 'heavy' }), []);
},
  "one unreferenced contract among two is a single ARCH_UNREFERENCED_CONTRACT": () => {
  const text = `${ALL_SECTIONS}\n\n` + '`contracts/cli.md`\n';
  const tree = createMemoryTree({
    'specs/x/architecture.md': text,
    'specs/x/contracts/cli.md': '# CLI\n',
    'specs/x/contracts/other.md': '# Other\n',
  });

  const findings = checkArchitecture({
    text,
    file: 'specs/x/architecture.md',
    tree,
    dir: 'specs/x',
  });

  assert.deepEqual(codesOf(findings), ['ARCH_UNREFERENCED_CONTRACT']);
  assert.equal(findings[0].code, 'ARCH_UNREFERENCED_CONTRACT');
  assert.equal(findings[0].file, 'specs/x/architecture.md');
  assert.equal(findings[0].line, null);
  assert.equal(findings[0].severity, 'critical');
},
});



cases("a reference to a missing contract is ARCH_UNKNOWN_CONTRACT at the reference line (+2)", {
  "a reference to a missing contract is ARCH_UNKNOWN_CONTRACT at the reference line": () => {
  const text = [
    '## Components',
    '## Data Model',
    '## Error Model',
    '## CLI Surface',
    '## Testing',
    '`contracts/cli.md`',
    '`contracts/ghost.md`',
  ].join('\n');
  const tree = createMemoryTree({
    'specs/x/architecture.md': text,
    'specs/x/contracts/cli.md': '# CLI\n',
  });

  const findings = checkArchitecture({ text, tree, dir: 'specs/x' });
  assert.deepEqual(codesOf(findings), ['ARCH_UNKNOWN_CONTRACT']);
  assert.equal(findings[0].code, 'ARCH_UNKNOWN_CONTRACT');
  assert.equal(findings[0].line, 7);
  assert.equal(findings[0].severity, 'warn');
},
  "findings are ordered by line (null first) then code": () => {
  const text = ['## Components', '`contracts/ghost.md`'].join('\n');
  const tree = createMemoryTree({
    'specs/x/architecture.md': text,
    'specs/x/contracts/present.md': '# Present\n',
  });

  const findings = checkArchitecture({ text, tree, dir: 'specs/x' });

  assert.deepEqual(codesOf(findings), [
    'ARCH_MISSING_SECTION',
    'ARCH_MISSING_SECTION',
    'ARCH_MISSING_SECTION',
    'ARCH_UNREFERENCED_CONTRACT',
    'ARCH_UNKNOWN_CONTRACT',
  ]);
  assert.deepEqual(
    findings.map((finding) => finding.line),
    [null, null, null, null, 2],
  );
  for (const finding of findings) {
    assert.equal(finding.severity, severityOf(finding.code));
  }
},
  "an absent contracts directory cannot raise ARCH_UNREFERENCED_CONTRACT": () => {
  const tree = createMemoryTree({ 'specs/x/architecture.md': ALL_SECTIONS });
  assert.deepEqual(checkArchitecture({ text: ALL_SECTIONS, tree, dir: 'specs/x' }), []);
},
});



cases("a nested contract reference is prose, not a match for a flat contract (+2)", {
  "a nested contract reference is prose, not a match for a flat contract": () => {
  const text = `${ALL_SECTIONS}\n\n` + '`contracts/sub/x.md`\n';
  const tree = createMemoryTree({
    'specs/x/architecture.md': text,
    'specs/x/contracts/x.md': '# X\n',
  });

  const findings = checkArchitecture({ text, tree, dir: 'specs/x' });
  assert.deepEqual(codesOf(findings), ['ARCH_UNREFERENCED_CONTRACT']);
  assert.equal(findings[0].code, 'ARCH_UNREFERENCED_CONTRACT');
  assert.equal(findings[0].line, null);
},
  "an ascending contract path is prose, not a match for a flat contract": () => {
  const text = `${ALL_SECTIONS}\n\n` + '`contracts/../cli.md`\n';
  const tree = createMemoryTree({
    'specs/x/architecture.md': text,
    'specs/x/contracts/cli.md': '# CLI\n',
  });

  const findings = checkArchitecture({ text, tree, dir: 'specs/x' });
  assert.deepEqual(codesOf(findings), ['ARCH_UNREFERENCED_CONTRACT']);
  assert.equal(findings[0].code, 'ARCH_UNREFERENCED_CONTRACT');
  assert.equal(findings[0].line, null);
},
  "a reference written without .md is prose, not a reference": () => {
  const text = `${ALL_SECTIONS}\n\n` + '`contracts/cli`\n';
  const tree = createMemoryTree({
    'specs/x/architecture.md': text,
    'specs/x/contracts/cli.md': '# CLI\n',
  });

  const findings = checkArchitecture({ text, tree, dir: 'specs/x' });
  assert.deepEqual(codesOf(findings), ['ARCH_UNREFERENCED_CONTRACT']);
},
});



cases("a contract reference prefixed with the spec directory matches the flat contract (+3)", {
  "a spec-dir-prefixed contract path references the contract": () => {
    const text = `${ALL_SECTIONS}\n\n## Contracts\n\n` + '`specs/x/contracts/cli.md`\n';
    const tree = createMemoryTree({
      'specs/x/architecture.md': text,
      'specs/x/contracts/cli.md': '# CLI\n',
    });
    assert.deepEqual(checkArchitecture({ text, tree, dir: 'specs/x' }), []);
    assert.deepEqual(parseContractRefs(text, 'specs/x'), ['contracts/cli.md']);
    assert.deepEqual(
      parseContractRefs('`specs/x/contracts/cli.md` `contracts/cli.md`', 'specs/x'),
      ['contracts/cli.md'],
      'the prefixed and plain spellings dedupe after normalization',
    );
  },
  "a prefixed reference to a missing contract is ARCH_UNKNOWN_CONTRACT": () => {
    const text = `${ALL_SECTIONS}\n\n` + '`specs/x/contracts/ghost.md`\n';
    const tree = createMemoryTree({
      'specs/x/architecture.md': text,
      'specs/x/contracts/cli.md': '# CLI\n',
    });
    const findings = checkArchitecture({ text, tree, dir: 'specs/x' });
    assert.deepEqual(codesOf(findings), ['ARCH_UNREFERENCED_CONTRACT', 'ARCH_UNKNOWN_CONTRACT']);
    const unknown = findings.find((finding) => finding.code === 'ARCH_UNKNOWN_CONTRACT');
    assert.equal(unknown.line, 14);
    assert.equal(unknown.message, 'architecture.md references missing contract "contracts/ghost.md"');
  },
  "a plain contracts path is unchanged": () => {
    const text = `${ALL_SECTIONS}\n\n## Contracts\n\n` + '`contracts/cli.md`\n';
    const tree = createMemoryTree({
      'specs/x/architecture.md': text,
      'specs/x/contracts/cli.md': '# CLI\n',
    });
    assert.deepEqual(checkArchitecture({ text, tree, dir: 'specs/x' }), []);
  },
});

cases("a tree that throws is left alone (+1)", {
  "a tree that throws is left alone": () => {
  const tree = {
    list() {
      throw new Error('boom');
    },
  };
  assert.throws(
    () => checkArchitecture({ text: ALL_SECTIONS, tree, dir: 'specs/x' }),
    /boom/,
  );
},
  "the checker imports no filesystem, child process or process global": () => {
  const source = readFileSync(new URL('../../src/checker/architecture.js', import.meta.url), 'utf8');
  assert.equal(/from\s+['"]node:(?:fs(?:\/promises)?|child_process|process)['"]/.test(source), false);
  assert.equal(/\bprocess\b/.test(source), false);
  assert.equal(/\brequire\s*\(/.test(source), false);
},
});
