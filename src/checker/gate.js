// Merge gate: the specifications a diff touched, judged by their own frontmatter,
// the recorded review round and the lane facts the diff proves.
//
// `check --gate` does not validate the tree. It reads the paths `git diff
// --name-only <base>` reports through the Tree port, keeps the ones that lie
// under the specs root, resolves each to its specification directory and judges
// only those. A gated specification passes when its status is `approved` or
// `shipped`, its `blockers` field is zero, and its recorded scope covers the set
// its own artifacts imply; each failure is a finding, and `GATE_NOT_APPROVED`,
// `GATE_OPEN_BLOCKERS` and `RECORD_SCOPE_NARROW` are critical, so the command's
// gate rule and its exit code agree.
//
// The diff also supplies the two facts a directory cannot: the paths it touches
// and the paths it deletes. Those join the specification-time facts of the
// trigger table, so a gate refuses a `light` declaration that the diff raises
// (contracts/lanes.md, "Touched paths come from two sources").
//
// Pure: the diff arrives through `tree.gitDiff(base)` (or an explicit `changed`
// list a test injects), the frontmatter through `tree.read`, and nothing here
// imports a filesystem module or spawns a process.

import { laneFacts, laneVerdict, planPathsOf } from '../lanes.js';
import { makeFinding } from '../findings.js';
import { parseFrontmatter } from '../frontmatter.js';

import { parseTasks } from '../markers.js';

import { briefWords } from './brief.js';
import { checkApprovalDigest } from './approval.js';
import { primaryArtifact, readSpecFiles } from './discover.js';
import { checkIntent } from './intent.js';
import { checkRecord } from './record.js';

// The two states a merge may land: a shipped specification is already in the
// base, an approved one has passed its gate.
export const GATE_STATES = Object.freeze(['approved', 'shipped']);

// The light lane's primary artifact; every other specification is read through
// its intent (contracts/lanes.md, "## Interface").
const BRIEF_FILE = 'brief.md';

function join(dir, name) {
  return dir === '' ? name : `${dir}/${name}`;
}

function normalize(value) {
  const raw = value === undefined || value === null ? '' : String(value);
  return raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

// The artifacts of one specification directory. A caller that supplies no Tree
// port (a pure caller with only a diff) reads no file at all instead of throwing.
function specFiles(tree, dir) {
  const usable =
    tree !== null &&
    tree !== undefined &&
    typeof tree.exists === 'function' &&
    typeof tree.isDir === 'function' &&
    typeof tree.read === 'function';
  return usable ? readSpecFiles(tree, dir) : {};
}

// The primary artifact of one specification directory, together with the
// frontmatter fields the gate reads. `primaryArtifact` in `discover.js` decides
// the file once for discovery, the lane report and this gate, so the file whose
// status gates a merge is the file the report names the lane from.
function readPrimary(files) {
  const primary = primaryArtifact(files);
  const text = typeof primary.text === 'string' ? primary.text : '';
  const parsed = parseFrontmatter(text);
  const fields = parsed.ok ? parsed.fields : {};
  const declared =
    typeof fields.kind === 'string' && fields.kind.trim() !== '' ? fields.kind.trim() : null;
  return { file: primary.file, text, declared, fields };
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

// The lane facts of one specification directory. The specification-time facts are
// always measured; the diff facts and the evidence paths are measured only when a
// source was supplied, so an unmeasured source stays null instead of reading as a
// zero (contracts/lanes.md, "## Outputs").
export function measureFacts({ tree, dir, evidence, diff, files } = {}) {
  const source =
    files !== null && files !== undefined && typeof files === 'object'
      ? files
      : specFiles(tree, dir);
  const primary = readPrimary(source);
  const contracts = contractCount(tree, dir);
  // The trigger table reads the brief's behaviour and acceptance words through
  // the brief grammar's own tokenizer (`brief.js`) and never `## Out of Scope`,
  // where a boundary is the opposite of a trigger.
  const words = primary.file === BRIEF_FILE ? briefWords(primary.text) : null;
  // The plan's declared write set is visible before any task runs, so breadth
  // (more than five paths) is caught while the lane is being chosen rather than
  // only when evidence records exist at close.
  const planPaths = typeof source.tasks === 'string' ? planPathsOf(source.tasks) : null;
  const facts = laneFacts({
    contracts,
    words,
    evidence,
    diff,
    ...(planPaths === null ? {} : { plan: { paths: planPaths } }),
  });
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

// Unresolvable proof references are critical at the gate: the intent checker runs in the `gate`
// phase over the specification's own intent.md, and only the proof findings are kept, because the
// gate judges the frontmatter, lane and record rather than the whole checker set.
const PROOF_CODES = new Set([
  'PROOF_REF_UNRESOLVED',
  'INTENT_CHECK_FILE_MISSING',
  'INTENT_CHECK_TEST_MISSING',
  'INTENT_CHECK_UNNAMED',
  'INTENT_CHECK_CMD_FILE_MISSING',
]);

function proofFindings(files, tree, status) {
  if (typeof files.intent !== 'string') {
    return [];
  }
  const taskSet = parseTasks(files.tasks ?? '');
  const tasks = ['done', 'shipped', 'archived'].includes(status)
    ? []
    : [...taskSet.items.values()].map((task) => ({
      outputs: task.outputs,
      done: task.marker === 'x',
    }));
  return checkIntent({
    text: files.intent,
    file: 'intent.md',
    tree,
    tasks,
    phase: 'gate',
    requireProofs: true,
  }).filter((finding) => PROOF_CODES.has(finding.code));
}

// The frontmatter values the gate reads. `status` stays the raw value (null when
// the block is missing or unparsable, so it is not one of GATE_STATES);
// `blockers` is a number only when the field is a non-negative integer, because
// a malformed value is a different defect and gates nothing here.
function readLifecycle(files) {
  const primary = readPrimary(files);
  const { fields } = primary;
  const status = typeof fields.status === 'string' && fields.status !== '' ? fields.status : null;
  const rawBlockers = typeof fields.blockers === 'string' ? fields.blockers.trim() : '';
  const blockers = /^\d+$/.test(rawBlockers) ? Number.parseInt(rawBlockers, 10) : 0;
  return { status, blockers, file: primary.file };
}

// The lane refusal of a gated specification. Only a `light` declaration can be
// understated, and the message names the trigger that raised it, exactly as the
// kind checker does (src/checker/kind.js).
function laneFinding(tree, dir, diff, files) {
  const { primary, facts } = measureFacts({ tree, dir, diff, files });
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
 * directly). Returns `{ entries, findings, changed }`, where each entry is
 * `{ dir, status, blockers, findings }`, `findings` is the same objects in one
 * flat list for the caller's summary, and `changed` is the size of the diff it read
 * (zero is the legitimate "nothing changed" a gate reports instead of candidates).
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
    // One read of the directory decides the primary artifact for both the
    // lifecycle block and the lane facts, so the two cannot disagree.
    const files = specFiles(tree, dir);
    const { status, blockers, file } = readLifecycle(files);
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
    const lane = laneFinding(tree, dir, diff, files);
    if (lane !== null) {
      findings.push(lane);
    }
    // The recorded round is judged by the same checker a plain run runs, so a
    // merge cannot land on a scope only a delta-only round produced
    // (contracts/record.md, "## Findings").
    findings.push(...checkRecord({ dir, files, tree }));
    findings.push(...proofFindings(files, tree, status));
    findings.push(...checkApprovalDigest({
      dir,
      files,
      tree,
      unit: dir.split('/').pop() || dir,
      warnUnbound: false,
    }));
    entries.push({ dir, status, blockers, findings });
  }

  const findings = entries.flatMap((entry) => entry.findings);
  return { entries, findings, changed: Array.isArray(rawPaths) ? rawPaths.length : 0 };
}

