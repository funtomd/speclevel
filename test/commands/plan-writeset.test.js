// Plan write-set facts: writeSet, parallelSafe, conflictGroup and the shared/generated path list.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runCli } from '../../test-support/cli.js';

import { isSharedPath, sharedPathLabels } from '../../src/shared-paths.js';

function planOf(tasks) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-plan-writeset-'));
  try {
    mkdirSync(path.join(dir, 'specs', 'demo'), { recursive: true });
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), tasks);
    const result = runCli(['plan', 'demo', '--json', '--dir', dir], { cwd: dir });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

cases("plan emits writeSet, parallelSafe and conflictGroup for every task (+2)", {
  "tasks sharing a path in different waves share a conflictGroup and are not parallelSafe": () => {
    const payload = planOf(`# Tasks: demo

- [ ] 1. First writer
  - Files: \`src/x.js\`
  - Outputs: \`src/x.js\`

- [ ] 2. Second writer
  - Files: \`src/x.js\`

- [ ] 3. Disjoint one
  - Files: \`src/y.js\`

- [ ] 4. Disjoint two
  - Modifies: \`src/z.js\`

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1","3"]},{"id":1,"tasks":["2","4"]}]}
\`\`\`
`);
    const byNumber = new Map(payload.tasks.map((task) => [task.number, task]));

    assert.deepEqual(byNumber.get(1).writeSet, ['src/x.js']);
    assert.deepEqual(byNumber.get(2).writeSet, ['src/x.js']);
    assert.equal(byNumber.get(1).parallelSafe, false);
    assert.equal(byNumber.get(2).parallelSafe, false);
    assert.equal(byNumber.get(1).conflictGroup, '1,2');
    assert.equal(byNumber.get(2).conflictGroup, '1,2');

    assert.deepEqual(byNumber.get(3).writeSet, ['src/y.js']);
    assert.deepEqual(byNumber.get(4).writeSet, ['src/z.js']);
    assert.equal(byNumber.get(3).parallelSafe, true);
    assert.equal(byNumber.get(4).parallelSafe, true);
    assert.equal(byNumber.get(3).conflictGroup, '3');
    assert.equal(byNumber.get(4).conflictGroup, '4');
    assert.notEqual(byNumber.get(3).conflictGroup, byNumber.get(4).conflictGroup);
  },
  "writeSet normalises slashes, ./ and directory paths and sorts": () => {
    const payload = planOf(`# Tasks: demo

- [ ] 1. Normalised
  - Files: \`./src\\b.js\`, \`src/dir/\`
  - Outputs: \`src/b.js\`

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]}]}
\`\`\`
`);
    const task = payload.tasks[0];
    assert.deepEqual(task.writeSet, ['src/b.js', 'src/dir/']);
    assert.equal(task.parallelSafe, true);
    assert.equal(task.conflictGroup, '1');
  },
  "a shared or generated path is not parallelSafe even when the task is alone": () => {
    const payload = planOf(`# Tasks: demo

- [ ] 1. Lockfile
  - Files: \`package-lock.json\`

- [ ] 2. Build output
  - Files: \`dist/app.js\`

- [ ] 3. Env file
  - Files: \`.env.local\`

- [ ] 4. Build info
  - Files: \`packages/a/tsconfig.tsbuildinfo\`

- [ ] 5. Ordinary source
  - Files: \`src/app.js\`

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1","2","3","4","5"]}]}
\`\`\`
`);
    const byNumber = new Map(payload.tasks.map((task) => [task.number, task]));

    for (const number of [1, 2, 3, 4]) {
      assert.equal(byNumber.get(number).parallelSafe, false, `task ${number}`);
    }
    assert.equal(byNumber.get(5).parallelSafe, true);
    assert.equal(byNumber.get(5).conflictGroup, '5');
  },
  "a legacy task with no Files gets an empty writeSet and empty sets never conflict": () => {
    const payload = planOf(`# Tasks: demo

- [ ] 1. First legacy task
- [ ] 2. Second legacy task

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1","2"]}]}
\`\`\`
`);
    const byNumber = new Map(payload.tasks.map((task) => [task.number, task]));

    for (const number of [1, 2]) {
      assert.deepEqual(byNumber.get(number).writeSet, []);
      assert.equal(byNumber.get(number).parallelSafe, true);
    }
    assert.equal(byNumber.get(1).conflictGroup, '1');
    assert.equal(byNumber.get(2).conflictGroup, '2');
  },
});

test('the shared-path list covers lockfiles, build directories, env, db and tsbuildinfo basenames', () => {
  for (const entry of [
    'package-lock.json',
    'npm-shrinkwrap.json',
    'pnpm-lock.yaml',
    'yarn.lock',
    'Cargo.lock',
    'uv.lock',
    'poetry.lock',
    'Pipfile.lock',
    'composer.lock',
    'Gemfile.lock',
    'dist/',
    'dist/app.js',
    'build/app.js',
    'out/app.js',
    'node_modules/pkg/index.js',
    '.angular/cache.js',
    'coverage/lcov.info',
    '.nyc_output/out.json',
    '.cache/x',
    '.vite/deps/x.js',
    'tsconfig.tsbuildinfo',
    'packages/a/tsconfig.tsbuildinfo',
    '.env',
    '.env.local',
    'data/app.db',
    'data/app.sqlite',
    'data/app.sqlite3',
  ]) {
    assert.equal(isSharedPath(entry), true, entry);
    assert.ok(sharedPathLabels(entry).length > 0, entry);
  }
  for (const entry of ['src/app.js', 'docs/readme.md', 'package.json', 'src/dist.js', 'environment.js']) {
    assert.equal(isSharedPath(entry), false, entry);
  }
});
