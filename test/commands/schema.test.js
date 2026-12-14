// Proofs for `schema` (contracts/data-files.md, `### speclevel schema [<lane>]`): the two bundled
// lanes, one lane's records, the `--json` object key by key, a project file replacing a bundled one,
// the two error codes and the fact that nothing is written. Every case spawns the real binary against
// a throwaway project in an OS temp directory, so the proof covers the command boundary too.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../../bin/speclevel.js', import.meta.url));

function withProject(body) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-schema-'));
  try {
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const cli = (dir, args) => runCli(['schema', ...args, '--dir', dir], { cwd: dir });

function write(dir, relative, text) {
  const file = path.join(dir, ...relative.split('/'));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

// The project tree as sorted relative paths, for the no-write proof.
function tree(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? [path.relative(base, full), ...tree(full, base)] : [path.relative(base, full)];
  }).sort();
}

// A lane record as `--json` prints it, and the two bundled lanes: `heavy` requires the whole frame
// set with `contracts` after `architecture`.
const row = ([id, artifactPath, kind, required, requires = [], sections = []]) => ({
  id, path: artifactPath, kind, required, requires, sections,
});
const HEAVY = [
  ['intent', 'intent.md', 'file', true],
  ['architecture', 'architecture.md', 'file', true],
  ['contracts', 'contracts', 'dir', true, ['architecture']],
  ['tasks', 'tasks.md', 'file', true],
  ['grill', 'grill.md', 'file', true],
  ['review', 'review.md', 'file', true],
].map(row);
const LIGHT = [['brief', 'brief.md', 'file', true], ['tasks', 'tasks.md', 'file', true]].map(row);

const PROJECT_LANE = [
  'version: 1',
  'lane: heavy',
  'artifacts:',
  '  - id: research',
  '    path: research.md',
  '    kind: file',
  '    required: false',
  '    requires: []',
  '    sections:',
  '      - Method',
  '',
].join('\n');

cases("no argument lists both bundled lanes, and a lane prints its records with every field (+2)", {
  "no argument lists both bundled lanes, and a lane prints its records with every field": () => {
  withProject((dir) => {
    const all = cli(dir, []);
    assert.equal(all.status, 0, all.stderr);
    assert.equal(all.stderr, '');
    assert.deepEqual(all.stdout.trimEnd().split('\n'), [
      'heavy  assets/schema/heavy.yaml  intent, architecture, contracts, tasks, grill, review',
      'light  assets/schema/light.yaml  brief, tasks',
    ]);

    const lines = cli(dir, ['heavy']).stdout.trimEnd().split('\n');
    assert.equal(lines.length, HEAVY.length);
    assert.equal(lines[0], 'intent  path=intent.md  kind=file  required=true  requires=  sections=');
    assert.equal(lines[2], 'contracts  path=contracts  kind=dir  required=true  requires=architecture  sections=');

    const lightLines = cli(dir, ['light']).stdout.trimEnd().split('\n');
    assert.equal(lightLines.length, 2);
    assert.match(lightLines[0], /^brief {2}path=brief\.md {2}kind=file {2}required=true {2}requires= {2}sections=$/);
    assert.match(lightLines[1], /^tasks {2}path=tasks\.md {2}kind=file {2}required=true {2}requires= {2}sections=$/);
    assert.doesNotMatch(cli(dir, ['light']).stdout, /intent\.md|grill\.md/);
  });
},
  "--json prints exactly the contract object, key by key": () => {
  withProject((dir) => {
    const result = cli(dir, ['--json']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trimEnd().split('\n').length, 1, 'the result is one line');
    const payload = JSON.parse(result.stdout);
    assert.deepEqual(Object.keys(payload), ['event', 'command', 'lane', 'lanes']);
    assert.deepEqual(Object.keys(payload.lanes[0]), ['lane', 'source', 'file', 'artifacts']);
    assert.deepEqual(Object.keys(payload.lanes[0].artifacts[0]), ['id', 'path', 'kind', 'required', 'requires', 'sections']);
    assert.deepEqual(payload, {
      event: 'result',
      command: 'schema',
      lane: null,
      lanes: [
        { lane: 'heavy', source: 'bundled', file: 'assets/schema/heavy.yaml', artifacts: HEAVY },
        { lane: 'light', source: 'bundled', file: 'assets/schema/light.yaml', artifacts: LIGHT },
      ],
    });
  });
},
  "a project file replaces the bundled lane of the same name, reports source project and writes nothing": () => {
  withProject((dir) => {
    write(dir, '.speclevel/schema/heavy.yaml', PROJECT_LANE);
    const before = tree(dir);

    const result = cli(dir, ['heavy', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).lanes, [{
      lane: 'heavy',
      source: 'project',
      file: '.speclevel/schema/heavy.yaml',
      artifacts: [row(['research', 'research.md', 'file', false, [], ['Method']])],
    }]);
    assert.match(cli(dir, []).stdout, /^heavy {2}\.speclevel\/schema\/heavy\.yaml {2}research$/m);
    assert.equal(cli(dir, ['missing']).status, 2);
    assert.deepEqual(tree(dir), before);
  });
},
});



cases("an unknown lane is E_SCHEMA_NOT_FOUND at exit 2 (+1)", {
  "an unknown lane is E_SCHEMA_NOT_FOUND at exit 2": () => {
  withProject((dir) => {
    for (const lane of ['research-first', '../heavy']) {
      const result = cli(dir, [lane]);
      assert.equal(result.status, 2, `${lane} exited ${result.status}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^E_SCHEMA_NOT_FOUND: /);
    }
  });
},
  "an unparsable project file is E_DATA_FILE at exit 2, and the lane it does not declare still reads": () => {
  withProject((dir) => {
    write(dir, '.speclevel/schema/light.yaml', '\tversion: 1\n');

    const broken = cli(dir, ['light']);
    assert.equal(broken.status, 2, broken.stderr);
    assert.equal(broken.stdout, '');
    assert.match(broken.stderr, /^E_DATA_FILE: /);
    assert.equal(cli(dir, ['heavy']).status, 0, 'a lane the broken file does not declare still reads');
  });
},
});
