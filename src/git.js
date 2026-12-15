// The only module that spawns a process. It reads history and records a commit;
// it never rewrites history: no reset, checkout, merge or amend.
//
// Every helper except `resolveRef` throws a `GitError` with code `E_GIT` and exit
// 2 on any failure. stdout is captured; stderr is kept out of the caller's stdout.

import { execFileSync } from 'node:child_process';
import path from 'node:path';

// Minimal local error class: src/exit.js does not exist in this worktree's base,
// so the shape is declared here and exported as `GitError` for a later wave.
class CliError extends Error {
  constructor(code, description, exit) {
    super(description);
    this.code = code;
    this.exit = exit;
    this.name = 'CliError';
  }
}

export { CliError as GitError };

const EXIT_GIT = 2;

function run(args, cwd) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
  } catch (error) {
    const stderr = String(error?.stderr ?? '').trim();
    const description = stderr || String(error?.message ?? `git ${args.join(' ')} failed`);
    throw new CliError('E_GIT', description, EXIT_GIT);
  }
}

function toLines(stdout) {
  return stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

// A sha string, or null when the ref does not resolve (including when git itself
// is unavailable).
export function resolveRef(ref, cwd) {
  if (typeof ref !== 'string' || ref.trim() === '') return null;
  try {
    const stdout = execFileSync('git', ['rev-parse', '--verify', '--quiet', ref], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    }).trim();
    return stdout === '' ? null : stdout;
  } catch {
    return null;
  }
}

// The repository's git directory, absolute. A linked worktree's `.git` is a file pointing at the
// real gitdir, so `git rev-parse --git-dir` is the only reliable answer; a plain checkout falls back
// to `<cwd>/.git` when git is unavailable.
export function gitDir(cwd) {
  try {
    const out = execFileSync('git', ['rev-parse', '--git-dir'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    }).trim();
    if (out !== '') {
      return path.resolve(cwd, out);
    }
  } catch {
    // fall back to the plain checkout layout
  }
  return path.join(cwd, '.git');
}

// One git config value, or '' when it is unset or git is unavailable. A read the caller treats as
// optional must not turn a machine without git into a failure.
export function configValue(key, cwd) {
  if (typeof key !== 'string' || key.trim() === '') {
    return '';
  }
  try {
    return execFileSync('git', ['config', '--get', key], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    }).trim();
  } catch {
    return '';
  }
}

// The subset of `paths` that git's index holds: `git ls-files -- <path>` lists a path exactly when
// it is staged, so a file the repository does not ignore but has never added is left out. The answer
// asks the index, never the ignore rules. An empty list asks about nothing and spawns nothing.
export function trackedPaths(paths, cwd) {
  if (!Array.isArray(paths) || paths.length === 0) {
    return [];
  }
  const held = new Set(toLines(run(['ls-files', '--', ...paths], cwd)));
  return paths.filter((file) => held.has(file));
}

// `git add -- <paths>` then `git commit -m <message> -- <paths>`; returns the new
// commit sha. An empty path list is refused before git is spawned.
export function commitOnly(paths, message, cwd) {
  if (!Array.isArray(paths) || paths.length === 0) {
    throw new CliError('E_GIT', 'commitOnly requires at least one path', EXIT_GIT);
  }
  run(['add', '--', ...paths], cwd);
  run(['commit', '-m', message, '--', ...paths], cwd);
  const sha = run(['rev-parse', 'HEAD'], cwd).trim();
  return { ok: true, sha };
}

// Repository-relative paths changed since `ref`.
export function changedSince(ref, cwd) {
  return toLines(run(['diff', '--name-only', ref], cwd));
}

// Repository-relative paths that differ between two commits.
export function changedBetween(from, to, cwd) {
  return toLines(run(['diff', '--name-only', from, to], cwd));
}

// The checked-out branch name, or null on a detached HEAD or outside a repository.
export function currentBranch(cwd) {
  try {
    const name = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    }).trim();
    return name === '' ? null : name;
  } catch {
    return null;
  }
}

// True when `ancestor` is an ancestor of `descendant` (or equal to it).
export function isAncestor(ancestor, descendant, cwd) {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', ancestor, descendant], {
      cwd,
      stdio: ['ignore', 'ignore', 'ignore'],
      windowsHide: true,
    });
    return true;
  } catch {
    return false;
  }
}

// Number of commits in `from..to`.
export function countCommitsBetween(from, to, cwd) {
  const out = run(['rev-list', '--count', `${from}..${to}`], cwd).trim();
  const count = Number.parseInt(out, 10);
  return Number.isFinite(count) ? count : 0;
}

// Repository-relative files git does not track and the ignore rules do not hide. `ls-files --others`
// names the files, never the directory that holds them, so a record of what a task changed names a
// path a reader can open.
export function untrackedPaths(cwd) {
  return toLines(run(['ls-files', '--others', '--exclude-standard'], cwd));
}

// Repository-relative paths touched by a single commit.
export function changedInCommit(sha, cwd) {
  return toLines(run(['show', '--name-only', '--format=', sha], cwd));
}

// The stored text of one repository-relative file at one revision
// (`git show <rev>:<path>`), or null when git cannot produce it — the path is
// absent at that revision, or the revision does not resolve. It reads history
// only; the reader exists so a command can compare a working file with its
// committed form instead of parsing diff hunks.
export function showFileAt(relPath, rev, cwd) {
  if (typeof relPath !== 'string' || relPath === '') {
    return null;
  }
  try {
    return execFileSync('git', ['show', `${rev}:${relPath}`], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
  } catch {
    return null;
  }
}

// The path a `--porcelain` line names: two status columns, one space, then the
// path. A rename prints `old -> new`, and the destination is the path that
// carries the change.
function porcelainPath(line) {
  const entry = line.slice(3);
  const arrow = entry.lastIndexOf(' -> ');
  return arrow === -1 ? entry : entry.slice(arrow + 4);
}

// Repository-relative paths with an uncommitted change, optionally narrowed to
// `paths`; an empty tree (or an empty `paths` list, which asks about nothing)
// answers `[]`. Untracked files are included, because a status line is a status
// line whatever the index says.
export function dirtyPaths(cwd, paths = null) {
  if (Array.isArray(paths) && paths.length === 0) {
    return [];
  }
  const args = ['status', '--porcelain', '-uall'];
  if (Array.isArray(paths)) {
    args.push('--', ...paths);
  }
  return run(args, cwd)
    .split(/\r?\n/)
    .filter((line) => line.length > 3)
    .map(porcelainPath);
}
