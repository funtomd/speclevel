// `raise` scaffolds the artifact of one change lane: a deviation entry, an amendment, or a whole
// specification that supersedes its source (Requirement 36).
//
// The lane is decided by `--kind` and by nothing else; who ran the command never decides where a
// change belongs. The two single-file lanes hand their artifact to `src/amend.js`, which owns the
// deviation entry, the amendment frontmatter and the next number, so this module only resolves the
// specification, decides the fields the caller gave and names the file. The scope-change lane is the
// one artifact `src/amend.js` refuses by design, because it is a whole specification rather than a
// scaffold of one file, so it is written here from `assets/templates/`.
//
// Every field the caller did not give stays a placeholder marker: the artifact is deliberately red
// under `check` until an author fills it, and `raise` never guesses a decision.

import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AMENDMENT_DIR,
  DEVIATIONS_FILE,
  LANES,
  parseDeviations,
  scaffold,
} from '../amend.js';
import { measureFacts } from '../checker/gate.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { isNonEmptyDir, readText, writeAtomic } from '../fs-utils.js';
import { parseFrontmatter, setFields } from '../frontmatter.js';
import { laneVerdict } from '../lanes.js';
import { assertValid } from '../schema.js';
import { createTree } from '../tree.js';
import { door, findVerb } from '../verbs.js';
import { NAME_PATTERN, PRIMARY_FILE, TEMPLATE_FILES, substitute, templateText } from './new.js';

const BUNDLED_TEMPLATES = fileURLToPath(new URL('../../assets/templates/', import.meta.url));

// The three artifact kinds the base `raise` scaffolds, plus the two lane kinds this surface adds.
// One verb, five values: `amend.js` still owns the three scaffolds, and the lane kinds write the
// `kind` field of the primary artifact instead of creating a file.
const RAISE_KINDS = Object.freeze([...LANES, 'heavy', 'light']);

// The artifacts that make a directory a specification, and the subdirectories that count as one when
// they hold a file — the discovery rule of contracts/spec-format.md, as `new` applies it.
const ARTIFACT_FILES = Object.freeze([
  'intent.md',
  'architecture.md',
  'tasks.md',
  'grill.md',
  'review.md',
  'deviations.md',
]);
const ARTIFACT_DIRS = Object.freeze(['contracts', 'amendments']);

// The six files a scope change writes, in the order they are written: the heavy lane's four from
// `new`'s own table, plus the deviation register and the one example contract.
const SCOPE_TEMPLATES = Object.freeze([
  ...TEMPLATE_FILES,
  'deviations.md',
  'contracts/example.md',
]);

function usage(description) {
  return new CliError('E_USAGE', description);
}

// This command's own flags. `--json` and `--dir` are lifted by the command boundary.
const VALUE_FLAGS = new Set(['--kind', '--title', '--task', '--evidence', '--affects', '--as']);

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }
    const equals = token.indexOf('=');
    const name = equals === -1 ? token : token.slice(0, equals);
    const inline = equals === -1 ? undefined : token.slice(equals + 1);
    if (!VALUE_FLAGS.has(name)) {
      throw usage(`unknown flag '${name}'`);
    }
    const value = inline === undefined ? argv[index + 1] : inline;
    if (value === undefined) {
      throw usage(`missing value for '${name}'`);
    }
    flags[name.slice(2)] = value;
    if (inline === undefined) {
      index += 1;
    }
  }
  return { positionals, flags };
}

function pickSpec(positionals) {
  if (positionals.length === 0) {
    throw usage('missing <spec>');
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  return positionals[0];
}

function holdsArtifact(target) {
  if (ARTIFACT_FILES.some((file) => existsSync(path.join(target, file)))) {
    return true;
  }
  return ARTIFACT_DIRS.some((directory) => isNonEmptyDir(path.join(target, directory)));
}

// An existing specification, or E_SPEC_NOT_FOUND. The slug is checked before a path is built, so a
// traversal attempt never reaches the filesystem.
function resolveSpec(projectRoot, specsDir, spec) {
  if (!NAME_PATTERN.test(spec)) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${spec}'`);
  }
  const specDir = path.resolve(projectRoot, specsDir, spec);
  if (!holdsArtifact(specDir)) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${spec}' under ${specsDir}`);
  }
  return specDir;
}

// The path a reader types: relative to the project root, always with `/` separators.
function display(file, projectRoot) {
  return path.relative(projectRoot, file).split(path.sep).join('/');
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

// The revision an amendment applies to: the specification's own, or null when intent.md carries
// none. A missing revision stays a placeholder in the amendment rather than being invented.
function revisionOf(specDir) {
  const file = path.join(specDir, 'intent.md');
  if (!existsSync(file)) {
    return null;
  }
  const parsed = parseFrontmatter(readText(file));
  if (!parsed.ok) {
    return null;
  }
  const raw = parsed.fields.revision;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
    return null;
  }
  return Number(raw);
}

// The next amendment number, three digits: one past the highest stem already in `amendments/`.
function nextAmendmentNumber(specDir) {
  const directory = path.join(specDir, AMENDMENT_DIR);
  let highest = 0;
  if (existsSync(directory)) {
    for (const name of readdirSync(directory)) {
      const match = /^(\d{3})-/.exec(name);
      if (match !== null) {
        highest = Math.max(highest, Number(match[1]));
      }
    }
  }
  return String(highest + 1).padStart(3, '0');
}

// The next deviation number: one past the highest `## D<N>` entry, and 1 when the file is absent.
function nextDeviationNumber(specDir) {
  const file = path.join(specDir, DEVIATIONS_FILE);
  if (!existsSync(file)) {
    return '1';
  }
  let highest = 0;
  for (const entry of parseDeviations(readText(file), DEVIATIONS_FILE)) {
    const number = Number(entry.id);
    if (Number.isFinite(number)) {
      highest = Math.max(highest, number);
    }
  }
  return String(highest + 1);
}

// The schema of the amendment payload declares all four keys, while the command may leave one at its
// placeholder. The filled keys are validated against that schema with a valid stand-in for each
// unfilled one; the stand-in is never written, and a placeholder path keeps the artifact red.
function assertAmendmentFields(fields) {
  assertValid('amendment', {
    status: 'draft',
    revision: 1,
    affects: ['1'],
    evidence: 'placeholder',
    ...fields,
  });
}

// The file-name slug of an amendment: lowercased, every run of non-alphanumerics folded to one `-`,
// and `amendment` when the title names nothing usable.
function slugFrom(title) {
  if (title === undefined) {
    return 'amendment';
  }
  const slug = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? 'amendment' : slug;
}

function splitAffects(raw) {
  if (raw === undefined) {
    return [];
  }
  return String(raw)
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}

// `--kind deviation`: one numbered entry appended to `deviations.md`. The entry has five fields and
// no title slot in the format contract, so `--title` is accepted and written nowhere.
function raiseDeviation(specDir, flags) {
  const fields = {};
  if (flags.task !== undefined) {
    fields.task = flags.task;
  }
  if (flags.evidence !== undefined) {
    fields.evidence = flags.evidence;
  }
  const id = nextDeviationNumber(specDir);
  const written = scaffold(specDir, { lane: 'deviation', id, fields });
  return written.path;
}

// `--kind amendment`: one numbered amendment file. A field the caller did not give stays a
// placeholder; an empty `affects` becomes the placeholder marker rather than an empty list, because
// an amendment without an affected id is not a decision the command may make.
function raiseAmendment(specDir, flags) {
  const fields = { status: 'draft' };
  const revision = revisionOf(specDir);
  if (revision !== null) {
    fields.revision = revision;
  }
  const affects = splitAffects(flags.affects);
  if (affects.length > 0) {
    fields.affects = affects;
  }
  if (flags.evidence !== undefined) {
    fields.evidence = flags.evidence;
  }
  assertAmendmentFields(fields);

  const id = nextAmendmentNumber(specDir);
  const written = scaffold(specDir, { lane: 'amendment', id, slug: slugFrom(flags.title), fields });
  return written.path;
}

// `--kind scope-change --as <name>`: a whole specification from the templates, then the source moves
// to `superseded` and names its replacement. This is the one lane `src/amend.js` refuses.
function raiseScopeChange(projectRoot, specsDir, specDir, flags) {
  if (flags.as === undefined) {
    throw usage('missing --as <name> for a scope change');
  }
  const target = flags.as;
  if (!NAME_PATTERN.test(target)) {
    throw new CliError('E_BAD_NAME', `'${target}' must match ${NAME_PATTERN.source}`);
  }
  const destination = path.resolve(projectRoot, specsDir, target);
  if (holdsArtifact(destination)) {
    throw new CliError(
      'E_SPEC_EXISTS',
      `${display(destination, projectRoot)} already holds a specification artifact`,
    );
  }

  const intentFile = path.join(specDir, 'intent.md');
  if (!existsSync(intentFile)) {
    throw new CliError('E_SPEC_NOT_FOUND', `${display(specDir, projectRoot)} holds no intent.md to supersede`);
  }

  const date = today();
  for (const relative of SCOPE_TEMPLATES) {
    const template = readText(path.join(BUNDLED_TEMPLATES, relative));
    writeAtomic(path.join(destination, relative), substitute(template, target, date));
  }

  writeAtomic(
    intentFile,
    setFields(readText(intentFile), {
      status: 'superseded',
      superseded_by: target,
      updated: date,
    }),
  );
  return destination;
}

// `--kind heavy` and `--kind light`: the lane field of the primary artifact. Raising to `heavy` is
// always allowed and writes the full heavy artifact set that `new --kind heavy` writes, preserving
// files the specification already has; raising to `light` is refused with `R_HEAVY_TRIGGER` while
// the specification's own facts fire a heavy trigger, because the lane cannot be lowered below
// what the files say. The door and the refusal line come from the table's own module, so the
// reason and the fixing verb are stated once.
//
// A light target reads its primary artifact as `brief.md`, and `check` answers `BRIEF_MISSING` for
// one that is absent. Writing `kind: light` into `intent.md` instead would name a primary artifact
// the lane cannot read, so the command refuses before it writes a single byte.
//
// `E_BRIEF_MISSING` is a row of the surface contract's own errors table, at exit 1, and the exit is
// passed explicitly below: it is not a member of `REFUSAL_CODES` in `src/exit.js`, which belongs to
// the base unit, and folding a surface code into that list is the base unit's amendment rather than
// a silent edit here (amendment 003, Notes). The reading of the code never depends on the list.
function scaffoldHeavy(projectRoot, specsDir, specDir, spec) {
  const date = today();
  for (const relative of TEMPLATE_FILES) {
    const file = path.join(specDir, relative);
    if (!existsSync(file)) {
      writeAtomic(file, substitute(templateText(projectRoot, relative, specsDir), spec, date));
    }
  }
  mkdirSync(path.join(specDir, 'contracts'), { recursive: true });
}

function raiseLane(projectRoot, specsDir, specDir, spec, kind) {
  const briefFile = path.join(specDir, PRIMARY_FILE.light);
  const intentFile = path.join(specDir, PRIMARY_FILE.heavy);
  if (kind === 'light' && !existsSync(briefFile)) {
    throw new CliError(
      'E_BRIEF_MISSING',
      `${display(specDir, projectRoot)} holds no ${PRIMARY_FILE.light}; write the brief first, then raise it to light`,
      EXIT_FINDINGS,
    );
  }
  const file = existsSync(briefFile)
    ? briefFile
    : existsSync(intentFile)
      ? intentFile
      : null;
  if (file === null) {
    throw new CliError('E_SPEC_NOT_FOUND', `${display(specDir, projectRoot)} holds no primary artifact`);
  }

  if (kind === 'light') {
    const row = findVerb('raise');
    const { facts } = measureFacts({ tree: createTree(projectRoot), dir: display(specDir, projectRoot) });
    const verdict = laneVerdict('light', facts);
    const refused = door(row, { kind, slug: spec, triggers: verdict.triggers });
    if (refused !== null) {
      throw new CliError(refused.code, `${refused.reason} \u00b7 run: ${refused.fix}`, EXIT_FINDINGS);
    }
  }

  if (kind === 'heavy') {
    scaffoldHeavy(projectRoot, specsDir, specDir, spec);
  }
  const targets = kind === 'heavy'
    ? [briefFile, intentFile].filter((target) => existsSync(target))
    : [file];
  for (const target of targets) {
    writeAtomic(target, setFields(readText(target), { kind, updated: today() }));
  }
  return file;
}

function emit(kind, file, projectRoot, json) {
  const shown = display(file, projectRoot);
  if (json) {
    process.stdout.write(`${JSON.stringify({ event: 'result', command: 'raise', kind, path: shown })}\n`);
    return;
  }
  process.stdout.write(`${shown}\n`);
}

export async function run(name, argv, globals) {
  const { positionals, flags } = parseArgs(argv);
  const spec = pickSpec(positionals);
  const kind = flags.kind;
  if (kind === undefined) {
    throw usage(`missing --kind; expected one of ${RAISE_KINDS.join(', ')}`);
  }
  if (!RAISE_KINDS.includes(kind)) {
    throw usage(`unknown --kind '${kind}'; expected one of ${RAISE_KINDS.join(', ')}`);
  }

  const projectRoot = path.resolve(globals.dir);
  const specsDir = resolveSpecsDir({ config: readConfig(globals.dir) });
  const specDir = resolveSpec(projectRoot, specsDir, spec);

  let written;
  if (kind === 'scope-change') {
    written = raiseScopeChange(projectRoot, specsDir, specDir, flags);
  } else if (kind === 'amendment') {
    written = raiseAmendment(specDir, flags);
  } else if (kind === 'heavy' || kind === 'light') {
    written = raiseLane(projectRoot, specsDir, specDir, spec, kind);
  } else {
    written = raiseDeviation(specDir, flags);
  }

  emit(kind, written, projectRoot, globals.json);
  return EXIT_OK;
}
