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
  const match = /^(.*):(\d+)$/.exec(source);
  if (match === null) {
    return `the source "${source}" matches none of the four shapes`;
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
    const problem = resolutionProblem(source, tree, questionsById);
    if (problem !== null) {
      findings.push(makeFinding('FACT_CITATION_UNRESOLVED', file, row.line, problem));
    }
  }

  findings.sort(compareFindings);
  return findings;
}

// Read the exported string-array literal of `symbol` from the file `path` through the tree port.
function exportedStringArray(tree, path, symbol) {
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
  const declaration = new RegExp(`\\bexport\\s+const\\s+${escapeRegExp(symbol)}\\s*=`).exec(text);
  if (declaration === null) {
    return { ok: false, reason: `${path} has no exported const ${symbol}` };
  }
  let at = declaration.index + declaration[0].length;
  const skipWhitespace = () => {
    while (at < text.length && /\s/.test(text[at])) {
      at += 1;
    }
  };
  skipWhitespace();
  let frozen = false;
  if (text.startsWith('Object.freeze', at)) {
    frozen = true;
    at += 'Object.freeze'.length;
    skipWhitespace();
    if (text[at] !== '(') {
      return { ok: false, reason: `${symbol} wraps no Object.freeze call` };
    }
    at += 1;
    skipWhitespace();
  }
  if (text[at] !== '[') {
    return { ok: false, reason: `${symbol} is not initialized by an array literal` };
  }
  at += 1;
  const values = [];
  for (;;) {
    skipWhitespace();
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
    skipWhitespace();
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
    skipWhitespace();
    if (text[at] !== ')') {
      return { ok: false, reason: `${symbol} has an unclosed Object.freeze call` };
    }
  }
  return { ok: true, values };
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
    const claimed = new Set();
    BACKTICKED.lastIndex = 0;
    let match;
    while ((match = BACKTICKED.exec(outside)) !== null) {
      const value = match[1].trim();
      if (value !== '') {
        claimed.add(value);
      }
    }
    for (const span of bound) {
      const result = exportedStringArray(tree, span.path, span.symbol);
      if (!result.ok) {
        findings.push(makeFinding(
          'CLOSED_SET_UNCHECKED',
          artifact.file,
          paragraph.start,
          `the closed set bound to ${span.symbol} in ${span.path} could not be read: ${result.reason}`,
        ));
        continue;
      }
      const owned = new Set(result.values);
      const missing = [...claimed].filter((value) => !owned.has(value));
      const extra = result.values.filter((value) => !claimed.has(value));
      if (missing.length > 0 || extra.length > 0) {
        const parts = [];
        if (missing.length > 0) {
          parts.push(`names ${missing.map((value) => `\`${value}\``).join(', ')} absent from ${span.symbol}`);
        }
        if (extra.length > 0) {
          parts.push(`omits ${extra.map((value) => `\`${value}\``).join(', ')} held by ${span.symbol}`);
        }
        findings.push(makeFinding(
          'CLOSED_SET_BINDING_MISMATCH',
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

  findings.sort(compareFindings);
  return findings;
}
