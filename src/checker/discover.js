// Spec discovery: which directories under the specs directory are specifications,
// what files each one holds, and their lifecycle status. This module applies no
// status policy — skipping a draft or an archived spec is the command's decision.

import { makeFinding } from '../findings.js';
import { parseFrontmatter } from '../frontmatter.js';

export const ARTIFACTS = Object.freeze([
  'intent.md',
  'architecture.md',
  'tasks.md',
  'grill.md',
  'review.md',
  'brief.md',
]);

const CONTRACTS = 'contracts';

function join(dir, name) {
  return dir === '' ? name : `${dir}/${name}`;
}

function skippedName(name) {
  return name.startsWith('_') || name.startsWith('.');
}

// Store the specs directory with '/' separators and no trailing slash, so a
// reported `dir` is platform-independent.
export function normalizeSpecsDir(specsDir) {
  const raw = specsDir === undefined || specsDir === null ? '' : String(specsDir);
  let normalized = raw.replace(/\\/g, '/');
  if (normalized === '.') return '';
  normalized = normalized.replace(/^\.\//, '');
  return normalized.replace(/\/+$/, '');
}

function readArtifact(tree, dir, name) {
  const file = join(dir, name);
  if (!tree.exists(file) || tree.isDir(file)) {
    return null;
  }
  return tree.read(file);
}

function holdsArtifact(tree, dir) {
  for (const artifact of ARTIFACTS) {
    const file = join(dir, artifact);
    if (tree.exists(file) && !tree.isDir(file)) {
      return true;
    }
  }
  const contractsDir = join(dir, CONTRACTS);
  return tree.isDir(contractsDir) && tree.list(contractsDir).length > 0;
}

function isText(value) {
  return typeof value === 'string';
}

// The artifact that carries the lifecycle block: the intent of the heavy lane,
// the brief of the light lane. A specification written for the light lane holds
// no intent, so a present intent always wins; a directory holding only a brief
// is therefore read through its brief, and one holding neither falls back to
// the absent intent that the heavy lane reports.
export function primaryArtifact(files) {
  const source = files !== null && typeof files === 'object' ? files : {};
  if (isText(source.intent)) {
    return { file: 'intent.md', text: source.intent };
  }
  if (isText(source.brief)) {
    return { file: 'brief.md', text: source.brief };
  }
  return { file: 'intent.md', text: null };
}

// The lifecycle status of a specification, read from the primary artifact of its
// lane: discovery, the archive skip and a single-specification run all resolve
// it through this one function, so a light specification reports the brief's
// status rather than a null intent's.
export function specStatus(files) {
  const primary = primaryArtifact(files);
  if (primary.text === null) {
    return null;
  }
  const parsed = parseFrontmatter(primary.text);
  if (!parsed.ok) {
    return null;
  }
  return typeof parsed.fields.status === 'string' ? parsed.fields.status : null;
}

function compareFindings(a, b) {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  if (a.code !== b.code) {
    return a.code < b.code ? -1 : 1;
  }
  return 0;
}

// True when `dir` holds at least one artifact kind — one of the flat files or a
// non-empty contracts/ directory. The name rule belongs to the caller.
export function isSpecDir(tree, dir) {
  return holdsArtifact(tree, dir);
}

// The artifacts of the specification at `dir` (text or null) and the sorted
// file names directly inside its contracts/ directory.
export function readSpecFiles(tree, dir) {
  const contractsDir = join(dir, CONTRACTS);
  const contracts = tree.isDir(contractsDir)
    ? tree
        .list(contractsDir)
        .filter((name) => !tree.isDir(join(contractsDir, name)))
        .sort()
    : [];
  return {
    intent: readArtifact(tree, dir, 'intent.md'),
    architecture: readArtifact(tree, dir, 'architecture.md'),
    tasks: readArtifact(tree, dir, 'tasks.md'),
    grill: readArtifact(tree, dir, 'grill.md'),
    review: readArtifact(tree, dir, 'review.md'),
    brief: readArtifact(tree, dir, 'brief.md'),
    contracts,
  };
}

// Every direct child directory of `specsDir`, classified. Findings are returned
// sorted by file then code; the command sorts and reports them.
export function discoverSpecs(tree, specsDir) {
  const base = normalizeSpecsDir(specsDir);
  const specs = [];
  const ignored = [];
  const findings = [];

  for (const name of tree.list(base)) {
    const dir = join(base, name);
    if (!tree.isDir(dir)) {
      continue;
    }
    if (skippedName(name)) {
      ignored.push({ name, dir });
      findings.push(
        makeFinding(
          'SPEC_NAME_IGNORED',
          dir,
          null,
          `specification directory "${name}" starts with "_" or "." and is skipped`,
        ),
      );
      continue;
    }
    if (!holdsArtifact(tree, dir)) {
      specs.push({ name, dir, status: null, empty: true, files: readSpecFiles(tree, dir) });
      findings.push(
        makeFinding('SPEC_EMPTY', dir, null, `directory "${name}" holds no specification artifacts`),
      );
      continue;
    }
    const files = readSpecFiles(tree, dir);
    specs.push({ name, dir, status: specStatus(files), empty: false, files });
  }

  findings.sort(compareFindings);
  return { specs, ignored, findings };
}
