// Shared and generated paths: paths whose writes conflict across otherwise disjoint tasks.
//
// One constant list, exported for the plan's conflict facts and for any orchestrator that batches
// tasks by write set. Paths are normalised with the same resolver `src/checker/forward.js` uses,
// so a directory entry (`dist/`, `dist`, `dist/**`) covers everything beneath it; a basename glob
// (`*.tsbuildinfo`, `.env*`, ...) is matched against the path's basename.

import { resolvePath } from './checker/forward.js';

// Lockfiles are rewritten whole by a package manager: two tasks that both touch one of them
// conflict even when the lockfile is the only shared path. Matching is by basename so a nested
// workspace lockfile conflicts too.
export const SHARED_LOCKFILES = Object.freeze([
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
]);

// Generated output and cache directories: equal to the directory or beneath it.
export const SHARED_DIRECTORIES = Object.freeze([
  'dist',
  'build',
  'out',
  'node_modules',
  '.angular',
  'coverage',
  '.nyc_output',
  '.cache',
  '.vite',
]);

// Basename globs: any file whose name matches, at any depth.
export const SHARED_BASENAME_GLOBS = Object.freeze([
  Object.freeze({ glob: '*.tsbuildinfo', test: (name) => name.endsWith('.tsbuildinfo') }),
  Object.freeze({ glob: '.env*', test: (name) => name.startsWith('.env') }),
  Object.freeze({ glob: '*.db', test: (name) => name.endsWith('.db') }),
  Object.freeze({ glob: '*.sqlite', test: (name) => name.endsWith('.sqlite') }),
  Object.freeze({ glob: '*.sqlite3', test: (name) => name.endsWith('.sqlite3') }),
]);

export const SHARED_PATHS = Object.freeze({
  lockfiles: SHARED_LOCKFILES,
  directories: SHARED_DIRECTORIES,
  basenameGlobs: SHARED_BASENAME_GLOBS,
});

// The conflict labels a path matches, empty when it is an ordinary source path. A label names the
// rule and its value (e.g. `dir:dist`), so two tasks that touch the same shared rule are grouped
// together even when the concrete files differ.
export function sharedPathLabels(raw) {
  const resolved = resolvePath(raw);
  const value = resolved.path;
  if (value === '' && !resolved.directory) {
    return [];
  }
  const labels = [];
  const base = value.split('/').pop() ?? '';

  for (const name of SHARED_LOCKFILES) {
    if (value === name || value.endsWith(`/${name}`)) {
      labels.push(`lockfile:${name}`);
    }
  }
  for (const dir of SHARED_DIRECTORIES) {
    if (value === dir || value.startsWith(`${dir}/`)) {
      labels.push(`dir:${dir}`);
    }
  }
  for (const entry of SHARED_BASENAME_GLOBS) {
    if (base !== '' && entry.test(base)) {
      labels.push(`glob:${entry.glob}`);
    }
  }
  return labels;
}

export function isSharedPath(raw) {
  return sharedPathLabels(raw).length > 0;
}
