// The aligned lifecycle: a status of `approved` or later carries the human's attestation, and the
// four units that reached that state before the rule are exempt by shipped data
// (`contracts/lifecycle.md`, "The attestation" and "The grandfather"; Requirement 12.2 and 12.14).

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { checkTree } from '../../src/checker/index.js';
import {
  ATTESTATION_FIELDS,
  attestationGrandfather,
  checkAttestation,
  isAttestationGrandfathered,
} from '../../src/checker/lifecycle.js';
import { createMemoryTree } from '../../src/tree.js';

// The repository's own specifications, read for the dead-row rule of Requirement 12.14. The text is
// a planning artefact and a checkout cut from master carries none, so the live check skips.
const SPECS = fileURLToPath(new URL('../../specs/', import.meta.url));
const LIVE = existsSync(SPECS);

const IN_REPO = ['speclevel-mvp', 'light-lane', 'bugfix-init-runstate', 'bugfix-skill-eol'];

function doc(...lines) {
  return `---\n${lines.join('\n')}\n---\n\n# Intent: demo\n`;
}

const ATTESTED = [
  'agreed_by: alex',
  'agreed_at: 2026-12-08',
];

const codes = (findings) => findings.map((finding) => finding.code);

function primaryOf(unit) {
  for (const name of ['intent.md', 'brief.md']) {
    const file = `${SPECS}${unit}/${name}`;
    if (existsSync(file)) {
      return { file: `specs/${unit}/${name}`, text: readFileSync(file, 'utf8') };
    }
  }
  return null;
}

function fieldsOf(text) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const fields = new Map();
  for (const line of block === null ? [] : block[1].split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon > 0) {
      fields.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
    }
  }
  return fields;
}

cases("an approved specification without the two fields is LIFECYCLE_NO_ATTESTATION at critical (+2)", {
  "an approved specification without the two fields is LIFECYCLE_NO_ATTESTATION at critical": () => {
  const findings = checkAttestation({ text: doc('status: approved', 'updated: 2026-12-08') });

  assert.deepEqual(codes(findings), ['LIFECYCLE_NO_ATTESTATION']);
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findings[0].file, 'intent.md');
  assert.equal(findings[0].line, null);
  assert.match(findings[0].message, /agreed_by/);
  assert.match(findings[0].message, /agreed_at/);
},
  "an approved specification with both fields is clean": () => {
  const findings = checkAttestation({
    text: doc('status: approved', 'updated: 2026-12-08', ...ATTESTED),
  });
  assert.deepEqual(findings, []);
},
  "a legacy agreed_words key is unknown and is not a finding": () => {
  const findings = checkAttestation({
    text: doc(
      'status: approved',
      'updated: 2026-12-08',
      ...ATTESTED,
      'agreed_words: I agree with the specification',
    ),
  });
  assert.deepEqual(findings, []);
},
});



cases("an approved specification missing agreed_at is LIFECYCLE_NO_ATTESTATION at critical (+2)", {
  "an approved specification missing agreed_at is LIFECYCLE_NO_ATTESTATION at critical": () => {
  const findings = checkAttestation({
    text: doc('status: approved', 'updated: 2026-12-08', 'agreed_by: alex'),
  });

  assert.deepEqual(codes(findings), ['LIFECYCLE_NO_ATTESTATION']);
  assert.equal(findings[0].severity, 'critical');
  assert.match(findings[0].message, /agreed_at/);
},
  "half an attestation is no attestation": () => {
  for (const key of ATTESTATION_FIELDS) {
    const kept = ATTESTED.filter((line) => !line.startsWith(`${key}:`));
    assert.deepEqual(
      codes(checkAttestation({ text: doc('status: approved', 'updated: 2026-12-08', ...kept) })),
      ['LIFECYCLE_NO_ATTESTATION'],
      key,
    );
  }
  // An empty value is unset, the same meaning the transition guard gives it.
  const empty = ATTESTED.map((line) => (line.startsWith('agreed_at:') ? 'agreed_at:' : line));
  assert.deepEqual(
    codes(checkAttestation({ text: doc('status: approved', 'updated: 2026-12-08', ...empty) })),
    ['LIFECYCLE_NO_ATTESTATION'],
  );
},
  "every state later than approved is judged, and the two before it are not": () => {
  for (const status of ['in-progress', 'shipped', 'archived', 'superseded']) {
    assert.deepEqual(
      codes(checkAttestation({ text: doc(`status: ${status}`, 'updated: 2026-12-08') })),
      ['LIFECYCLE_NO_ATTESTATION'],
      status,
    );
  }
  for (const status of ['draft', 'grilled']) {
    assert.deepEqual(checkAttestation({ text: doc(`status: ${status}`, 'updated: 2026-12-08') }), [], status);
  }
},
});



cases("a file without a closed block is the frontmatter checker’s finding alone (+2)", {
  "a file without a closed block is the frontmatter checker’s finding alone": () => {
  assert.deepEqual(checkAttestation({ text: '# no block\n' }), []);
  assert.deepEqual(checkAttestation({ text: undefined }), []);
},
  "a grandfathered unit is passed over while its row is valid": () => {
  assert.deepEqual(
    checkAttestation({
      text: doc('status: shipped', 'started: 2026-12-08', 'updated: 2026-12-08'),
      unit: 'light-lane',
      started: '2026-12-08',
    }),
    [],
  );
},
  "a row excuses nothing when the unit’s own start disagrees, is absent or is later than the cut-off": () => {
  const text = doc('status: shipped', 'started: 2026-12-09', 'updated: 2026-12-09');
  for (const started of ['2026-12-09', null, '', 'not-a-date', '2026-12-01']) {
    assert.deepEqual(
      codes(checkAttestation({ text, unit: 'light-lane', started })),
      ['LIFECYCLE_NO_ATTESTATION'],
      String(started),
    );
  }
},
});



cases("a row dies when its unit gained an attestation field (+2)", {
  "a row dies when its unit gained an attestation field": () => {
  assert.equal(
    isAttestationGrandfathered({ unit: 'light-lane', started: '2026-12-08', attested: true }),
    false,
  );
},
  "a unit the list does not name is judged": () => {
  assert.equal(isAttestationGrandfathered({ unit: 'verb-surface', started: '2026-12-08' }), false);
  assert.equal(isAttestationGrandfathered({ unit: '', started: '2026-12-08' }), false);
  assert.equal(isAttestationGrandfathered({}), false);
},
  "check reads the specification: the finding lands on the spec, the grandfather passes it over": () => {
  const project = (unit, started) => ({
    'principles.md': '# Principles\n',
    [`specs/${unit}/intent.md`]: doc(`status: shipped`, `started: ${started}`, 'updated: 2026-12-08'),
    [`specs/${unit}/tasks.md`]: '# Tasks: demo\n\n## Task Dependency Graph\n\n```json\n{"waves":[]}\n```\n',
  });

  const judged = checkTree({
    rootDir: '.',
    specsDir: 'specs',
    options: { tree: createMemoryTree(project('demo', '2026-12-09')) },
  });
  assert.deepEqual(
    codes(judged.report.checked.flatMap((entry) => entry.findings).filter((finding) => finding.code === 'LIFECYCLE_NO_ATTESTATION')),
    ['LIFECYCLE_NO_ATTESTATION'],
  );

  const passed = checkTree({
    rootDir: '.',
    specsDir: 'specs',
    options: { tree: createMemoryTree(project('light-lane', '2026-12-08')) },
  });
  assert.deepEqual(
    passed.report.checked
      .flatMap((entry) => entry.findings)
      .filter((finding) => finding.code === 'LIFECYCLE_NO_ATTESTATION'),
    [],
  );
},
});



test('the shipped list is the four units, with one cut-off date', () => {
  const table = attestationGrandfather();
  assert.ok(table !== null && typeof table === 'object');
  assert.match(table.since, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(table.units.map((row) => row.unit), IN_REPO);
  for (const row of table.units) {
    assert.deepEqual(Object.keys(row).sort(), ['reason', 'started', 'unit'], row.unit);
    assert.ok(row.reason.trim() !== '', `${row.unit} states why it is excused`);
    assert.ok(row.started <= table.since, `${row.unit} was started before the cut-off`);
  }
});

test('a dead row fails the list: no directory, a different start, or an attestation field', {
  skip: LIVE ? false : 'the live specification tree is absent',
}, () => {
  const table = attestationGrandfather();
  for (const row of table.units) {
    const primary = primaryOf(row.unit);
    assert.ok(primary !== null, `${row.unit} carries a primary artifact`);
    const fields = fieldsOf(primary.text);
    assert.equal(fields.get('started'), row.started, `${row.unit} repeats its own started value`);
    for (const key of ATTESTATION_FIELDS) {
      assert.equal(fields.has(key), false, `${row.unit} carries no ${key}, so its row is still needed`);
    }
  }

  // The list shrinks by itself and never grows: no directory in the tree is a pre-rule unit the
  // list forgot, other than the ones it names.
  const known = new Set(table.units.map((row) => row.unit));
  for (const name of readdirSync(SPECS, { withFileTypes: true })) {
    if (!name.isDirectory()) {
      continue;
    }
    const primary = primaryOf(name.name);
    if (primary === null || known.has(name.name)) {
      continue;
    }
    const fields = fieldsOf(primary.text);
    const status = fields.get('status');
    if (status !== 'approved' && status !== 'shipped') {
      continue;
    }
    for (const key of ATTESTATION_FIELDS) {
      assert.equal(fields.has(key), true, `${name.name} is ${status} without ${key} and is not in the list`);
    }
  }
});
