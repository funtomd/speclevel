import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { severityOf } from '../../src/findings.js';
import { createMemoryTree } from '../../src/tree.js';
import { ARTIFACTS, discoverSpecs, isSpecDir, readSpecFiles } from '../../src/checker/discover.js';

// A tree covering every discovery outcome: two statuses, an ignored underscore
// directory, an ignored dot directory, an empty directory, a contracts-only spec,
// a spec without intent.md, a stray file and a nested artifact.
const FILES = {
  specs: null,
  'specs/README.md': '# Specs\n',
  'specs/.hidden': null,
  'specs/.hidden/intent.md': '---\nstatus: draft\n---\n',
  'specs/_template': null,
  'specs/_template/intent.md': '---\nstatus: draft\n---\n',
  'specs/alpha': null,
  'specs/alpha/intent.md': '---\nstatus: approved\nupdated: 2026-12-06\n---\n\n# Intent\n',
  'specs/alpha/architecture.md': '# Architecture\n',
  'specs/alpha/contracts': null,
  'specs/alpha/contracts/b.md': '# B\n',
  'specs/alpha/contracts/a.md': '# A\n',
  'specs/bare': null,
  'specs/bare/tasks.md': '# Tasks\n',
  'specs/beta': null,
  'specs/beta/intent.md': '---\nstatus: draft\n---\n\n# Intent\n',
  'specs/contracts-only': null,
  'specs/contracts-only/contracts': null,
  'specs/contracts-only/contracts/x.md': '# X\n',
  'specs/empty': null,
};

function specByName(specs, name) {
  return specs.find((spec) => spec.name === name);
}

cases("discoverSpecs returns every specification with its status and files (+2)", {
  "discoverSpecs returns every specification with its status and files": () => {
  const tree = createMemoryTree(FILES);
  const { specs, ignored } = discoverSpecs(tree, 'specs');

  assert.deepEqual(
    specs.map((spec) => spec.name),
    ['alpha', 'bare', 'beta', 'contracts-only', 'empty'],
  );

  const alpha = specByName(specs, 'alpha');
  assert.equal(alpha.dir, 'specs/alpha');
  assert.equal(alpha.status, 'approved');
  assert.equal(alpha.empty, false);
  assert.equal(alpha.files.intent.startsWith('---'), true);
  assert.equal(alpha.files.architecture, '# Architecture\n');
  assert.equal(alpha.files.tasks, null);
  assert.equal(alpha.files.grill, null);
  assert.equal(alpha.files.review, null);
  assert.deepEqual(alpha.files.contracts, ['a.md', 'b.md']);

  assert.equal(specByName(specs, 'beta').status, 'draft');

  const bare = specByName(specs, 'bare');
  assert.equal(bare.status, null, 'no intent.md means no status');
  assert.equal(bare.empty, false);
  assert.equal(bare.files.intent, null);
  assert.equal(bare.files.tasks, '# Tasks\n');

  const contractsOnly = specByName(specs, 'contracts-only');
  assert.equal(contractsOnly.status, null);
  assert.equal(contractsOnly.empty, false);
  assert.equal(contractsOnly.files.intent, null);
  assert.deepEqual(contractsOnly.files.contracts, ['x.md']);

  const empty = specByName(specs, 'empty');
  assert.equal(empty.status, null);
  assert.equal(empty.empty, true);
  assert.deepEqual(empty.files, {
    intent: null,
    architecture: null,
    tasks: null,
    grill: null,
    review: null,
    brief: null,
    contracts: [],
  });

  assert.deepEqual(ignored, [
    { name: '.hidden', dir: 'specs/.hidden' },
    { name: '_template', dir: 'specs/_template' },
  ]);
},
  "discoverSpecs reports SPEC_NAME_IGNORED and SPEC_EMPTY, sorted by file then code": () => {
  const { findings } = discoverSpecs(createMemoryTree(FILES), 'specs');

  assert.deepEqual(
    findings.map((finding) => [finding.file, finding.code, finding.line, finding.severity]),
    [
      ['specs/.hidden', 'SPEC_NAME_IGNORED', null, 'info'],
      ['specs/_template', 'SPEC_NAME_IGNORED', null, 'info'],
      ['specs/empty', 'SPEC_EMPTY', null, 'warn'],
    ],
  );

  for (const finding of findings) {
    assert.equal(finding.severity, severityOf(finding.code), 'severity comes from the catalogue');
    assert.equal(typeof finding.message, 'string');
    assert.ok(finding.message.length > 0, 'every finding explains itself');
  }
},
  "discoverSpecs considers only direct directory children and ignores stray files": () => {
  const { specs, ignored } = discoverSpecs(createMemoryTree(FILES), 'specs');
  assert.equal(specs.some((spec) => spec.name === 'README.md'), false);
  assert.equal(ignored.some((entry) => entry.name === 'README.md'), false);
},
});



cases("readSpecFiles returns null for absent artifacts and a sorted contracts list (+2)", {
  "readSpecFiles returns null for absent artifacts and a sorted contracts list": () => {
  const tree = createMemoryTree(FILES);

  const alpha = readSpecFiles(tree, 'specs/alpha');
  assert.equal(alpha.intent.startsWith('---'), true);
  assert.equal(alpha.architecture, '# Architecture\n');
  assert.equal(alpha.tasks, null);
  assert.equal(alpha.grill, null);
  assert.equal(alpha.review, null);
  assert.equal(alpha.brief, null);
  assert.deepEqual(alpha.contracts, ['a.md', 'b.md']);

  const bare = readSpecFiles(tree, 'specs/bare');
  assert.equal(bare.intent, null);
  assert.equal(bare.tasks, '# Tasks\n');
  assert.deepEqual(bare.contracts, []);

  const empty = readSpecFiles(tree, 'specs/empty');
  assert.equal(empty.intent, null);
  assert.equal(empty.brief, null);
  assert.deepEqual(empty.contracts, []);
},
  "isSpecDir requires at least one artifact kind": () => {
  const tree = createMemoryTree(FILES);
  assert.equal(isSpecDir(tree, 'specs/empty'), false);
  assert.equal(isSpecDir(tree, 'specs/alpha'), true);
  assert.equal(isSpecDir(tree, 'specs/bare'), true);
  assert.equal(isSpecDir(tree, 'specs/contracts-only'), true);
  assert.deepEqual(ARTIFACTS, [
    'intent.md',
    'architecture.md',
    'tasks.md',
    'grill.md',
    'review.md',
    'brief.md',
  ]);
},
  "a directory holding only a brief is a specification": () => {
  const tree = createMemoryTree({
    'specs/light': null,
    'specs/light/brief.md': '---\nkind: light\n---\n\n# Brief: demo\n',
  });
  const { specs, findings } = discoverSpecs(tree, 'specs');
  const light = specs.find((spec) => spec.name === 'light');

  assert.ok(light, 'the brief-only directory is discovered');
  assert.equal(light.empty, false);
  assert.equal(isSpecDir(tree, 'specs/light'), true);
  assert.equal(light.files.brief.startsWith('---'), true);
  assert.deepEqual(findings.filter((finding) => finding.file === 'specs/light'), []);
},
});



cases("a brief beside a stray file stays one specification (+1)", {
  "a brief beside a stray file stays one specification": () => {
  const tree = createMemoryTree({
    'specs/light': null,
    'specs/light/brief.md': '---\nkind: light\n---\n\n# Brief: demo\n',
    'specs/light/notes.txt': 'not an artifact\n',
  });
  const { specs, findings } = discoverSpecs(tree, 'specs');
  const light = specs.find((spec) => spec.name === 'light');

  assert.ok(light, 'the directory is one specification');
  assert.equal(light.files.brief.startsWith('---'), true);
  assert.deepEqual(findings.filter((finding) => finding.file === 'specs/light'), []);
},
  "discoverSpecs returns empty arrays when the specs directory is absent": () => {
  const tree = createMemoryTree({ 'src/thing.js': 'export const x = 1;\n' });
  assert.deepEqual(discoverSpecs(tree, 'specs'), { specs: [], ignored: [], findings: [] });
},
});
