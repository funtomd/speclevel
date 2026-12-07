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
// outside the per-specification loop: `location` (an artifact outside the root)
// and `principles` (the rules at the repository root, whose mechanical checks
// walk the whole repository). Their findings belong to no specification and go
// to `report.global[]`. The reference scan joins them when `--refs` is asked for.

import { CATALOGUE, addGlobalFindings, addSpecResult, createReport, makeFinding, sortReport } from '../findings.js';
import { parseFrontmatter } from '../frontmatter.js';
import { parseTasks } from '../markers.js';
import { createTree } from '../tree.js';
import { version } from '../version.js';
import { read as readEvidenceFile } from '../evidence.js';

import { checkGraph, parseGraph } from './graph.js';
import { discoverSpecs, isSpecDir, normalizeSpecsDir, readSpecFiles } from './discover.js';
import { scanLocations } from './location.js';
import { checkRefs } from './refs.js';
import { checkPrinciples, parseRules } from './principles.js';
import { checkIntent, parseRequirements } from './intent.js';
import { countTotals, checkDerived } from './derived.js';
import { checkLifecycle } from './lifecycle.js';
import { checkArchitecture } from './architecture.js';
import { checkContracts } from './contracts.js';
import { checkTasks } from './tasks.js';
import { checkGrill } from './grill.js';
import { checkReview } from './review.js';
import { checkForward } from './forward.js';
import { checkEvidence } from './evidence.js';
import { checkStructure } from './structure.js';
import { checkAmendments } from './amendment.js';
import { checkDeviations } from './deviations.js';

// The order in which the checkers run. `refs` closes the list because its
// findings are project-level and land in `global[]` after every per-spec run.
export const CHECK_ORDER = Object.freeze([
  'lifecycle',
  'intent',
  'architecture',
  'contracts',
  'tasks',
  'graph',
  'grill',
  'review',
  'principles',
  'derived',
  'forward',
  'evidence',
  'structure',
  'amendment',
  'deviations',
  'refs',
]);

// The two checkers that judge the project rather than one specification.
export const PROJECT_LEVEL_CHECKS = Object.freeze(['principles', 'refs']);

// The artifact names the incremental mode may name with `--only`. Two artefacts
// disagree on the set: `specs/speclevel-mvp/contracts/cli.md` line 77 lists nine
// (`intent|architecture|contracts|tasks|graph|grill|principles|amendments|deviations`)
// while `specs/speclevel-mvp/intent.md` line 544 (Requirement 32.2) names only the
// first seven. The conflict is resolved in favour of the CLI contract: all nine are
// accepted, because the checker map below owns each one. `review` is in neither list
// and stays `E_USAGE`.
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
});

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

function statusOf(intent) {
  if (intent === null || intent === undefined) {
    return null;
  }
  const parsed = parseFrontmatter(intent);
  return parsed.ok && typeof parsed.fields.status === 'string' && parsed.fields.status !== ''
    ? parsed.fields.status
    : null;
}

function revisionOf(intent) {
  if (intent === null || intent === undefined) {
    return null;
  }
  const parsed = parseFrontmatter(intent);
  const raw = parsed.ok && typeof parsed.fields.revision === 'string' ? parsed.fields.revision.trim() : '';
  return /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : null;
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
  if (base === 'deviations.md') return 'deviations';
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
    deviationsText,
    structureText,
    principlesText,
    artifactEntries,
    readEvidence,
    specNames,
  } = context;

  switch (name) {
    case 'lifecycle':
      return checkLifecycle({ text: files.intent, specNames });
    case 'intent':
      return checkIntent({ text: files.intent });
    case 'architecture':
      return checkArchitecture({ text: files.architecture, tree, dir });
    case 'contracts':
      return checkContracts({
        files: context.contractFile === null
          ? contractEntries
          : contractEntries.filter((entry) => entry.file === context.contractFile),
      });
    case 'tasks':
      return checkTasks({ text: files.tasks ?? '', requirementNumbers: requirements, tasks: taskSet });
    case 'graph':
      return checkGraph({ text: files.tasks ?? '', tasks: taskSet });
    case 'grill':
      return checkGrill({ text: files.grill });
    case 'review':
      return checkReview({ text: files.review });
    case 'principles':
      return checkPrinciples({ text: principlesText, file: 'principles.md', tree });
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
    case 'forward':
      return checkForward({ text: files.tasks ?? '', tasks: taskSet, graph, tree });
    case 'evidence':
      return checkEvidence({ tasks: taskSet, tree, readEvidence, specDir: dir });
    case 'structure':
      return structureText === null ? [] : checkStructure({ files: artifactEntries, structure: structureText });
    case 'amendment':
      return checkAmendments({
        files: context.amendmentFile === null
          ? amendmentEntries
          : amendmentEntries.filter((entry) => entry.file === context.amendmentFile),
        currentRevision: revisionOf(files.intent),
        taskNumbers: new Set(taskSet.order.map(String)),
      });
    case 'deviations':
      return checkDeviations({ text: deviationsText, file: 'deviations.md' });
    case 'refs':
      // Project-level: the caller adds it to `global[]` when `--refs` is given.
      return [];
    default:
      throw new Error(`unknown checker in CHECK_ORDER: ${name}`);
  }
}

function runAll(context) {
  const findings = [];
  for (const name of CHECK_ORDER) {
    if (PROJECT_LEVEL_CHECKS.includes(name)) {
      continue;
    }
    findings.push(...runOne(name, context));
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
 * Returns `{ spec, status, validated, findings, tasks }`, where `tasks` is the
 * number of task lines the specification holds.
 */
export function checkSpec({ dir, files, lifecycle, tree, requirementNumbers, options = {} } = {}) {
  const specDir = dir === undefined || dir === null ? '' : String(dir);
  const opts = options !== null && typeof options === 'object' ? options : {};
  const port = tree === undefined || tree === null ? NULL_TREE : tree;
  const discovered = files !== null && files !== undefined && typeof files === 'object'
    ? files
    : readSpecFiles(port, specDir);

  const status = typeof lifecycle === 'string'
    ? lifecycle
    : lifecycle !== null && lifecycle !== undefined
      && typeof lifecycle === 'object'
      && typeof lifecycle.status === 'string'
      ? lifecycle.status
      : statusOf(discovered.intent);

  const artifact = typeof opts.artifact === 'string' ? opts.artifact : null;
  if (artifact !== null && !Object.hasOwn(CHECKER_BY_ARTIFACT, artifact)) {
    throw new Error(`unknown artifact: ${artifact}`);
  }

  const taskSet = parseTasks(discovered.tasks ?? '');
  const tasks = taskSet.order.length;
  const validated = artifact !== null || opts.all === true || !SKIPPED_STATUSES.has(status);

  if (!validated) {
    return { spec: specDir, status, validated: false, findings: [], tasks };
  }

  const contractEntries = markdownEntries(port, specDir, 'contracts');
  const amendmentEntries = markdownEntries(port, specDir, 'amendments');
  const deviationsText = readText(port, `${specDir}/deviations.md`);
  const structureText = readText(port, `${specDir}/contracts/spec-format.md`);
  const principlesText = readText(port, 'principles.md');
  const graph = parseGraph(discovered.tasks ?? '');
  const requirements = Array.isArray(requirementNumbers)
    ? requirementNumbers.map(String)
    : parseRequirements(discovered.intent ?? '').requirements.map((requirement) => requirement.number);

  const artifactEntries = [];
  const flat = [
    ['intent.md', discovered.intent],
    ['architecture.md', discovered.architecture],
    ['tasks.md', discovered.tasks],
    ['grill.md', discovered.grill],
    ['review.md', discovered.review],
    ['deviations.md', deviationsText],
  ];
  for (const [file, text] of flat) {
    const value = asText(text);
    if (value !== null) {
      artifactEntries.push({ file, text: value });
    }
  }
  artifactEntries.push(...contractEntries, ...amendmentEntries);

  const file = typeof opts.file === 'string' ? opts.file : null;
  const reader = typeof opts.readEvidence === 'function'
    ? opts.readEvidence
    : (number) => readEvidenceFile(opts.specPath === undefined ? specDir : opts.specPath, number);

  const context = {
    dir: specDir,
    files: discovered,
    tree: port,
    taskSet,
    graph,
    requirements,
    contractEntries,
    amendmentEntries,
    deviationsText,
    structureText,
    principlesText,
    artifactEntries,
    readEvidence: reader,
    contractFile: artifact === 'contracts' ? file : null,
    amendmentFile: artifact === 'amendments' ? file : null,
    specNames: Array.isArray(opts.specNames) ? opts.specNames : null,
  };

  const findings = artifact !== null ? runOne(CHECKER_BY_ARTIFACT[artifact], context) : runAll(context);

  return {
    spec: specDir,
    status,
    validated: true,
    findings: Array.isArray(findings) ? findings : [],
    tasks,
  };
}

function specEntry(tree, dir) {
  const files = readSpecFiles(tree, dir);
  return {
    name: String(dir).split('/').pop() ?? dir,
    dir,
    status: statusOf(files.intent),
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
 * filesystem path the evidence reader uses.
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
  // checker it can name.
  if (artifact === 'principles') {
    addGlobalFindings(report, checkPrinciples({ text: readText(tree, 'principles.md'), file: 'principles.md', tree }));
  } else if (artifact === null) {
    addGlobalFindings(report, scanLocations(tree, { specsDir }));
    addGlobalFindings(report, checkPrinciples({ text: readText(tree, 'principles.md'), file: 'principles.md', tree }));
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
        },
      });
      addSpecResult(report, spec.dir, result.findings, {
        status: result.status,
        tasks: result.tasks,
        validated: result.validated,
      });
      checked.push(result);
    }
  }

  sortReport(report);
  return { report, checked };
}
