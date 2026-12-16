import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  DEFAULT_RISK_RULES,
  buildChangedFilesGraph,
  buildPlannedGraph,
  classifyPath,
  detectIndex,
  isSensitivePath,
  scanRepoFiles,
} from '../../src/execution/graph.js';

const TASKS_TEXT = `# Tasks

## Task Dependency Graph

\`\`\`json
{ "waves": [{ "id": 1, "tasks": [1] }, { "id": 2, "tasks": [2, 3] }] }
\`\`\`

- [ ] 1. Build calc
  - Files: \`src/calc.js\`
  - Outputs: \`src/calc.js\`
  - _Verify: \`node --test test/calc.test.js\`
  - _Type: backend

- [ ] 2. Public API exposure
  - Files: \`src/shared.js\`, \`src/api/handler.js\`
  - _BlockedBy: 1
  - _Verify: \`npm test\`

- [ ] 3. Update shared helper
  - Files: \`src/shared.js\`, \`.env\`, \`secrets/token.txt\`
  - _BlockedBy: 1
  - _Verify: \`npm test\`
`;

function withFixture(fn) {
  const root = mkdtempSync(path.join(tmpdir(), 'speclevel-exec-graph-'));
  try {
    const files = [
      'src/calc.js',
      'src/shared.js',
      'src/api/handler.js',
      'test/calc.test.js',
      'test/calc-check.test.js',
      'styles/app.css',
      'package.json',
      '.env',
      'secrets/token.txt',
      'node_modules/pkg/index.js',
      'specs/demo/tasks.md',
    ];
    for (const rel of files) {
      const target = path.join(root, rel);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, rel === 'specs/demo/tasks.md' ? TASKS_TEXT : `// ${rel}\n`, 'utf8');
    }
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function planned(root, overrides = {}) {
  return buildPlannedGraph({
    projectRoot: root,
    specDir: path.join(root, 'specs', 'demo'),
    specDirRel: 'specs/demo',
    slug: 'demo',
    config: {},
    head: null,
    now: '2026-12-16T00:00:00.000Z',
    ...overrides,
  });
}

test('sensitive paths and classification', () => {
  for (const p of ['.env', '.env.local', 'certs/a.pem', 'certs/a.key', 'my-credentials.json', 'src/secret-config.js', 'token.txt', 'ssh/id_rsa.pub', '.npmrc', '.pypirc', '.git/config', '.speclevel/state.json', 'node_modules/pkg/index.js']) {
    assert.equal(isSensitivePath(p), true, p);
  }
  for (const p of ['src/calc.js', 'test/calc.test.js', 'package.json', '.envrc']) {
    assert.equal(isSensitivePath(p), false, p);
  }
  assert.equal(classifyPath('test/calc.test.js'), 'test');
  assert.equal(classifyPath('src/calc.spec.js'), 'test');
  assert.equal(classifyPath('styles/app.css'), 'style');
  assert.equal(classifyPath('package.json'), 'config');
  assert.equal(classifyPath('vite.config.js'), 'config');
  assert.equal(classifyPath('.github/workflows/ci.yml'), 'config');
  assert.equal(classifyPath('src/calc.js'), 'target');
});

test('scanRepoFiles skips ignored dirs and sensitive paths', () => {
  withFixture((root) => {
    const files = scanRepoFiles({ projectRoot: root, ignoreDirs: ['specs/demo'] });
    assert.ok(files.includes('src/calc.js'));
    assert.ok(files.includes('package.json'));
    assert.equal(files.includes('.env'), false);
    assert.equal(files.includes('secrets/token.txt'), false);
    assert.equal(files.includes('node_modules/pkg/index.js'), false);
    assert.equal(files.includes('specs/demo/tasks.md'), false);
    assert.deepEqual(files, [...files].sort());
  });
});

test('buildPlannedGraph: write sets, deps, verify, shared files, risk reasons and scan roles', () => {
  withFixture((root) => {
    const graph = planned(root, {
      config: { execution: { riskRules: { titleKeywords: ['public api'] } } },
    });
    assert.equal(graph.version, 1);
    assert.equal(graph.advisory, true);
    assert.equal(graph.slug, 'demo');

    assert.deepEqual(graph.tasks['1'].writeSet, ['src/calc.js']);
    assert.deepEqual(graph.tasks['1'].deps, []);
    assert.equal(graph.tasks['1'].verify, 'node --test test/calc.test.js');
    assert.equal(graph.tasks['1'].type, 'backend');
    assert.equal(graph.tasks['1'].wave, 1);
    assert.equal(graph.tasks['1'].risk.level, 'normal');

    assert.deepEqual(graph.tasks['2'].writeSet, ['src/api/handler.js', 'src/shared.js']);
    assert.deepEqual(graph.tasks['2'].deps, ['1']);
    assert.equal(graph.tasks['2'].wave, 2);
    assert.equal(graph.tasks['2'].risk.level, 'risky');
    assert.ok(graph.tasks['2'].risk.reasons.includes('shared-file:src/shared.js'));
    assert.ok(graph.tasks['2'].risk.reasons.includes('path-rule:**/api/**'));
    assert.ok(graph.tasks['2'].risk.reasons.includes('title-keyword:public api'));
    assert.deepEqual(graph.tasks['2'].sharedFiles, ['src/shared.js']);

    assert.deepEqual(graph.tasks['3'].writeSet, ['src/shared.js']);
    assert.deepEqual(graph.tasks['3'].risk.reasons, ['shared-file:src/shared.js']);
    assert.ok(graph.tasks['2'].risk.reasons.length >= 3);

    assert.deepEqual(graph.wholeSpec.writeSet, ['src/api/handler.js', 'src/calc.js', 'src/shared.js']);
    assert.deepEqual(graph.wholeSpec.sharedFiles, ['src/shared.js']);
    assert.deepEqual(graph.wholeSpec.verify, ['node --test test/calc.test.js', 'npm test']);

    assert.equal(graph.files['src/calc.js'].role, 'target');
    assert.equal(graph.files['src/calc.js'].from, 'declared');
    assert.deepEqual(graph.files['src/calc.js'].tasks, ['1']);
    assert.equal(graph.files['src/shared.js'].from, 'declared');
    assert.deepEqual(graph.files['src/shared.js'].tasks, ['2', '3']);

    assert.equal(graph.files['test/calc.test.js'].role, 'test');
    assert.equal(graph.files['test/calc.test.js'].from, 'scan');
    assert.equal(graph.files['test/calc-check.test.js'].from, 'scan');
    assert.equal(graph.files['package.json'].role, 'config');
    assert.equal(graph.files['package.json'].from, 'scan');
    assert.equal(graph.files['styles/app.css'].role, 'style');
    assert.equal(graph.files['styles/app.css'].from, 'scan');

    for (const sensitive of ['.env', 'secrets/token.txt', 'node_modules/pkg/index.js']) {
      assert.equal(Object.prototype.hasOwnProperty.call(graph.files, sensitive), false, sensitive);
    }

    assert.equal(graph.provenance.source, 'spec+static-scan');
    assert.equal(graph.provenance.builtAt, '2026-12-16T00:00:00.000Z');
    assert.equal(graph.provenance.stale, false);
    assert.deepEqual(graph.provenance.index, {
      present: false, kind: 'none', indexCommit: null, fresh: false,
    });
    assert.deepEqual(graph.files, Object.fromEntries(Object.keys(graph.files).sort().map((key) => [key, graph.files[key]])));
  });
});

test('buildPlannedGraph: risk rule overrides disable shared files and adjust keywords/patterns', () => {
  withFixture((root) => {
    const graph = planned(root, {
      config: {
        execution: {
          riskRules: { sharedFiles: false, pathPatterns: ['**/api/**'], titleKeywords: [] },
        },
      },
    });
    assert.deepEqual(graph.tasks['3'].risk.reasons, []);
    assert.equal(graph.tasks['3'].risk.level, 'normal');
    assert.deepEqual(graph.tasks['2'].risk.reasons, ['path-rule:**/api/**']);
    assert.equal(graph.tasks['2'].risk.reasons.some((r) => r.startsWith('shared-file:')), false);
  });
  assert.deepEqual(DEFAULT_RISK_RULES.pathPatterns, [
    '**/public/**', '**/api/**', '**/contracts/**', '**/migrations/**', '**/*.d.ts',
  ]);
});

test('detectIndex: codegraph present, fresh and stale, and index files from index.json', () => {
  withFixture((root) => {
    assert.deepEqual(detectIndex({ projectRoot: root, head: 'abc1234' }), {
      present: false, kind: 'none', indexCommit: null, fresh: false,
    });

    mkdirSync(path.join(root, '.codegraph'), { recursive: true });
    writeFileSync(path.join(root, '.codegraph', 'codegraph.db'), 'db', 'utf8');
    writeFileSync(path.join(root, '.codegraph', 'commit.txt'), 'abc1234\n', 'utf8');
    writeFileSync(path.join(root, '.codegraph', 'index.json'), JSON.stringify({ files: ['src/indexed.js'] }), 'utf8');

    assert.deepEqual(detectIndex({ projectRoot: root, head: 'abc1234' }), {
      present: true, kind: 'codegraph', indexCommit: 'abc1234', fresh: true,
    });
    assert.equal(detectIndex({ projectRoot: root, head: 'other99' }).fresh, false);
    assert.equal(detectIndex({ projectRoot: root, head: null }).fresh, false);

    const freshGraph = planned(root, { head: 'abc1234' });
    assert.equal(freshGraph.provenance.source, 'spec+codegraph+scan');
    assert.equal(freshGraph.provenance.stale, false);
    assert.equal(freshGraph.provenance.index.present, true);
    assert.equal(freshGraph.provenance.index.fresh, true);
    assert.equal(freshGraph.files['src/indexed.js'].from, 'index');

    const staleGraph = planned(root, { head: 'other99' });
    assert.equal(staleGraph.provenance.stale, true);
    assert.equal(staleGraph.provenance.index.fresh, false);
  });
});

test('detectIndex: serena adapter reads .serena/commit.txt', () => {
  withFixture((root) => {
    mkdirSync(path.join(root, '.serena'), { recursive: true });
    writeFileSync(path.join(root, '.serena', 'project.yml'), 'name: demo\n', 'utf8');
    writeFileSync(path.join(root, '.serena', 'commit.txt'), 'def5678', 'utf8');
    assert.deepEqual(detectIndex({ projectRoot: root, head: 'def5678' }), {
      present: true, kind: 'serena', indexCommit: 'def5678', fresh: true,
    });
  });
});

test('buildChangedFilesGraph merges task results into files, statuses, symbols and totals', () => {
  const graph = buildChangedFilesGraph({
    now: '2026-12-16T01:00:00.000Z',
    taskResults: [
      {
        task: '1',
        result: {
          task: '1',
          commit: 'abc1234',
          status: 'done',
          summary: 'first',
          purpose: 'build calc',
          files: { added: ['src/calc.js'], changed: [], deleted: [] },
          symbols: [
            { name: 'zeta', file: 'src/calc.js', kind: 'function' },
            { name: 'alpha', file: 'src/calc.js', kind: 'const' },
          ],
          tests: [{ command: 'node --test test/calc.test.js', exit: 0, ran: 1, passed: 1 }],
          deps: [],
          refs: { requirements: ['R1'], contracts: [] },
        },
      },
      {
        task: '2',
        result: {
          task: '2',
          commit: 'def5678',
          status: 'done',
          summary: 'second',
          purpose: 'extend calc',
          files: { added: ['test/calc.test.js'], changed: ['src/calc.js'], deleted: ['src/old.js'] },
          symbols: [{ name: 'beta', file: 'src/calc.js', kind: 'method' }],
          tests: [],
          deps: ['1'],
          refs: { requirements: [], contracts: ['c1'] },
        },
      },
    ],
  });

  assert.equal(graph.version, 1);
  assert.equal(graph.builtAt, '2026-12-16T01:00:00.000Z');
  assert.equal(graph.tasks.length, 2);
  assert.deepEqual(graph.tasks[0].files, { added: ['src/calc.js'], changed: [], deleted: [] });
  assert.deepEqual(graph.tasks[1].deps, ['1']);

  assert.equal(graph.files['src/calc.js'].status, 'changed');
  assert.deepEqual(graph.files['src/calc.js'].tasks, ['1', '2']);
  assert.deepEqual(graph.files['src/calc.js'].symbols, ['alpha', 'beta', 'zeta']);
  assert.equal(graph.files['test/calc.test.js'].status, 'added');
  assert.deepEqual(graph.files['test/calc.test.js'].tasks, ['2']);
  assert.equal(graph.files['src/old.js'].status, 'deleted');
  assert.deepEqual(graph.files['src/old.js'].tasks, ['2']);

  assert.deepEqual(graph.totals, { tasks: 2, files: 3, added: 1, changed: 1, deleted: 1 });
  assert.deepEqual(Object.keys(graph.files), ['src/calc.js', 'src/old.js', 'test/calc.test.js']);
});
