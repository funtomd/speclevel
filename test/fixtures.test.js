// The fixture corpus: one directory per finding class (Requirements 11.6 and
// 42.4).
//
// Every directory under `test/fixtures/` is a whole specification project:
// `principles.md` at the root, the specification itself in `specs/demo/`, and an
// `expected.json` that says how the corpus runs it and which findings the run
// must produce. The comparison is a set of codes plus the 1-based lines of each
// code, never message text, so a message stays free to improve without touching
// the corpus.
//
// `expected.json` is one object:
//
//   { "codes": [...], "lines": { "CODE": [line, ...] },
//     "only": "tasks", "runner": "gate|discover|location|refs", "changed": [...] }
//
//   - `only` narrows the run to one checker, the same way `check --only` does; the
//     cases that name it hold one defect and no cross-checker echo;
//   - `runner` picks a project-level entry point instead of `checkTree`: the merge
//     gate, discovery, the outside-root scan or the source-reference scan;
//   - without either key the fixture is checked by the whole pipeline.
//
// The last test walks the catalogue: a code no fixture produces fails the suite,
// which is what "the corpus is complete" means here.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { CATALOGUE } from '../src/findings.js';
import { createMemoryTree } from '../src/tree.js';
import { checkTree } from '../src/checker/index.js';
import { checkGate } from '../src/checker/gate.js';
import { discoverSpecs } from '../src/checker/discover.js';
import { scanLocations } from '../src/checker/location.js';
import { checkRefs } from '../src/checker/refs.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CORPUS = path.join(HERE, 'fixtures');
const SPEC_DIR = 'specs/demo';

// The one catalogue code no shipped checker can produce yet: the lifecycle
// checker knows six states, while `contracts/lifecycle.md` also defines
// `superseded` with a required `superseded_by`. The transition guard that raises
// it belongs to task 36. The map is asserted from both sides below, so the entry
// disappears the moment the producer lands.
const KNOWN_UNPRODUCED = new Map([
  ['LIFECYCLE_NO_SUPERSEDED_BY', 'task 36 (transition guard)'],
]);

function filesUnder(dir, prefix = '') {
  const files = {};
  for (const name of readdirSync(dir)) {
    const absolute = path.join(dir, name);
    const relative = prefix === '' ? name : `${prefix}/${name}`;
    if (statSync(absolute).isDirectory()) {
      Object.assign(files, filesUnder(absolute, relative));
    } else {
      files[relative] = readFileSync(absolute, 'utf8');
    }
  }
  return files;
}

function loadFixture(name) {
  const dir = path.join(CORPUS, name);
  const all = filesUnder(dir);
  const expected = JSON.parse(all['expected.json']);
  delete all['expected.json'];
  return { expected, files: all };
}

function findingsFor(files, expected) {
  const tree = createMemoryTree(files);

  switch (expected.runner) {
    case 'gate':
      return checkGate({ tree, changed: expected.changed ?? [], specsDir: 'specs' }).findings;
    case 'discover':
      return discoverSpecs(tree, 'specs').findings;
    case 'location':
      return scanLocations(tree, { specsDir: 'specs' });
    case 'refs':
      return checkRefs({ tree, specs: discoverSpecs(tree, 'specs') });
    default: {
      const { report } = checkTree({
        rootDir: '.',
        specsDir: 'specs',
        options: {
          tree,
          artifact: expected.only,
          readEvidence: (number) =>
            tree.exists(`${SPEC_DIR}/evidence/${number}.json`) ? { file: `${number}.json` } : null,
        },
      });
      return [...report.checked.flatMap((entry) => entry.findings), ...report.global];
    }
  }
}

function sortLines(lines) {
  return [...lines].sort((a, b) => {
    if (a === b) return 0;
    if (a === null) return -1;
    if (b === null) return 1;
    return a - b;
  });
}

// A fixture is a directory that carries `expected.json`; the sibling
// `schemas/` corpus belongs to the schema tests and is not a finding fixture.
const CASES = readdirSync(CORPUS)
  .filter((name) => statSync(path.join(CORPUS, name)).isDirectory())
  .filter((name) => existsSync(path.join(CORPUS, name, 'expected.json')))
  .sort();

for (const name of CASES) {
  test(`fixture ${name} produces its declared findings`, () => {
    const { expected, files } = loadFixture(name);
    const findings = findingsFor(files, expected);

    const actualCodes = [...new Set(findings.map((finding) => finding.code))].sort();
    assert.deepEqual(actualCodes, [...expected.codes].sort(), `${name}: codes`);

    assert.deepEqual(
      Object.keys(expected.lines).sort(),
      [...expected.codes].sort(),
      `${name}: every declared code names its lines`,
    );

    for (const [code, lines] of Object.entries(expected.lines)) {
      const actual = findings
        .filter((finding) => finding.code === code)
        .map((finding) => (finding.line === undefined ? null : finding.line));
      assert.deepEqual(sortLines(actual), sortLines(lines), `${name}: ${code} lines`);
    }
  });
}

test('every declared code is one the catalogue defines', () => {
  const known = new Set(CATALOGUE.map((entry) => entry.code));
  for (const name of CASES) {
    const { expected } = loadFixture(name);
    for (const code of expected.codes) {
      assert.ok(known.has(code), `${name}: "${code}" is not in the catalogue`);
    }
  }
});

test('every catalogue code is produced by at least one fixture', () => {
  const produced = new Set();
  for (const name of CASES) {
    const { expected, files } = loadFixture(name);
    for (const finding of findingsFor(files, expected)) {
      produced.add(finding.code);
    }
  }

  const missing = CATALOGUE.map((entry) => entry.code).filter(
    (code) => !produced.has(code) && !KNOWN_UNPRODUCED.has(code),
  );
  assert.deepEqual(missing, [], `catalogue codes with no producing fixture: ${missing.join(', ')}`);

  for (const [code, owner] of KNOWN_UNPRODUCED) {
    assert.ok(
      CATALOGUE.some((entry) => entry.code === code),
      `${code} is listed as unproduced but is not in the catalogue`,
    );
    assert.equal(
      produced.has(code),
      false,
      `${code} is produced now; remove it from KNOWN_UNPRODUCED (it was blocked on ${owner})`,
    );
  }
});
