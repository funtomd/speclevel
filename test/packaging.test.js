// Packaging proofs: the package must install and run with no dependency, ship nothing but its own
// sources, and never name a member of the closed forbidden-name list.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const CONTRACT = path.join(ROOT, 'specs', 'speclevel-mvp', 'contracts', 'principles.md');
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

const SKIP_DIRS = new Set(['.git', 'node_modules']);

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) {
      continue;
    }
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        files.push(...walk(full));
      }
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

function sourceFiles() {
  return ['src', 'bin'].flatMap((directory) => walk(path.join(ROOT, directory)));
}

const IMPORT_PATTERNS = [
  /\bfrom\s+['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\bimport\s+['"]([^'"]+)['"]/g,
];

function specifiers(source) {
  return IMPORT_PATTERNS.flatMap((pattern) => [...source.matchAll(pattern)].map((match) => match[1]));
}

test('the manifest declares no dependencies and the licence it claims', () => {
  assert.equal(manifest.dependencies, undefined);
  assert.equal(manifest.devDependencies, undefined);
  assert.equal(manifest.engines.node, '>=20');
  assert.equal(manifest.license, 'MIT');
  assert.ok(existsSync(path.join(ROOT, 'LICENSE')), 'LICENSE must exist at the root');
});

test('npm pack ships the entry point, the sources and the manifest only', () => {
  const packed = spawnSync('npm pack --dry-run --json', {
    cwd: ROOT,
    encoding: 'utf8',
    shell: true,
    timeout: 120000,
  });
  assert.equal(packed.status, 0, packed.stderr);
  const parsed = JSON.parse(packed.stdout);
  const entry = Array.isArray(parsed) ? parsed[0] : parsed;
  const shipped = entry.files.map((file) => file.path.split(path.sep).join('/'));
  for (const expected of ['package.json', 'bin/speclevel.js', 'src/cli.js']) {
    assert.ok(shipped.includes(expected), `${expected} missing from the tarball`);
  }
  for (const file of shipped) {
    assert.doesNotMatch(file, /^(test|specs|examples)\//, `${file} must not ship`);
  }
});

test('every import is a node: builtin or a relative path inside src/ or bin/', () => {
  const roots = ['src', 'bin'].map((directory) => path.join(ROOT, directory));
  for (const file of sourceFiles()) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /\brequire\s*\(/, `${path.relative(ROOT, file)} calls require`);
    for (const specifier of specifiers(source)) {
      const where = `${path.relative(ROOT, file)} imports ${specifier}`;
      if (specifier.startsWith('.')) {
        const target = path.resolve(path.dirname(file), specifier);
        const inside = roots.some((root) => target === root || target.startsWith(root + path.sep));
        assert.ok(inside, `${where}, which is outside src/ and bin/`);
      } else {
        assert.ok(specifier.startsWith('node:'), `${where}, which is not a node: builtin`);
      }
    }
  }
});

function forbiddenNames() {
  const contract = readFileSync(CONTRACT, 'utf8');
  const section = contract.slice(contract.indexOf('### Forbidden names, as data'));
  const block = section.match(/```[a-z]*\r?\n([\s\S]*?)```/);
  assert.ok(block, 'the contract must carry the closed list in a fenced block');
  return block[1].split('\n').map((line) => line.trim()).filter(Boolean);
}

function wholeWordPattern(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu');
}

test('no file but the two data holders names a forbidden name', () => {
  const names = forbiddenNames();
  assert.ok(names.length >= 6, `the closed list read ${names.length} names`);
  const patterns = names.map((name) => ({ name, pattern: wholeWordPattern(name) }));
  const skipped = new Set([SELF, CONTRACT].map((file) => path.resolve(file)));
  const hits = [];
  for (const file of walk(ROOT)) {
    if (skipped.has(path.resolve(file))) {
      continue;
    }
    readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
      for (const { name, pattern } of patterns) {
        if (pattern.test(line)) {
          hits.push(`${path.relative(ROOT, file)}:${index + 1} names ${name}`);
        }
      }
    });
  }
  assert.deepEqual(hits, []);
});

test('the manifest has no peer or optional dependencies', () => {
  assert.equal(manifest.peerDependencies, undefined);
  assert.equal(manifest.optionalDependencies, undefined);
});

test('the bin entry point starts with the node shebang', () => {
  const firstLine = readFileSync(path.join(ROOT, 'bin', 'speclevel.js'), 'utf8').split('\n')[0];
  assert.equal(firstLine, '#!/usr/bin/env node');
});
