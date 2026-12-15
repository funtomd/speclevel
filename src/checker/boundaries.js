// Boundary-table checker: every requirement that refuses a value states one row per input, with a
// closed normalize vocabulary, a closed after vocabulary, and refusal codes in the owning contract's
// error order. Also the cheap inverse of a contract symbol: every E_ code a criterion names exists in
// a contract's `## Errors` table.
//
// Pure: text and line-numbered blocks in, findings out.

import { makeFinding } from '../findings.js';
import { parseErrorRows, splitRow, isSeparator } from './contracts.js';
import { proofFinding, validateCellProofs } from './proofs.js';

export const NORMALIZE_WORDS = Object.freeze(['trim', 'trim+lower', 'number', 'none']);
export const AFTER_WORDS = Object.freeze(['resets', 'keeps', 'navigates', 'unchanged']);

const CODE_TOKEN = /\bE_[A-Z][A-Z0-9_]*\b/g;
// A proof token names how a criterion is proven, not what it refuses: an E_ code inside one (a test
// title mentioning a code) never makes the requirement refuse a value.
const PROOF_SPAN = /\(\s*(?:check|observable):\s*[^)]*\)/g;
const NORMALIZE_EXACT = /^exact:\s*\S/i;
const AFTER_VALUE = /^(?:(?:resets|keeps|navigates|unchanged)(?:\s+\S.*)?|defaults\s+(?!to\s*$)(?:to\s+)?\S.*)$/i;
const REFUSALS_NONE = /^(?:none|-|\u2014|n\/a)$/i;

export function stripTicks(value) {
  const text = String(value ?? '').trim();
  return text.length >= 2 && text.startsWith('`') && text.endsWith('`')
    ? text.slice(1, -1).trim()
    : text;
}

function codesIn(text) {
  return [...String(text ?? '').matchAll(CODE_TOKEN)].map((match) => match[0]);
}

/**
 * The error codes of every contract's `## Errors` table and the order each one is checked in: its
 * `Order` cell when the table carries one, its row position in the table otherwise. A code carries
 * the contract it came from so two contracts' independent orders are never compared.
 */
export function contractInfo(contracts) {
  const codes = new Set();
  const order = new Map();
  const list = Array.isArray(contracts) ? contracts : [];
  for (let scope = 0; scope < list.length; scope += 1) {
    const entry = list[scope];
    if (entry === null || typeof entry !== 'object' || typeof entry.text !== 'string') {
      continue;
    }
    let position = 0;
    for (const row of parseErrorRows(entry.text)) {
      const code = stripTicks(row.code);
      if (!/^E_[A-Z][A-Z0-9_]*$/.test(code)) {
        continue;
      }
      position += 1;
      codes.add(code);
      const parsed = row.order === undefined ? Number.NaN : Number(stripTicks(row.order));
      const value = Number.isFinite(parsed) ? parsed : position;
      if (!order.has(code)) {
        order.set(code, { value, scope });
      }
    }
  }
  return { codes, order };
}

// Blank every HTML comment while keeping each line and its number: an example table in a comment is
// documentation, never a live boundary table.
export function maskComments(lines) {
  let inComment = false;
  return lines.map(({ line, text }) => {
    let out = '';
    let index = 0;
    while (index < text.length) {
      if (inComment) {
        if (text.startsWith('-->', index)) {
          inComment = false;
          out += '   ';
          index += 3;
        } else {
          out += ' ';
          index += 1;
        }
        continue;
      }
      if (text.startsWith('<!--', index)) {
        inComment = true;
        out += '    ';
        index += 4;
        continue;
      }
      out += text[index];
      index += 1;
    }
    return { line, text: out };
  });
}

export function tablesIn(lines) {
  const masked = maskComments(Array.isArray(lines) ? lines : []);
  const tables = [];
  let index = 1;
  while (index < masked.length) {
    if (!isSeparator(masked[index].text) || isSeparator(masked[index - 1].text)) {
      index += 1;
      continue;
    }
    const header = masked[index - 1];
    if (!header.text.includes('|')) {
      index += 1;
      continue;
    }
    const columns = splitRow(header.text).map((cell) => cell.trim().toLowerCase());
    const rows = [];
    index += 1;
    while (index < masked.length && masked[index].text.includes('|') && !isSeparator(masked[index].text)) {
      rows.push({ line: masked[index].line, cells: splitRow(masked[index].text) });
      index += 1;
    }
    tables.push({ headerLine: header.line, columns, rows });
  }
  return tables;
}

function columnIndex(columns, name) {
  return columns.findIndex((cell) => cell === name || cell.replace(/\s+/g, ' ').startsWith(name));
}

const EDGE_NAMES = Object.freeze(['empty', 'exhausted', 'position', 'repeat', 'interleave', 'failure']);

function isBoundaryTable(table) {
  // An edge matrix (operation plus any edge column) is never read as a boundaries table.
  if (columnIndex(table.columns, 'operation') !== -1
    && EDGE_NAMES.some((name) => columnIndex(table.columns, name) !== -1)) {
    return false;
  }
  return columnIndex(table.columns, 'input') !== -1
    && columnIndex(table.columns, 'normalize') !== -1
    && columnIndex(table.columns, 'refusals') !== -1
    && columnIndex(table.columns, 'after') !== -1;
}

function checkNormalize(value) {
  if (NORMALIZE_EXACT.test(value)) {
    return true;
  }
  return NORMALIZE_WORDS.includes(value.toLowerCase());
}

function checkAfter(value) {
  return AFTER_VALUE.test(value);
}

function validateTable(table, file, info, findings, ctx) {
  const inputAt = columnIndex(table.columns, 'input');
  const normalizeAt = columnIndex(table.columns, 'normalize');
  const refusalsAt = columnIndex(table.columns, 'refusals');
  const afterAt = columnIndex(table.columns, 'after');
  const missing = [];
  if (inputAt === -1) missing.push('"input"');
  if (normalizeAt === -1) missing.push('"normalize"');
  if (refusalsAt === -1) missing.push('"refusals"');
  if (afterAt === -1) missing.push('"after"');
  if (missing.length > 0) {
    findings.push(makeFinding(
      'BOUNDARY_UNSTATED',
      file,
      table.headerLine,
      `boundaries table lacks the ${missing.join(', ')} column(s)`,
    ));
  }
  if (table.rows.length === 0) {
    findings.push(makeFinding(
      'BOUNDARY_UNSTATED',
      file,
      table.headerLine,
      'boundaries table has no row',
    ));
    return;
  }

  const cell = (row, index) => (index === -1 ? '' : String(row.cells[index] ?? '').trim());

  for (const row of table.rows) {
    // Any proof token a boundary cell carries must resolve; a bare criterion id follows that
    // criterion's own proof recursively and must end in a concrete proof, observable or command.
    for (const raw of Array.isArray(row.cells) ? row.cells : []) {
      const value = String(raw ?? '').trim();
      for (const problem of validateCellProofs(value, ctx)) {
        findings.push(proofFinding(
          file,
          row.line,
          `boundary cell "${value}" ${problem}`,
          ctx.phase,
        ));
      }
    }
    const input = cell(row, inputAt);
    if (inputAt !== -1 && input === '') {
      findings.push(makeFinding(
        'BOUNDARY_UNSTATED',
        file,
        row.line,
        'boundaries row leaves the input empty',
      ));
    }
    if (normalizeAt !== -1) {
      const normalize = cell(row, normalizeAt);
      if (!checkNormalize(normalize)) {
        findings.push(makeFinding(
          'BOUNDARY_UNSTATED',
          file,
          row.line,
          `normalize "${normalize}" is not exact: <values>, trim, trim+lower, number or none`,
        ));
      }
    }
    if (afterAt !== -1) {
      const after = cell(row, afterAt);
      if (!checkAfter(after)) {
        findings.push(makeFinding(
          'BOUNDARY_UNSTATED',
          file,
          row.line,
          `after "${after}" is not resets, keeps, navigates or unchanged (optionally with its target), or defaults to <value>`,
        ));
      }
    }
    if (refusalsAt !== -1) {
      const refusals = cell(row, refusalsAt);
      const codes = codesIn(refusals);
      if (refusals !== '' && codes.length === 0 && !REFUSALS_NONE.test(refusals)) {
        findings.push(makeFinding(
          'BOUNDARY_UNSTATED',
          file,
          row.line,
          `refusals "${refusals}" names no E_ error code`,
        ));
      }
      if (info === null) {
        continue;
      }
      for (const code of codes) {
        if (!info.codes.has(code)) {
          findings.push(makeFinding(
            'BOUNDARY_UNSTATED',
            file,
            row.line,
            `refusal ${code} is not in any contract's Errors table`,
          ));
        }
      }
      if (codes.length >= 2) {
        const known = codes
          .filter((code) => info.codes.has(code) && info.order.has(code))
          .map((code) => ({ code, ...info.order.get(code) }));
        if (known.length === codes.length && known.every((entry) => entry.scope === known[0].scope)) {
          let ordered = true;
          for (let index = 1; index < known.length; index += 1) {
            if (known[index].value <= known[index - 1].value) {
              ordered = false;
              break;
            }
          }
          if (!ordered) {
            findings.push(makeFinding(
              'BOUNDARY_UNSTATED',
              file,
              row.line,
              `refusals order ${codes.join(', ')} does not match the contract's Order`,
            ));
          }
        }
      }
    }
  }
}

/**
 * Check the boundary tables of a list of blocks (requirements of `intent.md`, or the acceptance
 * section of a brief). Each block carries `{ id, line, lines: [{ line, text }], criteria: [{ line,
 * text }] }`. A block whose criteria name an E_ code has an input; it must carry a boundaries table
 * with at least one row. `contracts` is a `contractInfo` result or the contract entries themselves.
 */
export function checkBoundaries({ blocks = [], file = 'intent.md', contracts = null, tree = null, tasks = null, phase = 'check', criteriaById = new Map() } = {}) {
  // A specification with no contract has no `## Errors` table to judge refusals against.
  const info = Array.isArray(contracts)
    ? (contracts.length === 0 ? null : contractInfo(contracts))
    : contracts;
  const findings = [];
  const ctx = { tree, tasks, phase, criteriaById };
  for (const block of Array.isArray(blocks) ? blocks : []) {
    if (block === null || typeof block !== 'object') {
      continue;
    }
    const criteria = Array.isArray(block.criteria) ? block.criteria : [];
    const hasInput = criteria.some((criterion) => {
      const body = String(criterion?.text ?? '').replace(PROOF_SPAN, '');
      return codesIn(body).length > 0;
    });
    const tables = tablesIn(block.lines).filter(isBoundaryTable);
    if (hasInput && tables.length === 0) {
      const label = block.id === undefined || block.id === null ? '' : ` ${block.id}`;
      findings.push(makeFinding(
        'BOUNDARY_UNSTATED',
        file,
        block.line ?? null,
        `requirement${label} refuses a value and carries no boundaries table`,
      ));
    }
    for (const table of tables) {
      // An empty skeleton (the template's header and separator, no row) says nothing until a
      // criterion next to it refuses a value; a block with no input carries only the skeleton.
      if (!hasInput && table.rows.length === 0) {
        continue;
      }
      validateTable(table, file, info, findings, ctx);
    }
  }
  return findings;
}

/**
 * The inverse of `checkCriterionCodes`: every E_ error code a contract's `## Errors` table declares
 * must be named by some acceptance criterion of the intent. One finding per unnamed code, reported at
 * `line` (the intent's requirement section, or null when it has none). No contracts means no facts
 * to check and no finding.
 */
export function checkContractErrorCodes({ criteria = [], file = 'intent.md', contracts = null, line = null } = {}) {
  if (contracts === null || contracts === undefined) {
    return [];
  }
  if (Array.isArray(contracts) && contracts.length === 0) {
    return [];
  }
  const info = Array.isArray(contracts) ? contractInfo(contracts) : contracts;
  const named = new Set();
  for (const criterion of Array.isArray(criteria) ? criteria : []) {
    if (criterion === null || typeof criterion !== 'object') {
      continue;
    }
    for (const code of codesIn(criterion.text)) {
      named.add(code);
    }
  }
  const findings = [];
  for (const code of info.codes) {
    if (!named.has(code)) {
      findings.push(makeFinding(
        'CONTRACT_ERROR_NO_CRITERION',
        file,
        line,
        `contract code ${code} is named by no acceptance criterion`,
      ));
    }
  }
  return findings;
}

/**
 * Every E_ error code a criterion names must exist in a contract's `## Errors` table. `contracts` is
 * a `contractInfo` result or the contract entries; when it is null the run has no contract facts and
 * reports nothing.
 */
export function checkCriterionCodes({ criteria = [], file = 'intent.md', contracts = null } = {}) {
  if (contracts === null || contracts === undefined) {
    return [];
  }
  if (Array.isArray(contracts) && contracts.length === 0) {
    return [];
  }
  const info = Array.isArray(contracts) ? contractInfo(contracts) : contracts;
  const findings = [];
  for (const criterion of Array.isArray(criteria) ? criteria : []) {
    if (criterion === null || typeof criterion !== 'object') {
      continue;
    }
    const codes = [...new Set(codesIn(criterion.text))];
    for (const code of codes) {
      if (!info.codes.has(code)) {
        findings.push(makeFinding(
          'CRITERION_CODE_UNKNOWN',
          file,
          criterion.line ?? null,
          `criterion names ${code}, which is not in any contract's Errors table`,
        ));
      }
    }
  }
  return findings;
}
