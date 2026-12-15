// Contract-file checker: the `contracts/<domain>.md` grammar.
//
// Pure: text in, findings out. The module touches no filesystem, process or
// console; a caller passes `{ file, text }` pairs in.

import { makeFinding } from '../findings.js';

export const REQUIRED_SECTIONS = Object.freeze(['Interface', 'Inputs', 'Outputs', 'Errors']);

const ERRORS_TITLE = 'Errors';
const HEADING_RE = /^##[ \t]+(.*)$/;

// A closed heading (`## Errors ##`) carries an optional trailing run of `#`.
function titleOf(line) {
  const match = HEADING_RE.exec(line);
  if (match === null) {
    return null;
  }
  return match[1].replace(/[ \t]+#+[ \t]*$/, '').trim();
}

// Level-two sections with their body lines and the 1-based line of the heading.
// The body runs to the next level-two heading of any title, so `## Notes` ends
// an `## Errors` section and a level-three heading never does.
function sectionRanges(text) {
  const lines = String(text).split(/\r?\n/);
  const headings = [];
  for (let index = 0; index < lines.length; index += 1) {
    const title = titleOf(lines[index]);
    if (title !== null) {
      headings.push({ title, line: index + 1 });
    }
  }
  return headings.map((heading, position) => {
    const stop = position + 1 < headings.length ? headings[position + 1].line : lines.length + 1;
    return {
      title: heading.title,
      line: heading.line,
      bodyLines: lines.slice(heading.line, stop - 1),
    };
  });
}

export function parseSections(text) {
  return sectionRanges(text).map((section) => ({
    title: section.title,
    line: section.line,
    body: section.bodyLines.join('\n'),
  }));
}

// Split one Markdown table row into trimmed cells. A pipe escaped as `\|` (even inside a backtick
// code span) and a raw pipe inside a backtick code span are cell content, not column separators.
export function splitRow(line) {
  const text = String(line).trim();
  const cells = [];
  let cell = '';
  let inCode = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '\\' && text[index + 1] === '|') {
      cell += '|';
      index += 1;
      continue;
    }
    if (char === '`') {
      inCode = !inCode;
      cell += char;
      continue;
    }
    if (!inCode && char === '|') {
      cells.push(cell);
      cell = '';
      continue;
    }
    cell += char;
  }
  cells.push(cell);
  if (text.startsWith('|')) {
    cells.shift();
  }
  if (text.endsWith('|') && cells.length > 0 && cells[cells.length - 1].trim() === '') {
    cells.pop();
  }
  return cells.map((value) => value.trim());
}

function looksLikeRow(line) {
  return line.includes('|');
}

// A `| --- | :---: |` line: every cell is a dash run with optional alignment
// colons. Such a line is a separator, never a data row.
export function isSeparator(line) {
  if (!looksLikeRow(line)) {
    return false;
  }
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell));
}

// Every table in a run of body lines. A table starts where a `| --- |` separator
// follows a header row; its data rows continue until a blank or non-table line.
function readTables(bodyLines, firstLine) {
  const tables = [];
  let index = 1;
  while (index < bodyLines.length) {
    if (!isSeparator(bodyLines[index]) || isSeparator(bodyLines[index - 1])) {
      index += 1;
      continue;
    }
    const headerLine = bodyLines[index - 1];
    if (!looksLikeRow(headerLine)) {
      index += 1;
      continue;
    }
    const headerCells = splitRow(headerLine);
    const codeIndex = headerCells.indexOf('Code');
    const conditionIndex = headerCells.indexOf('Condition');
    const orderIndex = headerCells.findIndex((cell) => cell.toLowerCase() === 'order');
    const table = {
      headerLine: firstLine + index - 1,
      hasCode: codeIndex !== -1,
      hasCondition: conditionIndex !== -1,
      hasOrder: orderIndex !== -1,
      rows: [],
    };
    index += 1;
    while (index < bodyLines.length && looksLikeRow(bodyLines[index]) && !isSeparator(bodyLines[index])) {
      const cells = splitRow(bodyLines[index]);
      const missing = codeIndex === -1 || conditionIndex === -1;
      // `conditionCell` keeps the raw Condition text even when the *other*
      // column is absent, so the checker can tell "no Condition column" from
      // "a Condition column with an empty cell".
      const conditionCell = conditionIndex === -1 ? null : (cells[conditionIndex] ?? '');
      const row = {
        line: firstLine + index,
        code: missing ? null : (cells[codeIndex] ?? ''),
        condition: missing ? null : conditionCell,
        conditionCell,
      };
      if (orderIndex !== -1) {
        row.orderCell = cells[orderIndex] ?? '';
      }
      table.rows.push(row);
      index += 1;
    }
    tables.push(table);
  }
  return tables;
}

export function parseErrorRows(text) {
  const section = sectionRanges(text).find((entry) => entry.title === ERRORS_TITLE);
  if (section === undefined) {
    return [];
  }
  const rows = [];
  for (const table of readTables(section.bodyLines, section.line + 1)) {
    for (const row of table.rows) {
      const entry = {
        code: row.code,
        condition: row.condition,
        line: row.line,
        tableHeaderLine: table.headerLine,
      };
      if (table.hasOrder) {
        entry.order = row.orderCell;
      }
      rows.push(entry);
    }
  }
  return rows;
}

// A JavaScript keyword that can start a parenthesised expression; it is never a public name.
const SYMBOL_KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof', 'new', 'delete',
  'void', 'else', 'do', 'try', 'finally', 'throw', 'class', 'constructor', 'import', 'export',
  'default', 'const', 'let', 'var', 'await', 'yield', 'with', 'super', 'this', 'of', 'in',
]);

const FENCE_LINE = /^\s*(`{3,}|~{3,})/;
const FUNCTION_DECL = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/;
const ARROW_DECL = /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/;
const PROPERTY_ARROW = /^([A-Za-z_$][\w$]*)\s*[:=]\s*(?:async\s*)?\([^)]*\)\s*=>/;
const METHOD_DECL = /^(?:public\s+|private\s+|protected\s+|static\s+|readonly\s+|abstract\s+|async\s+|override\s+|get\s+|set\s+)*([A-Za-z_$][\w$]*)\??\s*\([^)]*\)\s*(?::[^{;=]+)?\s*(?:\{|;|$)/;

function countBraces(line) {
  const opens = (line.match(/\{/g) ?? []).length;
  const closes = (line.match(/\}/g) ?? []).length;
  return opens - closes;
}

// The symbol named by the first cell of a markdown table row, or null when the cell holds no
// declaration. A cell may be a backticked signature, a declaration in code form, or a bare name.
function tableSymbolName(cell) {
  const raw = String(cell ?? '').trim();
  if (raw === '') {
    return null;
  }
  const unquoted = raw.length >= 2 && raw.startsWith('`') && raw.endsWith('`') ? raw.slice(1, -1).trim() : raw;
  // A shape-table placeholder such as `cmd: <command>` names a grammar slot, not a declaration.
  if (/<[^<>\n]+>/.test(unquoted)) {
    return null;
  }
  const declared = FUNCTION_DECL.exec(unquoted)
    ?? ARROW_DECL.exec(unquoted)
    ?? PROPERTY_ARROW.exec(unquoted)
    ?? METHOD_DECL.exec(unquoted);
  if (declared !== null) {
    return SYMBOL_KEYWORDS.has(declared[1]) ? null : declared[1];
  }
  const bare = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\s+|const\s+|let\s+|var\s+)?([A-Za-z_$][\w$]*)\s*(?:\([^)]*\))?\s*(?::[^{;=]*)?$/.exec(unquoted);
  if (bare === null || SYMBOL_KEYWORDS.has(bare[1])) {
    return null;
  }
  return bare[1];
}

/**
 * The public function and method names a contract's `## Interface` block declares, with
 * the 1-based line of each declaration. Fenced code is read when the section carries a fence, and
 * a markdown table's first column is read in both shapes. A section without a fence is read whole.
 * Keywords, constructors, comments and private methods are skipped, and the body of a declaration
 * is skipped so a call inside it is not a declaration.
 */
export function parseInterfaceSymbols(text) {
  const section = sectionRanges(text).find((entry) => entry.title === 'Interface');
  if (section === undefined) {
    return [];
  }
  const lines = section.bodyLines;
  const hasFence = lines.some((line) => FENCE_LINE.test(line));
  const symbols = [];
  const seen = new Set();
  let fence = null;
  let depth = 0;
  let skipAt = null;

  const record = (name, line) => {
    if (name === '' || SYMBOL_KEYWORDS.has(name) || seen.has(name)) {
      return;
    }
    seen.add(name);
    symbols.push({ name, line });
  };

  const recordDeclaration = (line, absolute) => {
    const trimmed = line.trim();
    const before = depth;
    depth += countBraces(line);
    if (skipAt !== null) {
      if (before <= skipAt && depth <= skipAt) {
        skipAt = null;
      } else {
        return;
      }
    }
    if (trimmed === '' || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
      return;
    }
    if (/^(?:private|protected)\s/.test(trimmed)) {
      return;
    }

    const fn = FUNCTION_DECL.exec(trimmed);
    if (fn !== null) {
      record(fn[1], absolute);
      if (trimmed.includes('{')) skipAt = before;
      return;
    }
    const arrow = ARROW_DECL.exec(trimmed) ?? PROPERTY_ARROW.exec(trimmed);
    if (arrow !== null) {
      record(arrow[1], absolute);
      if (trimmed.includes('{')) skipAt = before;
      return;
    }
    const method = METHOD_DECL.exec(trimmed);
    if (method !== null) {
      record(method[1], absolute);
      if (trimmed.includes('{')) skipAt = before;
    }
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].replace(/\r$/, '');
    const absolute = section.line + 1 + index;
    const fenceMatch = FENCE_LINE.exec(line);
    if (fence !== null) {
      if (fenceMatch !== null && fenceMatch[1][0] === fence.char && fenceMatch[1].length >= fence.len) {
        fence = null;
        continue;
      }
      recordDeclaration(line, absolute);
      continue;
    }
    if (fenceMatch !== null) {
      fence = { char: fenceMatch[1][0], len: fenceMatch[1].length };
      continue;
    }

    if (looksLikeRow(line)) {
      const next = index + 1 < lines.length ? lines[index + 1].replace(/\r$/, '') : '';
      // The header row stands directly above its separator, and a separator is never a data row.
      if (isSeparator(line) || isSeparator(next)) {
        continue;
      }
      const symbolName = tableSymbolName(splitRow(line)[0]);
      if (symbolName !== null) {
        record(symbolName, absolute);
      }
      continue;
    }

    if (hasFence) {
      continue;
    }
    recordDeclaration(line, absolute);
  }
  return symbols;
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

function checkFile(file, text) {
  const findings = [];
  const sections = sectionRanges(text);
  const present = new Set(sections.map((section) => section.title));

  for (const title of REQUIRED_SECTIONS) {
    if (!present.has(title)) {
      findings.push(
        makeFinding(
          'CONTRACT_MISSING_SECTION',
          file,
          null,
          `contract is missing the "## ${title}" section`,
        ),
      );
    }
  }

  const errors = sections.find((section) => section.title === ERRORS_TITLE);
  if (errors === undefined) {
    return findings;
  }

  const tables = readTables(errors.bodyLines, errors.line + 1);
  const rowCount = tables.reduce((total, table) => total + table.rows.length, 0);
  if (rowCount === 0) {
    findings.push(
      makeFinding('CONTRACT_NO_ERROR_TABLE', file, null, 'the "## Errors" section holds no table row'),
    );
  }

  for (const table of tables) {
    if (!table.hasCode || !table.hasCondition) {
      const missing = [];
      if (!table.hasCode) missing.push('"Code"');
      if (!table.hasCondition) missing.push('"Condition"');
      findings.push(
        makeFinding(
          'CONTRACT_BAD_TABLE',
          file,
          table.headerLine,
          `error table header lacks ${missing.join(' and ')}`,
        ),
      );
    }
    for (const row of table.rows) {
      if (row.conditionCell === null || row.conditionCell === '') {
        findings.push(
          makeFinding(
            'CONTRACT_ERROR_NO_CONDITION',
            file,
            row.line,
            'error row leaves the Condition cell empty',
          ),
        );
      }
    }
  }

  return findings;
}

export function checkContracts({ files } = {}) {
  const list = Array.isArray(files) ? files : [];
  // A specification without contracts is legal: the light lane never has one, and a heavy
  // specification whose work touches no interface leaves the directory empty. Nothing to judge is
  // not a finding.
  if (list.length === 0) {
    return [];
  }
  const findings = [];
  for (const entry of list) {
    findings.push(...checkFile(entry.file, entry.text));
  }
  findings.sort(compareFindings);
  return findings;
}
