import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { listProjectFiles } from '../../src/execution/file-scan.js';
import { scanRepoFiles } from '../../src/execution/graph.js';
import { scanTestFiles } from '../../src/execution/test-integrity.js';

function write(root, rel, text = '// fixture\n') {
  const full = path.join(root, ...rel.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text, 'utf8');
}

function withFixture(fn) {
  const root = mkdtempSync(path.join(tmpdir(), 'speclevel-file-scan-'));
  try {
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('fallback walk ignores generated cache directories but keeps a source file named like one', () => {
  withFixture((root) => {
    write(root, 'test/real.test.js', "test('real', () => {});\n");
    write(root, 'src/.next.ts', 'export const keep = 1;\n');
    write(root, '.angular/cache/test/cached.test.js', "test('cache', () => {});\n");
    write(root, '.vite/deps/bundle.test.js', "test('vite', () => {});\n");
    write(root, '.svelte-kit/output/app.test.js', "test('kit', () => {});\n");
    write(root, '.turbo/log/test/turbo.test.js', "test('turbo', () => {});\n");
    write(root, '.next/server/page.test.js', "test('next', () => {});\n");
    write(root, 'node_modules/pkg/ignore.test.js', "test('node_modules', () => {});\n");

    const files = listProjectFiles({ projectRoot: root });
    assert.ok(files.includes('src/.next.ts'), 'a file with a generated prefix in its name is source');
    assert.ok(files.includes('test/real.test.js'));
    for (const rel of [
      '.angular/cache/test/cached.test.js', '.vite/deps/bundle.test.js',
      '.svelte-kit/output/app.test.js', '.turbo/log/test/turbo.test.js',
      '.next/server/page.test.js', 'node_modules/pkg/ignore.test.js',
    ]) {
      assert.equal(files.includes(rel), false, `${rel} must be ignored by the fallback walk`);
    }
  });
});

test('git ls-files listing is preferred: tracked .next source is kept and untracked caches are skipped', () => {
  withFixture((root) => {
    write(root, '.gitignore', '.angular/\n');
    write(root, 'src/.next.ts', 'export const keep = 1;\n');
    write(root, '.next/server/page.test.js', "test('tracked next source', () => {});\n");
    write(root, 'test/tracked.test.js', "test('tracked', () => {});\n");
    write(root, '.angular/cache/untracked.test.js', "test('untracked cache', () => {});\n");

    const git = (args) => {
      const result = spawnSync('git', args, {
        cwd: root,
        encoding: 'utf8',
        windowsHide: true,
        env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' },
      });
      assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
    };
    git(['init', '-q']);
    git(['add', '-A']);

    const files = scanRepoFiles({ projectRoot: root });
    assert.ok(files.includes('src/.next.ts'));
    assert.ok(files.includes('.next/server/page.test.js'), 'tracked folder named .next is not ignored');
    assert.equal(files.includes('.angular/cache/untracked.test.js'), false, 'untracked cache is absent from ls-files');
    assert.equal(files.includes('test/tracked.test.js'), true);

    const tests = scanTestFiles({ projectRoot: root });
    assert.deepEqual(Object.keys(tests.files).sort(), ['.next/server/page.test.js', 'test/tracked.test.js']);
  });
});
