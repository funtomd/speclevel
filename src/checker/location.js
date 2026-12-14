// Outside-root scan: one named path, judged against the root a specification may live in.
//
// The project-wide walk that used to sweep the whole tree is gone. A repository hosts other tools'
// specifications — `.opencode/specs/**`, `.kiro/specs/**`, `.claude/` — and every one of them was a
// critical `SPEC_OUTSIDE_ROOT`, so `check` exited 1 and `start`/`close` refused on a tree that was
// never ours. `check` now discovers specifications under the configured `specsDir` and scans nothing
// else, whatever a directory outside it holds and whatever it is called.
//
// The finding keeps its meaning for a path a person names on purpose: `speclevel check
// .opencode/specs/activity-year` reports every specification artifact inside it as
// `SPEC_OUTSIDE_ROOT`, so nothing is silently ignored when the user points at it. The finding names
// a file relative to the project root and the caller puts it in `report.global[]`.
//
// Pure: a Tree port in, findings out. The module imports no filesystem module and reads nothing else.

import { ARTIFACTS } from './discover.js';
import { makeFinding } from '../findings.js';

// An artifact that lives beside the five main files.
const EXTRA_ARTIFACTS = Object.freeze(['deviations.md', 'retro.md']);

// Owning directories of the two artifact families that keep their files in a
// subdirectory of the specification.
const ARTIFACT_DIRS = Object.freeze(['contracts', 'amendments']);

// The register's own directory, which sits inside the amendment family: a record
// belongs to `amendments/rejected/` and to no other directory named "rejected".
const REGISTER_DIR = 'rejected';

// Directories that hold generated or foreign bytes and are never scanned.
export const SKIPPED_DIRS = Object.freeze(['.git', 'node_modules', 'dist', 'build']);

// Roots where a spec-shaped file is configuration or a template, never a
// specification: the worked example, the bundled template set, the agent asset
// directories `init` installs and the test fixture tree, whose Markdown files are
// inputs to a command test rather than specifications of the project.
export const ALLOWED_PREFIXES = Object.freeze([
  'examples',
  'assets/templates',
  'assets/agents',
  'assets/skills',
  '.opencode/agents',
  '.opencode/skills',
  '.claude/agents',
  '.claude/skills',
  '.codex/agents',
  '.codex/skills',
  'test/fixtures',
]);

function normalize(dir) {
  const raw = dir === undefined || dir === null ? '' : String(dir);
  return raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

function join(dir, name) {
  return dir === '' ? name : `${dir}/${name}`;
}

function underPrefix(path, prefix) {
  return path === prefix || path.startsWith(`${prefix}/`);
}

function skipped(name) {
  return SKIPPED_DIRS.includes(name);
}

/**
 * Whether one path names a specification artifact: one of the flat artifact
 * files, a `.md` file directly inside `contracts/` or `amendments/`, or one
 * directly inside the register's `amendments/rejected/` directory.
 */
export function isArtifactPath(target) {
  const path = normalize(target);
  if (path === '') {
    return false;
  }
  const parts = path.split('/');
  const base = parts[parts.length - 1];
  const parent = parts.length > 1 ? parts[parts.length - 2] : '';
  const grandparent = parts.length > 2 ? parts[parts.length - 3] : '';
  if (ARTIFACTS.includes(base) || EXTRA_ARTIFACTS.includes(base)) {
    return true;
  }
  if (parent === REGISTER_DIR && grandparent === 'amendments' && base.endsWith('.md')) {
    return true;
  }
  return ARTIFACT_DIRS.includes(parent) && base.endsWith('.md');
}

function compareFindings(a, b) {
  if (a.file === b.file) {
    return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
  }
  return a.file < b.file ? -1 : 1;
}

/**
 * Every specification artifact inside the one path named on purpose.
 *
 * `options.path` is the explicit path the user pointed at, relative to the tree
 * root: a directory that path holds artifacts under, or one artifact file. With
 * no path nothing is scanned — the specification tree is the one the run
 * discovered, and no other directory of this project is ours.
 *
 * `options.specsDir` is the root a specification may live in (default `specs`); a
 * path under it reports nothing. The generated trees of `SKIPPED_DIRS` are never
 * entered, and a path under an `ALLOWED_PREFIXES` root is configuration or a
 * template rather than a misplaced specification.
 */
export function scanLocations(tree, options = {}) {
  if (tree === null || tree === undefined || typeof tree.list !== 'function') {
    return [];
  }
  const settings = options !== null && typeof options === 'object' ? options : {};
  const specsDir = normalize(settings.specsDir === undefined ? 'specs' : settings.specsDir);
  const scope = normalize(settings.path);
  if (scope === '' || (specsDir !== '' && underPrefix(scope, specsDir))) {
    return [];
  }
  if (ALLOWED_PREFIXES.some((prefix) => underPrefix(scope, prefix))) {
    return [];
  }
  const findings = [];

  const report = (path) => {
    findings.push(
      makeFinding(
        'SPEC_OUTSIDE_ROOT',
        path,
        null,
        `specification artifact "${path}" lives outside ${specsDir === '' ? 'the project root' : `${specsDir}/`}`,
      ),
    );
  };

  const walk = (dir) => {
    const names = tree.list(dir);
    for (const name of names) {
      const path = join(dir, name);
      if (tree.isDir(path)) {
        if (skipped(name)) {
          continue;
        }
        if (specsDir !== '' && underPrefix(path, specsDir)) {
          continue;
        }
        if (ALLOWED_PREFIXES.some((prefix) => underPrefix(path, prefix))) {
          continue;
        }
        walk(path);
        continue;
      }
      if (ALLOWED_PREFIXES.some((prefix) => underPrefix(path, prefix))) {
        continue;
      }
      if (!isArtifactPath(path)) {
        continue;
      }
      report(path);
    }
  };

  if (tree.isDir(scope)) {
    walk(scope);
  } else if (isArtifactPath(scope)) {
    report(scope);
  }
  findings.sort(compareFindings);
  return findings;
}
