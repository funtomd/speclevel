// Amendment checker: the frontmatter of `amendments/NNN-<slug>.md`.
//
// Pure: text in, findings out. The file grammar and the line of every field live
// in `src/amend.js`, so the checker and the command read an amendment the same
// way; this module only decides which of the parser's errors it files.
//
// The six codes here are the amendment lane's own, plus `AMEND_HEADER_DRIFT` for an amendment that
// paraphrases the heading of a requirement it changes after that requirement shipped. A field that
// still carries a placeholder marker is `BLOCK_MALFORMED`, which the structure checker reports
// from the same frontmatter row; filing it here as well would count one defect
// twice.

import { parseAmendment } from '../amend.js';
import { makeFinding } from '../findings.js';

// The codes this checker owns, as the findings contract names them.
const OWNED = new Set([
  'AMENDMENT_NO_EVIDENCE',
  'AMENDMENT_BAD_STATUS',
  'AMENDMENT_BAD_ID',
  'AMENDMENT_UNKNOWN_REVISION',
  'AMENDMENT_NO_AFFECTS',
  'AMENDMENT_UNKNOWN_TASK',
]);

// A requirement heading, in the one shape `intent.md` writes: `### Requirement <N>: <title>`.
const REQUIREMENT_HEADING = /^###\s+Requirement\s+(\d+):(.*)$/;

// The two statuses whose requirements are frozen: an amendment to one of them must repeat the
// heading verbatim, because a paraphrase loses the detail a merge would have carried.
const FROZEN_STATUSES = new Set(['shipped', 'archived']);

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
}

// The heading line of every requirement an intent names: number to the verbatim line.
function headingLines(intentText) {
  const headings = new Map();
  for (const raw of asText(intentText).split(/\r?\n/)) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const match = REQUIREMENT_HEADING.exec(line);
    if (match !== null && !headings.has(match[1])) {
      headings.set(match[1], line.trimEnd());
    }
  }
  return headings;
}

// The paraphrase findings of one amendment: every requirement heading it repeats whose number the
// intent already defines, compared with the intent's own line. A heading for a requirement the intent
// does not carry is a new requirement and is left alone.
function headerDrift(file, text, headings) {
  const findings = [];
  const lines = asText(text).split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].endsWith('\r') ? lines[index].slice(0, -1) : lines[index];
    const match = REQUIREMENT_HEADING.exec(line);
    if (match === null) {
      continue;
    }
    const shipped = headings.get(match[1]);
    if (shipped === undefined || line.trimEnd() === shipped) {
      continue;
    }
    findings.push(makeFinding(
      'AMEND_HEADER_DRIFT',
      file,
      index + 1,
      `the amendment heads requirement ${match[1]} as "${line.trimEnd()}", but the shipped heading is "${shipped}"; repeat it verbatim`,
    ));
  }
  return findings;
}

/**
 * Check every amendment of one specification.
 *
 * `files` is the `{ file, text }` pair of each `amendments/NNN-<slug>.md`.
 * `currentRevision` is the specification's own `revision` and is null when the
 * frontmatter carries none, in which case the comparison is skipped but the
 * amendment's own revision must still be an integer. `taskNumbers` is the task
 * numbers `tasks.md` defines, or null when the caller cannot say which tasks
 * exist. `status` is the specification's own status and `intent` its `intent.md`
 * text: together they judge `AMEND_HEADER_DRIFT`, which fires only while the
 * requirements are frozen (`shipped` or `archived`), because a requirement that
 * has not shipped may still be renamed in place.
 *
 * A clean amendment yields nothing. A contract id in `affects` is accepted as
 * written: the architecture checker resolves it. Every finding is `critical` at
 * the offending field's line. The result is sorted by file, then line (null
 * first), then code.
 */
export function checkAmendments({
  files,
  currentRevision = null,
  taskNumbers = null,
  status = null,
  intent = null,
} = {}) {
  const list = Array.isArray(files) ? files : [];
  const options = { revision: currentRevision, tasks: taskNumbers };
  const frozen = FROZEN_STATUSES.has(asText(status)) && asText(intent).trim() !== '';
  const headings = frozen ? headingLines(intent) : null;
  const findings = [];

  for (const entry of list) {
    if (entry === null || typeof entry !== 'object') {
      continue;
    }
    const file = typeof entry.file === 'string' ? entry.file : '';
    const text = typeof entry.text === 'string' ? entry.text : '';
    const parsed = parseAmendment(text, file, options);
    for (const error of parsed.errors) {
      if (!OWNED.has(error.code)) {
        continue;
      }
      findings.push(makeFinding(error.code, parsed.file, error.line ?? null, error.message));
    }
    if (headings !== null) {
      findings.push(...headerDrift(parsed.file, text, headings));
    }
  }

  findings.sort(compareFindings);
  return findings;
}

function compareFindings(a, b) {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  const left = a.line === null || a.line === undefined ? null : a.line;
  const right = b.line === null || b.line === undefined ? null : b.line;
  if (left !== right) {
    if (left === null) {
      return -1;
    }
    if (right === null) {
      return 1;
    }
    return left - right;
  }
  if (a.code === b.code) {
    return 0;
  }
  return a.code < b.code ? -1 : 1;
}
