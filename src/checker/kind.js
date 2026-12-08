// The kind checker: the declared lane, and the artifact set that lane demands.
//
// Pure: values in, findings out. The module reads no filesystem, spawns no
// process, prints nothing and never throws. The caller supplies the declared
// `kind`, the artifact set it measured (`present`) and the lane facts, which is
// what makes the light and heavy lanes testable on two in-memory fixtures.
//
// One owner of "must exist": a caller that runs this checker must not also run
// the artifact checker for an artifact reported absent here (intent,
// architecture, contracts, tasks, grill). Each absence is reported under the
// artifact's own base code, so a second checker would report the same absence
// twice; `checker/index.js` wires that rule in when the lane-aware dispatch
// lands.

import { laneVerdict } from '../lanes.js';
import { makeFinding } from '../findings.js';
import { isGrandfathered } from '../lane/grandfathered.js';

const DEFAULT_FILE = 'intent.md';
const BRIEF_FILE = 'brief.md';
const TASKS_FILE = 'tasks.md';

// A contract count is a number; a boolean reads as one file, and anything else
// that is not a finite number reads as none.
function contractCount(present) {
  const value = present.contracts;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  return value ? 1 : 0;
}

function heavyArtifacts(present) {
  const findings = [];
  if (!present.intent) {
    findings.push(makeFinding('INTENT_MISSING', 'intent.md', null, 'the heavy lane requires intent.md'));
  }
  if (!present.architecture) {
    findings.push(
      makeFinding('ARCH_MISSING', 'architecture.md', null, 'the heavy lane requires architecture.md'),
    );
  }
  if (contractCount(present) === 0) {
    findings.push(
      makeFinding(
        'CONTRACTS_EMPTY',
        'contracts/',
        null,
        'the heavy lane requires at least one file in contracts/',
      ),
    );
  }
  if (!present.tasks) {
    findings.push(makeFinding('TASK_NO_TASKS', 'tasks.md', null, 'the heavy lane requires tasks.md'));
  }
  if (!present.grill) {
    findings.push(makeFinding('GRILL_MISSING', 'grill.md', null, 'the heavy lane requires grill.md'));
  }
  return findings;
}

/**
 * The lane findings of one specification.
 *
 * options = {
 *   declared = null,   // the `kind` value of the primary artifact, or null when absent
 *   present = {},      // { intent, architecture, contracts, tasks, grill, brief }
 *   facts = null,      // LaneFacts from src/lanes.js, or null when no work fact was measured
 *   file = 'intent.md',// the primary artifact, where a lane finding is reported
 *   unit = null,       // the specification directory's name, for the grandfather data
 *   started = null,    // the unit's own `started` date, for the grandfather data
 * }
 */
export function checkKind(options = {}) {
  const supplied = options !== null && typeof options === 'object' ? options : {};
  const declared = supplied.declared === undefined ? null : supplied.declared;
  const present =
    supplied.present !== null && typeof supplied.present === 'object' ? supplied.present : {};
  const facts = supplied.facts === undefined ? null : supplied.facts;
  const file =
    typeof supplied.file === 'string' && supplied.file !== '' ? supplied.file : DEFAULT_FILE;
  const unit = typeof supplied.unit === 'string' ? supplied.unit : null;
  const started = typeof supplied.started === 'string' ? supplied.started : null;

  const findings = [];

  // 1-2. The declaration itself. An absent field is advice, an unknown value is
  // a defect, and both read as the heavy lane for everything below.
  let lane = declared;
  if (declared === null || declared === '') {
    findings.push(
      makeFinding(
        'KIND_ABSENT',
        file,
        null,
        'the primary artifact declares no kind; the lane is read as heavy',
      ),
    );
    lane = 'heavy';
  } else if (declared !== 'heavy' && declared !== 'light') {
    findings.push(
      makeFinding(
        'KIND_UNKNOWN',
        file,
        null,
        `kind "${declared}" is neither heavy nor light; the lane is read as heavy`,
      ),
    );
    lane = 'heavy';
  }

  // 3-4. The required artifact set of the effective lane. The light lane asks for its brief and its
  // plan: the brief is the description and the plan is the work, and a brief with no plan is a
  // change nobody can dispatch, which is why this absence is `critical` and not advice. The
  // grandfathered units written before the rule are passed over; the task-family checkers that
  // would read the absent plan are skipped by the caller (`checker/index.js`), so one absence
  // yields one finding.
  if (lane === 'light') {
    if (!present.brief) {
      findings.push(makeFinding('BRIEF_MISSING', BRIEF_FILE, null, 'the light lane requires brief.md'));
    }
    if (!present.tasks && !isGrandfathered({ unit, started, hasTasks: false })) {
      findings.push(makeFinding(
        'TASKS_MISSING',
        TASKS_FILE,
        null,
        'the light lane requires tasks.md; a brief with no plan describes a change nobody can dispatch',
      ));
    }
  } else {
    findings.push(...heavyArtifacts(present));
  }

  // 5. The triggers. Heavy is always accepted and says nothing about its lane;
  // only a light declaration can be understated, and laneVerdict owns that rule.
  if (facts !== null) {
    const verdict = laneVerdict(declared, facts);
    if (verdict.understated) {
      const ids = verdict.triggers.map((trigger) => trigger.id).join(', ');
      findings.push(
        makeFinding('KIND_UNDERSTATED', file, null, `light declared while triggers fired: ${ids}`),
      );
    }
  }

  findings.sort(compareFindings);
  return findings;
}

// The report's own order: file, then line (null first), then code.
function compareFindings(a, b) {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  const byLine = compareLines(a.line, b.line);
  if (byLine !== 0) {
    return byLine;
  }
  if (a.code === b.code) {
    return 0;
  }
  return a.code < b.code ? -1 : 1;
}

function compareLines(a, b) {
  const left = a === null || a === undefined ? null : a;
  const right = b === null || b === undefined ? null : b;
  if (left === right) {
    return 0;
  }
  if (left === null) {
    return -1;
  }
  if (right === null) {
    return 1;
  }
  return left - right;
}
