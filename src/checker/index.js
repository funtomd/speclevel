// The specification pipeline: one directory in, a report out.
//
// `checkSpec` runs the mechanical checkers over one specification in the order
// the contract fixes; `checkTree` discovers the specifications of a project,
// assembles the report and fills the project-level bucket. Both are pure with
// respect to the filesystem: every read goes through the Tree port, and the
// package version is the only file read outside it, through `version()`.
//
// The draft-and-archived skip is applied here, once, from the status discovery
// reports: a skipped specification still appears in `checked[]` but carries no
// finding and does not raise `summary.specs`. `--all` disables it, and the
// incremental modes (`--file`, `--only`) validate their one artifact whatever
// the status, because an author checks a draft while writing it.
//
// Two checkers are project-level, not specification-level, and are therefore
// outside the per-specification loop: `principles` (the rules at the repository
// root, whose mechanical checks walk the whole repository) and `refs` (the source
// references, when `--refs` is asked for). Their findings belong to no
// specification and go to `report.global[]`, and so does the outside-root scan of
// a path the user named on purpose, which `check` runs itself (`checker/location.js`).
// The ownership relation between plans joins them.

import { CATALOGUE, addGlobalFindings, addSpecResult, createReport, makeFinding, sortReport } from '../findings.js';
import { EVIDENCE_MODES, evidenceMode, parseFrontmatter } from '../frontmatter.js';
import { parseTaskBlock, parseTasks, planStateOf } from '../markers.js';
import { createTree } from '../tree.js';
import { version } from '../version.js';
import { read as readEvidenceFile } from '../evidence.js';
import { laneFacts, planPathsOf } from '../lanes.js';
import { FRAME, parseLane, resolveLane } from '../schema.js';

import { checkGraph, parseGraph } from './graph.js';
import { checkBlockedBy } from './blockedby.js';
import { checkSpecDeps } from './deps.js';
import { checkSchema, missingFindings } from './schema.js';
import { checkSections } from './sections.js';
import { checkProfiles } from './profile.js';
import { checkExplore, scanMisplacedExplore } from './explore.js';
import { discoverSpecs, isSpecDir, normalizeSpecsDir, primaryArtifact, readSpecFiles, specStatus } from './discover.js';
import { checkRefs } from './refs.js';
import { checkPrinciples, checkPrincipleScopes, checkConstitution, parseRules } from './principles.js';
import { checkIntent, parseRequirements } from './intent.js';
import { countTotals, checkDerived } from './derived.js';
import { checkLifecycle, checkAttestation } from './lifecycle.js';
import { checkArchitecture } from './architecture.js';
import { checkSeams } from './seams.js';
import { checkContracts } from './contracts.js';
import { checkTasks } from './tasks.js';
import { checkClarifyMarkers, checkGrill } from './grill.js';
import { checkFacts, checkClosure } from './closure.js';
import { criteriaMapFrom } from './proofs.js';
import { checkReview } from './review.js';
import { checkApprovalDigest } from './approval.js';
import { checkStages } from './stages.js';
import { checkRecord } from './record.js';
import { checkForward } from './forward.js';
import { checkEvidence } from './evidence.js';
import { checkStructure } from './structure.js';
import { checkAmendments } from './amendment.js';
import { checkRegister } from './register.js';
import { checkRetro } from './retro.js';
import { checkDeviations } from './deviations.js';
import { checkKind } from './kind.js';
import { checkAssets } from './assets.js';
import { briefWords, checkBrief, parseBrief } from './brief.js';
import { checkBriefBody, checkSetParagraphs, checkTaskBlock, RECORD_KINDS } from './prose.js';
import { checkNormalForm } from './normform.js';
import { checkOwnership } from './ownership.js';
import { checkMojibake } from './encoding.js';

// The order in which the checkers run. `refs` closes the list because its
// findings are project-level and land in `global[]` after every per-spec run.
export const CHECK_ORDER = Object.freeze([
  'lifecycle',
  'intent',
  'architecture',
  'seams',
  'contracts',
  'tasks',
  'graph',
  'blockedby',
  'deps',
  'grill',
  'facts',
  'closure',
  'review',
  'principles',
  'derived',
  'kind',
  'brief',
  'prose',
  'normform',
  'forward',
  'evidence',
  'structure',
  'amendment',
  'deviations',
  'retro',
  'refs',
]);

// The checker set each lane runs, in CHECK_ORDER order. The table is the closed
// one of contracts/lanes.md ("Which checks each lane runs"): the shared set both
// lanes run, the checkers only the light lane runs, and the ones only the heavy
// lane runs. The task plan, its graph, its declared blockers, the specification
// order, the forward reading of that graph and the evidence record run in both
// lanes, because a light specification carries a plan too; a light unit with no
// plan runs none of them, so one absence yields one finding (`TASKS_MISSING`
// from the kind checker). `gate` is a command flag and
// `refs` a project-level scan, so neither is a per-specification checker in these
// tables. A checker absent from both is a defect of the table, never a silent
// skip: `runOne` throws on a name it cannot run, and the suite asserts the tables
// cover every entry of `CHECK_ORDER`.
export const LANE_CHECKS = Object.freeze({
  light: Object.freeze([
    'lifecycle',
    'tasks',
    'graph',
    'blockedby',
    'deps',
    'review',
    'principles',
    'derived',
    'kind',
    'brief',
    'prose',
    'normform',
    'forward',
    'evidence',
  ]),
  heavy: Object.freeze([
    'lifecycle',
    'intent',
    'architecture',
    'seams',
    'contracts',
    'tasks',
    'graph',
    'blockedby',
    'deps',
    'grill',
    'facts',
    'closure',
    'review',
    'principles',
    'derived',
    'kind',
    'prose',
    'normform',
    'forward',
    'evidence',
    'structure',
    'amendment',
    'deviations',
    'retro',
  ]),
});

// The two checkers that judge the project rather than one specification.
export const PROJECT_LEVEL_CHECKS = Object.freeze(['principles', 'refs']);

// The artifact names the incremental mode may name with `--only`. Two artefacts
// disagree on the set: `specs/speclevel-mvp/contracts/cli.md` line 77 lists nine
// (`intent|architecture|contracts|tasks|graph|grill|principles|amendments|deviations`)
// while `specs/speclevel-mvp/intent.md` line 544 (Requirement 32.2) names only the
// first seven. The conflict is resolved in favour of the CLI contract: all nine are
// accepted, because the checker map below owns each one. The light lane adds the
// three names its own checkers own — `brief`, `kind` and `prose` (Requirement 7.3);
// `review` is in none of the lists and stays `E_USAGE`. The seam section adds `seams`
// (specs/seams/contracts/seams.md, "The `--only` value"). The retro joins last, because its checker
// and its contract landed after every name above it.
export const SUBSET_ARTIFACTS = Object.freeze([
  'intent',
  'architecture',
  'contracts',
  'tasks',
  'graph',
  'grill',
  'principles',
  'amendments',
  'deviations',
  'brief',
  'kind',
  'prose',
  'seams',
  'retro',
]);

// Every artifact name `--file` can infer from a path, mapped to the checker that
// owns it. The incremental mode runs that one checker.
const CHECKER_BY_ARTIFACT = Object.freeze({
  intent: 'intent',
  architecture: 'architecture',
  contracts: 'contracts',
  tasks: 'tasks',
  graph: 'graph',
  grill: 'grill',
  review: 'review',
  principles: 'principles',
  amendments: 'amendment',
  deviations: 'deviations',
  brief: 'brief',
  kind: 'kind',
  prose: 'prose',
  seams: 'seams',
  retro: 'retro',
});

// The artifact a kind finding reports absent, mapped to the checker that would
// report the same absence a second time. `checkKind` owns "must exist", so the
// dispatcher skips the artifact checker of any artifact it already reported
// missing (the dedup rule `kind.js` documents).
const CHECKER_OF_ABSENT_CODE = Object.freeze({
  INTENT_MISSING: 'intent',
  ARCH_MISSING: 'architecture',
  CONTRACTS_EMPTY: 'contracts',
  TASK_NO_TASKS: 'tasks',
  GRILL_MISSING: 'grill',
  BRIEF_MISSING: 'brief',
});

const EVIDENCE_DIR = 'evidence';

// The two lifecycle states a plain run skips.
const SKIPPED_STATUSES = new Set(['draft', 'archived']);

// A Tree port that holds nothing: the port is optional so a caller that has only
// the already-read files can still run the pure checkers.
const NULL_TREE = Object.freeze({
  list: () => [],
  read: () => {
    throw new Error('E_NOT_FILE');
  },
  exists: () => false,
  isDir: () => false,
  gitDiff: () => [],
});

function asText(value) {
  return typeof value === 'string' ? value : null;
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

function join(dir, name) {
  return dir === '' ? name : `${dir}/${name}`;
}

// The frontmatter block of an artifact, blanked line for line: the normal form reads prose, and a
// YAML key is not a definition of the term the project glossary holds. Blanking instead of removing
// keeps every finding on the line the artifact carries.
function blankFrontmatter(text) {
  const source = asText(text);
  const lines = source.split(/\r?\n/);
  if (lines.length === 0 || lines[0].trim() !== '---') {
    return source;
  }
  let close = -1;
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index].trim() === '---') {
      close = index;
      break;
    }
  }
  if (close === -1) {
    return source;
  }
  return lines.map((line, index) => (index <= close ? '' : line)).join('\n');
}

// The exported names of a source module, read through the tree port: the normal form's declaration
// resolver asks this of a `(bound: <path>::<symbol>)` span, and the checker never imports the module
// it judges. A file the port cannot read answers null, which the resolver reports as unreadable.
const JS_NAMED_EXPORT = /^\s*export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/gm;
const JS_EXPORT_LIST = /^\s*export\s*\{([^}]*)\}/gm;

function exportedNames(tree, file) {
  const text = readText(tree, file);
  if (text === null) {
    return null;
  }
  const names = [];
  for (const match of text.matchAll(JS_NAMED_EXPORT)) {
    names.push(match[1]);
  }
  for (const match of text.matchAll(JS_EXPORT_LIST)) {
    for (const piece of match[1].split(',')) {
      const name = piece.trim().split(/\s+as\s+/).pop().trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) {
        names.push(name);
      }
    }
  }
  return names;
}

// The `.md` files directly inside `subdir`, as specification-relative entries.
function markdownEntries(tree, dir, subdir) {
  const base = join(dir, subdir);
  if (tree === null || tree === undefined || typeof tree.list !== 'function' || !tree.isDir(base)) {
    return [];
  }
  const entries = [];
  for (const name of tree.list(base)) {
    if (!name.endsWith('.md') || tree.isDir(join(base, name))) {
      continue;
    }
    const text = readText(tree, join(base, name));
    if (text !== null) {
      entries.push({ file: `${subdir}/${name}`, text });
    }
  }
  return entries;
}

// The `kind` value of the primary artifact's frontmatter, or null when it is
// absent (or the file is not parseable). The kind checker judges an unknown
// value; this reader only reports what the file says.
function declaredKind(text) {
  if (typeof text !== 'string') {
    return null;
  }
  const parsed = parseFrontmatter(text);
  if (!parsed.ok) {
    return null;
  }
  const value = parsed.fields.kind;
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

// A flat frontmatter string of one field, or null when absent, empty or unparseable. The lane a
// specification selects and the exploration file it links are both read this way.
function declaredField(text, name) {
  if (typeof text !== 'string') {
    return null;
  }
  const parsed = parseFrontmatter(text);
  if (!parsed.ok) {
    return null;
  }
  const value = parsed.fields[name];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

// The project's lane files, parsed and keyed by lane name. A file that does not parse is absent
// from the map: its grammar finding is the lane checker's, reported once in `global[]`, and the
// run still has to finish with the lanes that do parse.
function parsedLanes(lanes) {
  const files = {};
  for (const entry of Array.isArray(lanes) ? lanes : []) {
    if (entry === null || typeof entry !== 'object') {
      continue;
    }
    const parsed = parseLane(typeof entry.text === 'string' ? entry.text : '', entry.file);
    if (parsed.ok) {
      files[parsed.lane.lane] = parsed.lane;
    }
  }
  return files;
}

// The record of a custom artifact id, looked for in the specification's own lane first and then in
// every declared lane: the incremental mode names an artifact id, and the lane that declares it
// owns its path and its sections. A specification with no lane of its own (`workflow:` absent, so
// the name resolves to `heavy`) still runs a custom artifact another declared lane defines.
function customArtifact(id, lane, lanes) {
  const declared = Object.values(lanes);
  const seen = lane === null ? declared : [lane, ...declared.filter((entry) => entry !== lane)];
  for (const entry of seen) {
    const found = entry.artifacts.find((artifact) => artifact.id === id && !FRAME.includes(id));
    if (found !== undefined) {
      return found;
    }
  }
  return null;
}

// The lane a specification's artifacts put it in, together with the pieces the
// run itself needs: the primary artifact, its declared `kind` and the lane that
// follows from it. `light` only when the file says so; an absent or unknown
// declaration reads as the heavy lane, and the kind checker is what reports
// either — this function never throws on a malformed declaration.
function laneOfArtifacts(discovered) {
  const primary = primaryArtifact(discovered);
  const declared = declaredKind(primary.text);
  return { primary, declared, lane: declared === 'light' ? 'light' : 'heavy' };
}

/**
 * The lane of the specification at `dir`, decided from its artifacts: `files` is
 * a `readSpecFiles` result, read from `tree` when absent.
 *
 * Every caller that must name a lane goes through this one function —
 * `checkSpec`, and the merge gate, which judges no checker and so has no run of
 * its own — so the lane in the report can never disagree with the checks a run
 * selected.
 */
/**
 * The close/check predicate shared by the `close` verb and both execution engines.
 *
 * `KIND_UNDERSTATED` is a lane-declaration property judged while authoring and at preflight/start;
 * once the work has run, the evidence diff can legitimately widen the paths past the breadth limit.
 * At close that finding is reported as ignored, never blocking, and every other critical finding
 * still blocks. Exit 0 on the close command means the transition was recorded, so a run that only
 * ignored this finding must not turn its exit into a failure.
 */
export function closeCheckFindings(findings) {
  const list = Array.isArray(findings) ? findings : [];
  const blocking = [];
  const ignored = [];
  for (const finding of list) {
    if (finding === null || typeof finding !== 'object' || finding.severity !== 'critical') {
      continue;
    }
    if (finding.code === 'KIND_UNDERSTATED') {
      ignored.push(finding);
    } else {
      blocking.push(finding);
    }
  }
  return { blocking, ignored };
}

export function specLane({ dir = '', files = null, tree = null } = {}) {
  const port = tree === undefined || tree === null ? NULL_TREE : tree;
  const discovered = files !== null && typeof files === 'object'
    ? files
    : readSpecFiles(port, String(dir));
  return laneOfArtifacts(discovered).lane;
}

function revisionOf(text) {
  if (typeof text !== 'string') {
    return null;
  }
  const parsed = parseFrontmatter(text);
  const raw = parsed.ok && typeof parsed.fields.revision === 'string' ? parsed.fields.revision.trim() : '';
  return /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : null;
}

// The `started` value of the primary artifact's frontmatter, or null. The grandfather rule reads it
// to compare a unit against the cut-off date; an empty field is "unknown", never a date.
function startedOf(text) {
  if (typeof text !== 'string') {
    return null;
  }
  const parsed = parseFrontmatter(text);
  const value = parsed.ok && typeof parsed.fields.started === 'string' ? parsed.fields.started.trim() : '';
  return value === '' ? null : value;
}

// The task-family checkers a light unit with no plan does not run. The plan's absence is already
// the kind checker's `TASKS_MISSING`, so running `tasks`, `graph`, `forward`, `evidence`, or a
// declared blocker or specification order over an empty text would report the same absence a
// second time under a different code. A declared lane that omits the `tasks` artifact skips the
// same family for the same reason.
const TASK_FAMILY_CHECKS = Object.freeze(['tasks', 'graph', 'blockedby', 'deps', 'forward', 'evidence']);

// The artifact a kind finding reports absent, so a declared lane that omits the artifact keeps the
// declaration findings (an absent or unknown `kind`) but not the absence the lane does not require.
// `brief.md` stays out: no lane record declares it, and the light lane's brief is the description
// rather than an artifact a data file could omit.
const KIND_ARTIFACT_CODE = Object.freeze({
  INTENT_MISSING: 'intent',
  ARCH_MISSING: 'architecture',
  CONTRACTS_EMPTY: 'contracts',
  TASK_NO_TASKS: 'tasks',
  GRILL_MISSING: 'grill',
  TASKS_MISSING: 'tasks',
});

// The two codes `checkSchema` reports about one specification rather than about the lane files.
// Every other code it returns judges the files themselves and belongs to `global[]`, reported once
// by the tree run rather than per specification.
const SPEC_SCHEMA_CODES = Object.freeze(['SCHEMA_UNKNOWN_LANE', 'SCHEMA_ARTIFACT_MISSING']);

// The paths the specification's evidence records list, or null when no record
// could be read. An absent measurement must never read as an empty one; a record
// that exists but lists no path is a real measurement of none.
function evidenceFacts(port, specDir, readEvidence) {
  const dir = join(specDir, EVIDENCE_DIR);
  if (port === null || typeof port.isDir !== 'function' || typeof port.list !== 'function' || !port.isDir(dir)) {
    return null;
  }
  const paths = [];
  let measured = false;
  for (const name of port.list(dir)) {
    if (!name.endsWith('.json')) {
      continue;
    }
    const number = name.slice(0, -'.json'.length);
    let record = null;
    try {
      record = readEvidence(number);
    } catch {
      record = null;
    }
    if (record === null || record === undefined) {
      continue;
    }
    measured = true;
    // The full changed-path list when the record carries one; legacy records only have `files`.
    const touched = Array.isArray(record.commitPaths) ? record.commitPaths : record.files;
    if (Array.isArray(touched)) {
      paths.push(...touched.filter((file) => typeof file === 'string'));
    }
  }
  return measured ? { paths } : null;
}

// The paths this specification's tasks declare or evidence records show changed after the
// authoring baseline. Used by the Fact Register check so a legitimate implementation rename in a
// touched file does not become a critical citation defect at close.
function modifiedPathsOf(taskSet, readEvidence) {
  const paths = new Set();
  const add = (raw) => {
    const value = String(raw ?? '').trim().replace(/^`+|`+$/g, '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (value !== '') {
      paths.add(value);
    }
  };
  for (const task of taskSet.items.values()) {
    for (const group of [task.files, task.outputs, task.modifies]) {
      for (const entry of Array.isArray(group) ? group : []) {
        add(entry);
      }
    }
  }
  for (const number of taskSet.order) {
    if (typeof readEvidence !== 'function') {
      break;
    }
    let record = null;
    try {
      record = readEvidence(String(number));
    } catch {
      record = null;
    }
    if (record === null || typeof record !== 'object') {
      continue;
    }
    for (const group of [record.files, record.commitPaths]) {
      for (const entry of Array.isArray(group) ? group : []) {
        add(entry);
      }
    }
  }
  return [...paths].sort();
}

// The artifact checkers the kind checker has already reported absent, so the
// dispatcher does not report the same absence twice.
function absentCheckers(kindFindings) {
  const absent = new Set();
  for (const finding of kindFindings) {
    const checker = CHECKER_OF_ABSENT_CODE[finding.code];
    if (checker !== undefined) {
      absent.add(checker);
    }
  }
  return absent;
}

// One task block's text and its first line, for the prose checker. `start` is
// the 1-based line of the block's header; `parseTaskBlock` fixes where it ends.
function blockAt(text, start) {
  const lines = String(text ?? '').split(/\r?\n/);
  const block = parseTaskBlock(lines, start - 1);
  return { text: lines.slice(block.start - 1, block.end).join('\n'), start: block.start };
}

// The artifact a path names, or null. A flat artifact keeps its own name; a file
// directly under `contracts/` or `amendments/` belongs to that family.
export function artifactForPath(target) {
  const path = String(target === undefined || target === null ? '' : target).replace(/\\/g, '/');
  const parts = path.split('/').filter((part) => part !== '' && part !== '.');
  if (parts.length === 0) {
    return null;
  }
  const base = parts[parts.length - 1];
  const parent = parts.length > 1 ? parts[parts.length - 2] : '';
  if (base === 'intent.md') return 'intent';
  if (base === 'architecture.md') return 'architecture';
  if (base === 'tasks.md') return 'tasks';
  if (base === 'grill.md') return 'grill';
  if (base === 'review.md') return 'review';
  if (base === 'brief.md') return 'brief';
  if (base === 'deviations.md') return 'deviations';
  if (base === 'retro.md') return 'retro';
  if (base === 'principles.md') return 'principles';
  if (parent === 'contracts' && base.endsWith('.md')) return 'contracts';
  if (parent === 'amendments' && base.endsWith('.md')) return 'amendments';
  return null;
}

// The specification directory a file belongs to: its own directory for a flat
// artifact, the parent of the `contracts/` or `amendments/` directory otherwise.
export function specDirForFile(target) {
  const path = String(target === undefined || target === null ? '' : target).replace(/\\/g, '/');
  const parts = path.split('/').filter((part) => part !== '' && part !== '.');
  if (parts.length === 0) {
    return '';
  }
  const parent = parts.length > 1 ? parts[parts.length - 2] : '';
  if (parent === 'contracts' || parent === 'amendments') {
    return parts.slice(0, -2).join('/');
  }
  return parts.slice(0, -1).join('/');
}

// The checkers, one call each. A checker receives only what its own module
// documents; the wiring rules that the merged modules left are applied here.
function runOne(name, context) {
  const {
    dir,
    files,
    tree,
    taskSet,
    graph,
    requirements,
    contractEntries,
    amendmentEntries,
    rejectedEntries,
    deviationsText,
    retroText,
    structureText,
    principlesText,
    artifactEntries,
    readEvidence,
    specNames,
    unit,
    started,
  } = context;

  switch (name) {
    case 'lifecycle':
      return [
        ...checkLifecycle({
          text: context.primary.text,
          file: context.primary.file,
          specNames,
          tasks: taskSet,
        }),
        // The attestation rule needs the unit and its start date for the grandfather, so it reads
        // the same primary artifact through its own entry point and reports beside the field checks.
        ...checkAttestation({
          text: context.primary.text,
          file: context.primary.file,
          unit: context.unit,
          started: context.started,
        }),
      ];
    case 'intent':
      return checkIntent({
        text: files.intent,
        tree,
        grill: files.grill ?? null,
        evidence: context.evidence,
        contracts: contractEntries,
        phase: context.phase,
        requireProofs: context.requireProofs,
        // A criterion's test may be written by an open task, so the intent checker sees which paths
        // an open task promises in `Outputs:` and defers a file or a test it will fill in. The
        // deferral is tied to the lifecycle: a manual task can declare the path and never finish, so
        // once the specification is done, shipped or archived the criterion is judged, never deferred.
        tasks: ['done', 'shipped', 'archived'].includes(context.status)
          ? []
          : [...taskSet.items.values()].map((task) => ({
            outputs: task.outputs,
            done: task.marker === 'x',
          })),
      });
    case 'architecture':
      return checkArchitecture({
        text: files.architecture,
        tree,
        dir,
        declared: context.declared,
        evidence: context.evidence,
      });
    case 'seams':
      return checkSeams({ text: files.architecture, file: 'architecture.md' });
    case 'contracts':
      return checkContracts({
        files: context.contractFile === null
          ? contractEntries
          : contractEntries.filter((entry) => entry.file === context.contractFile),
      });
    case 'tasks':
      return checkTasks({
        text: files.tasks ?? '',
        requirementNumbers: requirements,
        tasks: taskSet,
        requirementsFile: context.lane === 'light' ? 'brief.md' : 'intent.md',
        evidence: context.evidence,
      });
    case 'graph':
      return checkGraph({ text: files.tasks ?? '', tasks: taskSet });
    case 'blockedby':
      // The declared blockers of the blocks and of a light brief's `_BlockedBy:` line, the
      // brief's ids resolved through the tree port.
      return checkBlockedBy({
        text: files.tasks ?? '',
        file: 'tasks.md',
        spec: dir,
        tasks: taskSet,
        tree,
        brief: files.brief ?? null,
      });
    case 'deps':
      return checkSpecDeps({ text: files.tasks ?? '', file: 'tasks.md', spec: dir, tree });
    case 'grill':
      return checkGrill({ text: files.grill });
    case 'facts':
      return checkFacts({
        text: files.intent,
        file: 'intent.md',
        tree,
        grill: files.grill ?? null,
        modifiedPaths: context.modifiedPaths,
      });
    case 'closure': {
      const parsedIntent = parseRequirements(files.intent ?? '');
      return checkClosure({
        files: {
          intent: files.intent,
          architecture: files.architecture,
          tasks: files.tasks,
          grill: files.grill,
        },
        tree,
        criteria: criteriaMapFrom(parsedIntent.requirements),
        tasks: taskSet,
        contracts: contractEntries,
      });
    }
    case 'review':
      // The ledger's own grammar and the scope the recorded round claims. Both judge the review, so
      // the one checker entry carries them: a specification with no recorded scope reports nothing
      // here, and the merge gate's `GATE_NOT_APPROVED` owns the absence of a record.
      return [
        ...checkReview({ text: files.review, strict: context.strict === true }),
        ...checkRecord({ dir, files, tree }),
      ];
    case 'principles':
      // The register's one warning waits for approval; a spec-scoped run judges one specification, so
      // its own state is what the register waits for.
      return checkPrinciples({
        text: principlesText,
        file: 'principles.md',
        tree,
        statuses: context.status === null || context.status === undefined ? [] : [context.status],
      });
    case 'derived':
      return checkDerived({
        texts: artifactEntries,
        totals: countTotals({
          tasks: taskSet,
          graph,
          principles: parseRules(principlesText ?? ''),
          contracts: contractEntries.length,
          catalogue: CATALOGUE,
        }),
      });
    case 'kind':
      return context.kindFindings;
    case 'brief':
      return checkBrief({
        text: files.brief,
        file: 'brief.md',
        status: context.status,
        grill: context.briefGrill,
        planState: context.planState,
        contracts: contractEntries,
      });
    case 'prose':
      return runProse(context);
    case 'normform':
      // The normal form's three text rules and its term rule, over the same entries the prose
      // checker reads: a ledger is a record and never read, and the plan is handed over parsed.
      // The frontmatter block is metadata rather than prose, so it is blanked (not removed) before
      // the rules read the text: its `kind:` key is not a definition of the glossary's term, and
      // every finding still reports the line the artifact carries.
      return checkNormalForm({
        artifacts: artifactEntries.map((entry) => ({
          file: entry.file,
          text: blankFrontmatter(entry.text),
          kind: RECORD_KINDS.includes(artifactForPath(entry.file)) ? 'record' : 'normative',
        })),
        plan: { text: blankFrontmatter(files.tasks ?? ''), tasks: taskSet.items },
        glossary: readText(tree, 'glossary.md'),
        unit: { name: unit, started },
        tree: { has: (path) => tree.exists(path), exportsOf: (path) => exportedNames(tree, path) },
      });
    case 'forward':
      return checkForward({ text: files.tasks ?? '', tasks: taskSet, graph, tree });
    case 'evidence':
      return checkEvidence({ tasks: taskSet, tree, readEvidence, specDir: dir, contracts: contractEntries });
    case 'structure':
      return structureText === null ? [] : checkStructure({ files: artifactEntries, structure: structureText });
    case 'amendment': {
      const amendments = checkAmendments({
        files: context.amendmentFile === null
          ? amendmentEntries
          : amendmentEntries.filter((entry) => entry.file === context.amendmentFile),
        currentRevision: revisionOf(context.primary.text),
        taskNumbers: new Set(taskSet.order.map(String)),
        status: context.status,
        intent: files.intent ?? null,
      });
      // The register is the family's second grammar and lives in a subdirectory its amendment reader
      // never descends into, so the family's own dispatch reads it here: `--only=amendments` reads
      // both grammars, while `--file` on one amendment stays that one file.
      const register = context.amendmentFile === null ? checkRegister({ files: rejectedEntries }) : [];
      return [...amendments, ...register];
    }
    case 'deviations':
      return checkDeviations({ text: deviationsText, file: 'deviations.md' });
    case 'retro':
      return checkRetro({ text: retroText, file: 'retro.md' });
    case 'refs':
      // Project-level: the caller adds it to `global[]` when `--refs` is given.
      return [];
    default:
      throw new Error(`unknown checker in CHECK_ORDER: ${name}`);
  }
}

// The prose checker over the lane's text: the behaviour and acceptance sections
// of a light brief, and every task block of a heavy specification, fed one block
// at a time with the line its header sits on. The counted-set scan runs over every
// artifact the run already holds with the kind `artifactForPath` returns for it,
// handed over unchanged: the scan itself knows which of those kinds are records.
function runProse({ lane, files, taskSet, artifactEntries, tree }) {
  const findings = [];
  const exists = tree !== null && tree !== undefined && typeof tree.exists === 'function'
    ? (path) => {
      try {
        return tree.exists(path) === true;
      } catch {
        return false;
      }
    }
    : undefined;
  for (const entry of artifactEntries) {
    findings.push(...checkSetParagraphs(entry.text, entry.file, artifactForPath(entry.file)));
  }
  if (lane === 'light') {
    findings.push(...checkBriefBody(files.brief ?? '', { file: 'brief.md', exists }));
    return findings;
  }
  const text = files.tasks ?? '';
  for (const start of taskSet.byLine.keys()) {
    const block = blockAt(text, start);
    findings.push(...checkTaskBlock(block.text, { file: 'tasks.md', startLine: block.start, exists }));
  }
  return findings;
}

function runAll(context) {
  const findings = [];
  for (const name of LANE_CHECKS[context.lane] ?? LANE_CHECKS.heavy) {
    if (PROJECT_LEVEL_CHECKS.includes(name)) {
      continue;
    }
    if (context.absentCheckers.has(name) || context.skipCheckers.has(name)) {
      continue;
    }
    // A declared lane runs an artifact's own frozen checker only when it declares that artifact;
    // an artifact the lane omits contributes nothing, and its absence is the lane's own verdict.
    if (context.laneArtifacts !== null && FRAME.includes(name) && !context.laneArtifacts.has(name)) {
      continue;
    }
    findings.push(...runOne(name, context));
  }
  return findings;
}

// The universal section checker over one custom `file` artifact. An absent artifact reports
// nothing here: the schema checker owns a required artifact's absence, and a second report of the
// same absence under every missing section would be noise.
function sectionFindings(context, artifact) {
  if (artifact === null || artifact.kind !== 'file' || artifact.sections.length === 0) {
    return [];
  }
  const text = readText(context.tree, join(context.dir, artifact.path));
  if (text === null) {
    return [];
  }
  return checkSections({
    id: artifact.id,
    file: artifact.path,
    kind: artifact.kind,
    sections: artifact.sections,
    text,
  });
}

// What a declared lane contributes beyond the frozen checker set: the specification's own lane
// verdicts (an unknown lane, a required artifact its frozen checker does not own) and the section
// checker of every custom artifact the lane declares.
function laneFindings(context) {
  const findings = [];
  // The specification's lane is resolved against the bundled fallback too, so a tree with no
  // `.speclevel/schema/` judges the bundled `heavy` and its review ledger instead of nothing. The
  // bundled bytes are never a source of findings: only the lane the specification resolved to is.
  const schemaFindings = context.laneObject === null
    // An unresolved lane is the one schema verdict the resolved lane object cannot carry.
    ? checkSchema({
      lanes: context.lanes,
      workflow: context.workflow,
      defaultWorkflow: context.defaultWorkflow,
    })
    : missingFindings({
      lane: context.laneObject,
      state: context.status,
      tree: context.tree,
      dir: context.dir,
    });
  for (const finding of schemaFindings) {
    if (SPEC_SCHEMA_CODES.includes(finding.code)) {
      findings.push(finding);
    }
  }
  if (context.laneObject !== null) {
    for (const artifact of context.laneObject.artifacts) {
      if (FRAME.includes(artifact.id)) {
        continue;
      }
      findings.push(...sectionFindings(context, artifact));
    }
  }
  return findings;
}

/**
 * Check one specification.
 *
 * `dir` is the specification directory relative to the tree root, `files` the
 * `readSpecFiles` result (read from `tree` when absent), `lifecycle` the status
 * discovery reported, `tree` the Tree port. `options.artifact` narrows the run to
 * one checker for `--file`/`--only`; `options.file` narrows a family checker to
 * one file; `options.all` disables the draft-and-archived skip;
 * `options.specNames` lets the lifecycle checker verify `superseded_by` against
 * the discovered specification names.
 *
 * Returns `{ spec, status, lane, validated, findings, tasks }`, where `tasks` is
 * the number of task lines the specification holds and `lane` is the lane the
 * run judged.
 */
export function checkSpec({ dir, files, lifecycle, tree, requirementNumbers, options = {} } = {}) {
  const specDir = dir === undefined || dir === null ? '' : String(dir);
  const opts = options !== null && typeof options === 'object' ? options : {};
  const port = tree === undefined || tree === null ? NULL_TREE : tree;
  const discovered = files !== null && files !== undefined && typeof files === 'object'
    ? files
    : readSpecFiles(port, specDir);

  // The lane is resolved once, from the primary artifact of the specification:
  // an absent or unknown `kind` reads as the heavy lane, and the kind checker is
  // what reports either; this module never throws on a malformed declaration.
  const { primary, declared, lane } = laneOfArtifacts(discovered);
  // The evidence mode the primary artifact declares: absent means `optional`, an unknown value is
  // read as `optional` and reported below, and `--strict` turns either mode's warnings into failures.
  const evidence = evidenceMode(primary.text);

  const status = typeof lifecycle === 'string'
    ? lifecycle
    : lifecycle !== null && lifecycle !== undefined
      && typeof lifecycle === 'object'
      && typeof lifecycle.status === 'string'
      ? lifecycle.status
      : specStatus(discovered);

  const artifact = typeof opts.artifact === 'string' ? opts.artifact : null;
  const lanes = Array.isArray(opts.lanes) ? opts.lanes : [];
  // The project's lanes win over the bundled lane of the same name; the bundled set is read for
  // resolution only, so a specification that names `heavy` is never "unknown" and no finding is
  // ever produced from the bundled bytes.
  const parsed = { ...parsedLanes(opts.bundledLanes), ...parsedLanes(lanes) };
  // The lane the specification selects: its `workflow` field, then the project's `defaultWorkflow`,
  // then the constant `heavy`. A bundled lane is a resolution fallback, never a source of findings
  // about its own bytes: only the artifact set of the lane the specification resolved to is judged.
  const workflow = declaredField(discovered.intent, 'workflow') ?? declaredField(primary.text, 'workflow');
  const resolved = resolveLane({
    workflow,
    defaultWorkflow: typeof opts.defaultWorkflow === 'string' ? opts.defaultWorkflow : undefined,
    files: parsed,
  });
  // The lane the specification is actually in: an explicit selection wins, and the constant `heavy`
  // default yields to the lane the `kind` above already resolved, so a light unit is judged against
  // the artifact set the run itself selected rather than the heavy review ledger.
  const laneObject = resolved.source === 'default' ? parsed[lane] ?? resolved.lane : resolved.lane;
  const custom = artifact !== null && !Object.hasOwn(CHECKER_BY_ARTIFACT, artifact)
    ? customArtifact(artifact, laneObject, parsed)
    : null;
  if (artifact !== null && !Object.hasOwn(CHECKER_BY_ARTIFACT, artifact) && custom === null) {
    throw new Error(`unknown artifact: ${artifact}`);
  }

  const taskSet = parseTasks(discovered.tasks ?? '');
  const tasks = taskSet.order.length;
  const validated = artifact !== null || opts.all === true || !SKIPPED_STATUSES.has(status);

  if (!validated) {
    return { spec: specDir, status, lane, validated: false, findings: [], tasks };
  }

  const contractEntries = markdownEntries(port, specDir, 'contracts');
  const amendmentEntries = markdownEntries(port, specDir, 'amendments');
  const rejectedEntries = markdownEntries(port, specDir, 'amendments/rejected');
  const deviationsText = readText(port, `${specDir}/deviations.md`);
  const retroText = readText(port, `${specDir}/retro.md`);
  const structureText = readText(port, `${specDir}/contracts/spec-format.md`);
  const principlesText = readText(port, 'principles.md');
  const graph = parseGraph(discovered.tasks ?? '');
  const requirements = Array.isArray(requirementNumbers)
    ? requirementNumbers.map(String)
    : lane === 'light'
      // The requirement set of a light plan is the brief's acceptance items: a task block's
      // `_Requirements:` resolves against the file the lane actually carries.
      ? parseBrief(discovered.brief ?? '').model.acceptance.map((item) => item.id)
      : parseRequirements(discovered.intent ?? '').requirements.map((requirement) => requirement.number);

  const file = typeof opts.file === 'string' ? opts.file : null;
  const reader = typeof opts.readEvidence === 'function'
    ? opts.readEvidence
    : (number) => readEvidenceFile(opts.specPath === undefined ? specDir : opts.specPath, number);
  const modifiedPaths = modifiedPathsOf(taskSet, reader);

  // The lane facts the kind checker reads. `words` are the brief's behaviour and
  // acceptance tokens (empty on the heavy lane), and the evidence paths are
  // absent until a record proves them, never a zero that reads as a measurement.
  const present = {
    intent: typeof discovered.intent === 'string',
    architecture: typeof discovered.architecture === 'string',
    contracts: contractEntries.length,
    tasks: typeof discovered.tasks === 'string',
    grill: typeof discovered.grill === 'string',
    brief: typeof discovered.brief === 'string',
  };
  // The brief's behaviour and acceptance words come from `brief.js`, the brief
  // grammar's owner, so the lane checker and the merge gate match one set of
  // words (an empty list on the heavy lane).
  const words = lane === 'light' ? briefWords(discovered.brief) : [];
  const planPaths = planPathsOf(discovered.tasks);
  const facts = laneFacts({
    contracts: present.contracts,
    words,
    evidence: evidenceFacts(port, specDir, reader),
    ...(planPaths === null ? {} : { plan: { paths: planPaths } }),
  });
  const unit = String(specDir).split('/').pop() || String(specDir);
  const started = startedOf(primary.text);
  const laneArtifacts = laneObject === null
    ? null
    : new Set(laneObject.artifacts.map((entry) => entry.id));
  const kindFindings = checkKind({ declared, present, facts, file: primary.file, unit, started })
    // A declared lane owns its artifact set: the kind checker keeps the declaration verdicts and
    // the absence of an artifact the lane requires, but not the absence of one it omits.
    .filter((finding) => {
      const id = KIND_ARTIFACT_CODE[finding.code];
      return laneArtifacts === null || id === undefined || laneArtifacts.has(id);
    });

  const artifactEntries = [];
  const flat = [
    ['intent.md', discovered.intent],
    ['architecture.md', discovered.architecture],
    ['tasks.md', discovered.tasks],
    ['grill.md', discovered.grill],
    ['review.md', discovered.review],
    ['deviations.md', deviationsText],
    ['brief.md', discovered.brief],
  ];
  for (const [name, text] of flat) {
    const value = asText(text);
    if (value !== null) {
      artifactEntries.push({ file: name, text: value });
    }
  }
  artifactEntries.push(...contractEntries, ...amendmentEntries);

  const context = {
    dir: specDir,
    files: discovered,
    tree: port,
    taskSet,
    graph,
    requirements,
    contractEntries,
    amendmentEntries,
    rejectedEntries,
    deviationsText,
    retroText,
    structureText,
    principlesText,
    artifactEntries,
    readEvidence: reader,
    modifiedPaths,
    primary,
    // The `kind` the primary artifact declares, beside the lane it resolves to: the seam section
    // is demanded by the declaration, never by the lane a run falls back to.
    declared,
    // The evidence mode the primary artifact declares, read once for the checkers that follow it.
    evidence: evidence.mode,
    lane,
    status,
    unit,
    started,
    kindFindings,
    absentCheckers: absentCheckers(kindFindings),
    // The plan's checkers follow the plan: a light unit with no plan, or a declared lane that
    // omits the `tasks` artifact, runs none of the task family (one absence, one finding).
    skipCheckers: (lane === 'light' && !present.tasks) || (laneArtifacts !== null && !laneArtifacts.has('tasks'))
      ? new Set(TASK_FAMILY_CHECKS)
      : new Set(),
    laneObject,
    laneArtifacts,
    lanes,
    workflow,
    defaultWorkflow: typeof opts.defaultWorkflow === 'string' ? opts.defaultWorkflow : null,
    // The question log is a lane requirement, judged on the full run only: an incremental
    // `--only brief` run validates the brief's own grammar and not the artifact set of the lane.
    briefGrill: artifact === null ? present.grill : null,
    // The derived plan state the brief's own state line is compared with; absent when no plan was
    // measured, so the comparison never judges a unit the lane did not give a plan.
    planState: lane === 'light' && present.tasks ? planStateOf(taskSet.items) : null,
    contractFile: artifact === 'contracts' ? file : null,
    amendmentFile: artifact === 'amendments' ? file : null,
    specNames: Array.isArray(opts.specNames) ? opts.specNames : null,
    // The `--strict` switch, read by the one checker with a finding to escalate (`REVIEW_SELF_CLOSED`).
    strict: opts.strict === true,
    // The phase a proof is judged in: `check` (authoring, warning), `close` or `gate` (critical).
    phase: opts.phase === 'close' || opts.phase === 'gate' ? opts.phase : 'check',
    // Approval-time checks (finalize, close, gate) do not defer proofs an open task would write.
    requireProofs: opts.requireProofs === true || opts.phase === 'close' || opts.phase === 'gate',
  };

  let findings;
  const clarifyArtifact = lane === 'light' ? 'brief' : 'grill';
  if (artifact !== null) {
    findings = custom === null
      ? runOne(CHECKER_BY_ARTIFACT[artifact], context)
      : sectionFindings(context, custom);
    // A clarify stage run reads the marker in every artifact the loop scans that is in scope: an
    // artifact of an open stage, or one the author has touched. The caller supplies the scope
    // (`src/clarify-scope.js`); without it the whole run keeps the broad reading.
    if (artifact === clarifyArtifact && custom === null) {
      const scope = typeof opts.clarifyScope === 'function'
        ? opts.clarifyScope({ lane, primaryText: primary.text ?? '', files: discovered, contracts: contractEntries, unit })
        : null;
      findings.push(...checkClarifyMarkers(scope ?? { files: discovered, contracts: contractEntries }));
    }
  } else {
    findings = [...runAll(context), ...laneFindings(context)];
    findings.push(...checkClarifyMarkers({ files: discovered, contracts: contractEntries }));
    // The plan answers the project's own rule register: the Constitution Check is judged on the full
    // run, beside the tasks it belongs to, and only when both the register and the plan exist. An
    // incremental run stays one checker and one `subset`, so `--only=tasks` never grows this finding.
    // The lane decides how many rules the plan must answer: a light unit answers the marked rules.
    findings.push(...checkConstitution({
      tasks: discovered.tasks ?? '',
      file: 'tasks.md',
      principles: principlesText,
      lane,
    }));
    // A rule's `Scope:` is judged against the paths this specification's tasks name: a scope that
    // matches nothing is a rule filtered out of every task here, and a register whose rules carry no
    // scope, or a specification whose plan has no tasks, reports nothing.
    findings.push(...checkPrincipleScopes({
      principles: principlesText,
      tasks: taskSet.items,
      file: 'principles.md',
    }));
    // The exploration link is a property of the specification, judged on the full run only; an
    // incremental run stays one checker and one `subset`.
    findings.push(...checkExplore({
      tree: port,
      link: declaredField(discovered.intent, 'explore') ?? declaredField(primary.text, 'explore'),
    }));
    // The stage walk gates `start`: judged on the full run, and only when the specification is
    // ready to start (`approved`).
    findings.push(...checkStages({
      text: primary.text,
      file: primary.file,
      lane,
      status,
      slug: unit,
      stagesMode: typeof opts.stages === 'string' ? opts.stages : 'light',
    }));
    // The approval digest: judged on the full run over the specification's own content.
    findings.push(...checkApprovalDigest({
      dir: specDir,
      files: discovered,
      tree: port,
      contracts: contractEntries,
      unit,
    }));
  }

  // Every specification artifact this run read is judged for mojibake, whichever subset it named: a
  // reader cannot trust the bytes of a file a wrong code page has already corrupted.
  const scanEntries = [...artifactEntries];
  if (typeof retroText === 'string') {
    scanEntries.push({ file: 'retro.md', text: retroText });
  }
  for (const entry of rejectedEntries) {
    scanEntries.push(entry);
  }
  findings.push(...checkMojibake({ artifacts: scanEntries }));

  // The mode is a closed pair: a value that names neither is read as the default (optional) and
  // reported here, on the line that carries it, under the schema's own refusal code.
  if (evidence.value !== null && !EVIDENCE_MODES.includes(evidence.value)) {
    findings.push(makeFinding(
      'SCHEMA_INVALID',
      primary.file,
      evidence.line,
      `${primary.file} declares evidence: "${evidence.value}", which is not required or optional`,
    ));
  }

  const unique = [];
  const seenFindings = new Set();
  for (const finding of Array.isArray(findings) ? findings : []) {
    const key = [finding.code, finding.file, finding.line ?? '', finding.message].join('\u0000');
    if (!seenFindings.has(key)) {
      seenFindings.add(key);
      unique.push(finding);
    }
  }

  return {
    spec: specDir,
    status,
    lane,
    validated: true,
    findings: unique,
    tasks,
  };
}

function specEntry(tree, dir) {
  const files = readSpecFiles(tree, dir);
  return {
    name: String(dir).split('/').pop() ?? dir,
    dir,
    status: specStatus(files),
    empty: !isSpecDir(tree, dir),
    files,
  };
}

// The names a lifecycle reference resolves to: the whole specification root,
// discovered independently of the validated subset. A single-specification run
// (what `speclevel check <path>` does) must still resolve a sibling's name, or
// `superseded_by` would be judged against a list that cannot hold it and a valid
// specification would take a false critical. A root discovery cannot reach
// answers `null`, which keeps the checker at presence only rather than judging a
// partial list.
function specificationNames(tree, search) {
  try {
    if (!tree.isDir(normalizeSpecsDir(search))) {
      return null;
    }
    return discoverSpecs(tree, search).specs.map((spec) => spec.name);
  } catch {
    return null;
  }
}

/**
 * Check a project.
 *
 * `rootDir` is the project root the Tree port is rooted at, `specsDir` the root
 * that holds the specifications. `options.target` restricts the run to one
 * specification directory; `options.artifact` makes it an incremental run of one
 * checker over the target (or over every discovered specification when no target
 * is named); `options.all` validates drafts and archives too; `options.refs` adds
 * the reference scan; `options.specPathOf` maps a specification directory to the
 * filesystem path the evidence reader uses. `options.lanes` and `options.profiles`
 * are the project's own data files, each `{ file, text }`: the lane files are judged
 * once in `global[]` and select each specification's checkers, the profile files are
 * judged once in `global[]`, and a run that carries neither validates no data file
 * and produces no data finding. `options.bundledLanes` is the shipped lane set, used
 * only to resolve a lane a project does not declare itself.
 *
 * Returns `{ report, checked }`; `checked` is the report's own array.
 */
export function checkTree({ rootDir = '.', specsDir = 'specs', options = {} } = {}) {
  const opts = options !== null && typeof options === 'object' ? options : {};
  const tree = opts.tree === undefined || opts.tree === null ? createTree(rootDir) : opts.tree;
  const artifact = typeof opts.artifact === 'string' ? opts.artifact : null;

  const report = createReport(version());
  if (artifact !== null) {
    report.subset = artifact;
  }

  const target = typeof opts.target === 'string' && opts.target !== '' ? opts.target : null;
  const projectLevelOnly = artifact === 'principles';
  const search = typeof opts.search === 'string' && opts.search !== '' ? opts.search : specsDir;
  let specs;
  let specNames;
  if (target !== null) {
    const entry = specEntry(tree, target);
    specs = [entry];
    if (entry.empty) {
      addGlobalFindings(report, [
        makeFinding('SPEC_EMPTY', target, null, `directory "${target}" holds no specification artifacts`),
      ]);
    }
    // The validated set stays this one specification, but a `superseded_by`
    // reference resolves against the whole root, so the names come from
    // discovery rather than from `specs`.
    specNames = specificationNames(tree, search);
  } else {
    const discovered = discoverSpecs(tree, search);
    specs = discovered.specs;
    specNames = specs.map((spec) => spec.name);
    addGlobalFindings(report, discovered.findings);
  }

  // The project-level bucket. A plain run reports the outside-root scan, the
  // repository principles and, when asked, the source references; an incremental
  // run reports only its own artifact, so `principles` is the one project-level
  // checker it can name. The register's one warning is a project-level finding that
  // waits for approval, so the checker receives the states of the specifications
  // this run judged and says nothing before one of them is `approved`.
  const statuses = specs.map((spec) => spec.status);
  if (artifact === 'principles') {
    addGlobalFindings(report, checkPrinciples({ text: readText(tree, 'principles.md'), file: 'principles.md', tree, statuses, specsDir }));
  } else if (artifact === null) {
    addGlobalFindings(report, checkPrinciples({ text: readText(tree, 'principles.md'), file: 'principles.md', tree, statuses, specsDir }));
    // The installed surface is the project's, not one specification's: the files an install leaves in
    // the project root are judged once and land in the project-wide bucket (`contracts/cli.md`).
    addGlobalFindings(report, checkAssets({ tree }));
    // The lane and profile files describe the container, so their own grammar is judged once, in
    // the project-level bucket. A project that declares none reports nothing: the bundled set is a
    // resolution fallback, never a source of findings.
    if (Array.isArray(opts.lanes) && opts.lanes.length > 0) {
      addGlobalFindings(report, checkSchema({ lanes: opts.lanes }));
    }
    if (Array.isArray(opts.profiles) && opts.profiles.length > 0) {
      addGlobalFindings(report, checkProfiles({ profiles: opts.profiles }));
    }
    // The misplaced exploration scan is a property of the specification tree and runs once.
    addGlobalFindings(report, scanMisplacedExplore({ tree, specsDir: search }));
    // The ownership relation is the project's, not one specification's: a plain run compares every
    // admitted consumer, a targeted one only the pairs of the target it names, so a start is refused
    // by the declarations its own plan is missing and by no sibling's.
    addGlobalFindings(report, checkOwnership({ tree, specsDir: search, target }));
    if (opts.refs === true) {
      addGlobalFindings(report, checkRefs({ tree, specs }));
    }
  }

  const checked = [];
  if (!projectLevelOnly) {
    for (const spec of specs) {
      if (spec.empty === true) {
        continue;
      }
      const specPath = typeof opts.specPathOf === 'function' ? opts.specPathOf(spec.dir) : undefined;
      const result = checkSpec({
        dir: spec.dir,
        files: spec.files,
        lifecycle: spec.status,
        tree,
        options: {
          artifact,
          all: opts.all === true,
          file: opts.file,
          specPath,
          readEvidence: opts.readEvidence,
          specNames,
          lanes: opts.lanes,
          bundledLanes: opts.bundledLanes,
          defaultWorkflow: opts.defaultWorkflow,
          stages: opts.stages,
          strict: opts.strict === true,
          phase: opts.phase,
          requireProofs: opts.requireProofs === true,
          clarifyScope: opts.clarifyScope,
        },
      });
      addSpecResult(report, spec.dir, result.findings, {
        status: result.status,
        tasks: result.tasks,
        validated: result.validated,
      });
      // The lane is part of the report's shape, so `check` names what it judged.
      // `addSpecResult` owns the contracted keys; the lane is appended here.
      report.checked[report.checked.length - 1].lane = result.lane;
      checked.push(result);
    }
  }

  sortReport(report);
  return { report, checked };
}
