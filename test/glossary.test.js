// The project glossary, and the owners its rows name.
//
// A row is trusted only when its path exists in the tree and, when the cell
// names a symbol, the module exports it, so the table cannot drift from the code
// it describes. The term rule (`TERM_REDEFINED`) reads this same table through
// the normal-form checker's glossary reader: the columns `Term`, `Meaning` and
// `Owner` are the reader's contract. Wiring that reader into the report belongs
// to the wiring task, not to this file.

import { test } from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const COLUMNS = ['Term', 'Meaning', 'Owner'];
const SEPARATOR = /^:?-{3,}:?$/;

function cells(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

// The first pipe table of the text: its header row and every row below the
// separator, in the order written.
function parseGlossary(text) {
  const rows = [];
  let header = null;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) {
      continue;
    }
    const row = cells(line);
    if (header === null) {
      header = row;
      continue;
    }
    if (row.every((cell) => SEPARATOR.test(cell))) {
      continue;
    }
    rows.push(row);
  }
  return { header, rows };
}

function splitOwner(cell) {
  const at = cell.indexOf('::');
  if (at === -1) {
    return { path: cell, symbol: null };
  }
  return { path: cell.slice(0, at).trim(), symbol: cell.slice(at + 2).trim() };
}

// Every way the table fails to hold its owners real. Empty means the table is
// honest; the synthetic cases below are the same function over a wrong table.
async function problemsOf(text, root = ROOT) {
  const { header, rows } = parseGlossary(text);
  if (header === null) {
    return ['the glossary holds no term table'];
  }
  const problems = [];
  if (header.length !== COLUMNS.length || COLUMNS.some((name, at) => header[at] !== name)) {
    problems.push(`the columns are ${header.join(', ')}; they must be ${COLUMNS.join(', ')}`);
  }
  const [termAt, meaningAt, ownerAt] = COLUMNS.map((name) => header.indexOf(name));
  if (termAt === -1 || meaningAt === -1 || ownerAt === -1) {
    return problems;
  }

  const terms = new Set();
  for (const row of rows) {
    const line = row.join(' | ');
    if (row.length !== header.length) {
      problems.push(`a row has ${row.length} cells: ${line}`);
      continue;
    }
    const term = row[termAt];
    const meaning = row[meaningAt];
    const owner = row[ownerAt];

    if (term === '') {
      problems.push(`a row names no term: ${line}`);
    } else if (terms.has(term.toLowerCase())) {
      problems.push(`the term "${term}" is repeated`);
    } else {
      terms.add(term.toLowerCase());
    }

    if (meaning === '' || !meaning.endsWith('.')) {
      problems.push(`the term "${term}" has no meaning sentence`);
    }

    if (owner === '') {
      problems.push(`the term "${term}" names no owner`);
      continue;
    }
    const { path: ownerPath, symbol } = splitOwner(owner);
    const absolute = resolve(root, ownerPath.replace(/\\/g, '/'));
    if (ownerPath === '' || !existsSync(absolute)) {
      problems.push(`the owner of "${term}" is not in the tree: ${ownerPath}`);
      continue;
    }
    if (symbol === null) {
      continue;
    }
    let module;
    try {
      module = await import(pathToFileURL(absolute).href);
    } catch (error) {
      problems.push(`the owner of "${term}" does not import: ${ownerPath} (${error.message})`);
      continue;
    }
    if (!Object.hasOwn(module, symbol)) {
      problems.push(`the owner of "${term}" does not export "${symbol}": ${ownerPath}`);
    }
  }

  return problems;
}

cases("every owner in the glossary resolves (+1)", {
  "every owner in the glossary resolves": async () => {
  const text = readFileSync(join(ROOT, 'glossary.md'), 'utf8');
  assert.deepEqual(await problemsOf(text), []);
},
  "a glossary whose rows do not hold is refused": async () => {
  const header = '| Term | Meaning | Owner |\n| --- | --- | --- |\n';
  const cases = [
    ['a missing owner', '| kind | A lane. |  |', /names no owner/],
    ['an absent path', '| kind | A lane. | src/checker/absent.js::checkKind |', /not in the tree/],
    ['an absent symbol', '| kind | A lane. | src/checker/kind.js::absentSymbol |', /does not export/],
    ['a repeated term', '| kind | A lane. | src/checker/kind.js::checkKind |\n| Kind | Again. | src/findings.js::makeFinding |', /is repeated/],
    ['a missing meaning', '| kind |  | src/checker/kind.js::checkKind |', /no meaning sentence/],
  ];
  for (const [name, rows, expected] of cases) {
    const problems = await problemsOf(header + rows);
    assert.equal(problems.length, 1, `${name}: ${problems.join('; ')}`);
    assert.match(problems[0], expected, name);
  }
},
});
