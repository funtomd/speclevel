// The specification content digest: a SHA-256 over the normative artifacts of one specification,
// meant to bind an approval to the exact text it approved.
//
// Pure with respect to the filesystem: every read goes through the Tree port, and no module that
// imports this one gains a disk dependency. The digest covers `intent.md`, `brief.md`,
// `architecture.md`, `tasks.md`, `grill.md` and every `contracts/*.md` file, sorted by
// specification-relative path. `review.md` is excluded: it records the review, not the text.
//
// Volatile frontmatter fields of the primary artifact (status, verdict, reviewed, reviewer,
// blockers, scope, agreed_by, agreed_at, updated, spec_digest, stage-*), the lifecycle bookkeeping
// fields the transition verbs write (branch, started, shipped, archived), the brief's `State:` line
// and task checkbox markers/owner suffixes are excluded or normalised, so stamping an approval,
// walking the stages or ticking a task does not invalidate the approval over the text itself. All
// other content is hashed with LF line endings.

import { createHash } from 'node:crypto';

import { primaryArtifact, readSpecFiles } from './checker/discover.js';
import { stripBom } from './frontmatter.js';

export const SPEC_DIGEST_FIELDS = Object.freeze([
  'status',
  'verdict',
  'reviewed',
  'reviewer',
  'blockers',
  'scope',
  'agreed_by',
  'agreed_at',
  'updated',
  'spec_digest',
  'branch',
  'started',
  'shipped',
  'archived',
]);

const VOLATILE = new Set(SPEC_DIGEST_FIELDS);

const NORMATIVE = Object.freeze([
  ['intent.md', 'intent'],
  ['brief.md', 'brief'],
  ['architecture.md', 'architecture'],
  ['tasks.md', 'tasks'],
  ['grill.md', 'grill'],
]);

const TASK_LINE = /^- \[([ ~x])\](?:\*)? ([0-9]+)\. /;
const OWNER_SUFFIX = /[ \t]*<!--[ \t]*owner:[ \t]*[^<>\s]+[ \t]*-->[ \t]*$/;
const STATE_LINE = /^State:(?:[ \t]+(\S+))?(.*)$/;

function toLf(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n');
}

function join(dir, name) {
  return dir === '' ? name : `${dir}/${name}`;
}

function readText(tree, file) {
  if (tree === null || tree === undefined || typeof tree.read !== 'function') {
    return null;
  }
  try {
    const text = tree.read(file);
    return typeof text === 'string' ? text : null;
  } catch {
    return null;
  }
}

// The primary artifact without its volatile frontmatter lines: every other line stays in place.
function withoutVolatileFields(text) {
  const lines = toLf(stripBom(text)).split('\n');
  if (lines.length === 0 || lines[0] !== '---') {
    return lines.join('\n');
  }
  let close = -1;
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index] === '---') {
      close = index;
      break;
    }
  }
  if (close === -1) {
    return lines.join('\n');
  }
  const kept = [lines[0]];
  for (let index = 1; index < close; index += 1) {
    const line = lines[index];
    const colon = line.indexOf(':');
    const key = colon === -1 ? '' : line.slice(0, colon).trim();
    if (key !== '' && (VOLATILE.has(key) || key.startsWith('stage-'))) {
      continue;
    }
    kept.push(line);
  }
  for (let index = close; index < lines.length; index += 1) {
    kept.push(lines[index]);
  }
  return kept.join('\n');
}

// The lifecycle bookkeeping of the body: the brief's `State:` line and the task checkbox marker
// and owner suffix move during execution and are not content a re-approval is owed for.
function normalizeBookkeeping(file, text) {
  if (file !== 'brief.md' && file !== 'tasks.md') {
    return text;
  }
  const lines = text.split('\n');
  const out = lines.map((line) => {
    if (file === 'brief.md') {
      const match = STATE_LINE.exec(line);
      if (match !== null && ['open', 'claimed', 'done'].includes(match[1])) {
        return 'State: open';
      }
      return line;
    }
    if (!TASK_LINE.test(line)) {
      return line;
    }
    const withoutOwner = line.replace(OWNER_SUFFIX, '');
    return withoutOwner.replace(/^- \[[ ~x]\]/, '- [ ]');
  });
  return out.join('\n');
}

function normalizedEntry(file, text, primaryFile) {
  const lf = toLf(stripBom(text));
  if (file === primaryFile) {
    return normalizeBookkeeping(file, withoutVolatileFields(lf));
  }
  return normalizeBookkeeping(file, lf);
}

/**
 * The SHA-256 hex digest of the normative content of one specification.
 *
 * `dir` is the specification directory relative to the tree root, `files` an optional
 * `readSpecFiles` result (read through `tree` when absent), `tree` the Tree port and `contracts`
 * an optional pre-read list of `{ file, text }` entries.
 */
export function specDigest({ dir = '', tree = null, files = null, contracts = null } = {}) {
  const specDir = String(dir ?? '');
  const source = files !== null && typeof files === 'object'
    ? files
    : readSpecFiles(tree, specDir);
  const entries = [];
  for (const [file, key] of NORMATIVE) {
    if (typeof source[key] === 'string') {
      entries.push([file, source[key]]);
    }
  }
  if (Array.isArray(contracts)) {
    for (const entry of contracts) {
      if (entry === null || typeof entry !== 'object' || typeof entry.text !== 'string') {
        continue;
      }
      const name = String(entry.file ?? '').replace(/\\/g, '/');
      if (!name.startsWith('contracts/') || !name.endsWith('.md')) {
        continue;
      }
      entries.push([name, entry.text]);
    }
  } else {
    for (const name of Array.isArray(source.contracts) ? source.contracts : []) {
      if (typeof name !== 'string' || !name.endsWith('.md')) {
        continue;
      }
      const text = readText(tree, join(join(specDir, 'contracts'), name));
      if (text !== null) {
        entries.push([`contracts/${name}`, text]);
      }
    }
  }
  entries.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
  const primary = primaryArtifact(source);
  const hash = createHash('sha256');
  for (const [file, text] of entries) {
    hash.update(file, 'utf8');
    hash.update('\u0000', 'utf8');
    hash.update(normalizedEntry(file, text, primary.file), 'utf8');
    hash.update('\u0000', 'utf8');
  }
  return hash.digest('hex');
}
