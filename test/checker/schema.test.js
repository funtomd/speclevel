import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { createMemoryTree } from '../../src/tree.js';
import { checkSchema } from '../../src/checker/schema.js';

// A lane file as the restricted subset writes it. `sections` is emitted only when given,
// so a record that omits it exercises the default the loader applies.
function laneText(name, artifacts) {
  const lines = ['version: 1', `lane: ${name}`, 'artifacts:'];
  for (const artifact of artifacts) {
    lines.push(`  - id: ${artifact.id}`);
    lines.push(`    path: ${artifact.path}`);
    lines.push(`    kind: ${artifact.kind}`);
    lines.push(`    required: ${artifact.required}`);
    if (Array.isArray(artifact.requires) && artifact.requires.length > 0) {
      lines.push('    requires:');
      for (const id of artifact.requires) lines.push(`      - ${id}`);
    } else {
      lines.push('    requires: []');
    }
    if (Array.isArray(artifact.sections) && artifact.sections.length > 0) {
      lines.push('    sections:');
      for (const title of artifact.sections) lines.push(`      - ${title}`);
    } else if (artifact.sections !== undefined) {
      lines.push('    sections: []');
    }
  }
  return { text: `${lines.join('\n')}\n`, lines };
}

// The 1-based line of the nth line carrying `needle`, so a test names a line without a
// hand-counted constant drifting.
function lineOf(lines, needle, nth = 0) {
  let seen = 0;
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].includes(needle)) {
      if (seen === nth) return index + 1;
      seen += 1;
    }
  }
  return -1;
}

const FRAME_RECORDS = [
  { id: 'intent', path: 'intent.md', kind: 'file' },
  { id: 'architecture', path: 'architecture.md', kind: 'file' },
  { id: 'contracts', path: 'contracts', kind: 'dir' },
  { id: 'tasks', path: 'tasks.md', kind: 'file' },
  { id: 'grill', path: 'grill.md', kind: 'file' },
  { id: 'review', path: 'review.md', kind: 'file' },
];

// A complete frame lane, every artifact required, with per-id overrides.
function heavyRecords(overrides = {}) {
  return FRAME_RECORDS.map((record) => ({
    ...record,
    required: true,
    requires: [],
    ...(overrides[record.id] ?? {}),
  }));
}

function only(findings) {
  assert.equal(findings.length, 1, `expected one finding, got ${findings.length}: ${JSON.stringify(findings)}`);
  return findings[0];
}

cases("SCHEMA_INVALID: a file the subset cannot parse is one finding and no throw (+2)", {
  "SCHEMA_INVALID: a file the subset cannot parse is one finding and no throw": () => {
  // A tab on line 2 is outside the restricted subset; the loader reports line 2.
  const text = 'version: 1\n\tlane: heavy\n';
  let findings;
  assert.doesNotThrow(() => {
    findings = checkSchema({ lanes: [{ file: 'heavy.yaml', text }] });
  });
  const finding = only(findings);
  assert.equal(finding.code, 'SCHEMA_INVALID');
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.line, 2);
},
  "SCHEMA_VERSION: a version other than 1 is critical at the version line": () => {
  const text = 'version: 2\nlane: heavy\nartifacts:\n  - id: intent\n    path: intent.md\n    kind: file\n    required: true\n    requires: []\n';
  const finding = only(checkSchema({ lanes: [{ file: 'heavy.yaml', text }] }));
  assert.equal(finding.code, 'SCHEMA_VERSION');
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.line, 1);
},
  "SCHEMA_BAD_NAME: the lane value differing from the file base name is critical": () => {
  const { text, lines } = laneText('other', [{ id: 'intent', path: 'intent.md', kind: 'file', required: true }]);
  const finding = only(checkSchema({ lanes: [{ file: 'heavy.yaml', text }] }));
  assert.equal(finding.code, 'SCHEMA_BAD_NAME');
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.line, lineOf(lines, 'lane: other'));
},
});



cases("SCHEMA_UNKNOWN_KIND: a kind that is neither file nor dir is critical at its line (+2)", {
  "SCHEMA_UNKNOWN_KIND: a kind that is neither file nor dir is critical at its line": () => {
  const { text, lines } = laneText('custom', [{ id: 'research', path: 'research.md', kind: 'blob', required: true }]);
  const finding = only(checkSchema({ lanes: [{ file: 'custom.yaml', text }] }));
  assert.equal(finding.code, 'SCHEMA_UNKNOWN_KIND');
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.line, lineOf(lines, 'kind: blob'));
},
  "SCHEMA_DUP_ARTIFACT: a repeated id names both lines": () => {
  const { text, lines } = laneText('custom', [
    { id: 'a', path: 'a.md', kind: 'file', required: true },
    { id: 'a', path: 'b.md', kind: 'file', required: true },
  ]);
  const first = lineOf(lines, '- id: a', 0);
  const second = lineOf(lines, '- id: a', 1);
  const finding = only(checkSchema({ lanes: [{ file: 'custom.yaml', text }] }));
  assert.equal(finding.code, 'SCHEMA_DUP_ARTIFACT');
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.line, second);
  assert.ok(finding.message.includes(`lines ${first} and ${second}`), finding.message);
},
  "SCHEMA_REQUIRES_UNKNOWN: an edge to an undeclared id is critical": () => {
  const { text, lines } = laneText('custom', [{ id: 'a', path: 'a.md', kind: 'file', required: true, requires: ['zzz'] }]);
  const finding = only(checkSchema({ lanes: [{ file: 'custom.yaml', text }] }));
  assert.equal(finding.code, 'SCHEMA_REQUIRES_UNKNOWN');
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.line, lineOf(lines, 'requires:'));
  assert.ok(finding.message.includes('zzz'), finding.message);
},
});



cases("SCHEMA_REQUIRES_SELF: a self-edge is reported once, not as a cycle (+2)", {
  "SCHEMA_REQUIRES_SELF: a self-edge is reported once, not as a cycle": () => {
  const { text, lines } = laneText('custom', [{ id: 'a', path: 'a.md', kind: 'file', required: true, requires: ['a'] }]);
  const findings = checkSchema({ lanes: [{ file: 'custom.yaml', text }] });
  const finding = only(findings);
  assert.equal(finding.code, 'SCHEMA_REQUIRES_SELF');
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.line, lineOf(lines, 'requires:'));
},
  "SCHEMA_REQUIRES_CYCLE: a cycle of three names all three": () => {
  const { text, lines } = laneText('custom', [
    { id: 'a', path: 'a.md', kind: 'file', required: true, requires: ['b'] },
    { id: 'b', path: 'b.md', kind: 'file', required: true, requires: ['c'] },
    { id: 'c', path: 'c.md', kind: 'file', required: true, requires: ['a'] },
  ]);
  const finding = only(checkSchema({ lanes: [{ file: 'custom.yaml', text }] }));
  assert.equal(finding.code, 'SCHEMA_REQUIRES_CYCLE');
  assert.equal(finding.severity, 'critical');
  assert.ok(finding.message.includes('a -> b -> c'), finding.message);
  assert.ok(finding.line >= 1, `line should be a real line, got ${finding.line}`);
  // The reported line is the edge that closes the cycle: c's requires field.
  assert.equal(finding.line, lineOf(lines, 'requires:', 2));
},
  "SCHEMA_PATH_OUTSIDE: a path that ascends names the segment": () => {
  const { text, lines } = laneText('custom', [{ id: 'a', path: '../a.md', kind: 'file', required: true }]);
  const finding = only(checkSchema({ lanes: [{ file: 'custom.yaml', text }] }));
  assert.equal(finding.code, 'SCHEMA_PATH_OUTSIDE');
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.line, lineOf(lines, 'path: ../a.md'));
  assert.ok(finding.message.includes('.. segment'), finding.message);
},
});



cases("SCHEMA_HEAVY_INCOMPLETE: a heavy lane with one optional frame record is critical (+2)", {
  "SCHEMA_HEAVY_INCOMPLETE: a heavy lane with one optional frame record is critical": () => {
  const { text, lines } = laneText('heavy', heavyRecords({ review: { required: false } }));
  const finding = only(checkSchema({ lanes: [{ file: 'heavy.yaml', text }] }));
  assert.equal(finding.code, 'SCHEMA_HEAVY_INCOMPLETE');
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.line, lineOf(lines, 'required: false'));
  assert.ok(finding.message.includes('review'), finding.message);
},
  "SCHEMA_NO_SECTIONS: a custom file artifact with no sections is a warn": () => {
  const { text, lines } = laneText('custom', [{ id: 'research', path: 'research.md', kind: 'file', required: true }]);
  const finding = only(checkSchema({ lanes: [{ file: 'custom.yaml', text }] }));
  assert.equal(finding.code, 'SCHEMA_NO_SECTIONS');
  assert.equal(finding.severity, 'warn');
  assert.equal(finding.line, lineOf(lines, '- id: research'));
},
  "SCHEMA_UNKNOWN_LANE: a workflow naming no declared lane is critical": () => {
  const heavy = laneText('heavy', heavyRecords());
  const light = laneText('light', [
    { id: 'intent', path: 'intent.md', kind: 'file', required: true },
    { id: 'tasks', path: 'tasks.md', kind: 'file', required: true },
    { id: 'grill', path: 'grill.md', kind: 'file', required: true },
  ]);
  const finding = only(checkSchema({
    lanes: [
      { file: 'heavy.yaml', text: heavy.text },
      { file: 'light.yaml', text: light.text },
    ],
    workflow: 'nope',
  }));
  assert.equal(finding.code, 'SCHEMA_UNKNOWN_LANE');
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.file, 'intent.md');
  assert.equal(finding.line, null);
  assert.ok(finding.message.includes('nope'), finding.message);
},
});



cases("SCHEMA_ARTIFACT_MISSING: a required custom artifact that is absent is critical (+2)", {
  "SCHEMA_ARTIFACT_MISSING: a required custom artifact that is absent is critical": () => {
  const records = heavyRecords();
  records.push({ id: 'research', path: 'research.md', kind: 'file', required: true, requires: [], sections: ['Overview'] });
  const { text } = laneText('heavy', records);
  const tree = createMemoryTree({
    'specs/demo/intent.md': 'x',
    'specs/demo/architecture.md': 'x',
    'specs/demo/contracts/core.md': 'x',
    'specs/demo/tasks.md': 'x',
    'specs/demo/grill.md': 'x',
    'specs/demo/review.md': 'x',
  });
  const finding = only(checkSchema({
    lanes: [{ file: 'heavy.yaml', text }],
    state: 'draft',
    tree,
    dir: 'specs/demo',
  }));
  assert.equal(finding.code, 'SCHEMA_ARTIFACT_MISSING');
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.file, 'research.md');
  assert.equal(finding.line, null);
},
  "SCHEMA_ARTIFACT_MISSING: the review ledger is required at approved and not at draft": () => {
  const { text } = laneText('heavy', heavyRecords());
  const tree = createMemoryTree({});

  const approved = checkSchema({ lanes: [{ file: 'heavy.yaml', text }], state: 'approved', tree });
  const finding = only(approved);
  assert.equal(finding.code, 'SCHEMA_ARTIFACT_MISSING');
  assert.equal(finding.file, 'review.md');

  const draft = checkSchema({ lanes: [{ file: 'heavy.yaml', text }], state: 'draft', tree });
  assert.equal(draft.length, 0, JSON.stringify(draft));
},
  "a clean lane yields no finding": () => {
  const { text } = laneText('heavy', heavyRecords());
  const tree = createMemoryTree({
    'specs/demo/intent.md': 'x',
    'specs/demo/architecture.md': 'x',
    'specs/demo/contracts/core.md': 'x',
    'specs/demo/tasks.md': 'x',
    'specs/demo/grill.md': 'x',
    'specs/demo/review.md': 'x',
  });
  const findings = checkSchema({ lanes: [{ file: 'heavy.yaml', text }], state: 'approved', tree, dir: 'specs/demo' });
  assert.deepEqual(findings, []);
},
});
