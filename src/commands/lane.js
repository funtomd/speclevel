// `speclevel lane <spec>`: the declared lane, the facts it was measured from, the
// triggers that fired and the verdict (Requirements 2.4, 2.5).
//
// A verdict is a result, not a fault, so the command exits 0 for every verdict —
// `understated` included (contracts/lanes.md, "The report"). The refusal belongs
// to `check`; a person asking for the facts must not be told that asking was
// wrong.
//
// The specification-time facts come from the specification directory (the number
// of contract files) and from the primary artifact (the behaviour and acceptance
// words of a light brief). A source that was not measured — the evidence records
// when none exist, the diff when no base ref was given — is reported as absent,
// never as a zero that reads as a measurement.

import { existsSync } from 'node:fs';
import path from 'node:path';

import { measureFacts } from '../checker/gate.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { read as readEvidence } from '../evidence.js';
import { CliError, EXIT_OK } from '../exit.js';
import { changedSince, resolveRef } from '../git.js';
import { laneVerdict } from '../lanes.js';
import { createTree } from '../tree.js';
import { NAME_PATTERN, holdsArtifact } from './new.js';

function usage(description) {
  return new CliError('E_USAGE', description);
}

// The positional name plus this command's own two flags; `--json` and `--dir` are
// lifted by the command boundary.
function parseArgs(argv) {
  const positionals = [];
  let specsDir;
  let base;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--specs-dir' || token === '--base') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usage(`missing value for '${token}'`);
      }
      if (token === '--specs-dir') specsDir = value;
      else base = value;
      index += 1;
    } else if (token.startsWith('--specs-dir=')) {
      specsDir = token.slice('--specs-dir='.length);
    } else if (token.startsWith('--base=')) {
      base = token.slice('--base='.length);
    } else if (token.startsWith('-') && token !== '-') {
      throw usage(`unknown flag '${token}'`);
    } else {
      positionals.push(token);
    }
  }
  return { positionals, specsDir, base };
}

function pickName(positionals) {
  if (positionals.length === 0) {
    throw usage('missing <spec>');
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  return positionals[0];
}

// `plan`, `raise` and `add` resolve a specification by the same rule: the slug
// must be one the CLI accepts, and the directory must hold an artifact. A light
// specification's only artifact is its brief, so that file is a specification too.
function resolveSpec(specsRoot, specName) {
  if (NAME_PATTERN.test(specName)) {
    const specDir = path.resolve(specsRoot, specName);
    if (existsSync(path.join(specDir, 'brief.md')) || holdsArtifact(specDir)) {
      return specDir;
    }
  }
  throw new CliError('E_SPEC_NOT_FOUND', `no specification directory matches '${specName}'`);
}

function relativePath(projectRoot, target) {
  return path.relative(projectRoot, target).split(path.sep).join('/');
}

// Every evidence record the claim family wrote: its `files` array is the path
// list of the tasks that actually ran. No record at all is an absent source, not
// an empty one.
function evidenceInput(tree, specDirRelative, specDirAbsolute) {
  const evidenceDir = `${specDirRelative}/evidence`;
  if (!tree.isDir(evidenceDir)) {
    return null;
  }
  let found = false;
  const paths = [];
  for (const name of tree.list(evidenceDir)) {
    const match = /^(\d+)\.json$/.exec(name);
    if (match === null) {
      continue;
    }
    const record = readEvidence(specDirAbsolute, match[1]);
    if (record === null) {
      continue;
    }
    found = true;
    // The full changed-path list when the record carries one; legacy records only have `files`.
    const touched = Array.isArray(record.commitPaths) ? record.commitPaths : record.files;
    paths.push(...touched);
  }
  return found ? { paths } : null;
}

// The diff facts of a base ref: every changed path is touched, and a path the
// working tree no longer holds is a deletion. An unresolvable ref is E_GIT at
// exit 2, because the diff cannot be read at all.
function diffInput(base, projectRoot) {
  if (resolveRef(base, projectRoot) === null) {
    throw new CliError('E_GIT', `git cannot resolve '${base}'`);
  }
  let changed;
  try {
    changed = changedSince(base, projectRoot);
  } catch (error) {
    throw new CliError('E_GIT', String(error?.message ?? error));
  }
  const deletions = [];
  for (const raw of changed) {
    const file = String(raw).replace(/\\/g, '/');
    if (!existsSync(path.resolve(projectRoot, file))) {
      deletions.push(file);
    }
  }
  return { paths: changed, deletions };
}

function plural(count, singular, pluralForm) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

// The sources that measured a path, in a stable order. The lane facts attribute a
// path both sources hold to the diff, so a mixed report names both.
function pathSources(facts) {
  const map = facts.sources !== null && typeof facts.sources === 'object' && facts.sources.paths !== null
    ? facts.sources.paths
    : {};
  const sources = new Set();
  for (const path of Array.isArray(facts.paths) ? facts.paths : []) {
    if (Object.prototype.hasOwnProperty.call(map, path)) {
      sources.add(map[path]);
    }
  }
  return [...sources].sort();
}

// The one line of the report that names every measured fact with its source:
// "no contract file, 2 paths (evidence)" (contracts/lanes.md, "The report").
function describeFacts(facts) {
  const parts = [];
  if (typeof facts.contracts === 'number') {
    parts.push(
      facts.contracts === 0 ? 'no contract file' : plural(facts.contracts, 'contract file', 'contract files'),
    );
  }
  if (Array.isArray(facts.paths)) {
    const sources = pathSources(facts);
    parts.push(`${plural(facts.paths.length, 'path', 'paths')}${sources.length > 0 ? ` (${sources.join(', ')})` : ''}`);
  }
  if (Array.isArray(facts.deletions)) {
    parts.push(`${plural(facts.deletions.length, 'deletion', 'deletions')} (diff)`);
  }
  if (Array.isArray(facts.words) && facts.words.length > 0) {
    parts.push(`${plural(facts.words.length, 'word', 'words')} (spec)`);
  }
  if (!Array.isArray(facts.paths) && !Array.isArray(facts.deletions)) {
    parts.push('work facts not measured');
  }
  return parts.length === 0 ? 'nothing measured' : parts.join(', ');
}

function describeTriggers(triggers) {
  if (triggers.length === 0) {
    return 'none';
  }
  return triggers.map((trigger) => `${trigger.id} (${trigger.fact})`).join(', ');
}

function reportText({ display, kind, facts, verdict }) {
  const verdictLine = verdict.understated
    ? `${verdict.verdict} (KIND_UNDERSTATED)`
    : verdict.verdict;
  return [
    `${display}: ${kind}`,
    `  facts: ${describeFacts(facts)}`,
    `  triggers: ${describeTriggers(verdict.triggers)}`,
    `  verdict: ${verdictLine}`,
  ].join('\n');
}

function reportJson({ specName, kind, facts, verdict }) {
  return {
    event: 'result',
    command: 'lane',
    spec: specName,
    kind,
    verdict: verdict.verdict,
    facts: {
      contracts: facts.contracts,
      paths: facts.paths,
      deletions: facts.deletions,
      words: facts.words,
      measured: facts.measured,
    },
    triggers: verdict.triggers,
  };
}

export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const { positionals, specsDir, base } = parseArgs(Array.isArray(argv) ? argv : []);
  const specName = pickName(positionals);

  const dir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';
  const json = options.json === true;
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);

  const config = readConfig(dir);
  const projectRoot = path.resolve(dir);
  const specsRoot = path.resolve(projectRoot, resolveSpecsDir({ flag: specsDir, config }));
  const specDir = resolveSpec(specsRoot, specName);
  const relDir = relativePath(projectRoot, specDir);

  const tree = createTree(projectRoot);
  const evidence = evidenceInput(tree, relDir, specDir);
  const diff = base === undefined ? undefined : diffInput(base, projectRoot);

  const measured = measureFacts({ tree, dir: relDir, evidence, diff });
  const primary = measured.primary;
  const kind = primary.declared === 'light' ? 'light' : 'heavy';
  const verdict = laneVerdict(kind, measured.facts);

  if (json) {
    out(`${JSON.stringify(reportJson({ specName, kind, facts: measured.facts, verdict }))}\n`);
  } else {
    out(`${reportText({ display: relDir, kind, facts: measured.facts, verdict })}\n`);
  }
  return EXIT_OK;
}
