// `review <slug>`: the door to the reviewing skill (contracts/review.md; Requirement 12.7 and
// 12.8 for the two kinds and the two refusals).
//
// The text round is a door: it checks its precondition and prints the line that names the gate
// command, `review <slug> · <artifact> · run /speclevel-review <slug>`. The round — its verdict and
// its blockers — is the skill's: `specs/speclevel-mvp/contracts/review.md` states that the skill is
// the only thing that may call a model. A verdict is a judgement, so the deterministic layer never
// invents one.
//
// The same verb records the round it judged: when the caller passes `--scope`, `review` copies the
// last round's fields into the frontmatter the merge gate reads — its verdict, its blockers, its
// reviewer and its date — and moves a `grilled` specification to `approved` only when that round is
// an approval with zero blockers. The command never writes the round itself; the agent wrote it, and
// `review` copies it, whether the verdict opened the gate or sent the work back. A ledger it cannot
// copy — no round, an out-of-order ledger, a round with no verdict or no date, a log no reader can
// make a round out of — is `E_REVIEW_NOT_RECORDED` and a non-zero exit, because a door line printed
// over an empty frontmatter reads as a recorded round. Without `--scope` the door keeps its one line
// when the ledger holds no round yet, and names `review <spec> --scope` when one exists that is not
// an approval, so the step that writes the frontmatter is never left to guesswork. `record` stays the
// explicit verb for a hand-written round. The state is judged on every path before anything is
// written: a recording round on a `draft` is `E_REVIEW_STATE`, because recording approves text and
// only the door may open a draft.
//
// The command names the agent rather than the skill on purpose: the gate is a separate agent in a
// child session, with no context of the author it judges, and that isolation is the whole point of
// the entry point. Every branch prints it, the closing round included, so no branch still promises a
// skill load (amendment 001 of the first specification, amendment 005 of `verb-surface`).
//
// The text round opens the gate, so it is the verb that moves a `draft` to `grilled` — the one write
// a text round makes — under the same grill lock `status <spec> grilled` applies; a status the
// lifecycle does not know is still refused. The round itself stays the skill's.
//
// The closing round is the other file the command writes, because `close` compares its `reviewer`
// with the claim family's identifier and no model can supply that: the command appends exactly one
// round, opened with its kind `close` and the reviewer the caller names, and the reviewing skill
// appends the verdict under that heading (contracts/review.md, "Append-only, and written by the
// reviewer"). A second closing round is refused — the finished work is judged once. A closing round
// written by the author himself is the one exception the tool records rather than refuses: with
// `--self-review --reason <why>` the round carries a `self-review` stamp beside its reviewer, and
// `close` accepts it only when it is asked for and repeats the same reason.
//
// The text round is the bare call and `--close` is its one kind flag, so a second `--close` is
// `E_REVIEW_KIND`; a text-kind flag is not a flag this row carries and answers the boundary's
// `E_USAGE`. The global `--json` prints the same result as one payload line, like every other verb: the
// artifact, the kind and, when a round was copied, the line the text form prints. A closing round of a
// specification whose status is neither `in-progress` nor `done` is `E_REVIEW_STATE`, because a
// closing review of work that never started, or that has already shipped, judges nothing.

import path from 'node:path';

import { discoverSpecs, primaryArtifact } from '../checker/discover.js';
import { parseRounds } from '../checker/review.js';
import { specificationScopePaths } from '../checker/record.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { parseFrontmatter } from '../frontmatter.js';
import { writeAtomic } from '../fs-utils.js';
import { createTree } from '../tree.js';
import { transition } from '../lifecycle.js';
import { consumeScope, lastRound, recordRound, scopePaths } from './record.js';
import { parseClosures } from './close.js';
import { assertGrillIsGreen } from './transition.js';

const SKILL = 'speclevel-review';
const REVIEW_FILE = 'review.md';
const BRIEF_FILE = 'brief.md';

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

// The refusal a `--scope` call raises when the ledger holds no round it can copy: nothing reaches the
// frontmatter, so the caller hears the reason instead of a door line it reads as a recording.
function notRecorded(slug, reason) {
  return refusal(
    'E_REVIEW_NOT_RECORDED',
    `review ${slug} --scope: no round could be recorded: ${reason}`,
    `speclevel review ${slug}`,
  );
}

// The facts both forms of the command report, so the text line and the payload cannot disagree.
function resultPayload(slug, kind, artifact) {
  return { event: 'result', command: 'review', name: slug, kind, artifact };
}

// The result in the form the caller asked for: the one line the text mode prints, or the one payload
// object.
function emitResult(out, json, payload, text) {
  out(json ? `${JSON.stringify(payload)}\n` : text);
}

// `--dir` is lifted by the command boundary; what remains here is the slug, this command's
// `--specs-dir`, its one kind flag `--close`, the `--scope` and `--agreed-by` a recording round
// copies, and the `--owner` a closing round records. The review row of `contracts/cli.md` carries
// those flags, so a text-kind flag is not one it accepts: the boundary answers `--text` with a usage
// error, and `--json` — which the boundary lifts for every verb — is refused below rather than
// silently ignored.
function parseArgs(argv) {
  const positionals = [];
  const scopeEntries = [];
  let scopeGiven = false;
  let specsDir;
  let owner;
  let agreedBy;
  let reason;
  let selfReview = false;
  let kind = null;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--reason') {
      const value = tokens[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--reason'");
      }
      reason = value;
      index += 1;
      continue;
    }
    if (token.startsWith('--reason=')) {
      reason = token.slice('--reason='.length);
      continue;
    }
    if (token === '--self-review') {
      selfReview = true;
      continue;
    }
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
    if (token === '--owner') {
      const value = tokens[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--owner'");
      }
      owner = value;
      index += 1;
      continue;
    }
    if (token.startsWith('--owner=')) {
      owner = token.slice('--owner='.length);
      continue;
    }
    if (token === '--scope' || token.startsWith('--scope=')) {
      scopeGiven = true;
      const { entries, last } = consumeScope(tokens, index, { allowEmpty: true });
      scopeEntries.push(...entries);
      index = last;
      continue;
    }
    if (token === '--agreed-by') {
      const value = tokens[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--agreed-by'");
      }
      agreedBy = value;
      index += 1;
      continue;
    }
    if (token.startsWith('--agreed-by=')) {
      agreedBy = token.slice('--agreed-by='.length);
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
  return { positionals, specsDir, owner, scope: scopeEntries.length > 0 ? scopeEntries : undefined, scopeGiven, agreedBy, kind: kind ?? KIND_TEXT, selfReview, reason };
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
function findSpec(tree, specsDir, specName) {
  const found = discoverSpecs(tree, specsDir).specs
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

// The refusal a recording round raises for a specification the review gate has not opened: a draft is
// not a reviewable text yet, and a round recorded on one would approve what no round could have read.
// Same code and shape as the closing kind's, so one state rule covers both acts.
function draftRefusal(slug) {
  return refusal(
    'E_REVIEW_STATE',
    `review ${slug}: the status is "draft", earlier than "grilled"`,
    `speclevel review ${slug}`,
  );
}

// The refusal the closing kind raises: the fixed verbs of contracts/lifecycle.md, with the one that
// can still move a specification forward when there is one.
function closingRefusal(slug, status) {
  const at = ordinalOf(status);
  const fix = at !== null && at < ordinalOf('in-progress')
    ? `speclevel start ${slug} --branch <branch>`
    : `speclevel status ${slug}`;
  const named = status === null ? 'not a lifecycle state' : `"${status}"`;
  return refusal(
    'E_REVIEW_STATE',
    `review ${slug} --close: the status is ${named}, not "in-progress" or "done"`,
    fix,
  );
}

// The refusal the text kind raises for a status that is no lifecycle state at all: `review` moves a
// draft to `grilled` itself, and a status later than the gate needs no move.
function textRefusal(slug, status) {
  if (status === null) {
    return refusal('E_REVIEW_STATE', `review ${slug}: the primary artifact carries no lifecycle status`);
  }
  return refusal('E_REVIEW_STATE', `review ${slug}: the status is "${status}", not a lifecycle state`);
}

// `--owner` wins; otherwise the environment variable, the same rule the claim family applies, so
// the round's `reviewer` is an identifier `close` can compare with the evidence `owner`. An empty
// value at either level is absent.
function resolveReviewer(flag) {
  const fromEnv = typeof process.env.SPECLEVEL_OWNER === 'string' ? process.env.SPECLEVEL_OWNER.trim() : '';
  const fromFlag = typeof flag === 'string' ? flag.trim() : '';
  const reviewer = fromFlag !== '' ? fromFlag : fromEnv;
  if (reviewer === '') {
    throw new CliError('E_NO_OWNER', 'a closing round names its reviewer: pass --owner <name> or set SPECLEVEL_OWNER');
  }
  // The identifier lands on one field line of `review.md`; a line break would write a second field.
  if (/[\r\n]/.test(reviewer)) {
    throw usage("'--owner' and SPECLEVEL_OWNER name a reviewer on one line");
  }
  return reviewer;
}

// The closing round this command appends: the heading and the date the checker reads, then the
// fields the review contract owns for this kind. The verdict is not here — it is the reviewing
// skill's judgement, appended under this heading. A round written by the author himself carries the
// `self-review` stamp beside its reviewer, so `close` can accept it only when it is asked to.
function closingRoundText(number, date, reviewer, selfReview) {
  const lines = [
    `## Round ${number} \u2014 ${date} \u2014 ${SKILL}`,
    '',
    '- kind: close',
    `- reviewer: ${reviewer}`,
  ];
  if (selfReview !== null) {
    lines.push(`- self-review: ${selfReview}`);
  }
  lines.push('');
  return lines.join('\n');
}

// The last round of the ledger when it carries a judgement that is not an approval, or null: a door
// with no round prints its line, and a door over a round that asks for another pass names the verb
// that records it. `parseRounds` never throws, so a log this cannot read as a round keeps the door
// instead of turning it into the refusal `--scope` raises.
function unapprovedRound(reviewText) {
  const rounds = parseRounds(typeof reviewText === 'string' ? reviewText : '')
    .filter((candidate) =>
      !(typeof candidate.kind === 'string' && /^(stage|human|reopen):/.test(candidate.kind)));
  const round = rounds.length === 0 ? null : rounds[rounds.length - 1];
  if (round === null || round.verdict === null || round.verdict === 'APPROVED') {
    return null;
  }
  return round;
}

// The line the door prints over a round it did not record: the round it sees, and the command that
// writes it. `--scope` with no paths takes the specification's own scope, so no path is retyped.
function unapprovedLine(slug, round) {
  return `review ${slug} \u00b7 round ${round.number} \u00b7 verdict ${round.verdict}`
    + ` \u00b7 record it with speclevel review ${slug} --scope\n`;
}

// The reason `--self-review` carries: mandatory, non-empty, and on one line, because it lands on one
// field line of `review.md` and `close` compares it with its own `--reason`.
function selfReviewReason(reason) {
  const value = typeof reason === 'string' ? reason.trim() : '';
  if (value === '') {
    throw usage("'--self-review' needs --reason <why>: an empty reason cannot stand for the rule");
  }
  if (/[\r\n]/.test(value)) {
    throw usage("'--reason' names the self-review on one line");
  }
  return value;
}

// Append one block to a review log, leaving every existing byte where it was.
function appendRound(existing, block) {
  const text = typeof existing === 'string' ? existing : '';
  if (text.trim() === '') {
    return block;
  }
  return `${text.endsWith('\n') ? text : `${text}\n`}\n${block}`;
}

export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const json = options.json === true;
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const rootDir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';

  const { positionals, specsDir: specsDirFlag, owner, scope: scopeFlag, scopeGiven, agreedBy, kind, selfReview, reason } = parseArgs(argv);
  const specName = pickName(positionals);

  // `--scope` records a text round and `--close` opens the closing round; the two are different
  // acts, and a closing round writes no field of the specification, so a scope beside `--close`
  // would be dropped silently. It is refused instead, naming both flags.
  if (kind === KIND_CLOSE && scopeGiven) {
    throw usage("review takes one kind: '--close' and '--scope' cannot be combined");
  }
  // The self-review exception belongs to the closing round alone: a text round is never written by
  // this command, so the stamp has nothing to stand for there.
  if (kind !== KIND_CLOSE && (selfReview || reason !== undefined)) {
    throw usage("review takes '--self-review' and '--reason' with '--close'");
  }
  const selfReviewText = selfReview ? selfReviewReason(reason) : null;

  const config = readConfig(rootDir);
  const projectRoot = path.resolve(rootDir);
  const specsDir = resolveSpecsDir({ flag: specsDirFlag, config });
  const tree = createTree(projectRoot);
  const spec = findSpec(tree, specsDir, specName);

  const primary = primaryArtifact(spec.files);
  const artifact = `${spec.dir}/${primary.file}`;
  const parsed = parseFrontmatter(typeof primary.text === 'string' ? primary.text : '');
  const status = parsed.ok && typeof parsed.fields.status === 'string' && parsed.fields.status.trim() !== ''
    ? parsed.fields.status.trim()
    : null;

  // The state is judged before anything is written, whichever kind and flags were given: an artifact
  // whose block does not parse is refused on both paths, and a recording round needs a state the gate
  // has opened. The order is the point - the recording path used to run before this check and could
  // approve a draft no round had read.
  if (!parsed.ok) {
    throw refusal(
      'E_REVIEW_STATE',
      `review ${specName}: the primary artifact does not parse`,
      `speclevel check ${spec.dir}`,
    );
  }

  if (kind === KIND_CLOSE) {
    // The closing review judges finished work, so it opens while the work is under way and after
    // the last task moved the status to `done` — and not once the specification has been shipped.
    if (status !== 'in-progress' && status !== 'done') {
      throw closingRefusal(specName, status);
    }
    const reviewer = resolveReviewer(owner);
    const rounds = parseClosures(typeof spec.files.review === 'string' ? spec.files.review : '');
    const closing = rounds.find((round) => round.kind === 'close');
    if (closing !== undefined) {
      throw refusal(
        'E_REVIEW_STATE',
        `review ${specName} --close: ${REVIEW_FILE} already carries the closing round ${closing.number}`,
        `speclevel close ${specName}`,
      );
    }
    const number = rounds.reduce((highest, round) => Math.max(highest, round.number), 0) + 1;
    const date = new Date().toISOString().slice(0, 10);
    const reviewFile = path.resolve(projectRoot, spec.dir, REVIEW_FILE);
    writeAtomic(reviewFile, appendRound(spec.files.review, closingRoundText(number, date, reviewer, selfReviewText)));
  } else {
    if (ordinalOf(status) === null) {
      throw textRefusal(specName, status);
    }
    // `review` records its own round: when the caller passes the scope, the same verb copies the last
    // round into the fields the merge gate reads — the verdict, the blockers, the reviewer and the
    // date, approved or not — and moves a `grilled` specification to `approved` only when that round
    // is an approval with zero blockers. The command never writes the round itself — the agent wrote
    // it — and a round it cannot copy is a refusal, never a door line: the frontmatter stays empty, so
    // an exit 0 would report a recording that did not happen. A draft is refused here rather than
    // moved: a recorded round on a draft would open a gate no round was let through.
    if (scopeGiven) {
      if (status === 'draft') {
        throw draftRefusal(specName);
      }
      try {
        lastRound(typeof spec.files.review === 'string' ? spec.files.review : '');
      } catch (error) {
        if (error instanceof CliError) {
          throw notRecorded(specName, error.description);
        }
        throw error;
      }
      const scope = scopeFlag !== undefined
        ? scopePaths(scopeFlag)
        : specificationScopePaths({ dir: spec.dir, files: spec.files, tree });
      const line = recordRound({ projectRoot, tree, spec, specName, scope, agreedBy, verb: 'review' });
      emitResult(out, json, { ...resultPayload(specName, kind, artifact), record: line.trim() }, line);
      return EXIT_OK;
    }
    // The text gate opens at `grilled`, and review is the verb that opens it: a draft moves forward
    // here instead of being refused with a step the caller would only run to come back. The move is
    // the guard's own and the lock is the one `status <spec> grilled` applies, so a draft with a
    // critical grill is still refused rather than walked past.
    if (status === 'draft') {
      assertGrillIsGreen({
        spec: { absolute: path.resolve(projectRoot, spec.dir), relative: spec.dir },
        primary: { ...primary, light: primary.file === BRIEF_FILE },
        slug: specName,
        label: `review ${specName}`,
      });
      const moved = transition(primary.text, {
        target: TEXT_GATE_OPENS_AT,
        today: new Date().toISOString().slice(0, 10),
      });
      if (moved.changed) {
        writeAtomic(path.resolve(projectRoot, spec.dir, primary.file), moved.text);
      }
    }
    // A round the ledger already carries and the caller did not record is named in one line, with
    // the verb that writes it: a verdict of CHANGES REQUESTED is a step of the loop, not a closed
    // door, and the merge gate reads the fields only once they are copied.
    const pending = unapprovedRound(spec.files.review);
    if (pending !== null) {
      const fix = `speclevel review ${specName} --scope`;
      emitResult(
        out,
        json,
        {
          ...resultPayload(specName, kind, artifact),
          round: pending.number,
          verdict: pending.verdict,
          record: fix,
        },
        unapprovedLine(specName, pending),
      );
      return EXIT_OK;
    }
  }

  const typed = kind === KIND_CLOSE ? `${specName} --close` : specName;
  // One payload line with the same facts the text form prints: the artifact the gate reads and the
  // kind of round this call opens.
  emitResult(
    out,
    json,
    resultPayload(specName, kind, artifact),
    `review ${typed} \u00b7 ${artifact} \u00b7 run /speclevel-review ${specName}\n`,
  );
  return EXIT_OK;
}
