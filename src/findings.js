// Finding catalogue and report model.
//
// The catalogue is the only place where a finding code and its severity are
// defined (see specs/speclevel-mvp/contracts/findings.md, "## Errors"). Every
// code of that table appears exactly once here, in contract order, with the
// severity stated there and nothing else.

export const SEVERITIES = Object.freeze(['critical', 'warn', 'info']);

// [code, severity] in the exact order of the contract's error table.
const ERROR_TABLE = [
  ['SPEC_EMPTY', 'warn'],
  ['SPEC_OUTSIDE_ROOT', 'critical'],
  ['SPEC_NAME_IGNORED', 'info'],
  ['REF_UNKNOWN_SPEC', 'critical'],
  ['REF_ARCHIVED_SPEC', 'warn'],
  ['REF_NONE_FOUND', 'info'],
  ['LIFECYCLE_NO_FRONTMATTER', 'critical'],
  ['LIFECYCLE_UNKNOWN_STATUS', 'critical'],
  ['LIFECYCLE_NO_SUPERSEDED_BY', 'critical'],
  ['LIFECYCLE_NO_BRANCH', 'critical'],
  ['LIFECYCLE_NO_COMMIT', 'critical'],
  ['LIFECYCLE_BAD_DATE', 'warn'],
  ['LIFECYCLE_UNKNOWN_VERDICT', 'critical'],
  ['LIFECYCLE_BAD_BLOCKERS', 'critical'],
  ['LIFECYCLE_STATUS_DRIFT', 'warn'],
  // The context the specification was written from, not a gate: `source:` present but empty is a
  // placeholder an author left behind, while a specification written before the field existed has
  // none at all and reports nothing. `--strict` escalates the warning.
  ['SOURCE_MISSING', 'warn'],
  ['GATE_NOT_APPROVED', 'critical'],
  ['GATE_OPEN_BLOCKERS', 'critical'],
  ['INTENT_MISSING', 'critical'],
  ['INTENT_NO_SCOPE', 'warn'],
  ['INTENT_NO_NON_GOALS', 'warn'],
  ['INTENT_PLACEHOLDER', 'critical'],
  ['INTENT_VAGUE_TERM', 'info'],
  ['INTENT_NONE_FOUND', 'warn'],
  ['INTENT_NO_AC', 'critical'],
  ['INTENT_AC_UNTESTABLE', 'critical'],
  // The adoption split for a criterion that names a test: the old "file only" form is a warning
  // until a project adopts the analysed form, while a written form that points at a missing file or
  // a missing test is a hard defect. `check --strict` turns the warning into a failure.
  ['INTENT_CHECK_UNNAMED', 'warn'],
  ['INTENT_CHECK_FILE_MISSING', 'critical'],
  ['INTENT_CHECK_TEST_MISSING', 'critical'],
  ['ARCH_MISSING', 'critical'],
  ['ARCH_MISSING_SECTION', 'warn'],
  ['ARCH_UNREFERENCED_CONTRACT', 'critical'],
  ['ARCH_UNKNOWN_CONTRACT', 'warn'],
  ['CONTRACTS_EMPTY', 'critical'],
  ['CONTRACT_MISSING_SECTION', 'critical'],
  ['CONTRACT_NO_ERROR_TABLE', 'critical'],
  ['CONTRACT_BAD_TABLE', 'critical'],
  ['CONTRACT_ERROR_NO_CONDITION', 'critical'],
  ['TASK_NO_TASKS', 'warn'],
  ['TASK_DUP_NUMBER', 'critical'],
  ['TASK_NUMBER_GAP', 'critical'],
  ['TASK_NO_FILES', 'critical'],
  ['TASK_NO_REQUIREMENTS_REF', 'warn'],
  ['TASK_UNKNOWN_REQUIREMENT', 'critical'],
  ['COVERAGE_UNCOVERED_REQUIREMENT', 'critical'],
  ['TASK_MALFORMED_CHECKBOX', 'warn'],
  ['TASK_STATUS', 'info'],
  ['TASK_IN_PROGRESS', 'info'],
  ['TASK_NO_OWNER', 'critical'],
  ['TASK_STALE_OWNER', 'warn'],
  ['TASK_NO_TYPE', 'warn'],
  ['TASK_NO_TESTS', 'critical'],
  ['TASK_EVIDENCE_MISSING', 'warn'],
  ['TASK_ALREADY_IMPLEMENTED', 'info'],
  ['GRAPH_NO_HEADING', 'warn'],
  ['GRAPH_NO_JSON', 'critical'],
  ['GRAPH_UNCLOSED_JSON', 'critical'],
  ['GRAPH_INVALID_JSON', 'critical'],
  ['GRAPH_UNKNOWN_TASK', 'critical'],
  ['GRAPH_TASK_IN_MULTIPLE_WAVES', 'critical'],
  ['GRAPH_TASK_UNASSIGNED', 'warn'],
  ['GRAPH_BLOCK_ORDER', 'warn'],
  ['GRAPH_AFTER_NOT_OBJECT', 'critical'],
  ['GRAPH_AFTER_NOT_ARRAY', 'critical'],
  ['GRAPH_AFTER_UNKNOWN_TASK', 'critical'],
  ['GRAPH_AFTER_SELF', 'critical'],
  ['GRAPH_AFTER_CONTRADICTS_WAVES', 'critical'],
  ['GRAPH_AFTER_CYCLE', 'critical'],
  ['GRAPH_AFTER_REDUNDANT', 'info'],
  ['GRAPH_WAVE_UNKNOWN_DEPENDS_ON', 'warn'],
  ['GRAPH_WAVE_CYCLE', 'critical'],
  ['GRILL_MISSING', 'critical'],
  ['GRILL_TOO_FEW', 'critical'],
  ['GRILL_UNANSWERED', 'critical'],
  ['GRILL_NO_CHANGE', 'warn'],
  // The answer equals the recommendation beside it: the agent recorded its own guess as the owner's
  // decision, so the round decided nothing. A warning, because a differently worded answer - however
  // short - is a real decision and only the repetition is the defect; `--strict` escalates it.
  ['GRILL_ANSWER_IS_RECOMMENDATION', 'warn'],
  ['REVIEW_ROUND_OUT_OF_ORDER', 'critical'],
  ['REVIEW_ROUND_NO_VERDICT', 'critical'],
  ['REVIEW_ROUND_INCOMPLETE', 'warn'],
  ['PRINCIPLES_MISSING', 'warn'],
  ['PRINCIPLE_COUNT', 'warn'],
  ['PRINCIPLE_NO_CHECK', 'critical'],
  // An unfilled register is an adoption state, not a contradiction: a plain check treats the rule as a
  // warning, while `check --strict` and the merge gate (`--gate`, which fails on any finding) refuse it.
  ['PRINCIPLE_PLACEHOLDER', 'warn'],
  ['PRINCIPLE_UNKNOWN_CHECK', 'critical'],
  ['PRINCIPLE_VIOLATED', 'critical'],
  // The plan's answer to the project's own rule register: a tasks.md without its `## Constitution
  // Check`, one that leaves a rule unanswered, or one whose waiver still holds the template text is
  // CONSTITUTION_UNANSWERED. It is a warning for a plain `check`, but `--gate` fails on any finding,
  // so a project that carries principles.md must add the section before its first gated task.
  ['CONSTITUTION_UNANSWERED', 'warn'],
  ['DERIVED_MISMATCH', 'critical'],
  ['TASK_NO_IO', 'critical'],
  ['TASK_DUPLICATE_OUTPUT', 'critical'],
  ['GRAPH_FORWARD_CONSUMPTION', 'critical'],
  ['GRAPH_UNOWNED_INPUT', 'warn'],
  // Carried ahead of their checkers (tasks 15, 22, 23, 30) so the completeness
  // test can compare the catalogue against the contract table as sets.
  ['AMENDMENT_NO_EVIDENCE', 'critical'],
  ['AMENDMENT_BAD_STATUS', 'critical'],
  ['AMENDMENT_BAD_ID', 'critical'],
  ['AMENDMENT_UNKNOWN_REVISION', 'critical'],
  ['AMENDMENT_NO_AFFECTS', 'critical'],
  ['AMENDMENT_UNKNOWN_TASK', 'critical'],
  ['DEVIATION_OUT_OF_LANE', 'warn'],
  ['STRUCTURE_UNDECLARED', 'critical'],
  ['BLOCK_MALFORMED', 'critical'],
  // The light lane's codes, appended after the base catalogue in the order the
  // contracts state them (specs/light-lane/architecture.md, "Error Model"): the
  // lane rows first, then the brief and prose rows.
  // From specs/light-lane/contracts/lanes.md, "## Errors".
  ['KIND_ABSENT', 'info'],
  ['KIND_UNKNOWN', 'critical'],
  ['KIND_UNDERSTATED', 'critical'],
  // The light lane's own plan absence is critical while the heavy twin `TASK_NO_TASKS` is a warn:
  // a heavy specification without a plan is unfinished, a light one without a plan is a change
  // nobody can dispatch (specs/light-lane/architecture.md, "the deliberate exception").
  ['TASKS_MISSING', 'critical'],
  // From specs/light-lane/contracts/brief.md, "## Errors".
  ['BRIEF_MISSING', 'critical'],
  ['BRIEF_NO_TITLE', 'critical'],
  ['BRIEF_NO_STATE', 'critical'],
  ['BRIEF_MISSING_SECTION', 'critical'],
  ['BRIEF_NO_AC', 'critical'],
  ['BRIEF_AC_UNTESTABLE', 'critical'],
  ['BRIEF_TYPE_UNKNOWN', 'critical'],
  ['BRIEF_STATE_MISMATCH', 'warn'],
  ['BRIEF_DIAGNOSIS_MISSING', 'critical'],
  ['BRIEF_DIAGNOSIS_PASSES', 'critical'],
  ['BRIEF_DIAGNOSIS_NO_OUTPUT', 'warn'],
  ['PROSE_PATH', 'critical'],
  ['PROSE_CODE', 'critical'],
  // From specs/verb-surface/contracts/cli.md, "The installed-asset findings": the four codes this
  // unit appends after the base and lane rows, in the contract's own order.
  ['ASSET_NO_FRONTMATTER', 'critical'],
  ['ASSET_NO_NAME', 'critical'],
  ['ASSET_NO_DESCRIPTION', 'critical'],
  ['LIFECYCLE_NO_ATTESTATION', 'critical'],
  // From specs/schema-profiles-explore, in the order its two contracts state the rows:
  // contracts/data-files.md "## Errors" (the lane schema rows, then the profile rows) and
  // contracts/exploration.md "## Errors" (the exploration rows). A row whose table has no
  // severity column - the lane's execution exits and the exploration refusals - is not a
  // finding and does not enter.
  ['SCHEMA_INVALID', 'critical'],
  ['SCHEMA_VERSION', 'critical'],
  ['SCHEMA_BAD_NAME', 'critical'],
  ['SCHEMA_UNKNOWN_KIND', 'critical'],
  ['SCHEMA_DUP_ARTIFACT', 'critical'],
  ['SCHEMA_REQUIRES_UNKNOWN', 'critical'],
  ['SCHEMA_REQUIRES_SELF', 'critical'],
  ['SCHEMA_REQUIRES_CYCLE', 'critical'],
  ['SCHEMA_HEAVY_INCOMPLETE', 'critical'],
  ['SCHEMA_PATH_OUTSIDE', 'critical'],
  ['SCHEMA_NO_SECTIONS', 'warn'],
  ['SCHEMA_UNKNOWN_LANE', 'critical'],
  ['SCHEMA_ARTIFACT_MISSING', 'critical'],
  ['SECTION_MISSING', 'warn'],
  ['SECTION_PLACEHOLDER', 'critical'],
  ['PROFILE_INVALID', 'critical'],
  ['PROFILE_VERSION', 'critical'],
  ['PROFILE_UNKNOWN_VERB', 'critical'],
  ['PROFILE_UNREACHABLE_VERB', 'critical'],
  ['PROFILE_MISSING_DEFAULT', 'critical'],
  ['PROFILE_DUP_VERB', 'warn'],
  ['EXPLORE_BAD_SECTION', 'warn'],
  ['EXPLORE_PLACEHOLDER', 'critical'],
  ['EXPLORE_LINK_UNKNOWN', 'critical'],
  ['EXPLORE_BAD_SLUG', 'critical'],
  ['EXPLORE_INSIDE_SPECS', 'critical'],
  // From contracts/record.md "## Findings": the one code the recording verb's checker adds, last
  // because that contract is the third table this specification contributes.
  ['RECORD_SCOPE_NARROW', 'critical'],
  // From specs/retro-register/contracts/amendments.md "## Errors": the retro rows, then the three
  // rows of the rejected register. The register shares the `AMENDMENT_` namespace and nothing else
  // with the frontmatter family. The table's exits and the grill's skill refusal carry no severity,
  // so they are not findings and do not enter.
  ['RETRO_BAD_KIND', 'critical'],
  ['RETRO_NO_RULE_ID', 'critical'],
  ['RETRO_NO_STANDARD', 'critical'],
  ['RETRO_NO_EVIDENCE', 'warn'],
  ['RETRO_NO_FINDINGS', 'warn'],
  ['AMENDMENT_NO_TITLE', 'critical'],
  ['AMENDMENT_NO_REASON', 'critical'],
  ['AMENDMENT_NO_REOPEN', 'warn'],
  // From specs/set-unvalued/contracts/sets.md "## Errors": the counted-set scan's one code, appended
  // last because that contract is the newest table the catalogue unions.
  ['SET_UNVALUED', 'warn'],
  // From specs/blocked-frontier/contracts/frontier.md "## Errors": the declared-blocker family and
  // the specification order, in the contract's own order. Both checkers land their rows here together
  // because the completeness test compares the table and the catalogue as sets.
  ['TASK_BLOCKED_BY_UNKNOWN', 'critical'],
  ['TASK_BLOCKED_BY_SELF', 'critical'],
  ['TASK_BLOCKED_BY_CYCLE', 'critical'],
  ['TASK_BLOCKED_BY_FORWARD', 'critical'],
  ['SPEC_DEP_UNKNOWN', 'critical'],
  ['SPEC_DEP_CYCLE', 'critical'],
  // From specs/seams/contracts/seams.md "## Errors": the seam section's one code, appended last
  // because that contract is the newest table the catalogue unions. The table restates
  // `ARCH_MISSING_SECTION` for the reader, and that base row is not appended a second time.
  ['SEAM_INCOMPLETE', 'warn'],
  // From specs/spec-normal-form/contracts/normal-form.md "## Errors": the six codes of the normal
  // form, in that table's order, appended last because that contract is the newest table the
  // catalogue unions.
  ['CLAIM_UNBOUND', 'warn'],
  ['BINDING_UNRESOLVED', 'critical'],
  ['CRITERION_ABSOLUTE', 'warn'],
  ['ALGORITHM_IN_PROSE', 'warn'],
  ['OWNERSHIP_UNDECLARED', 'critical'],
  ['TERM_REDEFINED', 'warn'],
  // From specs/task-width/contracts/width.md "## Errors": the two bands of the width count, in the
  // order that table states them, appended last because that contract is the newest table the
  // catalogue unions.
  ['TASK_TOO_WIDE', 'warn'],
  ['TASK_IS_A_WAVE', 'critical'],
  // The self-review row is appended last because it is the newest code: a closing round carrying the
  // author's own `self-review` stamp is an `info` observation, and `check --strict` escalates it so a
  // project that forbids self-closing turns it into a failure.
  ['REVIEW_SELF_CLOSED', 'info'],
  // The size guard, appended last because it is the newest code: a specification is read whole on
  // every pass, so its requirement and task counts are capped. A warn, because a genuinely large
  // feature stays legal and `--strict` is the switch for a project that wants the cap to fail.
  ['SPEC_TOO_LARGE', 'warn'],
  // From the scoped-rules unit, appended last for the same reason: a rule whose `Scope:` names no path
  // the specification's tasks touch, and an amendment that paraphrases the heading of a requirement it
  // changes after that requirement shipped.
  ['PRINCIPLE_SCOPE_UNUSED', 'warn'],
  ['AMEND_HEADER_DRIFT', 'critical'],
  // From the flow/selfcheck unit, appended last because it is the newest code: a register whose every
  // rule still carries the statement the shipped template gives it is one warning about the register,
  // not six about its rules, so an author sees their own findings through the boilerplate.
  ['PRINCIPLE_TEMPLATE_UNFILLED', 'warn'],
  // From the flow/runloop branch, appended last for the same reason: the project's log records a
  // digest of the specification each `check` read, and a `check` whose digest equals the previous
  // one's read the same tree twice, so that pass could not have found anything new. A warn, because
  // an extra pass is legal and `--strict` is the switch that makes it fail.
  ['RUN_REDUNDANT_CHECK', 'warn'],
  // From the flow/lastmile branch, appended last because it is the newest code: a task may change a
  // file that already exists, and `Modifies:` is how it says so, so a path there that the block does
  // not also claim to write is a task changing a file it never declared an output of.
  ['TASK_MODIFIES_UNKNOWN', 'warn'],
  // From the flow/stages branch, appended last because it is the newest code: the stage walk gates
  // `start` on every stage of the lane reaching its required level.
  ['STAGES_INCOMPLETE', 'critical'],
  // From the flow/clarify branch, appended last because it is the newest code: an unanswered
  // question in `grill.md` or a placeholder marker in one of the four specification artifacts is
  // ambiguity the clarify loop exists to close before decomposition.
  ['CLARIFY_OPEN', 'critical'],
  // From the flow/specpin branch, appended last for the same reason: a requirement that refuses a
  // value without a boundaries table, a contract symbol no closed task uses, a criterion naming a
  // code no contract declares, and a specification artifact read as mojibake.
  ['BOUNDARY_UNSTATED', 'warn'],
  ['CONTRACT_SYMBOL_UNUSED', 'warn'],
  ['CRITERION_CODE_UNKNOWN', 'critical'],
  // The inverse of `CRITERION_CODE_UNKNOWN`: an error code a contract's `## Errors` table declares
  // that no acceptance criterion of the intent names.
  ['CONTRACT_ERROR_NO_CRITERION', 'warn'],
  ['ENCODING_MOJIBAKE', 'critical'],
  // From the flow/specfix branch, appended last for the same reason: a grill answer whose Change
  // names no requirement, criterion or contract is never selected into any task bundle.
  ['GRILL_CHANGE_UNLINKED', 'warn'],
  // From the flow/codeside branch, appended last for the same reason: a closed literal set or an
  // E_ error code repeated across two touched source files, a proxy for duplicated declarations.
  ['DUPLICATE_LITERAL_SET', 'warn'],
  ['DUPLICATE_ERROR_CODE', 'warn'],
  // From the flow/codeshape branch, appended last for the same reason: every sentence of the source
  // request is answered by the `## Source Clauses` table, and every mutating requirement states its
  // edge matrix with a named proof.
  ['SOURCE_CLAUSE_UNCOVERED', 'warn'],
  ['EDGE_MATRIX_UNSTATED', 'warn'],
  // From the quality-boost branch, appended last: a proof token that names an unknown criterion, a
  // cycle, a missing test file or a missing fragment. Warn in authoring, critical in close and gate.
  ['PROOF_REF_UNRESOLVED', 'warn'],
  // From specs/authoring-closure/contracts/closure.md "## Errors": the six closure rows, in that
  // table's order, appended last because that contract is the newest table the catalogue unions.
  ['FACT_CITATION_UNRESOLVED', 'critical'],
  ['CLOSED_SET_BINDING_MISMATCH', 'critical'],
  ['CLOSED_SET_UNCHECKED', 'warn'],
  ['STALE_CRITERION_REFERENCE', 'critical'],
  ['CONTRACT_SYMBOL_UNOWNED', 'critical'],
  ['NOOP_SIDE_EFFECT_CONFLICT', 'critical'],
  // From specs/authoring-closure-2/contracts/closure.md "## Errors": the six second-round closure
  // rows, in that table's order, appended last because that contract is the newest table the
  // catalogue unions.
  ['FACT_CITATION_UNSUPPORTED', 'critical'],
  ['JSON_KEY_SET_MISMATCH', 'critical'],
  ['INPUT_RESOLUTION_UNSTATED', 'critical'],
  ['VERB_ROW_UNDERSTATED', 'critical'],
  ['TASK_UNKNOWN_CRITERION', 'critical'],
  ['COVERAGE_UNCOVERED_CRITERION', 'critical'],
  // The approval digest: an approval binds the normative specification content, so editing the text
  // after approval makes the recorded `spec_digest` stale (critical where an approval is claimed),
  // and an approved specification without one is a warning for legacy specifications.
  ['APPROVAL_STALE', 'critical'],
  ['APPROVAL_NOT_BOUND', 'warn'],
  // A `(check: cmd: ...)` proof names a local script file that does not exist at approval time.
  ['INTENT_CHECK_CMD_FILE_MISSING', 'critical'],
];

export const CATALOGUE = Object.freeze(
  ERROR_TABLE.map(([code, severity]) => Object.freeze({ code, severity })),
);

const SEVERITY_BY_CODE = new Map(CATALOGUE.map((entry) => [entry.code, entry.severity]));

/**
 * The catalogue severity of a code. An unknown code is an internal defect, so
 * this throws instead of guessing a level.
 */
export function severityOf(code) {
  const severity = SEVERITY_BY_CODE.get(code);
  if (severity === undefined) {
    throw new Error(`unknown finding code: ${code}`);
  }
  return severity;
}

/**
 * One finding. The severity always comes from the catalogue; a fifth argument
 * (a caller-supplied severity) is accepted and ignored, so a checker cannot
 * escalate its own advice.
 */
export function makeFinding(code, file, line, message) {
  return { code, severity: severityOf(code), file, line, message };
}

// The one relaxation `evidence: optional` makes: a criterion that names a test file or fragment which
// is not there yet keeps the same code and message but is a warning, because a later task may write
// it. Only these two codes are softened, and only downwards (`--strict` turns the warning back into a
// failure), so no checker gains the power to escalate its own advice.
const EVIDENCE_SOFTENED = Object.freeze({
  INTENT_CHECK_FILE_MISSING: 'warn',
  INTENT_CHECK_TEST_MISSING: 'warn',
});

export function evidenceFinding(code, file, line, message, mode) {
  const softened = mode === 'optional' && Object.hasOwn(EVIDENCE_SOFTENED, code);
  return {
    code,
    severity: softened ? EVIDENCE_SOFTENED[code] : severityOf(code),
    file,
    line,
    message,
  };
}

/** An empty report. Key order is part of the JSON contract. */
export function createReport(version = null) {
  return {
    tool: 'speclevel',
    version,
    ok: true,
    checked: [],
    global: [],
    summary: { specs: 0, tasks: 0, critical: 0, warn: 0, info: 0 },
  };
}

/**
 * Record the result of checking one specification.
 *
 * `meta.status` defaults to null and `meta.tasks` to 0; the task count is a
 * running total because the checked entry itself carries no task counter.
 *
 * `meta.validated` records whether the specification was actually validated: a
 * draft or archived specification skipped by the status rule still appears in
 * `checked[]` with no finding, but `summary.specs` counts only the validated
 * ones. The flag is non-enumerable, so the JSON payload keeps exactly the three
 * contracted keys.
 */
export function addSpecResult(report, specPath, findings, meta = {}) {
  const entry = {
    spec: specPath,
    status: meta.status ?? null,
    findings: Array.from(findings),
  };
  Object.defineProperty(entry, 'validated', {
    value: meta.validated === undefined ? true : meta.validated === true,
    enumerable: false,
    configurable: true,
  });
  report.checked.push(entry);
  report.summary.tasks += meta.tasks ?? 0;
  summarize(report);
  return report;
}

/** Append project-level findings that belong to no specification. */
export function addGlobalFindings(report, findings) {
  for (const finding of findings) {
    report.global.push(finding);
  }
  summarize(report);
  return report;
}

/**
 * Put the report in contract order, in place: checked by spec ascending,
 * findings by file, then line (null first), then code; global likewise.
 */
export function sortReport(report) {
  report.checked.sort((a, b) => compareStrings(a.spec, b.spec));
  for (const entry of report.checked) {
    entry.findings.sort(compareFindings);
  }
  report.global.sort(compareFindings);
  summarize(report);
  return report;
}

/**
 * Recompute the counters and `ok` from the findings actually present.
 *
 * `summary.tasks` is preserved: it is accumulated by `addSpecResult` from each
 * specification's own task count and is not derivable from the checked entries.
 */
export function summarize(report) {
  const summary = report.summary;
  summary.specs = report.checked.filter((entry) => entry.validated !== false).length;

  let critical = 0;
  let warn = 0;
  let info = 0;
  const tally = (findings) => {
    for (const finding of findings) {
      if (finding.severity === 'critical') {
        critical += 1;
      } else if (finding.severity === 'warn') {
        warn += 1;
      } else if (finding.severity === 'info') {
        info += 1;
      }
    }
  };

  for (const entry of report.checked) {
    tally(entry.findings);
  }
  tally(report.global);

  summary.critical = critical;
  summary.warn = warn;
  summary.info = info;
  report.ok = critical === 0;
  return summary;
}

function compareFindings(a, b) {
  const byFile = compareStrings(a.file, b.file);
  if (byFile !== 0) {
    return byFile;
  }
  const byLine = compareLines(a.line, b.line);
  if (byLine !== 0) {
    return byLine;
  }
  return compareStrings(a.code, b.code);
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

function compareStrings(a, b) {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}
