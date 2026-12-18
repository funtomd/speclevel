// `record <slug> --scope <paths>`: the one writer of the fields the merge gate reads
// (`specs/schema-profiles-explore/contracts/record.md`).
//
// It copies the last review round instead of trusting a flag: the round number and the date come
// from the ledger's last `## Round <N> - <date> - <agent>` heading, the verdict from that round's
// `**Verdict: <V>**` line and the blocker count from the text after it. `--verdict APPROVED
// --blockers 0` against a round that reports three blockers is a record nobody could have produced
// by reading, so the command accepts no such flag and refuses a round it cannot copy faithfully.
//
// The write is one `setFields` call: `verdict`, `reviewed`, `reviewer`, `blockers` and `scope` join
// the frontmatter, `updated` moves to today, `status` moves to `approved` only from `grilled` — never
// from a state the work has already left behind — and every other byte of the primary artifact stays
// where it was. The checker's own comparison (`missingScopePaths`) runs after the state refusals and
// before that single write: the state a round is recorded from is the first fact the caller must
// satisfy (`R_NOT_GRILLED`, `E_RECORD_STATE`, `E_RECORD_NO_ATTESTATION`), so a caller wrong on both
// hears the state — one round instead of two — and a narrow scope is still `E_RECORD_SCOPE_NARROW`
// here, naming every missing path, instead of a `RECORD_SCOPE_NARROW` finding only a later
// `speclevel start` discovers. A move to `approved` carries the attestation the lifecycle contract
// demands — `--agreed-by` and the round's own date as `agreed_at` — and is judged by the same
// preconditions `status <spec> approved` applies, so a recorded approval is a valid one and `start`
// does not refuse it. Every refusal writes nothing and exits 2. The command never calls a model: it
// copies what a reviewer session wrote.

import path from 'node:path';

import { discoverSpecs, primaryArtifact } from '../checker/discover.js';
import { checkIntent } from '../checker/intent.js';
import { stateOrdinal } from '../checker/lifecycle.js';
import { missingScopePaths, normalizeScopeEntry } from '../checker/record.js';
import { parseRounds, REVIEW_VERDICTS } from '../checker/review.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_ERROR, EXIT_OK } from '../exit.js';
import { parseFrontmatter, setFields } from '../frontmatter.js';
import { writeAtomic } from '../fs-utils.js';
import { specDigest } from '../spec-digest.js';
import { createTree } from '../tree.js';

const LEDGER = 'review.md';
const LEVEL_TWO = /^##(?:\s|$)/;
const VERDICT_TAIL = /^\*\*Verdict:.*?\*\*(.*)$/;

function usage(message) {
  return new CliError('E_USAGE', message, EXIT_ERROR);
}

// A refusal writes nothing, so it is a CliError with the contract's exit 2 and one sentence naming
// the fact that stopped it.
function refusal(code, description) {
  return new CliError(code, description, EXIT_ERROR);
}

// Collect the entries of one `--scope` flag at `index`: an inline `--scope=a,b` value, or every
// following token that is not a flag. PowerShell turns an unquoted comma list into separate argv
// entries (`--scope a.md b.md c.md`) and hands a quoted one over as a single token, so both are one
// honest spelling of the same set; `scopePaths` flattens each entry on commas and spaces.
// Returns the raw entries and the index of the last token consumed. Exported so `review` reads its
// scope by the same rule.
export function consumeScope(tokens, index, options = {}) {
  const allowEmpty = options !== null && typeof options === 'object' && options.allowEmpty === true;
  const token = String(tokens[index] ?? '');
  const equals = token.indexOf('=');
  if (equals !== -1) {
    const inline = token.slice(equals + 1);
    if (inline === '') {
      if (allowEmpty) {
        return { entries: [], last: index };
      }
      throw usage("missing value for '--scope'");
    }
    return { entries: [inline], last: index };
  }
  const entries = [];
  let cursor = index + 1;
  while (cursor < tokens.length && !String(tokens[cursor]).startsWith('-')) {
    entries.push(String(tokens[cursor]));
    cursor += 1;
  }
  if (entries.length === 0) {
    if (allowEmpty) {
      return { entries: [], last: index };
    }
    throw usage("missing value for '--scope'");
  }
  return { entries, last: cursor - 1 };
}

// The slug, `--scope`, the `--agreed-by` attestation and this command's `--specs-dir`. A flag the row
// does not carry is a usage error, and a missing value is one too. A repeated `--scope` accumulates,
// so `--scope a --scope b` and `--scope a b` and `--scope a,b` are one set.
function parseArgs(argv) {
  const positionals = [];
  const scopeEntries = [];
  let specsDir;
  let agreedBy;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const equals = token.indexOf('=');
    const name = token.startsWith('-') && equals !== -1 ? token.slice(0, equals) : token;
    if (name === '--scope') {
      const { entries, last } = consumeScope(tokens, index);
      scopeEntries.push(...entries);
      index = last;
      continue;
    }
    if (name === '--specs-dir' || name === '--agreed-by') {
      const inline = equals !== -1 ? token.slice(equals + 1) : undefined;
      const value = inline !== undefined ? inline : tokens[index + 1];
      if (value === undefined) {
        throw usage(`missing value for '${name}'`);
      }
      if (name === '--specs-dir') {
        specsDir = value;
      } else {
        agreedBy = value;
      }
      index += inline === undefined ? 1 : 0;
      continue;
    }
    if (token.startsWith('-') && token !== '-') {
      throw usage(`unknown flag '${token}'`);
    }
    positionals.push(token);
  }
  return { positionals, scope: scopeEntries.length > 0 ? scopeEntries : undefined, specsDir, agreedBy };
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

// The specification, resolved through the one discovery `review` and `list` read, against the same
// Tree port the scope comparison walks.
function findSpec(tree, specsDir, specName) {
  const found = discoverSpecs(tree, specsDir).specs
    .find((spec) => !spec.empty && (spec.name === specName || spec.dir === specName));
  if (found === undefined) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${specName}'`);
  }
  return found;
}

// The raw `--scope` entries, flattened: every entry may be a comma list or one path, and several
// entries are the same as one. A quoted entry is one path — the whitespace inside it belongs to the
// name, never the separator — so `"my spec/tasks.md"` survives a directory name that carries a
// space, while an unquoted entry is still split on commas and spaces and has its quotes stripped.
// The absent or empty value is its own refusal — `E_RECORD_NO_SCOPE`, the code the recording
// contract states for it — naming the flag rather than a missing path. A scope that is present but
// incomplete is `E_RECORD_SCOPE_NARROW` in the checker's comparison. The paths are normalised
// against the specification directory later, once it is known. Exported so the `review` verb reads
// its scope the same way.
export function scopePaths(value) {
  const raw = Array.isArray(value) ? value : [value];
  const paths = raw
    .flatMap((entry) => splitScopeEntry(entry))
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  if (paths.length === 0) {
    throw refusal(
      'E_RECORD_NO_SCOPE',
      'record: no --scope was given; pass --scope with the paths this round read, comma-separated',
    );
  }
  return paths;
}

// One `--scope` entry, split into its paths: a comma separates at the top level and inside a quoted
// list, and a space separates unquoted words only — a quoted span keeps its spaces as part of the
// name, so a directory called `my spec` survives as one path.
function splitScopeEntry(entry) {
  const paths = [];
  let current = '';
  let quote = null;
  const flush = () => {
    const text = current.trim();
    current = '';
    if (text !== '') {
      paths.push(text);
    }
  };
  for (const character of String(entry ?? '')) {
    if (quote !== null) {
      if (character === quote) {
        quote = null;
      } else if (character === ',') {
        flush();
      } else {
        current += character;
      }
    } else if (character === '"' || character === "'" || character === '`') {
      quote = character;
    } else if (character === ',') {
      flush();
    } else if (/\s/.test(character)) {
      if (current !== '') {
        flush();
      }
    } else {
      current += character;
    }
  }
  flush();
  return paths;
}

// The text after the verdict line of the round that starts at `line` (1-based), or null when the
// round carries no verdict line at all.
function verdictTail(text, line) {
  const lines = String(text ?? '').split('\n');
  for (let index = line; index < lines.length; index += 1) {
    const current = lines[index].replace(/\r$/, '');
    if (LEVEL_TWO.test(current)) {
      return null;
    }
    const match = VERDICT_TAIL.exec(current.trim());
    if (match !== null) {
      return match[1];
    }
  }
  return null;
}

// The blocker count that follows the verdict line: zero when the line carries none, and a refusal
// when it carries a count that is not a non-negative integer.
function blockerCount(tail) {
  if (tail === null) {
    return 0;
  }
  const match = /(\d+)\s+blockers?\b/.exec(tail);
  if (match !== null) {
    return Number.parseInt(match[1], 10);
  }
  if (/\bblockers?\b/.test(tail)) {
    throw refusal('E_RECORD_BAD_VERDICT', 'the blocker count after the verdict line is not a non-negative integer');
  }
  return 0;
}

// The last round of the ledger, read out of the ledger's own parser so the command and the checker
// cannot disagree about where a round starts or what its verdict is. `reviewer` is the agent the
// round's heading names, so the recorded fields can say who judged the text. Exported: `review --scope`
// asks the same question first, so a log it cannot copy is refused instead of printed over as a door.
export function lastRound(text) {
  const all = parseRounds(text);
  if (all.length === 0) {
    throw refusal('E_RECORD_NO_ROUND', `${LEDGER} carries no round to record`);
  }
  let previous = null;
  for (const round of all) {
    if (previous !== null && round.number <= previous.number) {
      throw refusal(
        'E_RECORD_NOT_LAST',
        `round ${round.number} follows round ${previous.number}, so the ledger is out of order and its last round is not the current one`,
      );
    }
    previous = round;
  }
  // Stage-walk rounds (`stage:`, `human:`, `reopen:`) live in the same ledger but carry no
  // specification verdict; the text gate copies the last ordinary review round.
  const rounds = all.filter((round) =>
    !(typeof round.kind === 'string' && /^(stage|human|reopen):/.test(round.kind)));
  if (rounds.length === 0) {
    throw refusal('E_RECORD_NO_ROUND', `${LEDGER} carries no round to record`);
  }
  const round = rounds[rounds.length - 1];
  if (round.date === null) {
    throw refusal('E_RECORD_BAD_VERDICT', `round ${round.number} heading carries no ISO date to copy`);
  }
  if (round.verdict === null || !REVIEW_VERDICTS.includes(round.verdict)) {
    const named = round.verdict === null ? 'no verdict line' : `a verdict outside the three: "${round.verdict}"`;
    throw refusal('E_RECORD_BAD_VERDICT', `round ${round.number} carries ${named}`);
  }
  const blockers = blockerCount(verdictTail(text, round.line));
  if (round.verdict === 'APPROVED' && blockers > 0) {
    throw refusal(
      'E_RECORD_CONTRADICTION',
      `round ${round.number} says APPROVED while its own verdict line reports ${blockers} blocker(s)`,
    );
  }
  // The reviewer is the agent the round's own heading names. A heading without one is a round the
  // review checker reports `REVIEW_ROUND_INCOMPLETE` for, so the field is copied when it is there and
  // left out when it is not.
  return {
    number: round.number,
    date: round.date,
    verdict: round.verdict,
    blockers,
    reviewer: round.agent,
    mechanical: round.mechanical === true,
  };
}

// The status the primary artifact carries, or null when its block cannot be read. The approval move
// is judged from it, so a block that names no state is a state no move may leave.
function currentStatus(text) {
  const parsed = parseFrontmatter(typeof text === 'string' ? text : '');
  return parsed.ok && typeof parsed.fields.status === 'string' ? parsed.fields.status : null;
}

// The fields a recorded approval adds, judged before anything is written (`contracts/lifecycle.md`,
// "The attestation" and "The review lock"): `grilled` is the only state a round moves, and only with
// the attestor `status <spec> approved` demands. `agreed_at` is the approving round's own date, so the
// record and its date can never disagree. A status at or past `approved` has already been approved, so
// a round recorded under work in flight writes its fields and leaves the state alone: rewinding
// `in-progress` to `approved` is what made `review --close` refuse the work it had just reviewed.
function approvalFields({ specName, status, agreedBy, round, verb = 'record' }) {
  if (status === 'draft') {
    throw refusal(
      'R_NOT_GRILLED',
      `${verb} ${specName}: the status is "draft", earlier than "grilled"`,
    );
  }
  if (stateOrdinal(status) === null) {
    throw refusal(
      'E_RECORD_STATE',
      `${verb} ${specName}: the status is "${status ?? ''}", not one of the lifecycle states`,
    );
  }
  if (status !== 'grilled') {
    return {};
  }
  const identity = typeof agreedBy === 'string' ? agreedBy.trim() : '';
  if (identity === '') {
    throw refusal(
      'E_RECORD_NO_ATTESTATION',
      `${verb} ${specName}: an approval records its attestor; pass --agreed-by <identity>`,
    );
  }
  return { status: 'approved', agreed_by: identity, agreed_at: round.date };
}

const APPROVAL_PROOF_CODES = new Set([
  'PROOF_REF_UNRESOLVED',
  'INTENT_CHECK_FILE_MISSING',
  'INTENT_CHECK_TEST_MISSING',
  'INTENT_CHECK_CMD_FILE_MISSING',
]);

// Every proof a criterion names must resolve at approval time: no open-task deferral and no
// command whose local script does not exist. Returns the proof findings of the intent checker.
function approvalProofFindings({ files, tree, contracts = null }) {
  if (tree === null || tree === undefined || typeof tree.exists !== 'function' || typeof tree.read !== 'function') {
    return [];
  }
  if (typeof files.intent !== 'string') {
    return [];
  }
  return checkIntent({
    text: files.intent,
    file: 'intent.md',
    tree,
    contracts: contracts ?? [],
    requireProofs: true,
  }).filter((finding) => APPROVAL_PROOF_CODES.has(finding.code));
}

// The recording core `record` and the approving `review` share: copy the last round's fields, judge
// the state, check the scope and write once, then return the line the caller prints. Every refusal
// writes nothing and is the one `record` states; `verb` only names the caller in the message.
// `allowMechanical` is the internal switch `finalize` passes for the mechanical round it writes; a
// mechanical round can never be recorded as an approval by `record` or `review --scope`.
export function recordRound({
  projectRoot, tree, spec, specName, scope, agreedBy, verb = 'record', allowMechanical = false,
}) {
  const primary = primaryArtifact(spec.files);
  const round = lastRound(typeof spec.files.review === 'string' ? spec.files.review : '');
  if (round.mechanical === true && allowMechanical !== true) {
    throw refusal(
      'E_RECORD_MECHANICAL_ROUND',
      `${verb} ${specName}: round ${round.number} is a mechanical round (- mechanical: true) and cannot be recorded as an approval; run an independent review`,
    );
  }

  // Normalise every entry to the specification-relative form the checker compares: a root-relative
  // path, a backslash path, a `:line` suffix or a `./` prefix all name the same file as the bare
  // spec-relative one, so the stored scope and the comparison count the same set.
  const normalised = [];
  for (const entry of Array.isArray(scope) ? scope : []) {
    const path = normalizeScopeEntry(entry, spec.dir);
    if (path !== '' && !normalised.includes(path)) {
      normalised.push(path);
    }
  }

  const approved = round.verdict === 'APPROVED' && round.blockers === 0;
  const status = currentStatus(primary.text);
  const hasReviewer = typeof round.reviewer === 'string' && round.reviewer !== '';
  const digest = specDigest({ dir: spec.dir, tree, files: spec.files });
  const patch = {
    verdict: round.verdict,
    reviewed: round.date,
    ...(hasReviewer ? { reviewer: round.reviewer } : {}),
    blockers: round.blockers,
    scope: normalised.join(', '),
    spec_digest: digest,
    updated: new Date().toISOString().slice(0, 10),
  };
  if (approved) {
    Object.assign(patch, approvalFields({ specName, status, agreedBy, round, verb }));
    const failures = approvalProofFindings({ files: spec.files, tree });
    if (failures.length > 0) {
      const first = failures[0];
      const where = first.line === null || first.line === undefined ? '' : `:${first.line}`;
      throw refusal(
        'E_RECORD_PROOFS',
        `${verb} ${specName}: cannot approve a specification whose proofs do not exist yet: ${first.code}${where} ${first.message}`,
      );
    }
  }

  // The checker's comparison, made after the state refusals and before the one write: a caller wrong
  // on both the state and the scope hears the state first, so one round fixes both, and a narrow
  // scope still refuses before a single byte lands.
  const missing = missingScopePaths({ dir: spec.dir, files: spec.files, tree, scope: normalised });
  if (missing.length > 0) {
    throw refusal(
      'E_RECORD_SCOPE_NARROW',
      `${verb} ${specName}: the scope omits ${missing.length} path(s) the specification implies: ${missing.join(', ')}`,
    );
  }

  writeAtomic(
    path.resolve(projectRoot, spec.dir, primary.file),
    setFields(typeof primary.text === 'string' ? primary.text : '', patch),
  );

  const recorded = approved && status === 'grilled' ? 'approved' : 'unchanged';
  return `${verb} ${specName} \u00b7 round ${round.number} \u00b7 verdict ${round.verdict} \u00b7 reviewed ${round.date} \u00b7 blockers ${round.blockers} \u00b7 scope ${normalised.length} path(s) \u00b7 status ${recorded}\n`;
}

export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const rootDir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';

  const { positionals, scope: scopeFlag, specsDir: specsDirFlag, agreedBy } = parseArgs(argv);
  const specName = pickName(positionals);
  const scope = scopePaths(scopeFlag);

  const config = readConfig(rootDir);
  const projectRoot = path.resolve(rootDir);
  const specsDir = resolveSpecsDir({ flag: specsDirFlag, config });
  const tree = createTree(projectRoot);
  const spec = findSpec(tree, specsDir, specName);

  out(recordRound({ projectRoot, tree, spec, specName, scope, agreedBy }));
  return EXIT_OK;
}
