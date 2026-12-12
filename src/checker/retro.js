// Retro checker: `retro.md`, the numbered findings a round leaves for the next.
//
// Pure: text in, findings out. `parseRetro` is the grammar — the model the
// `retro` verb prints and the `retro apply` form stamps — and `checkRetro` files
// its errors as findings. Neither writes a file.
//
// A finding is a `## Finding <N>` heading and the four bold lines below it: kind,
// evidence, proposal and, once a person has applied the proposal, the applied
// line. The checker reads those lines and ignores any other, so a line beside
// them is a grammar slip no finding reports. A missing evidence line and a retro
// holding no finding at all are advice, not malformed blocks.

import { makeFinding } from '../findings.js';

const HEADING = /^##\s+Finding\s+(\d+)\s*$/;
const FIELD = /^\s*[-*]\s*\*\*(Kind|Evidence|Proposal|Applied)\.\*\*\s*(.*)$/;
// A rule id has the catalogue's shape; the grammar's own sample wraps it in backticks.
const RULE = /^checker rule\s+`?([A-Z][A-Z0-9_]*)`?$/;
const STANDARD = /^reviewer standard\s+(\S.*)$/;
// A `file:line` citation, the one evidence form the contract allows.
const CITATION = /[\w./\\-]+:\d+/;

function compareFindings(a, b) {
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

// The proposal the block's kind requires, or null and the error that says why it
// is not a proposal: a mechanical finding needs a rule id, a judgement one a
// reviewer standard, and a kind the pair does not allow needs neither.
function proposalOf(block, kind, errors) {
  if (kind === 'mechanical') {
    const match = RULE.exec(block.proposal ?? '');
    if (match !== null) {
      return { kind: 'rule', id: match[1] };
    }
    errors.push({
      code: 'RETRO_NO_RULE_ID',
      line: block.proposalLine ?? block.line,
      message: `mechanical finding ${block.id} proposes no checker rule id`,
    });
    return null;
  }
  if (kind === 'judgement') {
    const match = STANDARD.exec(block.proposal ?? '');
    const question = match === null ? '' : match[1].trim().replace(/^"(.*)"$/s, '$1').trim();
    if (question !== '') {
      return { kind: 'standard', question };
    }
    errors.push({
      code: 'RETRO_NO_STANDARD',
      line: block.proposalLine ?? block.line,
      message: `judgement finding ${block.id} proposes no reviewer standard`,
    });
    return null;
  }
  errors.push({
    code: 'RETRO_BAD_KIND',
    line: block.kindLine ?? block.line,
    message: `finding ${block.id} has kind ${kind === null ? '(none)' : `"${kind}"`}, neither mechanical nor judgement`,
  });
  return null;
}

/**
 * Read one retro.
 *
 * Returns `{ file, findings, errors }`: `findings` is the `RetroModel` of the
 * contract, one entry per `## Finding <N>` heading in file order, whether or not
 * the block is well formed; `errors` carries the code, the 1-based line and the
 * message, and an absent field points at the block's heading because there is no
 * line of its own to name.
 */
export function parseRetro(text, file = 'retro.md') {
  const lines = String(text ?? '').split(/\r?\n/);
  const findings = [];
  const errors = [];
  let current = null;

  const flush = () => {
    if (current === null) {
      return;
    }
    const block = current;
    current = null;
    const kind = block.kind === null || block.kind === '' ? null : block.kind;
    const evidence = block.evidence === null || block.evidence === '' ? null : block.evidence;
    if (evidence === null || !CITATION.test(evidence)) {
      errors.push({
        code: 'RETRO_NO_EVIDENCE',
        line: block.line,
        message: `finding ${block.id} carries no file:line evidence`,
      });
    }
    findings.push({
      id: block.id,
      kind,
      evidence,
      applied: block.applied === null || block.applied === '' ? null : block.applied,
      proposal: proposalOf(block, kind, errors),
    });
  };

  lines.forEach((line, index) => {
    const heading = HEADING.exec(line);
    if (heading !== null) {
      flush();
      current = {
        id: heading[1],
        line: index + 1,
        kind: null,
        kindLine: null,
        evidence: null,
        proposal: null,
        proposalLine: null,
        applied: null,
      };
      return;
    }
    if (current === null) {
      return;
    }
    const field = FIELD.exec(line);
    if (field === null) {
      return;
    }
    const value = field[2].trim();
    if (field[1] === 'Kind') {
      current.kind = value;
      current.kindLine = index + 1;
    } else if (field[1] === 'Evidence') {
      current.evidence = value;
    } else if (field[1] === 'Proposal') {
      current.proposal = value;
      current.proposalLine = index + 1;
    } else {
      current.applied = value;
    }
  });
  flush();

  if (findings.length === 0) {
    errors.push({
      code: 'RETRO_NO_FINDINGS',
      line: null,
      message: `${file} holds no finding block`,
    });
  }

  return { file, findings, errors };
}

/**
 * The findings of one retro.
 *
 * `text` is the `retro.md` of one specification, or null when it has none, which
 * reports nothing. Every error the parser files is `critical` or `warn` as the
 * catalogue states it; the result is sorted by line (null first), then code.
 */
export function checkRetro({ text, file = 'retro.md' } = {}) {
  if (typeof text !== 'string') {
    return [];
  }
  const parsed = parseRetro(text, file);
  const findings = parsed.errors.map((error) =>
    makeFinding(error.code, file, error.line ?? null, error.message));
  findings.sort(compareFindings);
  return findings;
}
