// Merge gate: the specifications a diff touched, judged by their own frontmatter
// and by the lane facts the diff proves.
//
// `check --gate` does not validate the tree. It reads the paths `git diff
// --name-only <base>` reports through the Tree port, keeps the ones that lie
// under the specs root, resolves each to its specification directory and judges
// only those. A gated specification passes when its status is `approved` or
// `shipped` and its `blockers` field is zero; either failure is one `critical`
// finding, so the command's gate rule and its exit code agree.
//
// The diff also supplies the two facts a directory cannot: the paths it touches
// and the paths it deletes. Those join the specification-time facts of the
// trigger table, so a gate refuses a `light` declaration that the diff raises
// (contracts/lanes.md, "Touched paths come from two sources").
//
// Pure: the diff arrives through `tree.gitDiff(base)` (or an explicit `changed`
// list a test injects), the frontmatter through `tree.read`, and nothing here
// imports a filesystem module or spawns a process.

import { laneFacts, laneVerdict } from '../lanes.js';
import { makeFinding } from '../findings.js';
import { parseFrontmatter } from '../frontmatter.js';

import { parseBrief } from './brief.js';

// The two states a merge may land: a shipped specification is already in the
// base, an approved one has passed its gate.
export const GATE_STATES = Object.freeze(['approved', 'shipped']);

// The artifact that carries the lifecycle block: the brief in the light lane,
// the intent in the heavy one (contracts/lanes.md, "## Interface").
const BRIEF_FILE = 'brief.md';
const INTENT_FILE = 'intent.md';

function join(dir, name) {
  return dir === '' ? name : `${dir}/${name}`;
}

function normalize(value) {
  const raw = value === undefined || value === null ? '' : String(value);
  return raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

function readIfPresent(tree, file) {
  try {
    const text = tree.read(file);
    return typeof text === 'string' ? text : null;
  } catch {
    return null;
  }
}

// The primary artifact of a specification: `brief.md` when the directory holds
// one, `intent.md` otherwise. A specification's lane, lifecycle and behaviour all
// live in that one file, so the gate reads it once and never guesses a lane from
// the files that happen to exist.
export function primaryArtifact(tree, dir) {
  const brief = readIfPresent(tree, join(dir, BRIEF_FILE));
  const file = brief === null ? INTENT_FILE : BRIEF_FILE;
  const text = brief === null ? readIfPresent(tree, join(dir, INTENT_FILE)) ?? '' : brief;
  const parsed = parseFrontmatter(text);
  const fields = parsed.ok ? parsed.fields : {};
  const declared =
    typeof fields.kind === 'string' && fields.kind.trim() !== '' ? fields.kind.trim() : null;
  return { file, text, declared, fields };
}

// The number of files directly inside `contracts/`, the fact the `contract`
// trigger reads. A missing directory is a measured zero, not an absent fact.
function contractCount(tree, dir) {
  if (tree === null || tree === undefined || typeof tree.list !== 'function' || typeof tree.isDir !== 'function') {
    return 0;
  }
  const contractsDir = join(dir, 'contracts');
  if (!tree.isDir(contractsDir)) {
    return 0;
  }
  return tree.list(contractsDir).filter((name) => !tree.isDir(join(contractsDir, name))).length;
}

// The words of a brief's behaviour and acceptance text, lowercased,
// de-duplicated and split into tokens. The trigger table reads these two sections
// and never `## Out of Scope`, because a boundary stated there is the opposite of
// a trigger (contracts/lanes.md, "The trigger table, as data").
export function briefWords(text) {
  const { model } = parseBrief(typeof text === 'string' ? text : '');
  const sections = [model.sections.behaviour, ...model.acceptance.map((item) => item.text)];
  const words = new Set();
  for (const section of sections) {
    for (const token of String(section).toLowerCase().split(/[^a-z0-9-]+/)) {
      if (token !== '') {
        words.add(token);
      }
    }
  }
  return [...words];
}

// The lane facts of one specification directory. The specification-time facts are
// always measured; the diff facts and the evidence paths are measured only when a
// source was supplied, so an unmeasured source stays null instead of reading as a
// zero (contracts/lanes.md, "## Outputs").
export function measureFacts({ tree, dir, evidence, diff } = {}) {
  const primary = primaryArtifact(tree, dir);
  const contracts = contractCount(tree, dir);
  const words = primary.file === BRIEF_FILE ? briefWords(primary.text) : null;
  const facts = laneFacts({ contracts, words, evidence, diff });
  return { primary, facts };
}

// The diff as lane facts: every path git reports is touched, and a touched path
// the working tree no longer holds is a deletion.
function diffOf(tree, paths) {
  const touched = [];
  const deletions = [];
  for (const raw of Array.isArray(paths) ? paths : []) {
    const file = normalize(raw);
    if (file === '') {
      continue;
    }
    touched.push(file);
    let present = true;
    try {
      present = tree !== null && tree !== undefined && typeof tree.exists === 'function'
        ? tree.exists(file)
        : true;
    } catch {
      present = true;
    }
    if (!present) {
      deletions.push(file);
    }
  }
  return { paths: touched, deletions };
}

// The frontmatter values the gate reads. `status` stays the raw value (null when
// the block is missing or unparsable, so it is not one of GATE_STATES);
// `blockers` is a number only when the field is a non-negative integer, because
// a malformed value is a different defect and gates nothing here.
function readLifecycle(tree, dir) {
  const primary = primaryArtifact(tree, dir);
  const { fields } = primary;
  const status = typeof fields.status === 'string' && fields.status !== '' ? fields.status : null;
  const rawBlockers = typeof fields.blockers === 'string' ? fields.blockers.trim() : '';
  const blockers = /^\d+$/.test(rawBlockers) ? Number.parseInt(rawBlockers, 10) : 0;
  return { status, blockers, file: primary.file };
}

// The lane refusal of a gated specification. Only a `light` declaration can be
// understated, and the message names the trigger that raised it, exactly as the
// kind checker does (src/checker/kind.js).
function laneFinding(tree, dir, diff) {
  const { primary, facts } = measureFacts({ tree, dir, diff });
  const verdict = laneVerdict(primary.declared, facts);
  if (!verdict.understated) {
    return null;
  }
  const ids = verdict.triggers.map((trigger) => trigger.id).join(', ');
  return makeFinding('KIND_UNDERSTATED', primary.file, null, `light declared while triggers fired: ${ids}`);
}

/**
 * Judge every specification the diff touched.
 *
 * `changed` bypasses the Tree port's own `gitDiff` (a test passes the path list
 * directly). Returns `{ entries, findings }`, where each entry is
 * `{ dir, status, blockers, findings }` and `findings` is the same objects in
 * one flat list for the caller's summary.
 */
export function checkGate({ tree, base = 'HEAD', specsDir = 'specs', changed } = {}) {
  const root = normalize(specsDir);
  const rawPaths = Array.isArray(changed)
    ? changed
    : tree !== null && tree !== undefined && typeof tree.gitDiff === 'function'
      ? tree.gitDiff(base)
      : [];

  // The whole diff feeds the trigger table once; the paths under the specs root
  // only decide which specifications the gate judges.
  const diff = diffOf(tree, rawPaths);

  const dirs = new Set();
  for (const file of diff.paths) {
    if (root !== '' && !file.startsWith(`${root}/`)) {
      continue;
    }
    const rest = root === '' ? file : file.slice(root.length + 1);
    const name = rest.split('/')[0];
    if (name === '') {
      continue;
    }
    const dir = root === '' ? name : `${root}/${name}`;
    if (tree !== null && tree !== undefined && typeof tree.isDir === 'function' && !tree.isDir(dir)) {
      continue;
    }
    dirs.add(dir);
  }

  const entries = [];
  for (const dir of [...dirs].sort()) {
    const { status, blockers, file } = readLifecycle(tree, dir);
    const findings = [];
    if (!GATE_STATES.includes(status)) {
      findings.push(
        makeFinding(
          'GATE_NOT_APPROVED',
          file,
          null,
          `status "${status === null ? '' : status}" is neither approved nor shipped`,
        ),
      );
    }
    if (blockers > 0) {
      findings.push(
        makeFinding(
          'GATE_OPEN_BLOCKERS',
          file,
          null,
          `blockers is ${blockers}, so the specification may not merge`,
        ),
      );
    }
    const lane = laneFinding(tree, dir, diff);
    if (lane !== null) {
      findings.push(lane);
    }
    entries.push({ dir, status, blockers, findings });
  }

  const findings = entries.flatMap((entry) => entry.findings);
  return { entries, findings };
}

