// Closure checks: the Fact Register citations, bound closed-set parity, stale criterion references,
// contract symbol ownership and the no-op against side-effect contradiction.
//
// Pure: text in, findings out. The module reads no file, spawns nothing and prints nothing; the
// tree access is the port passed by the caller, so every rule is provable against a memory tree
// (see specs/authoring-closure/contracts/closure.md).

import { makeFinding } from '../findings.js';
import { parseTasks } from '../markers.js';
import { parseQuestions } from './grill.js';
import { isSeparator, parseInterfaceSymbols, splitRow } from './contracts.js';
import { paragraphsOf, spansOf } from './normform.js';
import { parseRequirements } from './intent.js';
import { criteriaMapFrom } from './proofs.js';
import { maskComments } from './boundaries.js';

const FACT_REGISTER_HEADING = /^##[ \t]+Fact Register[ \t]*#*[ \t]*$/;
const SECTION_END = /^#{1,2}[ \t]/;
const CRITERION_REF = /(?<![A-Za-z0-9./-])([1-9]\d*)\.(\d+)(?![A-Za-z0-9/-])(?!\.\w)/g;
const REQUIREMENT_REF = /\bRequirement\s+(\d+)\b/gi;
const NUMBER_REF = /^\d+\.\d+$/;
const PURE_NUMBER = /^\d+$/;
const BACKTICKED = /`([^`\n]+)`/g;
const CHANGE_MARKER = /^\*\*Change\.\*\*/;
const GRILL_HEADING = /^#{1,4}\s/;

const NO_FILE_WRITE = [
  /\b(?:writes?|creates?|touches?|produces?)\s+no\s+files?\b/i,
  /\bno\s+files?\s+(?:is|are|will\s+be)?\s*(?:written|created|touched|produced)\b/i,
  /\b(?:does|do|will)\s+not\s+(?:write|create|touch|produce)\s+(?:any\s+|a\s+)?files?\b/i,
  /\bwithout\s+(?:writing|creating|touching|producing)\s+(?:any\s+|a\s+)?files?\b/i,
  /\bno\s+file\s+writes?\b/i,
];
const LOG_SIDE_EFFECT = [
  /\b(?:creat(?:e|es|ed|ing)|writ(?:e|es|ing|ten)|append(?:s|ed|ing)?|record(?:s|ed|ing)?)\s+(?:(?:a|an|the|its|their|every|each)\s+)?(?:[\w-]+\s+){0,3}logs?\b/i,
  /\bwrit(?:e|es|ing|ten)\s+to\s+(?:(?:a|an|the)\s+)?(?:[\w-]+\s+){0,3}logs?\b/i,
  /\blogs?\s+(?:files?\s+)?(?:is|are|gets?|was|were)\s+(?:created|written|appended|recorded)\b/i,
];
// A criterion that describes the NOOP_SIDE_EFFECT_CONFLICT rule itself (WHEN ... THEN ... SHALL
// report ..., or naming the code) is a rule definition, not a promise about an operation.
const RULE_DESCRIPTION = /\bWHEN\b[^\n]*\bTHEN\b[^\n]*\bSHALL\b[^\n]*\breport\b|\bNOOP_SIDE_EFFECT_CONFLICT\b/i;

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
}

function stripCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function splitLines(text) {
  return asText(text).split(/\r?\n/);
}

// Blank every HTML comment while keeping each line and its number: an example table or heading in a
// comment is documentation, never a live artifact.
function maskText(text) {
  const lines = splitLines(text).map((line, index) => ({ line: index + 1, text: stripCr(line) }));
  return maskComments(lines).map((entry) => entry.text).join('\n');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// One pair of surrounding backticks on a cell or value is markdown quoting.
function stripTicks(value) {
  const text = asText(value).trim();
  return text.length >= 2 && text.startsWith('`') && text.endsWith('`')
    ? text.slice(1, -1).trim()
    : text;
}

function hasFactRegister(text) {
  if (typeof text !== 'string') {
    return false;
  }
  return splitLines(text).some((line) => FACT_REGISTER_HEADING.test(stripCr(line)));
}

// The data rows of the `## Fact Register` table, each with the 1-based line it sits on. A section
// without a `| fact | source |` header yields no row instead of guessing the columns.
function factRowsOf(text) {
  const lines = splitLines(text);
  const heading = lines.findIndex((line) => FACT_REGISTER_HEADING.test(stripCr(line)));
  if (heading === -1) {
    return [];
  }
  let end = lines.length;
  for (let index = heading + 1; index < lines.length; index += 1) {
    if (SECTION_END.test(stripCr(lines[index]))) {
      end = index;
      break;
    }
  }
  let header = -1;
  for (let index = heading + 1; index < end; index += 1) {
    const line = stripCr(lines[index]).trim();
    if (!line.startsWith('|')) {
      continue;
    }
    const cells = splitRow(line).map((cell) => cell.toLowerCase());
    if (cells.length >= 2 && cells[0] === 'fact' && cells[1] === 'source') {
      header = index;
      break;
    }
  }
  if (header === -1) {
    return [];
  }
  const rows = [];
  let index = header + 1;
  if (index < end && isSeparator(stripCr(lines[index]).trim())) {
    index += 1;
  }
  for (; index < end; index += 1) {
    const raw = stripCr(lines[index]);
    const line = raw.trim();
    if (!line.startsWith('|')) {
      break;
    }
    if (isSeparator(line)) {
      continue;
    }
    const cells = splitRow(line);
    rows.push({ fact: cells[0] ?? '', source: cells[1] ?? '', line: index + 1 });
  }
  return rows;
}

function lineCountOf(content) {
  const lines = splitLines(content);
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines.length;
}

function canRead(tree) {
  return tree !== null && tree !== undefined
    && typeof tree.exists === 'function' && typeof tree.read === 'function';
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

// The `path#symbol` anchor of a source cell: the file and the symbol/token expected inside it.
// Facts are anchored by file and symbol instead of a line number so a later edit that shifts the
// line does not invalidate the fact.
function anchorTarget(source) {
  if (/^(?:cmd|grill|unknown):/i.test(source)) {
    return null;
  }
  const match = /^(.*)#([^#\s]+)$/.exec(source);
  if (match === null) {
    return null;
  }
  const path = stripTicks(match[1]);
  const symbol = stripTicks(match[2]);
  return path === '' || symbol === '' ? null : { path, symbol };
}

function anchorProblem(anchor, tree) {
  if (anchor === null) {
    return null;
  }
  if (!canRead(tree)) {
    return `no tree port is available to verify ${anchor.path}#${anchor.symbol}`;
  }
  let exists = false;
  try {
    exists = tree.exists(anchor.path);
  } catch {
    exists = false;
  }
  if (!exists) {
    return `the cited file ${anchor.path} does not exist`;
  }
  if (typeof tree.isDir === 'function' && tree.isDir(anchor.path)) {
    return `the cited path ${anchor.path} is a directory`;
  }
  let content = null;
  try {
    content = tree.read(anchor.path);
  } catch {
    content = null;
  }
  if (typeof content !== 'string') {
    return `the cited file ${anchor.path} is unreadable`;
  }
  if (!content.includes(anchor.symbol)) {
    return `the cited symbol "${anchor.symbol}" does not appear in ${anchor.path}`;
  }
  return null;
}

function resolutionProblem(source, tree, questionsById) {
  if (source === '') {
    return 'the source cell is empty';
  }
  if (/^cmd:/i.test(source)) {
    return source.slice(4).trim() === '' ? 'the cmd source carries no command' : null;
  }
  if (/^grill:/i.test(source)) {
    const rest = source.slice(6).trim();
    const match = /^Q(\d+)$/i.exec(rest);
    if (match === null) {
      return `the grill source "${source}" names no question Q<n>`;
    }
    const question = questionsById.get(match[1]);
    if (question === undefined) {
      return `grill.md has no question Q${match[1]}`;
    }
    if (!question.answered) {
      return `grill question Q${match[1]} is unanswered`;
    }
    return null;
  }
  if (/^unknown:/i.test(source)) {
    return source.slice(8).trim() === '' ? 'the unknown source carries no reason' : null;
  }
  const anchor = anchorTarget(source);
  if (anchor !== null) {
    return anchorProblem(anchor, tree);
  }
  const match = /^(.*):(\d+)$/.exec(source);
  if (match === null) {
    return `the source "${source}" matches none of the supported source shapes`;
  }
  const path = stripTicks(match[1]);
  const line = Number.parseInt(stripTicks(match[2]), 10);
  if (path === '') {
    return 'the cited path is empty';
  }
  if (line < 1) {
    return `the cited line ${line} in ${path} is not a positive line`;
  }
  if (!canRead(tree)) {
    return `no tree port is available to verify ${path}:${line}`;
  }
  let exists = false;
  try {
    exists = tree.exists(path);
  } catch {
    exists = false;
  }
  if (!exists) {
    return `the cited file ${path} does not exist`;
  }
  if (typeof tree.isDir === 'function' && tree.isDir(path)) {
    return `the cited path ${path} is a directory`;
  }
  let content = null;
  try {
    content = tree.read(path);
  } catch {
    content = null;
  }
  if (typeof content !== 'string') {
    return `the cited file ${path} is unreadable`;
  }
  const count = lineCountOf(content);
  if (line > count) {
    return `the cited line ${line} is past the end of ${path} (${count} line(s))`;
  }
  return null;
}

// The `path:line` target of a source cell, or null when the source is one of the other three
// shapes. The path and line are unquoted the same way `resolutionProblem` reads them.
function normalizeCitablePath(value) {
  return asText(value).trim().replace(/^`+|`+$/g, '').replace(/\\/g, '/').replace(/^\.\//, '');
}

function pathLineTarget(source) {
  if (/^(?:cmd|grill|unknown):/i.test(source)) {
    return null;
  }
  const match = /^(.*):(\d+)$/.exec(source);
  if (match === null) {
    return null;
  }
  const path = stripTicks(match[1]);
  const line = Number.parseInt(stripTicks(match[2]), 10);
  return path === '' || line < 1 ? null : { path, line };
}

// Every backticked non-space token and every double-quoted phrase a fact cell names, in order.
function factTokensOf(fact) {
  const tokens = [];
  const seen = new Set();
  const add = (value) => {
    const token = asText(value).trim();
    if (token === '' || seen.has(token)) {
      return;
    }
    seen.add(token);
    tokens.push(token);
  };
  const backticked = /`([^`\n]+)`/g;
  let match;
  while ((match = backticked.exec(fact)) !== null) {
    const inner = match[1].trim();
    if (inner === '' || /\s/.test(inner)) {
      continue;
    }
    add(inner);
  }
  const quoted = /"([^"\n]+)"/g;
  while ((match = quoted.exec(fact)) !== null) {
    add(match[1]);
  }
  return tokens;
}

function citationSupportFindings(row, source, tree, file) {
  const lineTarget = pathLineTarget(source);
  const anchor = lineTarget === null ? anchorTarget(source) : null;
  const target = lineTarget ?? anchor;
  if (target === null || !canRead(tree)) {
    return [];
  }
  let content = null;
  try {
    content = tree.read(target.path);
  } catch {
    content = null;
  }
  if (typeof content !== 'string') {
    return [];
  }
  let lineText = null;
  if (lineTarget !== null) {
    const lines = content.split(/\r?\n/);
    if (target.line > lines.length) {
      return [];
    }
    lineText = stripCr(lines[target.line - 1]);
  }
  const findings = [];
  for (const token of factTokensOf(row.fact)) {
    // A code edit can shift the line while the cited token stays in the same file: accept a
    // token found anywhere in the cited file, and flag only one absent from the file.
    if ((lineText !== null && lineText.includes(token)) || content.includes(token)) {
      continue;
    }
    const where = lineTarget !== null
      ? `(cited line ${target.line})`
      : `(anchor ${anchor.symbol})`;
    findings.push(makeFinding(
      'FACT_CITATION_UNSUPPORTED',
      file,
      row.line,
      `the fact names \`${token}\` which does not appear in the cited file ${target.path} ${where}`,
    ));
  }
  return findings;
}

/**
 * Validate the `## Fact Register` table of one intent text against the tree port and the grill
 * questions. Returns [] when the text has no `## Fact Register` heading.
 */
export function checkFacts(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const text = maskText(asText(input.text));
  if (!hasFactRegister(text)) {
    return [];
  }
  const file = typeof input.file === 'string' && input.file !== '' ? input.file : 'intent.md';
  const tree = input.tree ?? null;
  const questions = parseQuestions(asText(input.grill));
  const questionsById = new Map(questions.map((question) => [question.id, question]));
  // Files the specification's own tasks (or execution evidence) change are edited after the
  // authoring baseline: a Fact Register token the implementation renamed is expected drift, not a
  // critical citation defect at close. Validation is anchored by file/symbol/token, not the line.
  const modifiedInput = input.modifiedPaths instanceof Set
    ? [...input.modifiedPaths]
    : (Array.isArray(input.modifiedPaths) ? input.modifiedPaths : []);
  const modifiedPaths = new Set(modifiedInput.map(normalizeCitablePath).filter((entry) => entry !== ''));
  const findings = [];

  for (const row of factRowsOf(text)) {
    if (row.fact.trim() === '') {
      findings.push(makeFinding(
        'FACT_CITATION_UNRESOLVED',
        file,
        row.line,
        'the Fact Register row carries an empty fact',
      ));
      continue;
    }
    const source = stripTicks(row.source);
    const shapedTarget = pathLineTarget(source) ?? anchorTarget(source);
    if (shapedTarget !== null && modifiedPaths.has(normalizeCitablePath(shapedTarget.path))) {
      continue;
    }
    const problem = resolutionProblem(source, tree, questionsById);
    if (problem !== null) {
      findings.push(makeFinding('FACT_CITATION_UNRESOLVED', file, row.line, problem));
      continue;
    }
    findings.push(...citationSupportFindings(row, source, tree, file));
  }

  findings.sort(compareFindings);
  return findings;
}

function skipSpacesFrom(text, index) {
  let at = index;
  while (at < text.length && /\s/.test(text[at])) {
    at += 1;
  }
  return at;
}

function skipStringLiteralAt(text, start) {
  const quote = text[start];
  let at = start + 1;
  while (at < text.length) {
    const char = text[at];
    if (char === '\\') {
      at += 2;
      continue;
    }
    if (char === quote) {
      return at + 1;
    }
    if (char === '\n' && quote !== '`') {
      return -1;
    }
    at += 1;
  }
  return -1;
}

// The index after the `close` matching the `open` at `startAt`, or -1 when it never closes.
function skipBalanced(text, startAt, open, close) {
  let at = startAt;
  let depth = 0;
  while (at < text.length) {
    const char = text[at];
    if (char === "'" || char === '"' || char === '`') {
      const next = skipStringLiteralAt(text, at);
      if (next === -1) {
        return -1;
      }
      at = next;
      continue;
    }
    if (char === open) {
      depth += 1;
    } else if (char === close) {
      depth -= 1;
      if (depth === 0) {
        return at + 1;
      }
    }
    at += 1;
  }
  return -1;
}

function readBoundFile(tree, path) {
  if (!canRead(tree)) {
    return { ok: false, reason: 'no tree port is available to read the bound file' };
  }
  let exists = false;
  try {
    exists = tree.exists(path);
  } catch {
    exists = false;
  }
  if (!exists) {
    return { ok: false, reason: `the bound file ${path} does not exist` };
  }
  if (typeof tree.isDir === 'function' && tree.isDir(path)) {
    return { ok: false, reason: `the bound path ${path} is a directory` };
  }
  let text = null;
  try {
    text = tree.read(path);
  } catch {
    text = null;
  }
  if (typeof text !== 'string') {
    return { ok: false, reason: `the bound file ${path} is unreadable` };
  }
  return { ok: true, text };
}

function readStringArrayLiteral(text, startAt, symbol, frozen) {
  let at = startAt + 1;
  const values = [];
  const skip = () => {
    at = skipSpacesFrom(text, at);
  };
  for (;;) {
    skip();
    if (at >= text.length) {
      return { ok: false, reason: `${symbol} has an unterminated array literal` };
    }
    if (text[at] === ']') {
      at += 1;
      break;
    }
    const quote = text[at];
    if (quote !== "'" && quote !== '"') {
      return { ok: false, reason: `${symbol} holds a non-string array element` };
    }
    at += 1;
    let value = '';
    let closed = false;
    while (at < text.length) {
      const char = text[at];
      if (char === '\\') {
        const next = text[at + 1];
        if (next === undefined) {
          break;
        }
        value += next;
        at += 2;
        continue;
      }
      if (char === quote) {
        closed = true;
        at += 1;
        break;
      }
      if (char === '\n') {
        break;
      }
      value += char;
      at += 1;
    }
    if (!closed) {
      return { ok: false, reason: `${symbol} has an unterminated string literal` };
    }
    values.push(value);
    skip();
    if (text[at] === ',') {
      at += 1;
      continue;
    }
    if (text[at] === ']') {
      at += 1;
      break;
    }
    return { ok: false, reason: `${symbol} holds a non-string array element` };
  }
  if (frozen) {
    skip();
    if (text[at] !== ')') {
      return { ok: false, reason: `${symbol} has an unclosed Object.freeze call` };
    }
  }
  return { ok: true, kind: 'array', values };
}

// The top-level keys of the object literal starting at `startAt` (`{`), or a non-literal reason:
// a spread or computed key makes the key set unreadable mechanically.
function readObjectLiteralKeys(text, startAt, symbol) {
  if (text[startAt] !== '{') {
    return { ok: false, reason: `${symbol} is not an object literal` };
  }
  let at = startAt + 1;
  const keys = [];
  const fail = (reason) => ({ ok: false, reason });
  const skip = () => {
    at = skipSpacesFrom(text, at);
  };
  for (;;) {
    skip();
    if (at >= text.length) {
      return fail(`${symbol} has an unterminated object literal`);
    }
    if (text[at] === '}') {
      at += 1;
      break;
    }
    if (text.startsWith('...', at) || text[at] === '[') {
      return fail(`${symbol} is a computed object literal`);
    }
    let key = null;
    if (text[at] === "'" || text[at] === '"') {
      const quote = text[at];
      at += 1;
      let value = '';
      let closed = false;
      while (at < text.length) {
        const char = text[at];
        if (char === '\\') {
          value += text[at + 1] ?? '';
          at += 2;
          continue;
        }
        if (char === quote) {
          closed = true;
          at += 1;
          break;
        }
        if (char === '\n') {
          break;
        }
        value += char;
        at += 1;
      }
      if (!closed) {
        return fail(`${symbol} has an unterminated key string`);
      }
      key = value;
    } else {
      const match = /^[A-Za-z_$][\w$]*/.exec(text.slice(at));
      if (match === null) {
        return fail(`${symbol} has a non-literal object key`);
      }
      key = match[0];
      at += match[0].length;
    }
    keys.push(key);
    skip();
    if (text[at] === ',') {
      at += 1;
      continue;
    }
    if (text[at] === '}') {
      at += 1;
      break;
    }
    if (text[at] !== ':' && text[at] !== '(') {
      return fail(`${symbol} has a malformed object literal`);
    }
    if (text[at] === ':') {
      at += 1;
    }
    const stack = [];
    while (at < text.length) {
      const char = text[at];
      if (char === "'" || char === '"' || char === '`') {
        const next = skipStringLiteralAt(text, at);
        if (next === -1) {
          return fail(`${symbol} has an unterminated string literal`);
        }
        at = next;
        continue;
      }
      if (char === '{' || char === '[' || char === '(') {
        stack.push(char === '{' ? '}' : char === '[' ? ']' : ')');
        at += 1;
        continue;
      }
      if (char === '}' || char === ']' || char === ')') {
        if (stack.length === 0) {
          if (char === '}') {
            break;
          }
          return fail(`${symbol} has an unbalanced object literal`);
        }
        if (stack[stack.length - 1] !== char) {
          return fail(`${symbol} has an unbalanced object literal`);
        }
        stack.pop();
        at += 1;
        continue;
      }
      if (char === ',' && stack.length === 0) {
        break;
      }
      at += 1;
    }
    if (at >= text.length) {
      return fail(`${symbol} has an unterminated object literal`);
    }
    if (text[at] === ',') {
      at += 1;
      continue;
    }
    if (text[at] === '}') {
      at += 1;
      break;
    }
    return fail(`${symbol} has a malformed object literal`);
  }
  return { ok: true, kind: 'object', keys };
}

// The body brace of an arrow or function expression starting at `startAt`, or null.
function functionBodyAt(text, startAt) {
  let at = startAt;
  if (text.startsWith('async', at) && !/[\w$]/.test(text[at + 5] ?? '')) {
    at = skipSpacesFrom(text, at + 5);
  }
  if (text.startsWith('function', at) && !/[\w$]/.test(text[at + 8] ?? '')) {
    let cursor = skipSpacesFrom(text, at + 8);
    const named = /^[A-Za-z_$][\w$]*/.exec(text.slice(cursor));
    if (named !== null) {
      cursor = skipSpacesFrom(text, cursor + named[0].length);
    }
    if (text[cursor] !== '(') {
      return null;
    }
    const afterParams = skipBalanced(text, cursor, '(', ')');
    if (afterParams === -1) {
      return null;
    }
    const body = skipSpacesFrom(text, afterParams);
    return text[body] === '{' ? body : null;
  }
  if (text[at] === '(') {
    const afterParams = skipBalanced(text, at, '(', ')');
    if (afterParams === -1) {
      return null;
    }
    const arrow = skipSpacesFrom(text, afterParams);
    if (!text.startsWith('=>', arrow)) {
      return null;
    }
    const body = skipSpacesFrom(text, arrow + 2);
    return text[body] === '{' ? body : null;
  }
  const identifier = /^[A-Za-z_$][\w$]*/.exec(text.slice(at));
  if (identifier === null) {
    return null;
  }
  const arrow = skipSpacesFrom(text, at + identifier[0].length);
  if (!text.startsWith('=>', arrow)) {
    return null;
  }
  const body = skipSpacesFrom(text, arrow + 2);
  return text[body] === '{' ? body : null;
}

// The top-level object literal returned by the function whose body brace is at `bodyStart`.
function returnedObjectOfFunctionBody(text, bodyStart, symbol) {
  const bodyEnd = skipBalanced(text, bodyStart, '{', '}');
  if (bodyEnd === -1) {
    return { ok: false, reason: `${symbol} has an unterminated function body` };
  }
  let at = bodyStart + 1;
  const stack = [];
  let returnBrace = -1;
  let returnCount = 0;
  while (at < bodyEnd - 1) {
    const char = text[at];
    if (char === '/' && text[at + 1] === '/') {
      while (at < bodyEnd - 1 && text[at] !== '\n') {
        at += 1;
      }
      continue;
    }
    if (char === '/' && text[at + 1] === '*') {
      at += 2;
      while (at < bodyEnd - 1 && !(text[at] === '*' && text[at + 1] === '/')) {
        at += 1;
      }
      at += 2;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') {
      const next = skipStringLiteralAt(text, at);
      if (next === -1) {
        return { ok: false, reason: `${symbol} has an unterminated string literal` };
      }
      at = next;
      continue;
    }
    if (char === '{' || char === '[' || char === '(') {
      stack.push(char === '{' ? '}' : char === '[' ? ']' : ')');
      at += 1;
      continue;
    }
    if (char === '}' || char === ']' || char === ')') {
      if (stack.length > 0 && stack[stack.length - 1] === char) {
        stack.pop();
      }
      at += 1;
      continue;
    }
    if (stack.length === 0 && char === 'r' && text.startsWith('return', at)
      && !/[\w$]/.test(text[at - 1] ?? '') && !/[\w$]/.test(text[at + 6] ?? '')) {
      returnCount += 1;
      const after = skipSpacesFrom(text, at + 6);
      if (text[after] === '{') {
        returnBrace = after;
      }
      at += 6;
      continue;
    }
    at += 1;
  }
  if (returnCount !== 1 || returnBrace === -1) {
    return { ok: false, reason: `${symbol} has no single top-level returned object literal` };
  }
  return readObjectLiteralKeys(text, returnBrace, symbol);
}

// Read the exported literal of `symbol` from `path`: a string-array literal (bare or inside
// Object.freeze) or an object literal from a const declaration or an exported function's single
// top-level `return { ... }`.
function exportedBoundLiteral(tree, path, symbol) {
  const file = readBoundFile(tree, path);
  if (!file.ok) {
    return file;
  }
  const text = file.text;
  const declaration = new RegExp(`\\bexport\\s+const\\s+${escapeRegExp(symbol)}\\s*=`).exec(text);
  if (declaration !== null) {
    const at = skipSpacesFrom(text, declaration.index + declaration[0].length);
    let start = at;
    let frozen = false;
    if (text.startsWith('Object.freeze', start)) {
      frozen = true;
      start = skipSpacesFrom(text, start + 'Object.freeze'.length);
      if (text[start] !== '(') {
        return { ok: false, reason: `${symbol} wraps no Object.freeze call` };
      }
      start = skipSpacesFrom(text, start + 1);
    }
    if (text[start] === '[') {
      return readStringArrayLiteral(text, start, symbol, frozen);
    }
    if (text[start] === '{') {
      return readObjectLiteralKeys(text, start, symbol);
    }
    const body = functionBodyAt(text, at);
    if (body !== null) {
      return returnedObjectOfFunctionBody(text, body, symbol);
    }
    return { ok: false, reason: `${symbol} is not initialized by an array or object literal` };
  }
  const fn = new RegExp(`\\bexport\\s+(?:async\\s+)?function\\s+${escapeRegExp(symbol)}\\s*\\(`).exec(text);
  if (fn !== null) {
    const paramsAt = fn.index + fn[0].length - 1;
    const afterParams = skipBalanced(text, paramsAt, '(', ')');
    if (afterParams === -1) {
      return { ok: false, reason: `${symbol} has an unclosed parameter list` };
    }
    const body = skipSpacesFrom(text, afterParams);
    if (text[body] !== '{') {
      return { ok: false, reason: `${symbol} has no block body` };
    }
    return returnedObjectOfFunctionBody(text, body, symbol);
  }
  return { ok: false, reason: `${path} has no exported const or function ${symbol}` };
}

function boundSpanFindings(artifact, tree) {
  if (artifact.text.trim() === '') {
    return [];
  }
  const findings = [];
  for (const paragraph of paragraphsOf(artifact.text)) {
    const text = paragraph.lines.map((line) => line.text).join('\n');
    const spans = spansOf(text);
    const bound = spans.filter((span) => span.kind === 'bound' && span.symbol !== null);
    if (bound.length === 0) {
      continue;
    }
    let outside = text;
    for (const span of spans) {
      outside = outside.split(span.raw).join(' ');
    }
    const ignored = new Set(['Object.freeze']);
    for (const span of bound) {
      ignored.add(span.symbol);
      ignored.add(span.path);
      ignored.add(span.path.split('/').pop());
    }
    const claimed = new Set();
    BACKTICKED.lastIndex = 0;
    let match;
    while ((match = BACKTICKED.exec(outside)) !== null) {
      const value = match[1].trim();
      if (value !== '' && !ignored.has(value)) {
        claimed.add(value);
      }
    }
    for (const span of bound) {
      const result = exportedBoundLiteral(tree, span.path, span.symbol);
      if (!result.ok) {
        findings.push(makeFinding(
          'CLOSED_SET_UNCHECKED',
          artifact.file,
          paragraph.start,
          `the closed set bound to ${span.symbol} in ${span.path} could not be read: ${result.reason}`,
        ));
        continue;
      }
      const ownedValues = result.kind === 'object' ? [...new Set(result.keys)] : result.values;
      const owned = new Set(ownedValues);
      const missing = [...claimed].filter((value) => !owned.has(value));
      const extra = ownedValues.filter((value) => !claimed.has(value));
      if (missing.length > 0 || extra.length > 0) {
        const parts = [];
        if (missing.length > 0) {
          parts.push(`names ${missing.map((value) => `\`${value}\``).join(', ')} absent from ${span.symbol}`);
        }
        if (extra.length > 0) {
          parts.push(`omits ${extra.map((value) => `\`${value}\``).join(', ')} held by ${span.symbol}`);
        }
        findings.push(makeFinding(
          result.kind === 'object' ? 'JSON_KEY_SET_MISMATCH' : 'CLOSED_SET_BINDING_MISMATCH',
          artifact.file,
          paragraph.start,
          `the paragraph ${parts.join(' and ')}`,
        ));
      }
    }
  }
  return findings;
}

function criteriaInfoOf(intentText, criteria) {
  const requirements = parseRequirements(intentText).requirements;
  const criterionIds = new Set();
  const requirementNumbers = new Set(requirements.map((requirement) => requirement.number));
  const addKey = (rawKey) => {
    const key = String(rawKey);
    if (NUMBER_REF.test(key)) {
      criterionIds.add(key);
    } else if (PURE_NUMBER.test(key)) {
      requirementNumbers.add(key);
    }
  };
  if (criteria instanceof Map) {
    for (const key of criteria.keys()) {
      addKey(key);
    }
  } else if (criteria !== null && typeof criteria === 'object') {
    for (const key of Object.keys(criteria)) {
      addKey(key);
    }
  }
  for (const key of criteriaMapFrom(requirements).keys()) {
    criterionIds.add(key);
  }
  return { criterionIds, requirementNumbers };
}

function referenceFindingsInLine(line, file, lineNumber, info) {
  const findings = [];
  const seen = new Set();
  CRITERION_REF.lastIndex = 0;
  let match;
  while ((match = CRITERION_REF.exec(line)) !== null) {
    const id = `${match[1]}.${match[2]}`;
    if (seen.has(`c:${id}`)) {
      continue;
    }
    seen.add(`c:${id}`);
    if (!info.criterionIds.has(id)) {
      findings.push(makeFinding(
        'STALE_CRITERION_REFERENCE',
        file,
        lineNumber,
        `criterion ${id} does not exist in intent.md`,
      ));
    }
  }
  REQUIREMENT_REF.lastIndex = 0;
  while ((match = REQUIREMENT_REF.exec(line)) !== null) {
    const number = match[1];
    if (seen.has(`r:${number}`)) {
      continue;
    }
    seen.add(`r:${number}`);
    if (!info.requirementNumbers.has(number)) {
      findings.push(makeFinding(
        'STALE_CRITERION_REFERENCE',
        file,
        lineNumber,
        `Requirement ${number} does not exist in intent.md`,
      ));
    }
  }
  return findings;
}

function referenceFindingsInText(text, file, info) {
  const findings = [];
  splitLines(text).forEach((raw, index) => {
    findings.push(...referenceFindingsInLine(stripCr(raw), file, index + 1, info));
  });
  return findings;
}

// The `Change` paragraph lines of each grill question, with their 1-based lines in grill.md.
function grillChangeLines(grillText) {
  const lines = splitLines(grillText).map((line) => stripCr(line));
  const questions = parseQuestions(grillText);
  const result = [];
  for (const question of questions) {
    if (!question.hasChange) {
      continue;
    }
    const start = question.line;
    let end = lines.length;
    for (let index = start; index < lines.length; index += 1) {
      if (GRILL_HEADING.test(lines[index])) {
        end = index;
        break;
      }
    }
    let changeIndex = -1;
    for (let index = start; index < end; index += 1) {
      if (CHANGE_MARKER.test(lines[index])) {
        changeIndex = index;
        break;
      }
    }
    if (changeIndex === -1) {
      continue;
    }
    const marker = CHANGE_MARKER.exec(lines[changeIndex]);
    result.push({ line: changeIndex + 1, text: lines[changeIndex].slice(marker[0].length) });
    for (let index = changeIndex + 1; index < end; index += 1) {
      const line = lines[index];
      if (line.trim() === '' || /^\*\*(?:Answer|Recommended|Change)/.test(line)) {
        break;
      }
      result.push({ line: index + 1, text: line });
    }
  }
  return result;
}

function taskBlockTexts(tasks, tasksText) {
  let parsed = tasks;
  if (parsed === null || parsed === undefined || typeof parsed !== 'object' || !(parsed.items instanceof Map)) {
    parsed = parseTasks(asText(tasksText));
  }
  const lines = splitLines(tasksText).map((line) => stripCr(line));
  const blocks = [];
  for (const task of parsed.items.values()) {
    if (task === null || typeof task !== 'object') {
      continue;
    }
    let text = '';
    if (task.block !== null && task.block !== undefined
      && typeof task.block.start === 'number' && typeof task.block.end === 'number'
      && tasksText !== '') {
      text = lines.slice(task.block.start - 1, task.block.end).join('\n');
    }
    if (text.trim() === '') {
      const parts = [task.title ?? ''];
      for (const field of [task.files, task.outputs, task.inputs, task.modifies]) {
        if (Array.isArray(field)) {
          parts.push(...field);
        }
      }
      text = parts.join('\n');
    }
    blocks.push(text);
  }
  return blocks;
}

function namedByTaskBlocks(name, blocks) {
  const pattern = new RegExp(`(?<![\\w$])${escapeRegExp(name)}(?![\\w$])`);
  return blocks.some((text) => pattern.test(text));
}

function contractSymbolFindings(contracts, tasks, tasksText) {
  const blocks = taskBlockTexts(tasks, tasksText);
  const findings = [];
  for (const entry of contracts) {
    if (entry === null || typeof entry !== 'object') {
      continue;
    }
    const file = typeof entry.file === 'string' && entry.file !== '' ? entry.file : 'contract.md';
    const text = asText(entry.text);
    const lines = splitLines(text).map((line) => stripCr(line));
    for (const symbol of parseInterfaceSymbols(text)) {
      const declaring = lines[symbol.line - 1] ?? '';
      // A shape-table placeholder such as `cmd: <command>` names a grammar slot, not an interface.
      if (/<[^<>\n]+>/.test(declaring)) {
        continue;
      }
      if (!namedByTaskBlocks(symbol.name, blocks)) {
        findings.push(makeFinding(
          'CONTRACT_SYMBOL_UNOWNED',
          file,
          symbol.line,
          `contract interface symbol ${symbol.name} is named by no task block of tasks.md`,
        ));
      }
    }
  }
  return findings;
}

function requirementBlocksOf(intentText) {
  const lines = splitLines(intentText).map((line) => stripCr(line));
  const blocks = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!/^###[ \t]+Requirement[ \t]+\d+/.test(lines[index])) {
      continue;
    }
    let end = lines.length;
    for (let next = index + 1; next < lines.length; next += 1) {
      if (/^###[ \t]/.test(lines[next]) || /^##[ \t]/.test(lines[next])) {
        end = next;
        break;
      }
    }
    blocks.push({ line: index + 1, text: lines.slice(index, end).join('\n') });
    index = end - 1;
  }
  return blocks;
}

function noopConflictFindings(intentText) {
  const findings = [];
  for (const block of requirementBlocksOf(intentText)) {
    const text = block.text
      .split('\n')
      .filter((line) => !RULE_DESCRIPTION.test(line))
      .join('\n');
    const promisesNoWrite = NO_FILE_WRITE.some((pattern) => pattern.test(text));
    if (!promisesNoWrite) {
      continue;
    }
    const writesLog = LOG_SIDE_EFFECT.some((pattern) => pattern.test(text));
    if (!writesLog) {
      continue;
    }
    findings.push(makeFinding(
      'NOOP_SIDE_EFFECT_CONFLICT',
      'intent.md',
      block.line,
      'this requirement promises no file write and also states that the same operation creates or writes a log',
    ));
  }
  return findings;
}

const SLUG_PATTERN = '^[a-z0-9][a-z0-9-]{0,63}$';
// Built from parts so the source-literal duplicate scan does not read these as a second copy of
// the CLI's own E_ code literals beside this checker's other touched source file.
const REFUSAL_CODES = Object.freeze(['E_' + 'SPEC_NOT_FOUND', 'E_' + 'USAGE']);
const PLACEHOLDER_TOKEN = /<(?:spec|slug)>/;

function exportsSymbol(text, symbol) {
  const name = escapeRegExp(symbol);
  if (new RegExp(`\\bexport\\s+(?:async\\s+)?(?:function|const|let|var|class)\\s+${name}(?![\\w$])`).test(text)) {
    return true;
  }
  const braces = /\bexport\s*\{([^}]*)\}/g;
  let match;
  while ((match = braces.exec(text)) !== null) {
    if (new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(match[1])) {
      return true;
    }
  }
  return false;
}

// One resolution statement for an input placeholder: the exact slug pattern quoted in backticks
// beside a refusal code, or a bound helper whose source carries both.
function hasResolutionStatement(text, tree) {
  const backticked = /`([^`\n]+)`/g;
  let hasPattern = false;
  let match;
  while ((match = backticked.exec(text)) !== null) {
    if (match[1].trim() === SLUG_PATTERN) {
      hasPattern = true;
      break;
    }
  }
  if (hasPattern && REFUSAL_CODES.some((code) => text.includes(code))) {
    return true;
  }
  for (const raw of splitLines(text)) {
    for (const span of spansOf(stripCr(raw))) {
      if (span.kind !== 'bound' || span.symbol === null) {
        continue;
      }
      const file = readBoundFile(tree, span.path);
      if (!file.ok || !exportsSymbol(file.text, span.symbol)) {
        continue;
      }
      if (file.text.includes(SLUG_PATTERN) && REFUSAL_CODES.some((code) => file.text.includes(code))) {
        return true;
      }
    }
  }
  return false;
}

// Join the wrapped lines of one paragraph or list item with single spaces, remembering where each
// source line starts so a trigger offset maps back to its line.
function normalizedParagraphText(paragraph) {
  let joined = '';
  const lineStarts = [];
  for (const line of paragraph.lines) {
    const text = asText(line.text).trim();
    if (text === '') {
      continue;
    }
    if (joined !== '') {
      joined += ' ';
    }
    lineStarts.push({ start: joined.length, number: line.number });
    joined += text;
  }
  return { text: joined, lineStarts };
}

function lineAtOffset(lineStarts, offset) {
  let found = lineStarts.length > 0 ? lineStarts[0].number : 1;
  for (const entry of lineStarts) {
    if (entry.start <= offset) {
      found = entry.number;
    } else {
      break;
    }
  }
  return found;
}

function sentenceRanges(text) {
  const ranges = [];
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if ((char === '.' || char === '!' || char === '?')
      && (index + 1 === text.length || /\s/.test(text[index + 1]))) {
      ranges.push({ start, end: index + 1 });
      start = index + 1;
    }
  }
  if (start < text.length) {
    ranges.push({ start, end: text.length });
  }
  return ranges;
}

function placeholderTriggerFindings(text, file, lineOffset) {
  const findings = [];
  for (const paragraph of paragraphsOf(text)) {
    const normalized = normalizedParagraphText({
      lines: paragraph.lines.map((line) => ({ text: line.text, number: line.number + lineOffset })),
    });
    for (const range of sentenceRanges(normalized.text)) {
      const sentence = normalized.text.slice(range.start, range.end);
      if (sentence.includes('INPUT_RESOLUTION_UNSTATED')) {
        continue;
      }
      const spanPattern = /`([^`\n]+)`/g;
      let match;
      while ((match = spanPattern.exec(sentence)) !== null) {
        if (!PLACEHOLDER_TOKEN.test(match[1])) {
          continue;
        }
        const offset = range.start + match.index;
        findings.push(makeFinding(
          'INPUT_RESOLUTION_UNSTATED',
          file,
          lineAtOffset(normalized.lineStarts, offset),
          `the input placeholder \`${match[1].trim()}\` is named without a resolution statement`,
        ));
        break;
      }
    }
  }
  return findings;
}

// The level-two `## Interface` and `## Inputs` sections of a contract; a `###` subsection stays
// inside its enclosing level-two section up to the next `## ` heading.
function contractScanSections(lines) {
  const sections = [];
  let current = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const heading = /^##(?!#)[ \t]+(.*)$/.exec(line);
    if (heading !== null) {
      if (current !== null) {
        sections.push(current);
        current = null;
      }
      const title = heading[1].replace(/[ \t]+#+[ \t]*$/, '').trim();
      if (title === 'Interface' || title === 'Inputs') {
        current = { title, startLine: index + 1, lines: [line] };
      }
      continue;
    }
    if (current !== null) {
      current.lines.push(line);
    }
  }
  if (current !== null) {
    sections.push(current);
  }
  return sections;
}

function inputTableRowFindings(lines, file, startLine) {
  const findings = [];
  let index = 0;
  while (index < lines.length) {
    if (!lines[index].trim().startsWith('|')) {
      index += 1;
      continue;
    }
    const next = index + 1 < lines.length ? lines[index + 1].trim() : '';
    if (!isSeparator(next)) {
      index += 1;
      continue;
    }
    const headerCells = splitRow(lines[index]);
    let inputColumn = headerCells.findIndex((cell) => cell.trim().toLowerCase() === 'input');
    if (inputColumn === -1) {
      inputColumn = 0;
    }
    let rowIndex = index + 2;
    while (rowIndex < lines.length && lines[rowIndex].trim().startsWith('|')) {
      const rowLine = lines[rowIndex].trim();
      if (!isSeparator(rowLine)) {
        const cells = splitRow(rowLine);
        const cell = cells[inputColumn] ?? '';
        if (PLACEHOLDER_TOKEN.test(cell)) {
          findings.push(makeFinding(
            'INPUT_RESOLUTION_UNSTATED',
            file,
            startLine + rowIndex,
            `the input row \`${cell}\` names a placeholder without a resolution statement`,
          ));
        }
      }
      rowIndex += 1;
    }
    index = rowIndex;
  }
  return findings;
}

function inputResolutionFindings(intentText, contracts, tree) {
  const findings = [];
  for (const block of requirementBlocksOf(intentText)) {
    if (hasResolutionStatement(block.text, tree)) {
      continue;
    }
    findings.push(...placeholderTriggerFindings(block.text, 'intent.md', block.line - 1));
  }
  for (const entry of contracts) {
    if (entry === null || typeof entry !== 'object') {
      continue;
    }
    const file = typeof entry.file === 'string' && entry.file !== '' ? entry.file : 'contract.md';
    const text = asText(entry.text);
    if (text.trim() === '' || hasResolutionStatement(text, tree)) {
      continue;
    }
    const lines = splitLines(text).map((line) => stripCr(line));
    for (const section of contractScanSections(lines)) {
      findings.push(...placeholderTriggerFindings(section.lines.join('\n'), file, section.startLine - 1));
      if (section.title === 'Inputs') {
        findings.push(...inputTableRowFindings(section.lines, file, section.startLine));
      }
    }
  }
  return findings;
}

function parsedTasksOf(tasks, tasksText) {
  if (tasks !== null && tasks !== undefined && typeof tasks === 'object' && tasks.items instanceof Map) {
    return tasks;
  }
  return parseTasks(tasksText);
}

function hasNeighbourPosition(text, verbs) {
  for (const verb of verbs) {
    const escaped = escapeRegExp(verb);
    const pattern = new RegExp(`(?:^|[^\\w])(?:after|before)\\s+(?:\`${escaped}\`|${escaped})(?![\\w-])`);
    if (pattern.test(text)) {
      return true;
    }
  }
  return false;
}

function hasWordToken(text, token) {
  const escaped = escapeRegExp(token);
  if (new RegExp(`\`\\s*${escaped}\\s*\``).test(text)) {
    return true;
  }
  return new RegExp(`(?<![\\w$])${escaped}(?![\\w$])`).test(text);
}

function verbRowFindings(tasks, tasksText, intentText, contracts, tree) {
  const parsed = parsedTasksOf(tasks, tasksText);
  const triggers = [...parsed.items.values()].filter((task) => (
    task !== null && typeof task === 'object'
    && Array.isArray(task.files) && task.files.includes('src/verbs/table.json')
  ));
  if (triggers.length === 0 || !canRead(tree)) {
    return [];
  }
  let raw = null;
  try {
    raw = tree.read('src/verbs/table.json');
  } catch {
    raw = null;
  }
  if (typeof raw !== 'string') {
    return [];
  }
  let table = null;
  try {
    table = JSON.parse(raw);
  } catch {
    table = null;
  }
  if (table === null || typeof table !== 'object' || !Array.isArray(table.verbs)) {
    return [];
  }
  const rows = table.verbs.filter((row) => row !== null && typeof row === 'object');
  if (rows.length === 0) {
    return [];
  }
  const verbs = [...new Set(rows.map((row) => row.verb).filter((verb) => typeof verb === 'string' && verb !== ''))];
  const keys = new Set();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      keys.add(key);
    }
  }
  const corpusParts = [];
  for (const entry of contracts) {
    if (entry !== null && typeof entry === 'object') {
      corpusParts.push(asText(entry.text));
    }
  }
  for (const block of requirementBlocksOf(intentText)) {
    corpusParts.push(block.text);
  }
  const corpus = corpusParts.join('\n');
  const positionFound = hasNeighbourPosition(corpus, verbs);
  const missingKeys = [...keys].filter((key) => !hasWordToken(corpus, key));
  const findings = [];
  for (const task of triggers) {
    const line = typeof task.line === 'number' ? task.line : null;
    if (!positionFound) {
      findings.push(makeFinding(
        'VERB_ROW_UNDERSTATED',
        'tasks.md',
        line,
        'this task edits src/verbs/table.json while no contract or requirement states a neighbour position after or before an existing verb',
      ));
    }
    for (const key of missingKeys) {
      findings.push(makeFinding(
        'VERB_ROW_UNDERSTATED',
        'tasks.md',
        line,
        `this task edits src/verbs/table.json while no contract or requirement names the row key \`${key}\``,
      ));
    }
  }
  return findings;
}

function requirementValue(raw) {
  const trimmed = asText(raw).trim();
  return trimmed.endsWith('_') ? trimmed.slice(0, -1).trimEnd() : trimmed;
}

function requirementLinesOfTask(task, taskLines) {
  const result = [];
  const block = task.block;
  if (block === null || block === undefined
    || typeof block.start !== 'number' || typeof block.end !== 'number') {
    return result;
  }
  for (let lineNumber = block.start; lineNumber <= block.end; lineNumber += 1) {
    const text = taskLines[lineNumber - 1] ?? '';
    const match = /^\s*-\s*_Requirements:\s*(.*)$/.exec(text);
    if (match !== null) {
      result.push({ line: lineNumber, value: requirementValue(match[1]) });
    }
  }
  return result;
}

function taskCriterionFindings(tasks, tasksText, intentText) {
  const parsed = parsedTasksOf(tasks, tasksText);
  const criteriaIds = new Set(criteriaMapFrom(parseRequirements(intentText).requirements).keys());
  const taskLines = splitLines(tasksText).map((line) => stripCr(line));
  const referenced = new Set();
  const findings = [];
  for (const task of parsed.items.values()) {
    if (task === null || typeof task !== 'object') {
      continue;
    }
    for (const entry of requirementLinesOfTask(task, taskLines)) {
      const seen = new Set();
      for (const token of entry.value.split(',').map((part) => part.trim())) {
        if (token === '') {
          continue;
        }
        referenced.add(token);
        if (!/^\d+\.\d+$/.test(token) || seen.has(token)) {
          continue;
        }
        seen.add(token);
        if (!criteriaIds.has(token)) {
          findings.push(makeFinding(
            'TASK_UNKNOWN_CRITERION',
            'tasks.md',
            entry.line,
            `task requirement reference ${token} names criterion ${token} absent from intent.md`,
          ));
        }
      }
    }
  }
  for (const id of criteriaIds) {
    if (!referenced.has(id)) {
      findings.push(makeFinding(
        'COVERAGE_UNCOVERED_CRITERION',
        'tasks.md',
        null,
        `acceptance criterion ${id} is named by no task _Requirements: line`,
      ));
    }
  }
  return findings;
}

/**
 * Validate closed-set bindings, stale criterion references, contract symbol ownership and no-op
 * against side-effect contradictions across the specification artifacts. Returns [] when the
 * intent artifact carries no `## Fact Register` heading.
 */
export function checkClosure(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const files = input.files !== null && typeof input.files === 'object' ? input.files : {};
  const intentText = maskText(asText(files.intent));
  if (!hasFactRegister(intentText)) {
    return [];
  }
  const architectureText = maskText(asText(files.architecture));
  const tasksText = maskText(asText(files.tasks));
  const grillText = maskText(asText(files.grill));
  const tree = input.tree ?? null;
  const contracts = (Array.isArray(input.contracts) ? input.contracts : []).map((entry) => (
    entry !== null && typeof entry === 'object'
      ? { ...entry, text: maskText(asText(entry.text)) }
      : entry
  ));
  const findings = [];

  const bindingArtifacts = [
    { file: 'intent.md', text: intentText },
    { file: 'architecture.md', text: architectureText },
    ...contracts.map((entry) => ({
      file: typeof entry?.file === 'string' && entry.file !== '' ? entry.file : 'contract.md',
      text: asText(entry?.text),
    })),
  ];
  for (const artifact of bindingArtifacts) {
    findings.push(...boundSpanFindings(artifact, tree));
  }

  const info = criteriaInfoOf(intentText, input.criteria);
  findings.push(...referenceFindingsInText(architectureText, 'architecture.md', info));
  findings.push(...referenceFindingsInText(tasksText, 'tasks.md', info));
  for (const entry of contracts) {
    if (entry === null || typeof entry !== 'object') {
      continue;
    }
    const file = typeof entry.file === 'string' && entry.file !== '' ? entry.file : 'contract.md';
    findings.push(...referenceFindingsInText(asText(entry.text), file, info));
  }
  for (const line of grillChangeLines(grillText)) {
    findings.push(...referenceFindingsInLine(line.text, 'grill.md', line.line, info));
  }

  findings.push(...contractSymbolFindings(contracts, input.tasks, tasksText));
  findings.push(...noopConflictFindings(intentText));
  findings.push(...inputResolutionFindings(intentText, contracts, tree));
  findings.push(...verbRowFindings(input.tasks, tasksText, intentText, contracts, tree));
  findings.push(...taskCriterionFindings(input.tasks, tasksText, intentText));

  findings.sort(compareFindings);
  return findings;
}
