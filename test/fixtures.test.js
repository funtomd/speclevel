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
//     "only": "tasks", "runner": "gate|discover|location|refs|assets|lifecycle|normform|ownership",
//     "path": "docs", "changed": [...] }
//
//   - `only` narrows the run to one checker, the same way `check --only` does; the
//     cases that name it hold one defect and no cross-checker echo;
//   - `runner` picks a project-level entry point instead of `checkTree`: the merge
//     gate, discovery, the outside-root scan of the one named `path`, the
//     source-reference scan, the installed assets (whose fixture is the project
//     root alone), one specification's frontmatter (whose fixture carries
//     `intent.md` at its root), the normal form's per-specification entry point or
//     its ownership scan. A normal-form fixture holds the text that produces its
//     one code and no project around it, so `only` names there the files the run
//     reads;
//   - without either key the fixture is checked by the whole pipeline.
//
// The last test walks the catalogue: a code no fixture produces fails the suite,
// which is what "the corpus is complete" means here.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { CATALOGUE, severityOf } from '../src/findings.js';
import { createMemoryTree } from '../src/tree.js';
import { checkTree } from '../src/checker/index.js';
import { checkAssets } from '../src/checker/assets.js';
import { checkAttestation } from '../src/checker/lifecycle.js';
import { checkGate } from '../src/checker/gate.js';
import { discoverSpecs } from '../src/checker/discover.js';
import { scanLocations } from '../src/checker/location.js';
import { checkRefs } from '../src/checker/refs.js';
import { checkNormalForm } from '../src/checker/normform.js';
import { checkOwnership } from '../src/checker/ownership.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CORPUS = path.join(HERE, 'fixtures');
const SPEC_DIR = 'specs/demo';

// core.autocrlf=true on Windows: a checked-out fixture carries CRLF while its index carries LF,
// so the corpus is normalised at the read site and no finding may depend on the checkout's bytes.
function normalizeEol(text) {
  return text.replace(/\r\n/g, '\n');
}

function filesUnder(dir, prefix = '') {
  const files = {};
  for (const name of readdirSync(dir)) {
    const absolute = path.join(dir, name);
    const relative = prefix === '' ? name : `${prefix}/${name}`;
    if (statSync(absolute).isDirectory()) {
      Object.assign(files, filesUnder(absolute, relative));
    } else {
      files[relative] = normalizeEol(readFileSync(absolute, 'utf8'));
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
      return scanLocations(tree, { specsDir: 'specs', path: expected.path });
    case 'refs':
      return checkRefs({ tree, specs: discoverSpecs(tree, 'specs') });
    case 'assets':
      return checkAssets({ tree });
    case 'lifecycle':
      return checkAttestation({ text: files['intent.md'] ?? '', file: 'intent.md' });
    case 'normform': {
      // The text rules are pure, so the fixture carries only the artifact the
      // rule reads; the term rule also reads the glossary beside it.
      const artifacts = [].concat(expected.only ?? [])
        .filter((name) => typeof files[name] === 'string')
        .map((name) => ({ file: name, text: files[name] }));
      return checkNormalForm({ artifacts, glossary: files['glossary.md'] ?? null });
    }
    case 'ownership':
      return checkOwnership({ tree, specsDir: expected.only ?? 'specs' });
    default: {
      const { report } = checkTree({
        rootDir: '.',
        specsDir: 'specs',
        options: {
          tree,
          artifact: expected.only,
          readEvidence: (number) => {
            const file = `${SPEC_DIR}/evidence/${number}.json`;
            if (!tree.exists(file)) {
              return null;
            }
            try {
              return JSON.parse(tree.read(file));
            } catch {
              return { file: `${number}.json` };
            }
          },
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

// The catalogue is carried ahead of its checkers by the plan's wave order, so a
// code has no producing fixture until the task beside it lands its checker.
const PENDING = {
  // Retired: no checker emits it, because a specification without contracts is legal (the query is
  // `contracts-empty`). The code stays in the catalogue, where the base contract's error table lists it.
  CONTRACTS_EMPTY: 'retired',
  // task 6 - src/checker/schema.js
  SCHEMA_INVALID: 6,
  SCHEMA_VERSION: 6,
  SCHEMA_BAD_NAME: 6,
  SCHEMA_UNKNOWN_KIND: 6,
  SCHEMA_DUP_ARTIFACT: 6,
  SCHEMA_REQUIRES_UNKNOWN: 6,
  SCHEMA_REQUIRES_SELF: 6,
  SCHEMA_REQUIRES_CYCLE: 6,
  SCHEMA_HEAVY_INCOMPLETE: 6,
  SCHEMA_PATH_OUTSIDE: 6,
  SCHEMA_NO_SECTIONS: 6,
  SCHEMA_UNKNOWN_LANE: 6,
  SCHEMA_ARTIFACT_MISSING: 6,
  // task 7 - src/checker/sections.js
  SECTION_MISSING: 7,
  SECTION_PLACEHOLDER: 7,
  // task 8 - src/checker/profile.js
  PROFILE_INVALID: 8,
  PROFILE_VERSION: 8,
  PROFILE_UNKNOWN_VERB: 8,
  PROFILE_UNREACHABLE_VERB: 8,
  PROFILE_MISSING_DEFAULT: 8,
  PROFILE_DUP_VERB: 8,
  // task 9 - src/checker/explore.js
  EXPLORE_BAD_SECTION: 9,
  EXPLORE_PLACEHOLDER: 9,
  EXPLORE_LINK_UNKNOWN: 9,
  EXPLORE_BAD_SLUG: 9,
  EXPLORE_INSIDE_SPECS: 9,
  // task 20 - src/checker/record.js
  RECORD_SCOPE_NARROW: 20,
  // Produced by the command layer, not by a checker: `RUN_REDUNDANT_CHECK` compares the digest the
  // project's append-only history records (`src/history.js`) and needs a run log no fixture tree
  // carries, so no fixture of this corpus can produce it. It stays in the ledger rather than in a
  // fixture.
  RUN_REDUNDANT_CHECK: 0,
  // The register warning survives for a build whose shipped `principles.md` still carries a slot. This
  // package ships six filled defaults, so no fixture tree can be "the shipped template with a slot" and
  // no fixture produces the code; a project's own slot is `PRINCIPLE_PLACEHOLDER`, which has one.
  PRINCIPLE_TEMPLATE_UNFILLED: 0,
  // The six closure codes are proven by the payload-based audit test under test/fixtures/closure/
  // (test/closure-audit.test.js), not by a corpus fixture directory with expected.json.
  FACT_CITATION_UNRESOLVED: 0,
  CLOSED_SET_BINDING_MISMATCH: 0,
  CLOSED_SET_UNCHECKED: 0,
  STALE_CRITERION_REFERENCE: 0,
  CONTRACT_SYMBOL_UNOWNED: 0,
  NOOP_SIDE_EFFECT_CONFLICT: 0,
  // The six second-round closure codes are proven by the payload-based audit test under
  // test/fixtures/closure/ (test/closure-audit.test.js: the second wiring and opt-in payload test),
  // not by a corpus fixture directory with expected.json.
  FACT_CITATION_UNSUPPORTED: 0,
  JSON_KEY_SET_MISMATCH: 0,
  INPUT_RESOLUTION_UNSTATED: 0,
  VERB_ROW_UNDERSTATED: 0,
  TASK_UNKNOWN_CRITERION: 0,
  COVERAGE_UNCOVERED_CRITERION: 0,
  // Produced by command/checker tests, not a fixture directory: the approval digest and the cmd:
  // proof script existence checks.
  APPROVAL_STALE: 0,
  INTENT_CHECK_CMD_FILE_MISSING: 0,
};

function producedCodes() {
  const produced = new Set();
  for (const name of CASES) {
    const { expected, files } = loadFixture(name);
    for (const finding of findingsFor(files, expected)) {
      produced.add(finding.code);
    }
  }
  return produced;
}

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

    for (const finding of findings) {
      const criticalProof = finding.code === 'PROOF_REF_UNRESOLVED';
      assert.ok(
        finding.severity === severityOf(finding.code) || (criticalProof && finding.severity === 'critical'),
        `${name}: ${finding.code} carries its expected severity`,
      );
      assert.ok(
        typeof finding.message === 'string' && finding.message.trim() !== '',
        `${name}: ${finding.code} carries its message`,
      );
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
  const produced = producedCodes();

  const missing = CATALOGUE.map((entry) => entry.code)
    .filter((code) => !produced.has(code))
    .filter((code) => !(code in PENDING));
  assert.deepEqual(missing, [], `catalogue codes with no producing fixture: ${missing.join(', ')}`);
});

test('a pending code that a fixture now produces is removed from the ledger', () => {
  const produced = producedCodes();

  const stale = Object.keys(PENDING).filter((code) => produced.has(code));
  assert.deepEqual(
    stale,
    [],
    `codes produced by a fixture but still in PENDING, remove them from the ledger: ${stale.join(', ')}`,
  );
});
