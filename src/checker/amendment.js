// Amendment checker: the frontmatter of `amendments/NNN-<slug>.md`.
//
// Pure: text in, findings out. The file grammar and the line of every field live
// in `src/amend.js`, so the checker and the command read an amendment the same
// way; this module only decides which of the parser's errors it files.
//
// The six codes here are the amendment lane's own. A field that still carries a
// placeholder marker is `BLOCK_MALFORMED`, which the structure checker reports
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

/**
 * Check every amendment of one specification.
 *
 * `files` is the `{ file, text }` pair of each `amendments/NNN-<slug>.md`.
 * `currentRevision` is the specification's own `revision` and is null when the
 * frontmatter carries none, in which case the comparison is skipped but the
 * amendment's own revision must still be an integer. `taskNumbers` is the task
 * numbers `tasks.md` defines, or null when the caller cannot say which tasks
 * exist.
 *
 * A clean amendment yields nothing. A contract id in `affects` is accepted as
 * written: the architecture checker resolves it. Every finding is `critical` at
 * the offending field's line. The result is sorted by file, then line (null
 * first), then code.
 */
export function checkAmendments({ files, currentRevision = null, taskNumbers = null } = {}) {
  const list = Array.isArray(files) ? files : [];
  const options = { revision: currentRevision, tasks: taskNumbers };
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
