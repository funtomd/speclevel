// Derived-count checker: the five totals of a specification, recomputed from
// its own artifacts and compared with every count stated in plain form.
//
// Pure: texts in, findings out. The module reads no file, spawns nothing and
// prints nothing; the caller passes the specification's artifacts as
// `{ file, text }` pairs, so a README or an example never reaches it (see
// specs/speclevel-mvp/contracts/spec-format.md, "### Derived counts").

import { makeFinding } from '../findings.js';

// The five kinds, each mapped to the totals key it names. A phrase outside this
// table is not a count of a list: a subset such as "5 GRAPH_* codes" and a word
// number such as "three mechanical principles" never match.
const KINDS = Object.freeze({
  tasks: 'tasks',
  waves: 'waves',
  principles: 'principles',
  contracts: 'contracts',
  'finding codes': 'findingCodes',
});

// The plain form `<n> <kind>`, plural only: "1 task" describes one item, not a
// list. One line may state more than one count.
const STATED_COUNT = /(\d+)\s+(tasks|waves|principles|contracts|finding codes)\b/g;

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
}

// `tasks` is a `parseTasks` result; anything else contributes no tasks.
function taskCount(tasks) {
  if (Array.isArray(tasks)) {
    return tasks.length;
  }
  if (tasks !== null && typeof tasks === 'object' && Array.isArray(tasks.order)) {
    return tasks.order.length;
  }
  return 0;
}

function waveCount(graph) {
  if (graph !== null && typeof graph === 'object' && Array.isArray(graph.waves)) {
    return graph.waves.length;
  }
  return 0;
}

/**
 * Recompute the five totals of one specification from its parsed artifacts.
 *
 * `tasks` is a `parseTasks` result, `graph` a `parseGraph` result,
 * `principles` a `parseRules` result, `contracts` the number of `.md` files in
 * `contracts/`, and `catalogue` the finding catalogue. Nothing here is typed by
 * hand: every total is a length or a count of the input.
 */
export function countTotals(input = {}) {
  const options = input !== null && typeof input === 'object' ? input : {};
  return {
    tasks: taskCount(options.tasks),
    waves: waveCount(options.graph),
    principles: Array.isArray(options.principles) ? options.principles.length : 0,
    contracts: Number.isInteger(options.contracts) && options.contracts >= 0 ? options.contracts : 0,
    findingCodes: Array.isArray(options.catalogue) ? options.catalogue.length : 0,
  };
}

/**
 * Every count one specification states, in file order and line order.
 *
 * Returns `[{ file, line, kind, stated }]`, where `kind` is one of `tasks`,
 * `waves`, `principles`, `contracts` or `finding codes` and `stated` is the
 * integer written in the text. A reference form writes no number, so it yields
 * nothing.
 */
export function findStatedCounts(texts) {
  const statements = [];
  const entries = Array.isArray(texts) ? texts : [];
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object') {
      continue;
    }
    const file = typeof entry.file === 'string' ? entry.file : '';
    const lines = asText(entry.text).split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      for (const match of lines[index].matchAll(STATED_COUNT)) {
        statements.push({
          file,
          line: index + 1,
          kind: match[2],
          stated: Number.parseInt(match[1], 10),
        });
      }
    }
  }
  return statements;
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
  if (a.code !== b.code) {
    return a.code < b.code ? -1 : 1;
  }
  return 0;
}

/**
 * One `DERIVED_MISMATCH` at `critical` per stated count that differs from its
 * total, with the file and the line of the statement. A specification whose
 * counts are right, or that writes only references, yields nothing.
 */
export function checkDerived(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const totals = input.totals !== null && typeof input.totals === 'object' ? input.totals : {};
  const findings = [];

  for (const statement of findStatedCounts(input.texts)) {
    const key = KINDS[statement.kind];
    const counted = Number.isInteger(totals[key]) ? totals[key] : 0;
    if (statement.stated !== counted) {
      findings.push(
        makeFinding(
          'DERIVED_MISMATCH',
          statement.file,
          statement.line,
          `states ${statement.stated} ${statement.kind}, the specification has ${counted}`,
        ),
      );
    }
  }

  findings.sort(compareFindings);
  return findings;
}
