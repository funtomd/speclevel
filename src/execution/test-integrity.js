// Test-integrity baseline: deterministic snapshots of test files and a comparison
// that refuses deleted test lines, new skips and a lower test count.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const WALK_IGNORED = new Set(['node_modules', '.git', '.speclevel', 'dist', 'build', 'coverage', '.cache', 'out']);

function toPosix(value) {
  return String(value).replace(/\\/g, '/');
}

export function isTestFile(relPath) {
  const rel = toPosix(relPath);
  return /((^|\/)(__tests__|tests?|spec)\/)/i.test(rel)
    || /\.(test|spec)\.[cm]?[jt]sx?$/i.test(rel)
    || /_test\.go$/i.test(rel)
    || /(^|\/)test_.*\.py$/i.test(rel);
}

function isSensitivePath(rel) {
  const lower = toPosix(rel).toLowerCase();
  const segments = lower.split('/');
  if (segments.some((segment) => segment === '.git' || segment === '.speclevel' || segment === 'node_modules')) {
    return true;
  }
  const base = segments[segments.length - 1];
  if (base === '.env' || base.startsWith('.env.')) return true;
  if (/\.(pem|key)$/.test(base)) return true;
  if (lower.includes('credentials') || lower.includes('secret') || lower.includes('token')) return true;
  if (base.startsWith('id_rsa')) return true;
  if (base === '.npmrc' || base === '.pypirc') return true;
  return false;
}

function isCommentLine(line) {
  const trimmed = line.trimStart();
  return trimmed.startsWith('//') || trimmed.startsWith('*');
}

export function countTestLines(lines) {
  const list = Array.isArray(lines) ? lines : [];
  let testCount = 0;
  let skipCount = 0;
  const testPattern = /(?:^|[^\w.])(?:it|test)(?:\.(?:only|skip|todo))?\s*\(/g;
  const skipPattern = /\.(?:skip|only|todo)\s*\(|\bx(?:it|describe)\s*\(|\b(?:skip|todo)\s*:\s*true\b/;
  for (const raw of list) {
    const line = String(raw);
    if (isCommentLine(line)) {
      continue;
    }
    const matches = line.match(testPattern);
    if (matches !== null) {
      testCount += matches.length;
    }
    if (skipPattern.test(line)) {
      skipCount += 1;
    }
  }
  return { testCount, skipCount };
}

function splitFileLines(text) {
  const lines = text.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

function ignoredDirSet(ignoreDirs) {
  const set = new Set(WALK_IGNORED);
  if (Array.isArray(ignoreDirs)) {
    for (const entry of ignoreDirs) {
      const normalized = toPosix(entry).replace(/^\.\//, '').replace(/\/+$/, '');
      if (normalized !== '') {
        set.add(normalized);
      }
    }
  }
  return set;
}

function walkFiles({ projectRoot, ignoreDirs = [], maxFiles = 5000, filter = () => true }) {
  const ignored = ignoredDirSet(ignoreDirs);
  const files = [];
  const isIgnoredRel = (rel) => ignored.has(rel) || [...ignored].some((entry) => entry.includes('/') && rel.startsWith(`${entry}/`));
  const walk = (dir, prefix) => {
    if (files.length >= maxFiles) {
      return;
    }
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (files.length >= maxFiles) {
        return;
      }
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (ignored.has(entry.name) || isIgnoredRel(rel)) {
          continue;
        }
        walk(path.join(dir, entry.name), rel);
      } else if (entry.isFile()) {
        if (isSensitivePath(rel)) {
          continue;
        }
        if (!filter(rel)) {
          continue;
        }
        files.push(rel);
      }
    }
  };
  walk(projectRoot, '');
  return files;
}

export function scanTestFiles({ projectRoot, ignoreDirs = [], maxFiles = 5000 } = {}) {
  const testFiles = walkFiles({
    projectRoot,
    ignoreDirs,
    maxFiles,
    filter: (rel) => isTestFile(rel),
  }).sort();

  const files = {};
  let totalTests = 0;
  let totalSkips = 0;
  for (const rel of testFiles) {
    const text = readFileSync(path.join(projectRoot, rel), 'utf8');
    const sha256 = createHash('sha256').update(text, 'utf8').digest('hex');
    const lines = splitFileLines(text);
    const { testCount, skipCount } = countTestLines(lines);
    files[rel] = { sha256, lines, testCount, skipCount };
    totalTests += testCount;
    totalSkips += skipCount;
  }
  return { files, totalTests, totalSkips };
}

function resolveStateFile(projectRoot, stateFile) {
  if (typeof stateFile !== 'string' || stateFile === '') {
    throw new TypeError('stateFile is required');
  }
  return path.isAbsolute(stateFile) ? stateFile : path.join(projectRoot, stateFile);
}

export function readBaseline({ stateFile, projectRoot = '.' } = {}) {
  const file = resolveStateFile(projectRoot, stateFile);
  if (!existsSync(file)) {
    return null;
  }
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeBaseline({ projectRoot, stateFile, ignoreDirs = [] } = {}) {
  const snapshot = scanTestFiles({ projectRoot, ignoreDirs });
  const baseline = { version: 1, createdAt: new Date().toISOString(), ...snapshot };
  const file = resolveStateFile(projectRoot, stateFile);
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}-${Date.now()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(baseline, null, 2)}\n`, 'utf8');
  renameSync(tmp, file);
  return baseline;
}

function isOrderedSubsequence(baselineLines, currentLines) {
  let cursor = 0;
  for (const line of baselineLines) {
    while (cursor < currentLines.length && currentLines[cursor] !== line) {
      cursor += 1;
    }
    if (cursor >= currentLines.length) {
      return false;
    }
    cursor += 1;
  }
  return true;
}

function linesEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
    return false;
  }
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
}

export function compareTestIntegrity(baseline, current) {
  const baseFiles = baseline !== null && typeof baseline === 'object' && baseline.files !== null && typeof baseline.files === 'object'
    ? baseline.files
    : {};
  const curFiles = current !== null && typeof current === 'object' && current.files !== null && typeof current.files === 'object'
    ? current.files
    : {};
  const baseKeys = Object.keys(baseFiles).sort();
  const curKeys = Object.keys(curFiles).sort();

  const missing = baseKeys.filter((key) => !Object.prototype.hasOwnProperty.call(curFiles, key));
  const checks = [];
  checks.push({
    id: 'test-files-preserved',
    ok: missing.length === 0,
    detail: missing.length === 0 ? 'all baseline test files present' : `missing: ${missing.join(', ')}`,
  });

  let firstChanged = null;
  for (const key of baseKeys) {
    if (!Object.prototype.hasOwnProperty.call(curFiles, key)) {
      continue;
    }
    const baselineLines = Array.isArray(baseFiles[key].lines) ? baseFiles[key].lines : [];
    const currentLines = Array.isArray(curFiles[key].lines) ? curFiles[key].lines : [];
    if (!isOrderedSubsequence(baselineLines, currentLines)) {
      firstChanged = key;
      break;
    }
  }
  checks.push({
    id: 'baseline-test-lines-preserved',
    ok: firstChanged === null,
    detail: firstChanged === null ? 'baseline lines are an ordered subsequence of current lines' : `first failing file: ${firstChanged}`,
  });

  const baseSkips = Number(baseline?.totalSkips ?? 0);
  const curSkips = Number(current?.totalSkips ?? 0);
  let skipIncreaseFile = null;
  for (const key of baseKeys) {
    if (!Object.prototype.hasOwnProperty.call(curFiles, key)) {
      continue;
    }
    if (Number(curFiles[key].skipCount ?? 0) > Number(baseFiles[key].skipCount ?? 0)) {
      skipIncreaseFile = key;
      break;
    }
  }
  const skipsOk = curSkips <= baseSkips && skipIncreaseFile === null;
  checks.push({
    id: 'no-new-skipped-tests',
    ok: skipsOk,
    detail: skipIncreaseFile !== null
      ? `skipCount increased in ${skipIncreaseFile}; baseline ${baseSkips} current ${curSkips}`
      : `baseline ${baseSkips} current ${curSkips}`,
  });

  const baseTests = Number(baseline?.totalTests ?? 0);
  const curTests = Number(current?.totalTests ?? 0);
  checks.push({
    id: 'test-count-not-lower',
    ok: curTests >= baseTests,
    detail: `baseline ${baseTests} current ${curTests}`,
  });

  const newFiles = curKeys.filter((key) => !Object.prototype.hasOwnProperty.call(baseFiles, key));
  const changedFiles = baseKeys.filter((key) => {
    if (!Object.prototype.hasOwnProperty.call(curFiles, key)) {
      return true;
    }
    return !linesEqual(baseFiles[key].lines, curFiles[key].lines);
  });

  return {
    ok: checks.every((check) => check.ok),
    checks,
    newFiles,
    changedFiles,
  };
}
