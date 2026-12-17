// `finalize <spec> --agreed-by <id> --reviewer <name> --notes <text>`: the one-call clean round of an
// autonomous authoring pass. It replaces the hand-written `review.md` round, the stage walk
// (`stage <name> --agent`, `stage requirements --human`) and `review --scope` with one honest
// recording:
//
// - it refuses unless the tree is green (`check --all` reports no critical finding), so an approval
//   is never written over a red specification;
// - it appends one real text round to `review.md` (heading, date, reviewer, verdict and the check
//   line) and one human round per human-required stage, numbered after the existing ledger;
// - it writes the stage fields honestly for the lane (`agent` for an agent stage, `human` for a
//   human-required stage);
// - it records the round through the same `recordRound` the `record` and `review --scope` verbs use,
//   so the frontmatter carries `verdict`, `reviewed`, `blockers`, `reviewer`, `scope`, `status:
//   approved`, `agreed_by` and `agreed_at`;
// - a status at or past `approved` is refused: after approval nothing is re-authored, re-checked or
//   re-approved.
//
// The command calls no model and edits no specification text of its own.

import path from 'node:path';

import { discoverSpecs, primaryArtifact } from '../checker/discover.js';
import { parseRounds } from '../checker/review.js';
import { missingScopePaths, specificationScopePaths } from '../checker/record.js';
import { specLane } from '../checker/index.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { parseFrontmatter, setFields } from '../frontmatter.js';
import { writeAtomic } from '../fs-utils.js';
import { transition } from '../lifecycle.js';
import { requiredLevel, stageMode, stagesOf } from '../stages.js';
import { createTree } from '../tree.js';
import { assertCheckIsGreen, clarifyScopeFor, projectDataFor } from './check.js';
import { recordRound } from './record.js';
import { assertGrillIsGreen } from './transition.js';

const REVIEW_FILE = 'review.md';

function usage(description) {
  return new CliError('E_USAGE', description);
}

function refusal(code, description, fix) {
  const suffix = fix === undefined ? '' : ` \u00b7 run: ${fix}`;
  return new CliError(code, `${description}${suffix}`, EXIT_FINDINGS);
}

function parseArgs(argv) {
  const positionals = [];
  let specsDir;
  let agreedBy;
  let reviewer;
  let notes;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  const valued = new Map([
    ['--specs-dir', (value) => { specsDir = value; }],
    ['--agreed-by', (value) => { agreedBy = value; }],
    ['--reviewer', (value) => { reviewer = value; }],
    ['--notes', (value) => { notes = value; }],
  ]);
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const equals = token.indexOf('=');
    const name = token.startsWith('-') && equals !== -1 ? token.slice(0, equals) : token;
    if (valued.has(name)) {
      const value = equals !== -1 ? token.slice(equals + 1) : tokens[index + 1];
      if (value === undefined) {
        throw usage(`missing value for '${name}'`);
      }
      valued.get(name)(value);
      if (equals === -1) {
        index += 1;
      }
      continue;
    }
    if (token.startsWith('-') && token !== '-') {
      throw usage(`unknown flag '${token}'`);
    }
    positionals.push(token);
  }
  return { positionals, specsDir, agreedBy, reviewer, notes };
}

function oneLine(flag, value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '') {
    throw usage(`finalize needs ${flag} <value>: an anonymous approval or reason is not a record`);
  }
  if (/[\r\n]/.test(text)) {
    throw usage(`'${flag}' names its value on one line`);
  }
  return text;
}

function findSpec(tree, specsDir, specName) {
  const found = discoverSpecs(tree, specsDir).specs
    .find((spec) => !spec.empty && (spec.name === specName || spec.dir === specName));
  if (found === undefined) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${specName}'`);
  }
  return found;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function appendRound(existing, block) {
  const text = typeof existing === 'string' ? existing : '';
  if (text.trim() === '') {
    return block;
  }
  return `${text.endsWith('\n') ? text : `${text}\n`}\n${block}`;
}

function humanRoundText(number, date, stageName, note) {
  return [
    `## Round ${number} \u2014 ${date} \u2014 human`,
    '',
    `- kind: human:${stageName}`,
    `- note: ${note}`,
    '',
    '**Verdict: APPROVED** \u00b7 0 blockers',
    '',
  ].join('\n');
}

function textRoundText(number, date, reviewer, mode, specDir, notes, warn) {
  return [
    `## Round ${number} \u2014 ${date} \u2014 ${reviewer}`,
    '',
    '- kind: text',
    `- reviewer: ${reviewer}`,
    `- check: speclevel check ${specDir} --all \u00b7 0 critical \u00b7 ${warn} warn`,
    '',
    `**Verdict: APPROVED** \u00b7 mode ${mode} \u00b7 0 blockers`,
    '',
    `Check --all is green (0 critical, ${warn} warn); 0 blockers. ${notes}`,
    '',
  ].join('\n');
}

// Round numbers already spent in the ledger, after the same ordering check `record` applies: an
// out-of-order ledger cannot be extended honestly, so it is refused before anything is written.
function nextRoundNumber(reviewText) {
  const rounds = parseRounds(typeof reviewText === 'string' ? reviewText : '');
  let highest = 0;
  for (const round of rounds) {
    if (round.number <= highest) {
      throw refusal(
        'E_RECORD_NOT_LAST',
        `finalize: round ${round.number} follows round ${highest}, so the ledger is out of order`,
      );
    }
    highest = round.number;
  }
  return highest + 1;
}

export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const json = options.json === true;
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const rootDir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';

  const parsedArgs = parseArgs(argv);
  if (parsedArgs.positionals.length === 0) {
    throw usage('missing <spec>');
  }
  if (parsedArgs.positionals.length > 1) {
    throw usage(`unexpected argument '${parsedArgs.positionals[1]}'`);
  }
  const slug = parsedArgs.positionals[0];
  const agreedBy = oneLine('--agreed-by', parsedArgs.agreedBy);
  const reviewer = oneLine('--reviewer', parsedArgs.reviewer);
  const notes = oneLine('--notes', parsedArgs.notes);

  const config = readConfig(rootDir);
  const projectRoot = path.resolve(rootDir);
  const specsDir = resolveSpecsDir({ flag: parsedArgs.specsDir, config });
  const tree = createTree(projectRoot);
  const spec = findSpec(tree, specsDir, slug);
  const lane = specLane({ files: spec.files });
  const primary = primaryArtifact(spec.files);
  const original = typeof primary.text === 'string' ? primary.text : '';
  const parsedPrimary = parseFrontmatter(original);
  if (!parsedPrimary.ok) {
    throw refusal(
      'E_FINALIZE_STATE',
      `finalize ${slug}: the primary artifact does not parse`,
      `speclevel check ${spec.dir}`,
    );
  }
  const status = typeof parsedPrimary.fields.status === 'string' && parsedPrimary.fields.status.trim() !== ''
    ? parsedPrimary.fields.status.trim()
    : null;
  if (status !== 'draft' && status !== 'grilled') {
    throw refusal(
      'E_FINALIZE_STATE',
      `finalize ${slug}: the status is "${status ?? ''}"; only "draft" or "grilled" is finalizable`
        + (status === 'approved' || status === 'in-progress' || status === 'done' || status === 'shipped' || status === 'archived'
          ? ' \u00b7 STOP: after status approved never re-author, re-check or re-finalize'
          : ''),
    );
  }

  const date = today();
  let text = original;
  if (status === 'draft') {
    assertGrillIsGreen({
      spec: { absolute: path.resolve(projectRoot, spec.dir), relative: spec.dir },
      primary: { ...primary, light: primary.file === 'brief.md' },
      slug,
      label: `finalize ${slug}`,
    });
    const moved = transition(original, { target: 'grilled', today: date });
    if (moved.changed) {
      text = moved.text;
    }
  }

  // The approval is written only over a green tree: the same full check `start` runs, before a
  // single byte of the round or the stage fields lands.
  const check = assertCheckIsGreen({
    rootDir: projectRoot,
    specsDir,
    spec: { ...spec, relative: spec.dir },
    slug,
    command: 'finalize',
    code: 'E_FINALIZE_CHECK',
    // A closing-critical proof warning must not be accepted as a finalizable warning: finalize
    // refuses unresolved proof references that `close` would later reject.
    blockProofs: true,
    // `all: true` validates a draft too: without it the check skips a non-`--all` draft and would
    // record an approval over a red tree.
    data: {
      ...projectDataFor(projectRoot, tree),
      tree,
      all: true,
      clarifyScope: clarifyScopeFor(projectRoot, specsDir),
    },
  });
  const warn = Number.isInteger(check?.warn) ? check.warn : 0;

  const walkMode = stageMode(text, config.stages);
  const stages = stagesOf(lane);
  const reviewPath = path.resolve(projectRoot, spec.dir, REVIEW_FILE);
  const existingReview = typeof spec.files.review === 'string' ? spec.files.review : '';
  let number = nextRoundNumber(existingReview);

  // One real text round for the clean pass, then the human round per human-required stage, numbered
  // after it exactly as the stage walk appends them. The verdict line carries the lane as its mode.
  let review = appendRound(existingReview, textRoundText(number, date, reviewer, lane, spec.dir, notes, warn));
  const stagePatch = {};
  const humanStages = [];
  for (const stageName of stages) {
    const state = requiredLevel(stageName, walkMode) === 'human' ? 'human' : 'agent';
    stagePatch[`stage-${stageName}`] = state;
    if (state === 'human') {
      humanStages.push(stageName);
    }
  }
  for (const stageName of humanStages) {
    number += 1;
    review = appendRound(review, humanRoundText(number, date, stageName, notes));
  }

  const stageText = setFields(text, { ...stagePatch, updated: date });
  const primaryKey = primary.file === 'brief.md' ? 'brief' : 'intent';
  const updatedSpec = { ...spec, files: { ...spec.files, review, [primaryKey]: stageText } };
  const scope = specificationScopePaths({ dir: spec.dir, files: updatedSpec.files, tree });
  const missing = missingScopePaths({ dir: spec.dir, files: updatedSpec.files, tree, scope });
  if (missing.length > 0) {
    throw refusal(
      'E_RECORD_SCOPE_NARROW',
      `finalize ${slug}: the scope omits ${missing.length} path(s) the specification implies: ${missing.join(', ')}`,
    );
  }

  writeAtomic(reviewPath, review);
  const line = recordRound({
    projectRoot,
    tree,
    spec: updatedSpec,
    specName: slug,
    scope,
    agreedBy,
    verb: 'finalize',
  });

  const round = Number.parseInt(/round (\d+)/.exec(line)?.[1] ?? String(number), 10);
  if (json) {
    out(`${JSON.stringify({
      event: 'result',
      command: 'finalize',
      name: slug,
      round,
      reviewer,
      verdict: 'APPROVED',
      status: 'approved',
      warnings: warn,
      stages: stages.map((stageName) => ({ name: stageName, state: stagePatch[`stage-${stageName}`] })),
      files: [`${spec.dir}/${REVIEW_FILE}`, `${spec.dir}/${primary.file}`],
    })}\n`);
    return EXIT_OK;
  }
  out(
    `finalize ${slug} \u00b7 round ${round} \u00b7 verdict APPROVED \u00b7 reviewer ${reviewer}`
      + ` \u00b7 0 critical \u00b7 ${warn} warn \u00b7 status approved \u00b7 stages ${stages.length}`
      + ` \u00b7 ${spec.dir}/${REVIEW_FILE}, ${spec.dir}/${primary.file}\n`,
  );
  return EXIT_OK;
}
