// `speclevel check`: validate one specification or a whole project, gate a diff,
// or run one checker incrementally (`contracts/cli.md`, "### `speclevel check`").
//
// This command owns the disk: it reads the configuration, resolves the paths,
// builds the Tree port and writes the report. Every refusal it raises is the one
// the contract's error table names, and every exit code is decided here.
//
// A whole-specification run takes the `.run.json` lock of that one specification
// and announces its stage through `src/runstate.js`; a subset run, a gate and a
// project-wide run take no lock and write nothing.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CliError, EXIT_ERROR, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { clarifyScope } from '../clarify-scope.js';
import { substitute, templateText } from '../templates.js';
import { artifactForPath, checkTree, closeCheckFindings, specDirForFile, specLane, SUBSET_ARTIFACTS } from '../checker/index.js';
import { artifactOfStage, stageState, stagesOf } from '../stages.js';
import { discoverSpecs, isSpecDir, primaryArtifact, readSpecFiles } from '../checker/discover.js';
import { setFields } from '../frontmatter.js';
import { readText, writeAtomic } from '../fs-utils.js';
import { ALLOWED_PREFIXES, scanLocations } from '../checker/location.js';
import { checkGate } from '../checker/gate.js';
import { addGlobalFindings, addSpecResult, createReport, makeFinding, sortReport, summarize } from '../findings.js';
import { HISTORY_DIR, HISTORY_FILE, readHistory, specificationHash } from '../history.js';
import { renderJson } from '../render/json.js';
import { renderText } from '../render/text.js';
import { begin, end, readEvents, stage, watch } from '../runstate.js';
import { parseLane, FRAME } from '../schema.js';
import { createTree } from '../tree.js';
import { version } from '../version.js';
import { renderLine, specRow } from './list.js';

const BOOLEAN_FLAGS = new Set(['--all', '--refs', '--gate', '--watch', '--no-color', '--strict']);
const VALUE_FLAGS = new Set(['--specs-dir', '--fail-on', '--file', '--only', '--base', '--stage']);
const FAIL_ON = Object.freeze(['critical', 'warn', 'none']);

// The two data-file kinds, as the contract places them (`contracts/data-files.md`).
const LANE_DIR = '.speclevel/schema';
const PROFILE_DIR = '.speclevel/profiles';
const BUNDLED_LANES = fileURLToPath(new URL('../../assets/schema/', import.meta.url));

function usage(message) {
  return new CliError('E_USAGE', message, EXIT_ERROR);
}

function notFound(description) {
  return new CliError('E_NOT_FOUND', description, EXIT_ERROR);
}

// A bare token that names no directory under the root the run searches.
function specNotFound(description) {
  return new CliError('E_SPEC_NOT_FOUND', description, EXIT_ERROR);
}

function notDir(description) {
  return new CliError('E_NOT_DIR', description, EXIT_ERROR);
}

// Splits the command tokens into valued flags, boolean flags and positionals.
// `src/cli.js` has already refused an unknown flag and a missing value, so this
// pass only shapes what reached the command.
function parseArgs(argv) {
  const flags = Object.create(null);
  const positional = [];
  const tokens = Array.isArray(argv) ? argv.map(String) : [];

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token.startsWith('-') || token === '-') {
      positional.push(token);
      continue;
    }
    const equals = token.indexOf('=');
    const name = equals === -1 ? token : token.slice(0, equals);
    let value = equals === -1 ? undefined : token.slice(equals + 1);

    if (BOOLEAN_FLAGS.has(name)) {
      if (value !== undefined) {
        throw usage(`flag '${name}' takes no value`);
      }
      flags[name] = true;
      continue;
    }
    if (!VALUE_FLAGS.has(name)) {
      throw usage(`unknown flag '${name}'`);
    }
    if (value === undefined) {
      value = tokens[index + 1];
      if (value === undefined) {
        throw usage(`missing value for '${name}'`);
      }
      index += 1;
    }
    flags[name] = value;
  }

  return { flags, positional };
}

function toRel(rootDir, absolute) {
  return path.relative(path.resolve(rootDir), absolute).split(path.sep).join('/');
}

function isDirectory(absolute) {
  try {
    return statSync(absolute).isDirectory();
  } catch {
    return false;
  }
}

// A root that a value names, checked on disk. A missing root is `E_NOT_FOUND` and a
// file is `E_NOT_DIR`, exactly as the errors table states for `<path>` and `--specs-dir`
// (`contracts/cli.md`), so a value that names nothing on disk is a refusal and never a
// report about a tree the user did not name.
function requireRoot(rootDir, declared) {
  const absolute = path.resolve(rootDir, declared);
  if (!existsSync(absolute)) {
    throw notFound(`specification root "${declared}" does not exist`);
  }
  if (!isDirectory(absolute)) {
    throw notDir(`specification root "${declared}" is not a directory`);
  }
  return absolute;
}

// The specification root in force, checked on disk and rendered relative to the
// project root for the Tree port.
function resolveRoots(rootDir, flag) {
  const config = readConfig(rootDir);
  const declared = resolveSpecsDir({ flag, config });
  const absolute = requireRoot(rootDir, declared);
  const rel = toRel(rootDir, absolute);
  if (rel.startsWith('..')) {
    throw usage(`specification root "${declared}" must stay inside the project root`);
  }
  return rel;
}

// The absolute directory a positional path names. A file argument uses its
// directory, which is the contract's rule for `check <path>`.
function directoryOf(absolute) {
  if (isDirectory(absolute)) {
    return absolute;
  }
  if (!existsSync(absolute)) {
    throw notFound(`"${absolute}" does not exist`);
  }
  return path.dirname(absolute);
}

// A path the user names on purpose, judged against the one root a specification lives in. Discovery
// never leaves that root (`checker/location.js`), but a path pointed at directly is reported rather
// than ignored: another tool's `.opencode/specs`, `.kiro/specs` or `.claude/` tree holds
// specifications that are not ours, and `check .opencode/specs/a` says exactly that. Three paths stay
// legal outside the root: one under a root the format exempts — the worked example, the templates,
// the agent asset directories and the test fixtures — an ancestor of the root itself, and any path
// in a checkout that carries no root on disk at all, where the path is the only root a run has
// (`contracts/cli.md`, "`check <path>`: the root the path supplies").
function outsideRoot(rel, specsDir, projectRoot) {
  const root = String(specsDir ?? '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  if (root === '' || rel === root || rel.startsWith(`${root}/`)) {
    return false;
  }
  if (root.startsWith(`${rel}/`)) {
    return false;
  }
  if (ALLOWED_PREFIXES.some((prefix) => rel === prefix || rel.startsWith(`${prefix}/`))) {
    return false;
  }
  return isDirectory(path.resolve(projectRoot, root));
}

// The root a `<path>` supplies: an existing path is resolved first and decides where the run
// searches, so a checkout that carries the example and no configured `specs/` root is still
// checked (task 1's block: "`check <path>` resolves the root from an existing path instead of
// demanding the configured one"; amendment 001, decision 6). Three cases, in the contract's order:
//
//   1. the path names one specification -> that directory is the target;
//   2. the path names a project root that holds its own configured specifications
//      directory -> that directory becomes the tree root;
//   3. the path names the specifications directory, one of its ancestors, or a
//      container -> it is the search, under the project root.
//
// A path that does not exist stays `E_NOT_FOUND`, and a path outside the project
// root is refused the same way.
//
// `--specs-dir` is not consulted on a path run at all: the configured root "is demanded only by a
// run that has no `<path>` to resolve" (`contracts/cli.md`, "`check <path>`: the root the path
// supplies"), so a flag may be absent, or name nothing on disk, and the run behaves exactly as if
// it had not been given. Judging the flag against the path made `check specs --specs-dir specs`
// refuse a root that exists, and demanded the folder's own search from a run the path already
// supplies one for.
function resolvePathRoot(projectRoot, userPath) {
  const absolute = path.resolve(projectRoot, userPath);
  if (!existsSync(absolute)) {
    throw notFound(`"${userPath}" does not exist`);
  }
  const dirAbsolute = directoryOf(absolute);
  const rel = toRel(projectRoot, dirAbsolute);
  if (rel.startsWith('..')) {
    throw notFound(`"${userPath}" lies outside the project root`);
  }

  const tree = createTree(projectRoot);

  // 1. The path is one specification: it is the target, and the root configured by the project
  // the command was given still names the siblings a `superseded_by` reference resolves against. A
  // specification outside that root is reported rather than checked: it belongs to another tool or
  // to another project (`outsideRoot`).
  if (rel !== '' && rel !== '.' && isSpecDir(tree, rel)) {
    const specsDir = resolveSpecsDir({ config: readConfig(projectRoot) });
    if (outsideRoot(rel, specsDir, projectRoot)) {
      return { rootDir: projectRoot, specsDir, target: null, search: null, outside: rel };
    }
    return { rootDir: projectRoot, specsDir, target: rel, search: null };
  }

  // 2. The path is a project root of its own: it holds the directory its own config names, so the
  // run is rooted there and the report names `specs/<slug>` again. The configured root is that
  // project's, read from `.speclevel/config.json` at the path, never the caller's.
  if (rel !== '' && rel !== '.') {
    const pathSpecsDir = resolveSpecsDir({ config: readConfig(dirAbsolute) });
    if (isDirectory(path.resolve(dirAbsolute, pathSpecsDir))) {
      return { rootDir: dirAbsolute, specsDir: pathSpecsDir, target: null, search: pathSpecsDir };
    }
  }

  // 3. The path is a specs directory, an ancestor of it, or a container to
  // discover under. The project root stays the one the command was given. A path
  // that names the project root itself supplies no search of its own, so the run
  // demands the configured root exactly as a bare call does and answers
  // `E_NOT_FOUND` when nothing can be resolved (`contracts/cli.md`, the errors
  // table: the configured root is judged by a run that has no path to resolve).
  const specsDir = resolveSpecsDir({ config: readConfig(projectRoot) });
  if (rel === '' || rel === '.') {
    const configured = path.resolve(dirAbsolute, specsDir);
    if (!existsSync(configured)) {
      throw notFound(`specification root "${specsDir}" does not exist`);
    }
    if (!isDirectory(configured)) {
      throw notDir(`specification root "${specsDir}" is not a directory`);
    }
    return { rootDir: projectRoot, specsDir, target: null, search: specsDir };
  }
  // A container run keeps the project root and searches under the path. A container outside the
  // specification root is reported rather than searched: it is another directory of this project,
  // not a place specifications live (`outsideRoot`).
  if (outsideRoot(rel, specsDir, projectRoot)) {
    return { rootDir: projectRoot, specsDir, target: null, search: null, outside: rel };
  }
  return { rootDir: projectRoot, specsDir, target: null, search: rel };
}

// The positional's resolution, in the order `contracts/seams.md` states it: a path that exists
// keeps the base rule, a token carrying a separator that names nothing stays a path (`E_NOT_FOUND`,
// exactly as before), and a bare token that names nothing is retried as a name under the root the
// run searches — `--specs-dir` when the flag is given, the configured `specsDir` otherwise. The
// retry walks only a root that exists, so a missing root keeps the base `E_NOT_FOUND`.
function resolvePositional(projectRoot, userPath, specsDirFlag) {
  if (existsSync(path.resolve(projectRoot, userPath))) {
    return resolvePathRoot(projectRoot, userPath);
  }
  if (/[\\/]/.test(userPath)) {
    throw notFound(`"${userPath}" does not exist`);
  }
  const specsDir = resolveRoots(projectRoot, specsDirFlag);
  if (!isDirectory(path.join(projectRoot, specsDir, userPath))) {
    throw specNotFound(`no specification "${userPath}" under "${specsDir}"`);
  }
  return { rootDir: projectRoot, specsDir, target: `${specsDir}/${userPath}`, search: null };
}

// What a positional path points at: one specification, or a directory whose
// specifications are all checked.
function resolveTarget(rootDir, tree, userPath, specsDir) {
  const absolute = path.resolve(rootDir, userPath);
  const dirAbsolute = directoryOf(absolute);
  const rel = toRel(rootDir, dirAbsolute);
  if (rel.startsWith('..')) {
    throw notFound(`"${userPath}" lies outside the project root`);
  }
  if (rel === '' || rel === '.' || rel === specsDir) {
    return { kind: 'root', dir: specsDir };
  }
  if (tree.isDir(rel) && isSpecDir(tree, rel)) {
    return { kind: 'spec', dir: rel };
  }
  // An ancestor of the specification root means the whole project; any other
  // directory is a container to discover under.
  if (specsDir.startsWith(`${rel}/`)) {
    return { kind: 'root', dir: specsDir };
  }
  return { kind: 'root', dir: rel };
}

// The loop runs `check` after authoring, again after every fix round and once at close, so a count of
// runs can never be right and is not the question. The question is whether the pass had anything to
// read: two consecutive `check` entries of one specification carrying the same digest of its files
// means the second pass read exactly what the first one did and could not have found anything new.
//
// The finding for the specification this run checked, or null when the previous run of the verb read
// a different tree - or ran nowhere at all, which a project with no history, an old line without a
// digest and an unreadable directory all answer the same way.
function redundantCheckFinding(rootDir, target) {
  const hash = specificationHash(path.resolve(rootDir, target), rootDir);
  if (hash === null) {
    return null;
  }
  const spec = path.posix.basename(String(target));
  const previous = readHistory(rootDir)
    .filter((record) => record.verb === 'check' && record.spec === spec && record.hash !== null)
    .at(-1);
  if (previous === undefined || previous.hash !== hash) {
    return null;
  }
  const file = path.posix.join(HISTORY_DIR, HISTORY_FILE);
  return makeFinding(
    'RUN_REDUNDANT_CHECK',
    file,
    null,
    'check ran again with no specification file changed since the previous run; that pass could not find anything new',
  );
}

function exitForFindings(report, failOn) {
  if (failOn === 'none') {
    return EXIT_OK;
  }
  if (failOn === 'warn') {
    return report.summary.critical > 0 || report.summary.warn > 0 ? EXIT_FINDINGS : EXIT_OK;
  }
  return report.summary.critical > 0 ? EXIT_FINDINGS : EXIT_OK;
}

function printReport(report, json, out) {
  out(json ? `${renderJson(report)}\n` : `${renderText(report)}\n`);
}

// The one line `status <spec>` prints, so a `check` of one specification answers the state question
// itself instead of sending a caller back to the status verb.
function statusLineOf(rootDir, specsDir, tree, target) {
  if (target === null || target === undefined) {
    return null;
  }
  const wanted = path.resolve(rootDir, target);
  const spec = discoverSpecs(tree, specsDir).specs
    .find((entry) => entry.empty !== true && path.resolve(rootDir, entry.dir) === wanted);
  return spec === undefined ? null : renderLine(specRow(spec, rootDir));
}

function printStatusLine(rootDir, specsDir, tree, target, json, out) {
  if (json) {
    return;
  }
  const line = statusLineOf(rootDir, specsDir, tree, target);
  if (line !== null) {
    out(`${line}\n`);
  }
}

// One data file's text, or the empty text a grammar finding rests on: an unreadable file is a
// finding the run reports, never a reason for the run to stop.
function readDataFile(tree, file) {
  try {
    return tree.read(file);
  } catch {
    return '';
  }
}

// The project's own data files, read through the Tree port. The directory is the project's, so the
// findings name `.speclevel/...` relative to the project root; the bundled files are not read here,
// because the bundled set is a resolution fallback and never a source of findings.
function projectData(tree) {
  const files = (dir, extension) => {
    if (!tree.isDir(dir)) {
      return [];
    }
    return tree.list(dir)
      .filter((name) => name.endsWith(extension) && !tree.isDir(`${dir}/${name}`))
      .map((name) => ({ file: `${dir}/${name}`, text: readDataFile(tree, `${dir}/${name}`) }));
  };
  return { lanes: files(LANE_DIR, '.yaml'), profiles: files(PROFILE_DIR, '.json') };
}

// Every artifact id the project's lane files declare: the `--only` vocabulary is the frozen set
// plus these. A lane file that does not parse declares nothing, and its own finding says why.
function laneArtifactIds(lanes) {
  const ids = new Set();
  for (const entry of lanes) {
    const parsed = parseLane(entry.text, entry.file);
    if (parsed.ok) {
      for (const artifact of parsed.lane.artifacts) {
        ids.add(artifact.id);
      }
    }
  }
  return ids;
}

// The custom artifact id a declared lane places at `path` inside a specification directory, or
// null: `--file` infers a built-in artifact from its name, and a custom one from the lane that
// declares its path (`contracts/data-files.md`: `--file` behaves as `--only` does).
function customArtifactAt(lanes, path) {
  for (const entry of lanes) {
    const parsed = parseLane(entry.text, entry.file);
    if (!parsed.ok) {
      continue;
    }
    for (const artifact of parsed.lane.artifacts) {
      if (artifact.path === path && !FRAME.includes(artifact.id)) {
        return artifact.id;
      }
    }
  }
  return null;
}

// The bundled lanes, read for resolution only: a project file of the same name wins, and no finding
// is ever produced from these bytes. With no project data file at all, `heavy` is still a declared
// lane, so a specification that names it is not reported as selecting an unknown lane.
function bundledLanes() {
  let names;
  try {
    names = readdirSync(BUNDLED_LANES);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.endsWith('.yaml'))
    .sort()
    .map((name) => ({ file: `${LANE_DIR}/${name}`, text: readFileSync(path.join(BUNDLED_LANES, name), 'utf8') }));
}

/**
 * The project data a whole-tree run judges, read from disk: the lane and profile files the project
 * declares, the bundled lanes that resolve a name it does not declare, and the configured default
 * workflow. `check` and the `start` gate both build their `checkTree` options from this one answer,
 * so a specification whose lane falls back to `heavy` is resolved the same way by both — a tree with
 * no `.speclevel/` produces no lane finding rather than an unknown one.
 */
export function projectDataFor(rootDir, tree = createTree(rootDir)) {
  const data = projectData(tree);
  const config = readConfig(rootDir);
  return {
    lanes: data.lanes,
    profiles: data.profiles,
    bundledLanes: bundledLanes(),
    defaultWorkflow: config.defaultWorkflow,
    stages: config.stages,
  };
}

// A project-level finding that names a file of one specification (its plan's ownership pair, an empty
// directory, a misplaced exploration inside it) is that specification's own; the rest of the global
// bucket belongs to the project run and never refuses one specification's gate.
function globalOfSpec(globals, relative) {
  const base = String(relative).replace(/\\/g, '/').replace(/\/+$/, '');
  const prefix = `${base}/`;
  return globals.filter((finding) => {
    const file = String(finding.file ?? '').replace(/\\/g, '/');
    return file === base || file.startsWith(prefix);
  });
}

/**
 * The specification's own mechanical check, refused as `code` when it reports a blocking critical
 * finding. The project data is read here when the caller passes none, so a tree without
 * `.speclevel/` resolves a lane that falls back to `heavy` exactly as `check` does — every caller
 * is correct by construction rather than by remembering to pass the data.
 *
 * The close phase uses the shared close/check predicate (`closeCheckFindings`): an ignored
 * KIND_UNDERSTATED finding is returned to the caller for its output and never blocks the close.
 * Returns `{ ignored }`, the non-blocking critical findings of the close phase (empty elsewhere).
 */
const BLOCKING_PROOF_CODES = Object.freeze(new Set([
  'PROOF_REF_UNRESOLVED',
  'INTENT_CHECK_FILE_MISSING',
  'INTENT_CHECK_TEST_MISSING',
  'INTENT_CHECK_UNNAMED',
  'INTENT_CHECK_CMD_FILE_MISSING',
]));

export function assertCheckIsGreen({ rootDir, specsDir, spec, slug, command, code, data, phase, blockProofs = false, requireProofs = false }) {
  const { report } = checkTree({
    rootDir,
    specsDir,
    options: {
      target: spec.relative,
      specPathOf: (dir) => path.resolve(rootDir, dir),
      ...(phase === undefined ? {} : { phase }),
      ...(requireProofs ? { requireProofs: true } : {}),
      ...(data ?? projectDataFor(rootDir)),
    },
  });
  // A specification-scoped run judges that specification only; project-level findings (`report.global`)
  // stay on a project-scoped run (`check specs`), except those about this specification's own files.
  report.global = globalOfSpec(report.global, spec.relative);
  summarize(report);
  const findings = [
    ...report.checked.flatMap((entry) => entry.findings),
    ...report.global,
  ];
  const split = phase === 'close'
    ? closeCheckFindings(findings)
    : {
      blocking: findings.filter((finding) =>
        finding.severity === 'critical'
        || (blockProofs && BLOCKING_PROOF_CODES.has(finding.code))),
      ignored: [],
    };
  if (split.blocking.length === 0) {
    return {
      ignored: split.ignored,
      critical: report.summary.critical,
      warn: report.summary.warn,
      info: report.summary.info,
    };
  }
  const first = split.blocking[0];
  const where = first.line === null || first.line === undefined
    ? String(first.file)
    : `${first.file}:${first.line}`;
  const label = first.severity === 'critical' ? 'critical finding' : 'blocking proof finding';
  throw new CliError(
    code,
    `${command} ${slug}: check reports a ${label}: ${where} ${first.code}: ${first.message}`
      + ` · run: speclevel check ${spec.relative}`,
    EXIT_FINDINGS,
  );
}

// The clarify gate's scope for one project: the scaffold text `new` would write is the baseline the
// scope compares against, so a template nobody has opened is silent and an artifact the author has
// edited is judged. A missing template counts as touched (`src/clarify-scope.js`).
export function clarifyScopeFor(rootDir, specsDir) {
  return ({ lane, primaryText, files, contracts, unit }) => clarifyScope({
    lane,
    primaryText,
    files,
    contracts,
    unit,
    scaffold: (relative, slug) => {
      try {
        return substitute(templateText(rootDir, relative, specsDir), slug, new Date().toISOString().slice(0, 10));
      } catch {
        return null;
      }
    },
  });
}

// The incremental mode: one checker over one file or one artifact. It validates no data file, but
// the project's lane files still name the artifact vocabulary, so a custom id its lane declares runs
// the one section checker that owns it.
async function runSubset({ rootDir, specsDir, tree, only, file, positional, resolved, json, out, failOn, lanes, strict, stageName }) {
  let artifact = only;
  let target = null;
  let search = specsDir;
  let fileInSpec = null;

  if (file !== undefined) {
    const absolute = path.resolve(rootDir, file);
    if (!existsSync(absolute)) {
      throw notFound(`--file "${file}" does not exist`);
    }
    if (isDirectory(absolute)) {
      throw notDir(`--file "${file}" is a directory`);
    }
    const rel = toRel(rootDir, absolute);
    const dir = specDirForFile(rel);
    const inside = rel.slice(dir === '' ? 0 : dir.length + 1);
    // A built-in artifact is inferred from its name; a custom one from the lane that declares its
    // path, and only when the project declares it.
    const inferred = artifactForPath(rel) ?? customArtifactAt(lanes, inside);
    if (inferred === null) {
      throw usage(`--file "${rel}" names no specification artifact`);
    }
    if (artifact !== undefined && artifact !== inferred) {
      throw usage(`--only=${artifact} contradicts --file "${rel}", which is a ${inferred} file`);
    }
    artifact = inferred;
    if (artifact !== 'principles') {
      target = dir === '' ? null : dir;
      // A custom artifact's checker reads the path its lane declares, not the narrowed argument.
      fileInSpec = artifactForPath(rel) === null ? null : inside;
    }
  }

  if (target === null && artifact !== 'principles') {
    if (resolved !== null) {
      if (resolved.target !== null) {
        target = resolved.target;
      } else {
        search = resolved.search;
      }
    } else if (positional.length === 1) {
      const found = resolveTarget(rootDir, tree, positional[0], specsDir);
      if (found.kind === 'spec') {
        target = found.dir;
      } else {
        search = found.dir;
      }
    }
  }

  const options = {
    tree,
    artifact,
    all: true,
    target,
    search,
    file: fileInSpec === null ? undefined : fileInSpec,
    specPathOf: (dir) => path.resolve(rootDir, dir),
    lanes,
    strict,
    clarifyScope: clarifyScopeFor(rootDir, specsDir),
  };
  const { report } = checkTree({ rootDir, specsDir, options });
  printStatusLine(rootDir, specsDir, tree, target, json, out);
  printReport(report, json, out);
  if (stageName !== undefined && target !== null) {
    const critical = report.checked
      .flatMap((entry) => entry.findings)
      .concat(report.global)
      .filter((finding) => finding.severity === 'critical');
    if (critical.length === 0) {
      const primary = primaryArtifact(readSpecFiles(tree, target));
      const primaryPath = path.resolve(rootDir, target, primary.file);
      if (existsSync(primaryPath)) {
        const text = readText(primaryPath);
        if (stageState(text, stageName) !== 'human') {
          const date = new Date().toISOString().slice(0, 10);
          writeAtomic(primaryPath, setFields(text, { [`stage-${stageName}`]: 'agent', updated: date }));
          if (!json) {
            out(`stage ${stageName}: agent\n`);
          }
        }
      }
    }
  }
  return exitForFindings(report, failOn);
}

// The merge gate: the specifications a diff touched, judged by their own
// frontmatter. It ignores `--fail-on` and uses its own rule.
async function runGate({ rootDir, specsDir, base, json, out }) {
  const tree = createTree(rootDir);
  const { entries, findings, changed } = checkGate({ tree, base, specsDir });

  const report = createReport(version());
  for (const entry of entries) {
    addSpecResult(report, entry.dir, entry.findings, { status: entry.status, tasks: 0, validated: true });
    // The lane is part of the report's shape, so the gate names what it judged.
    // `addSpecResult` owns the contracted keys; the lane is appended here, from
    // the one function `checkSpec` resolves it with, exactly as `checkTree` does.
    report.checked[report.checked.length - 1].lane = specLane({ dir: entry.dir, tree });
  }
  sortReport(report);

  if (json) {
    out(`${renderJson(report)}\n`);
  } else {
    if (changed === 0) {
      out(`no changes against ${base}\n`);
    }
    for (const entry of entries) {
      out(`${entry.dir} ${entry.status === null ? 'null' : entry.status} blockers=${entry.blockers}\n`);
    }
    const { specs, critical, warn, info } = report.summary;
    out(`${specs} specs, ${critical} critical, ${warn} warn, ${info} info\n`);
  }

  // The gate fails on any finding it reports, its own critical ones included; `--strict` adds nothing
  // here, because the gate never runs the full check whose warnings `--strict` would escalate.
  return findings.length > 0 ? EXIT_FINDINGS : EXIT_OK;
}

async function runWatch({ rootDir, positional, json, out }) {
  if (positional.length !== 1) {
    throw usage('--watch needs exactly one specification');
  }
  const absolute = path.resolve(rootDir, positional[0]);
  if (!existsSync(absolute)) {
    throw notFound(`"${positional[0]}" does not exist`);
  }
  return await watch(directoryOf(absolute), { json, out });
}

// A whole-specification run: the lock, the stage pair and the report.
async function runOneSpecification({ rootDir, specsDir, tree, target, all, refs, json, out, failOn, argv, data, bundle, defaultWorkflow, strict }) {
  const specAbsolute = path.resolve(rootDir, target);
  let code = EXIT_ERROR;

  begin(specAbsolute, { command: 'check', args: argv.map(String) });

  try {
    const sink = json ? () => {} : out;
    const performed = await stage('mechanical', target, { specDir: specAbsolute, out: sink }, () => {
      const result = checkTree({
        rootDir,
        specsDir,
        options: {
          tree,
          all,
          refs,
          target,
          specPathOf: (dir) => path.resolve(rootDir, dir),
          lanes: data.lanes,
          profiles: data.profiles,
          bundledLanes: bundle,
          defaultWorkflow,
          stages: data.stages,
          strict,
        },
      });
      const findings = result.report.checked.flatMap((entry) => entry.findings);
      // A specification-scoped run reports findings about that specification only; project-level
      // findings stay on a project-scoped run (`check specs`), except those about its own files.
      result.report.global = globalOfSpec(result.report.global, target);
      summarize(result.report);
      return { ...result, findings };
    });
    if (json) {
      for (const event of readEvents(specAbsolute)) {
        out(`${JSON.stringify(event)}\n`);
      }
    }
    const { report } = performed;
    // The finding is a fact about the project's run record, not about the tree, so it is attached
    // here rather than by a checker: the history file is the artefact that holds the previous digest.
    const finding = redundantCheckFinding(rootDir, target);
    if (finding !== null) {
      const entry = report.checked.find((candidate) => candidate.spec === target);
      if (entry !== undefined) {
        entry.findings.push(finding);
        summarize(report);
      }
    }
    printStatusLine(rootDir, specsDir, tree, target, json, out);
    printReport(report, json, out);
    code = exitForFindings(report, failOn);
    return code;
  } catch (error) {
    code = error instanceof CliError ? error.exit : EXIT_ERROR;
    throw error;
  } finally {
    end(specAbsolute, { exitCode: code });
  }
}

/**
 * The command body. `globals` carries `{ dir, json }` from the boundary; the
 * optional `out` sink exists so a test can capture the report without touching
 * the process streams, and it defaults to stdout for the installed binary.
 */
export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const json = options.json === true;
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const rootDir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';

  const parsed = parseArgs(argv);
  const { flags } = parsed;
  const positional = parsed.positional;
  if (positional.length > 1) {
    throw usage('check takes at most one path');
  }

  const failOnFlag = flags['--fail-on'];
  if (failOnFlag !== undefined && !FAIL_ON.includes(failOnFlag)) {
    throw usage(`unknown --fail-on value "${failOnFlag}"`);
  }
  // `--strict` is the adoption switch: any warning fails the run, whatever `--fail-on` says. The
  // report itself keeps every finding's own level, so a CI log still shows which are warnings.
  const strict = flags['--strict'] === true;
  const failOn = strict ? 'warn' : (failOnFlag === undefined ? 'critical' : failOnFlag);

  let only = flags['--only'];
  const stageFlag = flags['--stage'];
  if (stageFlag !== undefined && only !== undefined) {
    throw usage('--stage and --only cannot be combined');
  }
  // `--only` is the frozen set plus any artifact id a declared lane defines; the lane files live in
  // the project root, so the vocabulary is judged after the root is resolved. The gate and the watcher
  // name no lane, so they keep the frozen set alone.
  const requireFrozenOnly = () => {
    if (only !== undefined && !SUBSET_ARTIFACTS.includes(only)) {
      throw usage(`--only accepts ${SUBSET_ARTIFACTS.join(', ')}`);
    }
  };

  if (flags['--watch'] === true) {
    requireFrozenOnly();
    resolveRoots(rootDir, flags['--specs-dir']);
    return runWatch({ rootDir, positional, json, out });
  }

  if (flags['--gate'] === true) {
    if (flags['--all'] === true) {
      throw usage('--gate cannot be combined with --all');
    }
    // A gate that cannot name the diff it judges used to compare the working tree with HEAD and pass
    // on an empty report: it judged nothing and reported success. It refuses instead.
    if (flags['--base'] === undefined || String(flags['--base']).trim() === '') {
      throw usage('--gate needs --base <ref>, the diff base it judges, for example --gate --base origin/main');
    }
    requireFrozenOnly();
    const gateSpecsDir = resolveRoots(rootDir, flags['--specs-dir']);
    return runGate({
      rootDir,
      specsDir: gateSpecsDir,
      base: flags['--base'],
      json,
      out,
    });
  }

  // A `<path>` that exists supplies the root; the configured root is demanded
  // only by a run that has no path to resolve (`contracts/cli.md`), and there
  // `--specs-dir` is not consulted at all.
  const pathRun = positional.length === 1;
  let effectiveRoot = rootDir;
  let specsDir;
  let resolvedPath = null;
  if (pathRun) {
    resolvedPath = resolvePositional(rootDir, positional[0], flags['--specs-dir']);
    effectiveRoot = resolvedPath.rootDir;
    specsDir = resolvedPath.specsDir;
  } else {
    specsDir = resolveRoots(rootDir, flags['--specs-dir']);
  }
  const tree = createTree(effectiveRoot);
  const data = projectDataFor(effectiveRoot, tree);
  const { bundledLanes: bundle, defaultWorkflow } = data;

  // `--stage <name>` narrows the run to the stage's own material by reusing the `--only=` machinery.
  if (stageFlag !== undefined) {
    if (flags['--gate'] === true || flags['--watch'] === true) {
      throw usage('--stage cannot be combined with --gate or --watch');
    }
    if (!pathRun || resolvedPath === null || resolvedPath.target === null) {
      throw usage('--stage needs exactly one specification');
    }
    const lane = specLane({ dir: resolvedPath.target, tree });
    const stages = stagesOf(lane);
    if (!stages.includes(stageFlag)) {
      throw usage(`unknown stage '${stageFlag}' for the ${lane} lane; expected ${stages.join(', ')}`);
    }
    only = artifactOfStage(lane, stageFlag);
  }

  // Any artifact id a *declared* lane defines: the bundled lanes are declared lanes too, so
  // `--only=review` is accepted in a tree that declares no lane file of its own.
  if (only !== undefined && !SUBSET_ARTIFACTS.includes(only) && !laneArtifactIds([...bundle, ...data.lanes]).has(only)) {
    throw usage(`--only accepts ${SUBSET_ARTIFACTS.join(', ')} or an artifact id a declared lane defines`);
  }

  // A path pointed at outside the specification root is reported, never checked and never ignored:
  // every artifact it holds is `SPEC_OUTSIDE_ROOT`, which is the same refusal the whole-tree sweep
  // used to produce — now only where a person asked for it (`outsideRoot`).
  if (resolvedPath !== null && typeof resolvedPath.outside === 'string') {
    const report = createReport(version());
    addGlobalFindings(report, scanLocations(tree, { specsDir, path: resolvedPath.outside }));
    printReport(report, json, out);
    return exitForFindings(report, failOn);
  }

  if (only !== undefined || flags['--file'] !== undefined) {
    return runSubset({
      rootDir: effectiveRoot,
      specsDir,
      tree,
      only,
      file: flags['--file'],
      positional: pathRun ? [] : positional,
      resolved: resolvedPath,
      json,
      out,
      failOn,
      lanes: data.lanes,
      strict,
      stageName: stageFlag,
    });
  }

  let target = resolvedPath === null ? null : resolvedPath.target;
  let search = resolvedPath === null ? specsDir : (resolvedPath.search ?? specsDir);

  const all = flags['--all'] === true;
  const refs = flags['--refs'] === true;

  if (target !== null) {
    return runOneSpecification({
      rootDir: effectiveRoot,
      specsDir,
      tree,
      target,
      all,
      refs,
      json,
      out,
      failOn,
      argv,
      data,
      bundle,
      defaultWorkflow,
      strict,
    });
  }

  const { report } = checkTree({
    rootDir,
    specsDir,
    options: {
      tree,
      all,
      refs,
      search,
      specPathOf: (dir) => path.resolve(effectiveRoot, dir),
      lanes: data.lanes,
      profiles: data.profiles,
      bundledLanes: bundle,
      defaultWorkflow,
      stages: data.stages,
      strict,
    },
  });
  printReport(report, json, out);
  return exitForFindings(report, failOn);
}
