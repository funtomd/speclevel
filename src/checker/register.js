// Register checker: the rejected register, `amendments/rejected/*.md`.
//
// One record per file: a `# Rejected: <slug>` heading, the request, the date and
// the author of the refusal, the reason, and the reopen line when one is known.
// Pure: text in, findings and models out.
//
// The register keeps its records in a subdirectory of the amendment family, and
// that family's own reader reads the files directly under `amendments/` and
// never descends, so a record is never parsed as an amendment and the two
// grammars of the directory never read each other's files.

import { makeFinding } from '../findings.js';

const H1 = /^#\s+/;
const TITLE = /^#\s+Rejected:\s*(\S.*)$/;
const FIELD = /^\s*[-*]\s*\*\*(Requested|Refused|Reason|Reopen when)\.\*\*\s*(.*)$/;
const DATE = /\b\d{4}-\d{2}-\d{2}\b/;
const AUTHOR = /\bby\s+([^,.;]+)/;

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

function fileSlug(file) {
  const base = String(file ?? '').replace(/\\/g, '/').split('/').pop() ?? '';
  return base.endsWith('.md') ? base.slice(0, -'.md'.length) : base;
}

/**
 * Read one record of the register.
 *
 * Returns the `Refusal` model of the contract — `file`, `slug`, `requested`,
 * `date`, `by`, `reason`, `reopen` — beside the errors that make it malformed.
 * The model keeps what the record says even when it says too little, because the
 * grill and the review read the register before they judge and need the record,
 * not only its verdict. A record with no reason, no date or no author is one
 * critical finding naming the first of the three that is absent; a missing
 * reopen line is a warning.
 */
export function parseRegister(text, file = '') {
  const lines = String(text ?? '').split(/\r?\n/);
  const model = {
    file,
    slug: fileSlug(file),
    requested: null,
    date: null,
    by: null,
    reason: null,
    reopen: null,
  };
  const errors = [];
  let titleLine = null;
  let titled = false;
  let refused = null;
  let refusedLine = null;
  let reasonLine = null;

  lines.forEach((line, index) => {
    const at = index + 1;
    if (titleLine === null && H1.test(line)) {
      titleLine = at;
      const title = TITLE.exec(line);
      if (title !== null) {
        titled = true;
        model.slug = title[1].trim();
      }
      return;
    }
    const field = FIELD.exec(line);
    if (field === null) {
      return;
    }
    const value = field[2].trim();
    if (field[1] === 'Requested') {
      model.requested ??= value;
    } else if (field[1] === 'Refused') {
      if (refused === null) {
        refused = value;
        refusedLine = at;
      }
    } else if (field[1] === 'Reason') {
      if (model.reason === null) {
        model.reason = value;
        reasonLine = at;
      }
    } else {
      model.reopen ??= value;
    }
  });

  if (refused !== null) {
    model.date = DATE.exec(refused)?.[0] ?? null;
    model.by = AUTHOR.exec(refused)?.[1].trim() ?? null;
  }

  if (!titled) {
    errors.push({
      code: 'AMENDMENT_NO_TITLE',
      line: titleLine,
      message: `rejected record "${model.slug}" carries no "# Rejected: <slug>" heading`,
    });
  }

  const name = model.slug === '' ? file : `"${model.slug}"`;
  let missing = null;
  if (model.reason === null || model.reason === '') {
    missing = { line: reasonLine, why: 'states no reason' };
  } else if (model.date === null) {
    missing = { line: refusedLine, why: 'carries no date' };
  } else if (model.by === null) {
    missing = { line: refusedLine, why: 'names no author' };
  }
  if (missing !== null) {
    errors.push({
      code: 'AMENDMENT_NO_REASON',
      line: missing.line,
      message: `rejected record ${name} ${missing.why}`,
    });
  }

  if (model.reopen === null || model.reopen === '') {
    errors.push({
      code: 'AMENDMENT_NO_REOPEN',
      line: titleLine,
      message: `rejected record ${name} names no condition that would reopen it`,
    });
  }

  return { ...model, errors };
}

/**
 * The findings of every record in one register.
 *
 * `files` is the `{ file, text }` pair of each `amendments/rejected/*.md`, which
 * the dispatcher reads through the directory reader. An empty list reports
 * nothing, as does a specification with no rejected directory. The result is
 * sorted by file, then line (null first), then code.
 */
export function checkRegister({ files } = {}) {
  const list = Array.isArray(files) ? files : [];
  const findings = [];

  for (const entry of list) {
    if (entry === null || typeof entry !== 'object') {
      continue;
    }
    const file = typeof entry.file === 'string' ? entry.file : '';
    const text = typeof entry.text === 'string' ? entry.text : '';
    const parsed = parseRegister(text, file);
    for (const error of parsed.errors) {
      findings.push(makeFinding(error.code, file, error.line ?? null, error.message));
    }
  }

  findings.sort(compareFindings);
  return findings;
}
