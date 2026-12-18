// The lifecycle guard: one pure transition shared by `status`, `start`, `ship` and
// `close` (contracts/lifecycle.md, "Transition guard").
//
// The guard reads the frontmatter block of `intent.md`, decides whether the
// move is allowed and returns the rewritten text. It never touches the disk and
// never prints: the command owns the file and the output. The ordinal order is
// the checker's, imported rather than restated, so `check` and the transition
// commands can never disagree about the order of the states.

import { SHA_PATTERN, stateOrdinal } from './checker/lifecycle.js';
import { CliError, EXIT_FINDINGS } from './exit.js';
import { parseFrontmatter, setFields } from './frontmatter.js';
import { assertValid } from './schema.js';

// The states a transition command may enter. `draft` is legal because the target
// is "one of the lifecycle states" and landing on the current state is a no-op;
// `done` is the eighth state `close` writes, between `in-progress` and `shipped`;
// `superseded` is refused, because it requires `superseded_by`, a field only the
// scope-change lane of `raise` writes - `status` cannot supply it.
const TARGET_STATES = Object.freeze([
  'draft',
  'grilled',
  'approved',
  'in-progress',
  'done',
  'shipped',
  'archived',
]);

// The state `close` writes (contracts/lifecycle.md, "The close lock and the state done"). It sits
// between `in-progress` and `shipped`, so its ordinal is the one `in-progress` carries plus a half;
// the checker's own list is the base seven and the catalogue task owns the checker, so this offset
// keeps the guard correct whichever list it reads.
const DONE = 'done';

function ordinal(state) {
  if (state === DONE) {
    const inProgress = stateOrdinal('in-progress');
    return inProgress === null ? null : inProgress + 0.5;
  }
  return stateOrdinal(state);
}

// An amendment in one of these states carries no known divergence.
const SETTLED_AMENDMENTS = new Set(['applied', 'rejected']);

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isoToday() {
  return new Date().toISOString().slice(0, 10);
}

function refusal(code, description, exit) {
  return new CliError(code, description, exit);
}

function badState(description) {
  return refusal('E_BAD_STATE', description);
}

// True when every task carries a done marker or is manual. A task set the guard
// was not given counts as empty, so an archive of a specification without a
// `tasks.md` is not blocked by tasks that do not exist.
function everyTaskClosed(tasks) {
  const items = tasks !== null && typeof tasks === 'object' && tasks.items instanceof Map
    ? [...tasks.items.values()]
    : [];
  return items.every((task) => task !== null
    && typeof task === 'object'
    && (task.marker === 'x' || task.manual === true));
}

function openAmendment(amendments) {
  if (!Array.isArray(amendments)) {
    return null;
  }
  for (const amendment of amendments) {
    const status = amendment !== null && typeof amendment === 'object' ? amendment.status : undefined;
    if (!SETTLED_AMENDMENTS.has(status)) {
      return amendment ?? { id: null, status: null };
    }
  }
  return null;
}

function amendmentLabel(amendment) {
  const id = amendment !== null && typeof amendment === 'object' ? amendment.id : null;
  const status = amendment !== null && typeof amendment === 'object' ? amendment.status : null;
  return `${id === null || id === undefined ? 'an amendment' : `amendment ${id}`} is ${status ?? 'unsettled'}`;
}

function openAmendmentRefusal(amendment) {
  return refusal(
    'E_AMEND_OPEN',
    `${amendmentLabel(amendment)}; every amendment must be applied or rejected first`,
    EXIT_FINDINGS,
  );
}

export function hasBlockers(fields) {
  if (!Object.hasOwn(fields, 'blockers')) {
    return false;
  }
  const value = fields.blockers;
  if (value === undefined || value === '') {
    return false;
  }
  // A value that does not read as zero is not zero: `blockers: none` must never
  // let an archive through.
  return Number(value) !== 0;
}

// The validation payload's revision. `revision` belongs to `amend apply` and
// starts at 1, while the template writes no such field, so an absent value
// means revision 1. The guard never writes the field itself.
function revisionValue(fields) {
  const raw = fields.revision;
  const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  return Number.isInteger(value) && value >= 1 ? value : 1;
}

/**
 * Apply one transition to an `intent.md` text.
 *
 * `target` is the state to enter; `branch` is the `start --branch` value and
 * `commit` the already-resolved `ship` sha; `amendments` is `[{ id, status }]`,
 * `tasks` the `parseTasks` result and `mechanical` the in-process check's
 * `{ critical }` count — the last three are read only where the contract needs
 * them. Returns `{ text, from, to, changed }`, where `text` is the file to write
 * and `changed` is false for a same-state no-op (then `text` is the input).
 *
 * Throws `CliError` for every refusal; the code and its exit code are the ones
 * contracts/cli.md names.
 */
export function transition(intentText, options = {}) {
  const settings = options !== null && typeof options === 'object' ? options : {};
  const { target, branch, commit, amendments, tasks, mechanical, agreedBy, specDigest } = settings;
  const today = typeof settings.today === 'string' && settings.today !== '' ? settings.today : isoToday();
  const source = typeof intentText === 'string' ? intentText : '';

  const parsed = parseFrontmatter(source);
  if (!parsed.ok) {
    throw refusal('E_IO', 'intent.md does not start with a closed frontmatter block');
  }
  const fields = parsed.fields;

  const from = typeof fields.status === 'string' ? fields.status : null;
  if (ordinal(from) === null) {
    throw badState(`status "${from ?? ''}" is not one of the lifecycle states`);
  }
  if (!TARGET_STATES.includes(target)) {
    throw badState(`target state "${target ?? ''}" is not one the transition commands can enter`);
  }
  if (!DATE_PATTERN.test(today)) {
    throw refusal('E_INTERNAL', `transition date "${today}" is not a YYYY-MM-DD date`);
  }

  const fromOrdinal = ordinal(from);
  const toOrdinal = ordinal(target);

  if (toOrdinal < fromOrdinal) {
    throw refusal('E_TRANSITION', `"${from}" -> "${target}" moves to an earlier state`);
  }

  // A transition to the current state is a no-op with no write, unless the
  // command carries a value that differs from the recorded one.
  if (toOrdinal === fromOrdinal) {
    if (branch !== undefined && branch !== (fields.branch ?? '')) {
      throw refusal('E_TRANSITION', `"${from}" is current and the recorded branch differs: "${branch}"`);
    }
    if (commit !== undefined && commit !== (fields.shipped ?? '')) {
      throw refusal('E_TRANSITION', `"${target}" is current and the recorded commit differs: "${commit}"`);
    }
    return { text: source, from, to: target, changed: false };
  }

  const patch = { status: target, updated: today };

  // The approver (contracts/lifecycle.md, "The approval"). The command refuses an approval with no
  // attestor before it reaches here; the guard writes the two fields in the same transition that
  // sets the state, so the state and its record can never be separated.
  if (target === 'approved' && agreedBy !== undefined) {
    patch.agreed_by = agreedBy;
    patch.agreed_at = today;
  }
  if (target === 'approved' && typeof specDigest === 'string' && specDigest.trim() !== '') {
    patch.spec_digest = specDigest.trim();
  }

  if (target === 'in-progress') {
    const recorded = branch !== undefined ? branch : fields.branch;
    if (typeof recorded !== 'string' || recorded.trim() === '') {
      throw refusal('E_NO_BRANCH', 'status "in-progress" requires a recorded branch');
    }
    // Only `start` carries a branch, and only `start` writes the two fields.
    if (branch !== undefined) {
      patch.branch = branch;
      patch.started = today;
    }
  }

  if (target === 'shipped') {
    if (commit !== undefined) {
      // `ship`: the aligned loop closes a specification as `done` before its commit is recorded
      // (contracts/lifecycle.md, "`ship` after `close`"). The `ship` verb enforces exactly `done`;
      // the guard accepts `in-progress` too so the base unit's own guard contract is not narrowed
      // under it — a direct guard call is not a verb call.
      if (from !== 'in-progress' && from !== 'done') {
        throw refusal('E_TRANSITION', `"${from}" cannot be shipped; only a closed specification can`);
      }
      const open = openAmendment(amendments);
      if (open !== null) {
        throw openAmendmentRefusal(open);
      }
      if (typeof commit !== 'string' || !SHA_PATTERN.test(commit)) {
        throw refusal('E_BAD_COMMIT', `"${commit}" is not a commit sha`);
      }
      patch.shipped = commit;
    } else {
      const recorded = typeof fields.shipped === 'string' ? fields.shipped : '';
      if (!SHA_PATTERN.test(recorded)) {
        throw refusal('E_NO_COMMIT', 'status "shipped" requires a recorded commit sha');
      }
    }
  }

  if (target === 'archived') {
    if (!everyTaskClosed(tasks)) {
      throw refusal('E_ARCHIVE_BLOCKED', 'at least one task is neither done nor manual');
    }
    const critical = mechanical !== null && typeof mechanical === 'object' ? Number(mechanical.critical) : 0;
    if (Number.isFinite(critical) && critical > 0) {
      throw refusal('E_ARCHIVE_BLOCKED', `the mechanical check reports ${critical} critical finding(s)`);
    }
    if (hasBlockers(fields)) {
      throw refusal('E_ARCHIVE_BLOCKED', `blockers is "${fields.blockers}"`);
    }
    const open = openAmendment(amendments);
    if (open !== null) {
      throw openAmendmentRefusal(open);
    }
    patch.archived = today;
  }

  const written = { ...fields };
  for (const [key, value] of Object.entries(patch)) {
    written[key] = value;
  }
  assertValid('lifecycle', { ...written, revision: revisionValue(fields) });

  return { text: setFields(source, patch), from, to: target, changed: true };
}
