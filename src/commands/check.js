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

import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

import { CliError, EXIT_ERROR, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { artifactForPath, checkTree, specDirForFile, specLane, SUBSET_ARTIFACTS } from '../checker/index.js';
import { isSpecDir } from '../checker/discover.js';
import { checkGate } from '../checker/gate.js';
import { addSpecResult, createReport, sortReport } from '../findings.js';
import { renderJson } from '../render/json.js';
import { renderText } from '../render/text.js';
import { begin, end, readEvents, stage, watch } from '../runstate.js';
import { createTree } from '../tree.js';
import { version } from '../version.js';

const BOOLEAN_FLAGS = new Set(['--all', '--refs', '--gate', '--watch', '--no-color']);
const VALUE_FLAGS = new Set(['--specs-dir', '--fail-on', '--file', '--only', '--base']);
const FAIL_ON = Object.freeze(['critical', 'warn', 'none']);

function usage(message) {
  return new CliError('E_USAGE', message, EXIT_ERROR);
}

function notFound(description) {
  return new CliError('E_NOT_FOUND', description, EXIT_ERROR);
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

// The specification root in force, checked on disk and rendered relative to the
// project root for the Tree port.
function resolveRoots(rootDir, flag) {
  const config = readConfig(rootDir);
  const declared = resolveSpecsDir({ flag, config });
  const absolute = path.resolve(rootDir, declared);
  if (!existsSync(absolute)) {
    throw notFound(`specification root "${declared}" does not exist`);
  }
  if (!isDirectory(absolute)) {
    throw notDir(`specification root "${declared}" is not a directory`);
  }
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

// The incremental mode: one checker over one file or one artifact.
async function runSubset({ rootDir, specsDir, tree, only, file, positional, json, out, failOn }) {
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
    const inferred = artifactForPath(rel);
    if (inferred === null) {
      throw usage(`--file "${rel}" names no specification artifact`);
    }
    if (artifact !== undefined && artifact !== inferred) {
      throw usage(`--only=${artifact} contradicts --file "${rel}", which is a ${inferred} file`);
    }
    artifact = inferred;
    if (artifact !== 'principles') {
      const dir = specDirForFile(rel);
      target = dir === '' ? null : dir;
      fileInSpec = rel.slice(dir === '' ? 0 : dir.length + 1);
    }
  }

  if (target === null && artifact !== 'principles' && positional.length === 1) {
    const resolved = resolveTarget(rootDir, tree, positional[0], specsDir);
    if (resolved.kind === 'spec') {
      target = resolved.dir;
    } else {
      search = resolved.dir;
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
  };
  const { report } = checkTree({ rootDir, specsDir, options });
  printReport(report, json, out);
  return exitForFindings(report, failOn);
}

// The merge gate: the specifications a diff touched, judged by their own
// frontmatter. It ignores `--fail-on` and uses its own rule.
async function runGate({ rootDir, specsDir, base, json, out }) {
  const tree = createTree(rootDir);
  const { entries, findings } = checkGate({ tree, base, specsDir });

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
    for (const entry of entries) {
      out(`${entry.dir} ${entry.status === null ? 'null' : entry.status} blockers=${entry.blockers}\n`);
    }
    const { specs, critical, warn, info } = report.summary;
    out(`${specs} specs, ${critical} critical, ${warn} warn, ${info} info\n`);
  }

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
async function runOneSpecification({ rootDir, specsDir, tree, target, all, refs, json, out, failOn, argv }) {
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
        },
      });
      const findings = [
        ...result.report.checked.flatMap((entry) => entry.findings),
        ...result.report.global,
      ];
      return { ...result, findings };
    });
    if (json) {
      for (const event of readEvents(specAbsolute)) {
        out(`${JSON.stringify(event)}\n`);
      }
    }
    const { report } = performed;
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

  const failOn = flags['--fail-on'] === undefined ? 'critical' : flags['--fail-on'];
  if (!FAIL_ON.includes(failOn)) {
    throw usage(`unknown --fail-on value "${failOn}"`);
  }

  const only = flags['--only'];
  if (only !== undefined && !SUBSET_ARTIFACTS.includes(only)) {
    throw usage(`--only accepts ${SUBSET_ARTIFACTS.join(', ')}`);
  }

  const specsDir = resolveRoots(rootDir, flags['--specs-dir']);
  const tree = createTree(rootDir);

  if (flags['--watch'] === true) {
    return runWatch({ rootDir, positional, json, out });
  }

  if (flags['--gate'] === true) {
    if (flags['--all'] === true) {
      throw usage('--gate cannot be combined with --all');
    }
    return runGate({ rootDir, specsDir, base: flags['--base'] === undefined ? 'HEAD' : flags['--base'], json, out });
  }

  if (only !== undefined || flags['--file'] !== undefined) {
    return runSubset({
      rootDir,
      specsDir,
      tree,
      only,
      file: flags['--file'],
      positional,
      json,
      out,
      failOn,
    });
  }

  let target = null;
  let search = specsDir;
  if (positional.length === 1) {
    const resolved = resolveTarget(rootDir, tree, positional[0], specsDir);
    if (resolved.kind === 'spec') {
      target = resolved.dir;
    } else {
      search = resolved.dir;
    }
  }

  const all = flags['--all'] === true;
  const refs = flags['--refs'] === true;

  if (target !== null) {
    return runOneSpecification({
      rootDir,
      specsDir,
      tree,
      target,
      all,
      refs,
      json,
      out,
      failOn,
      argv,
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
      specPathOf: (dir) => path.resolve(rootDir, dir),
    },
  });
  printReport(report, json, out);
  return exitForFindings(report, failOn);
}
