// Packaging proofs: the package must install and run with no dependency, ship nothing but its own
// sources, and never name a member of the closed forbidden-name list.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const NOTICE = path.join(ROOT, 'scripts', 'notice.js');
const NOTICE_LINE = 'speclevel installed. Run: speclevel init';
const CONTRACT = path.join(ROOT, 'specs', 'speclevel-mvp', 'contracts', 'principles.md');
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so the forbidden-name scan skips with the missing path instead of failing the suite.
const CONTRACT_LIVE = (() => {
  try {
    return { text: normalizeEol(readFileSync(CONTRACT, 'utf8')), missing: null };
  } catch {
    return {
      text: null,
      missing: 'the live specification is absent: specs/speclevel-mvp/contracts/principles.md',
    };
  }
})();

const SKIP_DIR_NAMES = new Set(['node_modules']);

// The fallback walk (only when git is unavailable): it skips every dot-directory, the dependency
// tree and the specification tree, which is where the closed list is held as data.
function isSkippedDir(directory, name) {
  return name.startsWith('.') || SKIP_DIR_NAMES.has(name) || (directory === ROOT && name === 'specs');
}

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) {
      continue;
    }
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!isSkippedDir(directory, entry.name)) {
        files.push(...walk(full));
      }
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

// The scan reads tracked files only, so an untracked scratch file can never fail the suite, and the
// hooks that ship with the repository (which are tracked) are part of the scanned set.
function scannedFiles() {
  const listed = spawnSync('git', ['ls-files', '-z'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
  });
  if (listed.status !== 0 || typeof listed.stdout !== 'string' || listed.stdout.length === 0) {
    return walk(ROOT);
  }
  return listed.stdout
    .split('\0')
    .filter(Boolean)
    .map((file) => path.join(ROOT, file));
}

// core.autocrlf=true on Windows: the index keeps LF and the checkout keeps CRLF, so any byte
// comparison against a checked-out file must normalise first.
function normalizeEol(text) {
  return text.replace(/\r\n/g, '\n');
}

// A binary file is skipped: the list matters only in text.
function readText(file) {
  const bytes = readFileSync(file);
  return bytes.includes(0) ? null : normalizeEol(bytes.toString('utf8'));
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

cases("the manifest declares no dependencies and the licence it claims (+2)", {
  "the manifest declares no dependencies and the licence it claims": () => {
  assert.equal(manifest.dependencies, undefined);
  assert.equal(manifest.devDependencies, undefined);
  assert.equal(manifest.engines.node, '>=20');
  assert.equal(manifest.license, 'MIT');
  assert.ok(existsSync(path.join(ROOT, 'LICENSE')), 'LICENSE must exist at the root');
},
  "npm pack ships the entry point, the sources and the manifest only": () => {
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
},
  "the assets directory is declared, and once it exists the tarball carries it": () => {
  assert.ok(Array.isArray(manifest.files) && manifest.files.includes('assets'), 'package.json.files must list assets');
  const assets = path.join(ROOT, 'assets');
  if (!existsSync(assets)) {
    return;
  }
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
  assert.ok(shipped.some((file) => file.startsWith('assets/')), 'the tarball must carry assets/ once it exists');
},
});



cases("every import is a node: builtin or a relative path inside src/ (+2)", {
  "every import is a node: builtin or a relative path inside src/": () => {
  const srcRoot = path.join(ROOT, 'src');
  for (const file of sourceFiles()) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /\brequire\s*\(/, `${path.relative(ROOT, file)} calls require`);
    for (const specifier of specifiers(source)) {
      const where = `${path.relative(ROOT, file)} imports ${specifier}`;
      if (specifier.startsWith('.')) {
        const target = path.resolve(path.dirname(file), specifier);
        const inside = target === srcRoot || target.startsWith(srcRoot + path.sep);
        assert.ok(inside, `${where}, which is outside src/`);
      } else {
        assert.ok(specifier.startsWith('node:'), `${where}, which is not a node: builtin`);
      }
    }
  }
},
  "the manifest has no peer or optional dependencies": () => {
  assert.equal(manifest.peerDependencies, undefined);
  assert.equal(manifest.optionalDependencies, undefined);
},
  "the manifest declares the install hook and ships the script it runs": () => {
  assert.equal(manifest.scripts.postinstall, 'node scripts/notice.js');
  assert.ok(manifest.files.includes('scripts'), 'package.json.files must list the script directory');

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
  assert.ok(shipped.includes('scripts/notice.js'), 'the hook script must be inside the tarball');
},
});

function forbiddenNames() {
  const contract = CONTRACT_LIVE.text;
  const section = contract.slice(contract.indexOf('### Forbidden names, as data'));
  const block = section.match(/```[a-z]*\r?\n([\s\S]*?)```/);
  assert.ok(block, 'the contract must carry the closed list in a fenced block');
  return block[1].split('\n').map((line) => line.trim()).filter(Boolean);
}

function wholeWordPattern(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu');
}

test('no tracked file but the two data holders names a forbidden name', { skip: CONTRACT_LIVE.missing || false }, () => {
  const names = forbiddenNames();
  assert.ok(names.length >= 6, `the closed list read ${names.length} names`);
  const patterns = names.map((name) => ({ name, pattern: wholeWordPattern(name) }));
  const skipped = new Set([SELF, CONTRACT].map((file) => path.resolve(file)));
  const hits = [];
  for (const file of scannedFiles()) {
    if (skipped.has(path.resolve(file))) {
      continue;
    }
    const source = readText(file);
    if (source === null) {
      continue;
    }
    source.split('\n').forEach((line, index) => {
      for (const { name, pattern } of patterns) {
        if (pattern.test(line)) {
          hits.push(`${path.relative(ROOT, file)}:${index + 1} names ${name}`);
        }
      }
    });
  }
  assert.deepEqual(hits, []);
});


// The install hook is the one thing a person sees without running a verb, and it must stay that
// small: one line, no question, no file. Its script is in the package because a hook whose body is
// missing fails for the person who installs the package.

cases("the install hook prints exactly one line, reads nothing and writes nothing (+1)", {
  "the install hook prints exactly one line, reads nothing and writes nothing": () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-notice-'));
  try {
    const result = spawnSync(process.execPath, [NOTICE], {
      cwd: dir,
      encoding: 'utf8',
      input: 'a keystroke that must not be read\n',
      timeout: 60000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `${NOTICE_LINE}\n`, 'the hook prints the one line and nothing else');
    assert.equal(result.stderr, '');
    assert.deepEqual(readdirSync(dir), [], 'the hook writes no file');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the bin entry point starts with the node shebang": () => {
  const firstLine = readFileSync(path.join(ROOT, 'bin', 'speclevel.js'), 'utf8').split(/\r?\n/)[0];
  assert.equal(firstLine, '#!/usr/bin/env node');
},
});
