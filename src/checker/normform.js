// The normal form of a specification: the frozen claim, the absolute
// criterion, the algorithm in prose, the declaration resolver, the term rule
// and the cut-off (see specs/spec-normal-form/contracts/normal-form.md).
//
// Pure: text in, findings out. The module reads no file, imports no module a
// text names, and takes its tree access as a port, so every rule is provable
// against a memory tree.

import { makeFinding } from '../findings.js';
import { parseTasks } from '../markers.js';
import {
  CLAIM_WORDS,
  DECLARES,
  carriesClaimWord,
  claimsClosedSetUnbound,
  combinedSetClaimMessage,
  countedSetUnvalued,
  valueRunsOf,
} from './setclaim.js';

export { CLAIM_WORDS, valueRunsOf };

// The cut-off: a unit is judged when the `started` date of its primary artifact
// is not earlier than this day (contracts/normal-form.md, "The cut-off"). A unit
// started on this day is judged, because the rule landed that day.
export const SINCE = '2026-12-11';

// The units whose text was written before the constant and which were never
// started, so their frontmatter holds no date to read. Each row carries the day
// the unit was already in the tree - the latest day before the constant, which
// is all these rows claim - and the reason it is excused. The test refuses a row
// whose directory is gone and a row whose date the constant does not follow.
export const EXEMPT = Object.freeze([
  Object.freeze({
    unit: 'seams',
    date: '2026-12-10',
    reason: 'written before the constant and never started, so its frontmatter holds no start date to read',
  }),
  Object.freeze({
    unit: 'retro-register',
    date: '2026-12-10',
    reason: 'written before the constant and never started, so its frontmatter holds no start date to read',
  }),
  Object.freeze({
    unit: 'blocked-frontier',
    date: '2026-12-10',
    reason: 'written before the constant and never started, so its frontmatter holds no start date to read',
  }),
  Object.freeze({
    unit: 'schema-profiles-explore',
    date: '2026-12-10',
    reason: 'written before the constant and never started, so its frontmatter holds no start date to read',
  }),
]);

// The frozen lists the contract fixes. A checker extends one by adding to the
// constant and to the contract's sentence in the same diff, never by a local
// exception.

// Shape 1, "the frozen claim", at either case, is shared with the counted-set scan in setclaim.js.

// Shape 2, "the absolute criterion": the count, the at most one word between the
// count and its severity, and the severities of the catalogue.
export const CRITERION_COUNT_WORDS = Object.freeze(['zero', 'no', 'none']);
export const CRITERION_QUALIFIER_WORDS = Object.freeze([
  'new', 'finding', 'findings', 'error', 'errors', 'warning', 'warnings', 'at',
]);
export const CRITERION_SEVERITY_WORDS = Object.freeze(['critical', 'warn', 'info']);

// The baseline clause's directions, in the contract's order.
export const DIRECTION_WORDS = Object.freeze(['at-most', 'at-least', 'equal']);

// Shape 5, "the term": the section titles and the definitional separators.
export const VOCABULARY_TITLES = Object.freeze(['Terms', 'Glossary', 'Vocabulary']);
export const DEFINITION_SEPARATORS = Object.freeze([':', '—', '–', 'is', 'means', '=']);

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const HEADING_TITLE = /^ {0,3}#{1,6}\s+(.+?)\s*$/;
const TABLE_ROW = /^\s*\|/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])(?:\s|$)/;
const NUMBERED = /^ {0,3}\d+[.)](?:\s|$)/;
const STEP = NUMBERED;
const TASK_CARRIER = /^\s*-\s*(?:Files|Outputs|Inputs):/;
// A span names its path either in backticks or, for `bound:`, bare; `check:` keeps the backticks,
// because a contract states `(check: cmd: ...)` and a bare reading would claim `cmd:` as a path.
const SPAN = /\((check|bound):\s*(?:`([^`\s<]+)`|([^`\s<()]+))([^)\n]*)\)/g;
const BASELINE = new RegExp(
  `^\\s*(?:;\\s*baseline\\s+\\d+\\s+on\\s+(\\d{4}-\\d{2}-\\d{2})\\s+(${DIRECTION_WORDS.join('|')}))?\\s*$`,
);
const ABSOLUTE = new RegExp(
  `\\b(${CRITERION_COUNT_WORDS.join('|')})`
  + `(?:\\s+(?:${CRITERION_QUALIFIER_WORDS.join('|')}))?`
  + `\\s+(${CRITERION_SEVERITY_WORDS.join('|')})\\b`,
  'i',
);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// A heading ending in either form is an acceptance section: `## Acceptance` is what a light brief
// writes, `#### Acceptance Criteria` what a heavy intent writes.
const ACCEPTANCE_SUFFIXES = Object.freeze(['acceptance criteria', 'acceptance']);

const ROLES = Object.freeze(['intent', 'architecture', 'plan']);

const CLAIM_MESSAGE = 'this paragraph states a closed set and names neither a test nor a module that owns it; '
  + 'write (check: <test path>) or (bound: <path>) beside it, or drop the enumeration';
const CRITERION_MESSAGE = 'this criterion asserts an absolute quantity and carries no baseline clause; '
  + 'write (check: <test path>; baseline <n> on <YYYY-MM-DD> <direction>) beside it';
const ALGORITHM_MESSAGE = 'this block is four or more numbered steps in prose; '
  + 'name the module and the exported symbol that own it with (bound: <module path>::<symbol>)';

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
}

function stripCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function splitLines(text) {
  return asText(text).split(/\r?\n/);
}

function basename(file) {
  const parts = asText(file).split(/[\\/]/);
  return parts[parts.length - 1];
}

function endsWith(text, suffix) {
  return text !== null && text !== undefined && text.toLowerCase().endsWith(suffix);
}

function isAcceptanceTitle(title) {
  return ACCEPTANCE_SUFFIXES.some((suffix) => endsWith(title, suffix));
}

// `carriesClaimWord` is imported from setclaim.js.

/**
 * The declaration spans of one line, or of a text's first line.
 *
 * A span is `(check:` or `(bound:` followed by a path that holds no whitespace and
 * never begins with `<` — written in backticks, or bare after `bound:` — then an
 * optional baseline clause, then `)`. Everything else - the grammar samples of a
 * contract, a quoted prefix, a `<path>` placeholder - declares nothing and is not
 * a span.
 */
export function spansOf(text) {
  const line = asText(text);
  const spans = [];
  SPAN.lastIndex = 0;
  let match;
  while ((match = SPAN.exec(line)) !== null) {
    const target = match[2] ?? match[3];
    if (match[2] === undefined && match[1] === 'check') {
      continue;
    }
    const base = BASELINE.exec(match[4]);
    if (base === null) {
      continue;
    }
    const at = target.indexOf('::');
    spans.push({
      raw: match[0],
      kind: match[1],
      path: at === -1 ? target : target.slice(0, at),
      symbol: at === -1 ? null : target.slice(at + 2),
      baseline: base[1] === undefined ? null : { date: base[1], direction: base[2] },
    });
  }
  return spans;
}

/**
 * The terms a glossary holds, in the order the table states them, lowercased.
 *
 * The glossary is one table whose first column is `Term`; a header row, a
 * separator row and an empty cell are not terms. A text that is not a table
 * holds no term, so a project without a glossary is judged by nothing.
 */
export function glossaryTermsOf(text) {
  const source = asText(text);
  if (source.trim() === '') {
    return [];
  }
  const terms = [];
  const seen = new Set();
  for (const raw of splitLines(source)) {
    const line = stripCr(raw).trim();
    if (!TABLE_ROW.test(line)) {
      continue;
    }
    const cells = line.replace(/^\|/, '').replace(/\|$/, '').split('|');
    const term = asText(cells[0]).replace(/\*/g, '').trim();
    if (term === '' || /^[-: ]+$/.test(term) || term.toLowerCase() === 'term') {
      continue;
    }
    const key = term.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    terms.push(key);
  }
  return terms;
}

// A line defining a term the glossary holds: the term, then one of the
// definitional separators. The term is matched longest-first, so a two-word term
// wins over the one-word prefix of it.
function termAtLineStart(line, terms) {
  const lower = asText(line).trim().toLowerCase();
  for (const term of terms) {
    if (!lower.startsWith(term)) {
      continue;
    }
    const rest = lower.slice(term.length).replace(/^[ \t]+/, '');
    for (const separator of DEFINITION_SEPARATORS) {
      if (separator === 'is' || separator === 'means') {
        if (new RegExp(`^${separator}\\b`).test(rest)) {
          return term;
        }
        continue;
      }
      if (rest.startsWith(separator)) {
        return term;
      }
    }
  }
  return null;
}

// A line opens a statement when nothing precedes it, or when the previous non-empty line ended a
// sentence (`.`, `:`, `!`, `?`) or is a heading or a table row. A line whose first word is a term
// but which continues the previous sentence is prose, and prose defines nothing.
function opensStatement(lines, index) {
  for (let above = index - 1; above >= 0; above -= 1) {
    const line = stripCr(asText(lines[above]));
    if (line.trim() === '') {
      continue;
    }
    if (HEADING_TITLE.test(line) || TABLE_ROW.test(line)) {
      return true;
    }
    return /[.:!?]$/.test(line.trimEnd());
  }
  return true;
}

function endsParagraph(line) {
  return line.trim() === ''
    || HEADING_TITLE.test(line)
    || TABLE_ROW.test(line)
    || TASK_CARRIER.test(line);
}

/**
 * The paragraphs of a text, the unit the two text shapes are judged over.
 *
 * A paragraph is a run of consecutive lines that is ended by a blank line, a
 * heading, a table row, a fenced block or a line inside one, a task block's
 * `Files:`, `Outputs:` or `Inputs:` line, or a line that begins a list item -
 * which starts the next paragraph, because a list is several claims.
 */
export function paragraphsOf(text) {
  const lines = Array.isArray(text) ? text.map((line) => stripCr(asText(line))) : splitLines(text);
  const paragraphs = [];
  let current = [];
  let fence = null;

  const flush = () => {
    if (current.length > 0) {
      paragraphs.push({ start: current[0].number, lines: current });
    }
    current = [];
  };

  lines.forEach((raw, index) => {
    const line = stripCr(asText(raw));
    const number = index + 1;

    if (fence !== null) {
      const close = FENCE_CLOSE.exec(line);
      if (close !== null && close[1][0] === fence.char && close[1].length >= fence.length) {
        fence = null;
      }
      return;
    }

    const open = FENCE_OPEN.exec(line);
    if (open !== null) {
      flush();
      fence = { char: open[1][0], length: open[1].length };
      return;
    }

    if (endsParagraph(line)) {
      flush();
      return;
    }
    if (LIST_ITEM.test(line)) {
      flush();
    }
    current.push({ text: line, number });
  });
  flush();

  return paragraphs;
}

// The heading a line sits under, the heading lines themselves, and whether a
// line is a fence or sits inside one. A fence hides a heading, never a step.
function outlineOf(lines) {
  const titles = new Array(lines.length).fill(null);
  const headings = new Array(lines.length).fill(null);
  const fenced = new Array(lines.length).fill(false);
  let title = null;
  let fence = null;

  lines.forEach((raw, index) => {
    const line = stripCr(asText(raw));

    if (fence !== null) {
      fenced[index] = true;
      const close = FENCE_CLOSE.exec(line);
      if (close !== null && close[1][0] === fence.char && close[1].length >= fence.length) {
        fence = null;
      }
      titles[index] = title;
      return;
    }

    const open = FENCE_OPEN.exec(line);
    if (open !== null) {
      fenced[index] = true;
      fence = { char: open[1][0], length: open[1].length };
      titles[index] = title;
      return;
    }

    const match = HEADING_TITLE.exec(line);
    if (match !== null) {
      title = match[1].trim();
      headings[index] = title;
    }
    titles[index] = title;
  });

  return { titles, headings, fenced };
}

function isJudged(unit) {
  if (unit === null || unit === undefined || typeof unit !== 'object') {
    return true;
  }
  const started = typeof unit.started === 'string' ? unit.started.trim() : '';
  if (DATE.test(started)) {
    return started >= SINCE;
  }
  const name = typeof unit.name === 'string'
    ? unit.name
    : typeof unit.unit === 'string' ? unit.unit : null;
  if (name === null) {
    return true;
  }
  return !EXEMPT.some((row) => row.unit === name);
}

function roleOfFile(file) {
  const name = basename(file).toLowerCase();
  if (name === 'intent.md') {
    return 'intent';
  }
  if (name === 'architecture.md') {
    return 'architecture';
  }
  if (name === 'tasks.md') {
    return 'plan';
  }
  return 'other';
}

function roleOf(entry) {
  if (ROLES.includes(entry.role)) {
    return entry.role;
  }
  if (ROLES.includes(entry.kind)) {
    return entry.kind;
  }
  return roleOfFile(entry.file);
}

function artifactsOf(entries, planText) {
  const artifacts = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (entry === null || typeof entry !== 'object') {
      continue;
    }
    if (entry.kind === 'record') {
      continue;
    }
    const file = typeof entry.file === 'string' ? entry.file : 'artifact.md';
    artifacts.push({ file, text: asText(entry.text), role: roleOf(entry) });
  }
  if (planText !== null && planText !== undefined
    && !artifacts.some((artifact) => basename(artifact.file) === 'tasks.md')) {
    artifacts.push({ file: 'tasks.md', text: planText, role: 'plan' });
  }
  return artifacts;
}

function taskListOf(value, text) {
  if (value !== null && typeof value === 'object') {
    if (value.tasks instanceof Map) {
      return [...value.tasks.values()];
    }
    if (Array.isArray(value.tasks)) {
      return value.tasks;
    }
  }
  return text === null ? [] : [...parseTasks(text).items.values()];
}

function planOf(plan) {
  const value = plan;
  const text = typeof value === 'string'
    ? value
    : value !== null && typeof value === 'object' && typeof value.text === 'string'
      ? value.text
      : null;
  const tasks = taskListOf(value, text);

  let outputs = null;
  if (value !== null && typeof value === 'object' && Array.isArray(value.outputs)) {
    outputs = value.outputs.filter((path) => typeof path === 'string');
  }
  if (outputs === null) {
    const seen = new Set();
    outputs = [];
    for (const task of tasks) {
      for (const path of Array.isArray(task.outputs) ? task.outputs : []) {
        if (!seen.has(path)) {
          seen.add(path);
          outputs.push(path);
        }
      }
    }
  }
  return { text, tasks, outputs };
}

// The reason a declaration does not resolve, or null when it does. The tree is
// asked first, then the plan's `Outputs:` entries, which is how a test the unit
// is about to write resolves. A module the checker cannot read is reported and
// never imported.
function unresolvedOf(span, outputs, tree) {
  const canRead = tree !== null && tree !== undefined && typeof tree.has === 'function';
  const inTree = canRead && tree.has(span.path) === true;
  const inPlan = outputs.includes(span.path);
  if (!inTree && !inPlan) {
    return `${span.raw} names \`${span.path}\`, which exists nowhere and is output by no task of the specification`;
  }
  if (span.symbol === null) {
    return null;
  }
  // A planned module that does not exist yet is a symbol the author has not written: the plan's
  // `Outputs:` binds it at authoring time. Once the file exists, its exports are checked exactly.
  if (!inTree && inPlan) {
    return null;
  }
  const exportsOf = tree !== null && tree !== undefined && typeof tree.exportsOf === 'function'
    ? tree.exportsOf(span.path)
    : null;
  if (exportsOf === null || exportsOf === undefined) {
    return `${span.raw} names a module the checker cannot read, so it never imports it to check \`${span.symbol}\``;
  }
  const names = Array.isArray(exportsOf) ? exportsOf : [];
  if (!names.includes(span.symbol)) {
    return `${span.raw} names \`${span.symbol}\`, which \`${span.path}\` does not export`;
  }
  return null;
}

function declarationFindings(lines, file, outputs, tree) {
  const findings = [];
  lines.forEach((raw, index) => {
    for (const span of spansOf(stripCr(asText(raw)))) {
      const reason = unresolvedOf(span, outputs, tree);
      if (reason !== null) {
        findings.push(makeFinding('BINDING_UNRESOLVED', file, index + 1, `the declaration ${reason}`));
      }
    }
  });
  return findings;
}

function spanOfLines(paragraph) {
  return paragraph.lines.flatMap((line) => spansOf(line.text));
}

// The one claim finding a paragraph yields: a closed set named with no carrier beside it. A
// `(check: ...)` reference is a test that compares it and a `(bound: ...)` is the module that owns it,
// so either one binds the paragraph - read wider than `spansOf`, which resolves a path and keeps
// `check:` to its backticked form, because a declaration the resolver declines to resolve still means
// the claim names its carrier.
function tokenValue(text, token) {
  return text.slice(token.start + 1, token.end - 1).trim();
}

// The closed-set values anchored by a `(check: ...)` or `(bound: ...)` paragraph of one artifact, so
// a summary that names only those values is not reported as an unbound claim.
function anchoredValuesOf(paragraphs) {
  const anchored = new Set();
  for (const paragraph of paragraphs) {
    const text = paragraph.lines.map((line) => line.text).join('\n');
    if (!DECLARES.test(text)) {
      continue;
    }
    for (const run of valueRunsOf(text)) {
      if (run.length < 2) {
        continue;
      }
      for (const token of run) {
        anchored.add(tokenValue(text, token));
      }
    }
  }
  return anchored;
}

function claimFinding(paragraph, file, anchored) {
  const text = paragraph.lines.map((line) => line.text).join('\n');
  if (!carriesClaimWord(text)) {
    return null;
  }
  const unvalued = countedSetUnvalued(text);
  if (unvalued !== null) {
    if (!claimsClosedSetUnbound(text)) {
      return null;
    }
    const line = paragraph.start + text.slice(0, unvalued.index).split('\n').length - 1;
    return makeFinding(
      'SET_UNVALUED',
      file,
      line,
      combinedSetClaimMessage(unvalued.count, unvalued.noun),
    );
  }
  const runs = valueRunsOf(text);
  if (!runs.some((run) => run.length >= 2)) {
    return null;
  }
  if (claimsClosedSetUnbound(text) === false) {
    return null;
  }
  if (anchored.size > 0) {
    const values = runs.flat().map((token) => tokenValue(text, token));
    if (values.every((value) => anchored.has(value))) {
      return null;
    }
  }
  return makeFinding('CLAIM_UNBOUND', file, paragraph.start, CLAIM_MESSAGE);
}

function criterionFinding(paragraph, file) {
  const text = paragraph.lines.map((line) => line.text).join('\n');
  if (ABSOLUTE.exec(text) === null) {
    return null;
  }
  if (spanOfLines(paragraph).some((span) => span.baseline !== null)) {
    return null;
  }
  return makeFinding('CRITERION_ABSOLUTE', file, paragraph.start, CRITERION_MESSAGE);
}

function insideTaskBlock(line, tasks) {
  for (const task of tasks) {
    const block = task === null || typeof task !== 'object' ? null : task.block;
    if (block !== null && block !== undefined
      && line >= block.start && line <= block.end && line !== task.line) {
      return true;
    }
  }
  return false;
}

function criterionCarrier(role, paragraph, outline, tasks) {
  const title = outline.titles[paragraph.start - 1] ?? null;
  if (role === 'intent') {
    return NUMBERED.test(paragraph.lines[0].text) && isAcceptanceTitle(title);
  }
  if (role === 'architecture') {
    return title !== null && (title.toLowerCase() === 'verification' || title.toLowerCase() === 'testing');
  }
  if (role === 'plan') {
    return insideTaskBlock(paragraph.start, tasks);
  }
  return false;
}

function paragraphFindings(artifact, lines, outline, tasks) {
  const findings = [];
  const paragraphs = paragraphsOf(lines);
  const anchored = anchoredValuesOf(paragraphs);
  for (const paragraph of paragraphs) {
    if (criterionCarrier(artifact.role, paragraph, outline, tasks)) {
      const criterion = criterionFinding(paragraph, artifact.file);
      if (criterion !== null) {
        // A paragraph that is both a frozen claim and an absolute criterion
        // reports the criterion alone.
        findings.push(criterion);
        continue;
      }
    }
    const claim = claimFinding(paragraph, artifact.file, anchored);
    if (claim !== null) {
      findings.push(claim);
    }
  }
  return findings;
}

function declaredAt(lines, index) {
  const own = spansOf(stripCr(asText(lines[index])));
  const above = index > 0 ? spansOf(stripCr(asText(lines[index - 1]))) : [];
  return [...own, ...above].some((span) => span.kind === 'bound' && span.symbol !== null);
}

function isStepAt(lines, index, outline) {
  if (!STEP.test(stripCr(asText(lines[index])))) {
    return false;
  }
  return !isAcceptanceTitle(outline.titles[index]);
}

function procedureFindings(lines, file, outline) {
  const findings = [];
  let index = 0;
  while (index < lines.length) {
    if (!isStepAt(lines, index, outline)) {
      index += 1;
      continue;
    }
    let end = index;
    while (end + 1 < lines.length && isStepAt(lines, end + 1, outline)) {
      end += 1;
    }
    if (end - index + 1 >= 4 && !declaredAt(lines, index)) {
      findings.push(makeFinding('ALGORITHM_IN_PROSE', file, index + 1, ALGORITHM_MESSAGE));
    }
    index = end + 1;
  }
  return findings;
}

function termFindings(lines, file, outline, terms) {
  if (terms.length === 0) {
    return [];
  }
  const findings = [];
  lines.forEach((raw, index) => {
    if (outline.fenced[index]) {
      return;
    }
    const heading = outline.headings[index];
    if (heading !== null && heading !== undefined) {
      if (VOCABULARY_TITLES.some((name) => name.toLowerCase() === heading.toLowerCase())) {
        findings.push(makeFinding('TERM_REDEFINED', file, index + 1,
          `this \`${heading}\` section defines a vocabulary the project glossary already holds; keep the terms in glossary.md`));
      }
      return;
    }
    const term = termAtLineStart(stripCr(asText(raw)), terms);
    if (term !== null && opensStatement(lines, index)) {
      findings.push(makeFinding('TERM_REDEFINED', file, index + 1,
        `this text defines \`${term}\`, which the project glossary already holds; use the term and leave its meaning to glossary.md`));
    }
  });
  return findings;
}

function sortFindings(findings) {
  return findings.sort((a, b) => {
    if (a.file !== b.file) {
      return a.file < b.file ? -1 : 1;
    }
    if (a.line !== b.line) {
      return a.line < b.line ? -1 : 1;
    }
    if (a.code === b.code) {
      return 0;
    }
    return a.code < b.code ? -1 : 1;
  });
}

/**
 * Check one unit against the normal form.
 *
 * `artifacts` are the texts the run already holds, each `{ file, text, kind }`:
 * a `record` is never read. `plan` is the plan's text, or a parsed plan carrying
 * `text`, `tasks` and `outputs`; `glossary` is `glossary.md` read once at the
 * project root, or null. `unit` is `{ name, started }`, and `tree` is the port
 * the declaration resolver asks: `has(path)` and `exportsOf(path)`, which
 * answers the exported names of a module or null.
 *
 * One finding per shape, each at the contract's line; a text that fits none of
 * the shapes yields nothing, and a unit the cut-off does not judge yields
 * nothing at all.
 */
export function checkNormalForm(options = {}) {
  const given = options !== null && typeof options === 'object' ? options : {};
  if (!isJudged(given.unit)) {
    return [];
  }

  const plan = planOf(given.plan);
  const terms = glossaryTermsOf(given.glossary);
  const artifacts = artifactsOf(given.artifacts, plan.text);
  const findings = [];

  for (const artifact of artifacts) {
    const lines = splitLines(artifact.text);
    const outline = outlineOf(lines);
    if (basename(artifact.file).toLowerCase() === 'brief.md') {
      // The light brief keeps only the claims rules (`SET_UNVALUED`, `CLAIM_UNBOUND`) that protect
      // facts; the structural rules belong to the heavy suite.
      findings.push(...paragraphFindings(artifact, lines, outline, plan.tasks));
      continue;
    }
    findings.push(...declarationFindings(lines, artifact.file, plan.outputs, given.tree));
    findings.push(...paragraphFindings(artifact, lines, outline, plan.tasks));
    findings.push(...procedureFindings(lines, artifact.file, outline));
    findings.push(...termFindings(lines, artifact.file, outline, terms));
  }

  return sortFindings(findings);
}
