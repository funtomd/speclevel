// Edge-matrix checker: every requirement whose acceptance criteria mutate state states the operation's
// edge cases in one compact table, one row per operation and one column per edge with a named proof.
//
// Pure: text and line-numbered blocks in, findings out.

import { makeFinding } from '../findings.js';
import { stripTicks, tablesIn } from './boundaries.js';
import { proofFinding, proofTokensIn, validateCellProofs } from './proofs.js';

// Closed verb list: a requirement mutates state when one of its criteria carries one of these words
// as a whole word, case-insensitive. Kept conservative; extend only when a fixture shows a clear miss.
export const MUTATING_VERBS = Object.freeze([
  'add', 'adds', 'added',
  'remove', 'removes', 'removed',
  'delete', 'deletes', 'deleted',
  'update', 'updates', 'updated',
  'change', 'changes', 'changed',
  'set', 'sets',
  'toggle', 'toggles', 'toggled',
  'undo', 'undoes', 'undone',
  'redo', 'redoes',
  'restore', 'restores', 'restored',
  'move', 'moves', 'moved',
  'reset', 'resets',
  'clear', 'clears',
  'filter', 'filters', 'filtered',
  'sort', 'sorts', 'sorted',
  'create', 'creates',
  'write', 'writes', 'written',
  'save', 'saves',
  'select', 'selects', 'chosen', 'choose', 'chooses',
]);

const EDGE_COLUMNS = Object.freeze(['empty', 'exhausted', 'position', 'repeat', 'interleave', 'failure']);
const MATRIX_COLUMNS = Object.freeze(['operation', ...EDGE_COLUMNS]);
const NONE_CELL = /^(?:n\/a|-|\u2014)$/i;
const PROOF_REFERENCE = /\(\s*(?:check|observable):\s*[^)]*\)/g;
const MUTATING = new RegExp(
  `(?<![\\p{L}\\p{N}_-])(?:${MUTATING_VERBS.join('|')})(?![\\p{L}\\p{N}_-])`,
  'iu',
);

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
}

function normalizeColumn(cell) {
  return stripTicks(asText(cell)).toLowerCase();
}

function isEdgeTable(table) {
  const columns = table.columns.map(normalizeColumn);
  if (!columns.includes('operation')) {
    return false;
  }
  return EDGE_COLUMNS.some((name) => columns.includes(name));
}

function hasProof(value) {
  return proofTokensIn(value).some((token) => token.value !== '');
}

function validateTable(table, file, findings, ctx) {
  const columns = table.columns.map(normalizeColumn);
  const missing = MATRIX_COLUMNS.filter((name) => !columns.includes(name));
  if (missing.length > 0) {
    findings.push(makeFinding(
      'EDGE_MATRIX_UNSTATED',
      file,
      table.headerLine,
      `edge matrix lacks the ${missing.map((name) => `"${name}"`).join(', ')} column(s)`,
    ));
  }
  if (table.rows.length === 0) {
    findings.push(makeFinding(
      'EDGE_MATRIX_UNSTATED',
      file,
      table.headerLine,
      'edge matrix has no row',
    ));
    return;
  }

  const operationAt = columns.indexOf('operation');
  for (const row of table.rows) {
    const cell = (index) => stripTicks(asText(row.cells[index]));
    if (operationAt !== -1 && cell(operationAt) === '') {
      findings.push(makeFinding(
        'EDGE_MATRIX_UNSTATED',
        file,
        row.line,
        'edge-matrix row leaves the operation empty',
      ));
    }
    for (const name of EDGE_COLUMNS) {
      const at = columns.indexOf(name);
      if (at === -1) {
        continue;
      }
      const value = cell(at);
      if (NONE_CELL.test(value)) {
        continue;
      }
      if (!hasProof(value)) {
        findings.push(makeFinding(
          'EDGE_MATRIX_UNSTATED',
          file,
          row.line,
          `edge "${name}" cell "${value}" is neither n/a nor carries a proof (check: ...) or (observable: ...)`,
        ));
        continue;
      }
      for (const problem of validateCellProofs(value, ctx)) {
        findings.push(proofFinding(
          file,
          row.line,
          `edge "${name}" cell "${value}" ${problem}`,
          ctx.phase,
        ));
      }
    }
  }
}

/**
 * Check the edge matrices of a list of blocks (requirements of `intent.md`, or the acceptance section
 * of a brief), each `{ id, line, lines: [{ line, text }], criteria: [{ line, text }] }`. A requirement
 * whose criteria mutate state must carry an edge-matrix table; an edge table must carry all seven
 * columns, at least one row, and in every edge cell either `n/a` or a proof token that resolves
 * (a concrete check, a command, an observable, or a criterion id followed to one). Boundary tables
 * and other tables are ignored.
 */
export function checkEdgeMatrix({ blocks = [], file = 'intent.md', tree = null, tasks = null, phase = 'check', criteriaById = new Map() } = {}) {
  const findings = [];
  const ctx = { tree, tasks, phase, criteriaById };
  for (const block of Array.isArray(blocks) ? blocks : []) {
    if (block === null || typeof block !== 'object') {
      continue;
    }
    const criteria = Array.isArray(block.criteria) ? block.criteria : [];
    const mutates = criteria.some((criterion) =>
      MUTATING.test(asText(criterion?.text).replace(PROOF_REFERENCE, ' ')));
    const tables = tablesIn(block.lines).filter(isEdgeTable);
    if (mutates && tables.length === 0) {
      const label = block.id === undefined || block.id === null ? '' : ` ${block.id}`;
      findings.push(makeFinding(
        'EDGE_MATRIX_UNSTATED',
        file,
        block.line ?? null,
        `requirement${label} mutates state and carries no edge matrix`,
      ));
    }
    for (const table of tables) {
      validateTable(table, file, findings, ctx);
    }
  }
  return findings;
}
