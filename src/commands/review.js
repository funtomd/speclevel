// `review <slug>`: the door to the reviewing skill (contracts/review.md; Requirement 12.7 and
// 12.8 for the two kinds and the two refusals).
//
// The verb is a door, not a writer. It checks the two preconditions the contract states and prints
// the line that names the skill: `review <slug> · <artifact> · load speclevel-review`, and with
// `--close` the same line for the closing round. The round itself — its verdict, its blockers, the
// reviewer identifier of a closing round and the three frontmatter fields of a text round — is the
// skill's: `specs/speclevel-mvp/contracts/review.md` states that the skill is the only thing that
// may call a model, and `contracts/review.md` says the writer is the reviewing flow `review
// <slug> --close` dispatches to. A verdict is a judgement, so the deterministic layer never
// invents one; the command writes no file at all.
//
// The text round is the bare call and `--close` is its one kind flag, so a second `--close` is
// `E_REVIEW_KIND`; a text-kind flag is not a flag this row carries and answers the boundary's
// `E_USAGE`, and so does `--json`, because the door prints one line and declares no payload. A
// closing round of a specification that is not `in-progress` is `E_REVIEW_STATE`, because a closing
// review of work that never started judges nothing.

import path from 'node:path';

import { discoverSpecs, primaryArtifact } from '../checker/discover.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { parseFrontmatter } from '../frontmatter.js';
import { createTree } from '../tree.js';

const SKILL = 'speclevel-review';

// The eight states of contracts/lifecycle.md, in ordinal order: the text gate opens at `grilled`
// and later. Declared here rather than imported from the payload layer, which owns the payload
// vocabulary and not the command's.
const LADDER = Object.freeze([
  'draft', 'grilled', 'approved', 'in-progress', 'done', 'shipped', 'archived', 'superseded',
]);
const TEXT_GATE_OPENS_AT = 'grilled';

const KIND_TEXT = 'text';
const KIND_CLOSE = 'close';

function usage(description) {
  return new CliError('E_USAGE', description);
}

function refusal(code, description, fix) {
  const suffix = fix === undefined ? '' : ` \u00b7 run: ${fix}`;
  return new CliError(code, `${description}${suffix}`, EXIT_FINDINGS);
}

// `--dir` is lifted by the command boundary; what remains here is the slug, this command's
// `--specs-dir` and its one kind flag, `--close`. The review row of `contracts/cli.md` carries only
// `--close`, so a text-kind flag or `--json` is not a flag it accepts: the boundary answers `--text`
// with a usage error, and `--json` — which the boundary lifts for every verb — is refused below
// rather than silently ignored.
function parseArgs(argv) {
  const positionals = [];
  let specsDir;
  let kind = null;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--specs-dir') {
      const value = tokens[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--specs-dir'");
      }
      specsDir = value;
      index += 1;
      continue;
    }
    if (token.startsWith('--specs-dir=')) {
      specsDir = token.slice('--specs-dir='.length);
      continue;
    }
    if (token === '--close') {
      if (kind !== null) {
        throw refusal('E_REVIEW_KIND', `review takes one kind, and '${token}' names a second`);
      }
      kind = KIND_CLOSE;
      continue;
    }
    if (token.startsWith('-') && token !== '-') {
      throw usage(`unknown flag '${token}'`);
    }
    positionals.push(token);
  }
  return { positionals, specsDir, kind: kind ?? KIND_TEXT };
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

// The specification, resolved through the one discovery `list` and `show` read.
function findSpec(projectRoot, specsDir, specName) {
  const found = discoverSpecs(createTree(projectRoot), specsDir).specs
    .find((spec) => !spec.empty && (spec.name === specName || spec.dir === specName));
  if (found === undefined) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${specName}'`);
  }
  return found;
}

function ordinalOf(state) {
  const index = LADDER.indexOf(state);
  return index === -1 ? null : index;
}

// The refusal the closing kind raises: the fixed verbs of contracts/lifecycle.md, with the one that
// can still move a specification forward when there is one.
function closingRefusal(slug, status) {
  const at = ordinalOf(status);
  const fix = at !== null && at < ordinalOf('in-progress')
    ? `speclevel start ${slug} --branch <branch>`
    : `speclevel status ${slug}`;
  const named = status === null ? 'not a lifecycle state' : `"${status}"`;
  return refusal('E_REVIEW_STATE', `review ${slug} --close: the status is ${named}, not "in-progress"`, fix);
}

// The refusal the text kind raises: `grilled` or later, and a primary artifact that parses.
function textRefusal(slug, status) {
  const named = status === null ? 'not a lifecycle state' : `"${status}"`;
  return refusal(
    'E_REVIEW_STATE',
    `review ${slug}: the status is ${named}, not "grilled" or later`,
    `speclevel status ${slug} ${TEXT_GATE_OPENS_AT}`,
  );
}

export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const rootDir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';

  // This verb is a door: it prints the one line that loads the reviewing skill and carries no
  // payload of its own. The row of `contracts/cli.md` therefore does not carry `--json`, and the
  // boundary lifts that global for every verb before the command sees it, so the refusal belongs
  // here: a flag the row does not accept is `E_USAGE` (`contracts/cli.md`, the error table).
  if (options.json === true) {
    throw usage("unknown flag '--json'");
  }

  const { positionals, specsDir: specsDirFlag, kind } = parseArgs(argv);
  const specName = pickName(positionals);

  const config = readConfig(rootDir);
  const projectRoot = path.resolve(rootDir);
  const specsDir = resolveSpecsDir({ flag: specsDirFlag, config });
  const spec = findSpec(projectRoot, specsDir, specName);

  const primary = primaryArtifact(spec.files);
  const artifact = `${spec.dir}/${primary.file}`;
  const parsed = parseFrontmatter(typeof primary.text === 'string' ? primary.text : '');
  const status = parsed.ok && typeof parsed.fields.status === 'string' && parsed.fields.status.trim() !== ''
    ? parsed.fields.status.trim()
    : null;

  if (kind === KIND_CLOSE) {
    if (status !== 'in-progress') {
      throw closingRefusal(specName, status);
    }
  } else {
    if (!parsed.ok) {
      throw refusal(
        'E_REVIEW_STATE',
        `review ${specName}: the primary artifact does not parse`,
        `speclevel check ${spec.dir}`,
      );
    }
    const at = ordinalOf(status);
    if (at === null || at < ordinalOf(TEXT_GATE_OPENS_AT)) {
      throw textRefusal(specName, status);
    }
  }

  const typed = kind === KIND_CLOSE ? `${specName} --close` : specName;
  out(`review ${typed} \u00b7 ${artifact} \u00b7 load ${SKILL}\n`);
  return EXIT_OK;
}
