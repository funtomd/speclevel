// Project file listing for execution scans: prefer `git ls-files` (fast even when a worktree
// carries large generated caches such as app/.angular) and fall back to a directory walk when
// git is unavailable or the directory is not its own repository root.

import { execFileSync } from 'node:child_process';
import { realpathSync, readdirSync } from 'node:fs';
import path from 'node:path';

export const BASE_IGNORED_DIRS = Object.freeze([
  'node_modules', '.git', '.speclevel', '.orca', 'dist', 'build', 'coverage', '.cache', 'out',
]);

// Generated build caches are skipped by the directory-walk fallback only: a tracked source file
// under a similarly named path (for example a tracked `.next` folder or `src/.next.ts`) is real
// project source and stays visible through `git ls-files`.
export const GENERATED_IGNORED_DIRS = Object.freeze([
  '.angular', '.vite', '.turbo', '.next', '.nuxt', '.svelte-kit', '.parcel-cache',
  '.output', '.vercel', '.netlify', '.astro', '.expo', '.docusaurus',
]);

const toPosix = (value) => String(value ?? '').replace(/\\/g, '/');
const normalizeIgnore = (value) => toPosix(value).replace(/^\.\//, '').replace(/\/+$/, '');

function normalizeIgnoreDirs(ignoreDirs) {
  if (!Array.isArray(ignoreDirs)) {
    return [];
  }
  return ignoreDirs
    .map(normalizeIgnore)
    .filter((entry) => entry !== '');
}

function ignoredByExplicit(rel, explicit) {
  for (const entry of explicit) {
    if (rel === entry || rel.startsWith(`${entry}/`)) {
      return true;
    }
    if (!entry.includes('/')) {
      const segments = rel.split('/');
      segments.pop();
      if (segments.includes(entry)) {
        return true;
      }
    }
  }
  return false;
}

function samePath(left, right) {
  let a = left;
  let b = right;
  try {
    a = realpathSync.native(left);
  } catch {
    a = path.resolve(left);
  }
  try {
    b = realpathSync.native(right);
  } catch {
    b = path.resolve(right);
  }
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function gitTrackedFiles(projectRoot) {
  const root = String(projectRoot ?? '');
  if (root === '') {
    return null;
  }
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    }).trim();
    if (top === '' || !samePath(top, root)) {
      return null;
    }
    const stdout = execFileSync('git', ['ls-files', '-z'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout
      .split('\0')
      .map((entry) => toPosix(entry))
      .filter((entry) => entry !== '');
  } catch {
    return null;
  }
}

function walkFiles({ projectRoot, ignoreDirs, maxFiles, filter }) {
  const ignored = new Set([...BASE_IGNORED_DIRS, ...GENERATED_IGNORED_DIRS, ...ignoreDirs]);
  const extra = [...ignored].filter((entry) => entry.includes('/'));
  const files = [];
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
        if (ignored.has(entry.name) || extra.some((dirRel) => rel === dirRel || rel.startsWith(`${dirRel}/`))) {
          continue;
        }
        walk(path.join(dir, entry.name), rel);
      } else if (entry.isFile()) {
        if (!filter(rel)) {
          continue;
        }
        files.push(rel);
      }
    }
  };
  walk(String(projectRoot ?? ''), '');
  return files;
}

export function listProjectFiles({
  projectRoot, ignoreDirs = [], maxFiles = 5000, filter = () => true,
} = {}) {
  const explicit = normalizeIgnoreDirs(ignoreDirs);
  const limit = Number.isFinite(maxFiles) && maxFiles > 0 ? Math.floor(maxFiles) : 5000;
  const accept = (rel) => !ignoredByExplicit(rel, explicit) && filter(rel);
  const tracked = gitTrackedFiles(projectRoot);
  const source = tracked === null
    ? walkFiles({ projectRoot, ignoreDirs: explicit, maxFiles: limit, filter: accept })
    : tracked.filter(accept);
  return source.sort().slice(0, limit);
}
