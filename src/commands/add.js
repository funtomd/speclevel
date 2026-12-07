// `add` appends one block skeleton of a chosen kind and owns its number (Requirement 43).
//
// The skeleton comes from `assets/blocks/<kind>.md`; the command fills only the placement and the
// number, so every decision an author must make stays a placeholder marker and the new block is red
// under `check` until it is filled. The one kind that touches two places is `task`: the block lands at
// the end of the named wave's run and the number joins that wave in `## Task Dependency Graph`, in a
// single write, so the number exists in both places or in neither.
//
// `appendTask` and `nextTaskNumber` are exported because `amend apply` appends the tasks of an
// amendment the same way and must not grow a second, drifting copy of the graph mutation.

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { AMENDMENT_DIR } from '../amend.js';
import { findGraphBlock, parseGraph } from '../checker/graph.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { isNonEmptyDir, readText, writeAtomic } from '../fs-utils.js';
import { parseTasks } from '../markers.js';

const BUNDLED_BLOCKS = fileURLToPath(new URL('../../assets/blocks/', import.meta.url));

// The eight addable kinds, in the order the format contract names them.
export const KINDS = Object.freeze([
  'requirement',
  'task',
  'contract',
  'error-code',
  'question',
  'round',
  'deviation',
  'fragment',
]);

// The spec slug rule of `new`; a name that cannot match it names no specification.
const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

// A contract domain is a file name without `.md`: lowercase, digits and hyphens, never a path.
const DOMAIN_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

// The artifacts that make a directory a specification (the discovery rule of contracts/spec-format.md).
const ARTIFACT_FILES = Object.freeze([
  'intent.md',
  'architecture.md',
  'tasks.md',
  'grill.md',
  'review.md',
  'deviations.md',
]);
const ARTIFACT_DIRS = Object.freeze(['contracts', 'amendments']);

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const H2 = /^##(?:[ \t]|$)/;
const H1_TO_H3 = /^#{1,3}[ \t]/;

const REQUIREMENT_HEADING = /^###\s+Requirement\s+(\d+)\s*:/;
const QUESTION_HEADING = /^###\s+Q(\d+)\./;
const ROUND_HEADING = /^##\s+Round\s+(\d+)/;
const DEVIATION_HEADING = /^##\s+D(\d+)\s+\u2014/;

function usage(description) {
  return new CliError('E_USAGE', description);
}

// This command's own flags. `--json` and `--dir` are lifted by the command boundary.
const VALUE_FLAGS = new Set(['--wave', '--domain', '--code', '--task', '--amendment']);

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }
    const equals = token.indexOf('=');
    const name = equals === -1 ? token : token.slice(0, equals);
    const inline = equals === -1 ? undefined : token.slice(equals + 1);
    if (!VALUE_FLAGS.has(name)) {
      throw usage(`unknown flag '${name}'`);
    }
    const value = inline === undefined ? argv[index + 1] : inline;
    if (value === undefined) {
      throw usage(`missing value for '${name}'`);
    }
    flags[name.slice(2)] = value;
    if (inline === undefined) {
      index += 1;
    }
  }
  return { positionals, flags };
}

function stripCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function splitLines(text) {
  return String(text ?? '').split('\n');
}

function eolOf(text) {
  return String(text ?? '').includes('\r\n') ? '\r' : '';
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function holdsArtifact(target) {
  if (ARTIFACT_FILES.some((file) => existsSync(path.join(target, file)))) {
    return true;
  }
  return ARTIFACT_DIRS.some((directory) => isNonEmptyDir(path.join(target, directory)));
}

function resolveSpec(projectRoot, specsDir, spec) {
  if (!NAME_PATTERN.test(spec)) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${spec}'`);
  }
  const specDir = path.resolve(projectRoot, specsDir, spec);
  if (!holdsArtifact(specDir)) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${spec}' under ${specsDir}`);
  }
  return specDir;
}

function display(file, projectRoot) {
  return path.relative(projectRoot, file).split(path.sep).join('/');
}

// One pass over a skeleton, replacing the tool-owned slots the caller already decided.
function fill(text, slots) {
  let filled = String(text ?? '');
  for (const [slot, value] of Object.entries(slots)) {
    filled = filled.split(slot).join(String(value));
  }
  return filled;
}

function readBlock(kind) {
  return readText(path.join(BUNDLED_BLOCKS, `${kind}.md`));
}

function blockLinesOf(block) {
  return String(block ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\s+$/, '')
    .split('\n');
}

// The index just past the last non-blank line, so a block appended after it keeps one blank line of
// separation and no run of empty lines.
function endOfContent(lines) {
  let index = lines.length - 1;
  while (index >= 0 && stripCr(lines[index]).trim() === '') {
    index -= 1;
  }
  return index + 1;
}

// Insert whole lines at `at`, keeping the file's own line ending and exactly one blank line on each
// side of the inserted run.
function insertBlock(lines, at, blockLines, eol) {
  const before = at === 0 ? '' : stripCr(lines[at - 1] ?? '');
  const after = at >= lines.length ? '' : stripCr(lines[at] ?? '');
  const added = [];
  if (before !== '') {
    added.push(eol);
  }
  for (const line of blockLines) {
    added.push(`${line}${eol}`);
  }
  if (after !== '') {
    added.push(eol);
  }
  lines.splice(at, 0, ...added);
}

// Append a block at the end of a whole file.
function appendBlock(text, block) {
  const lines = splitLines(text);
  insertBlock(lines, endOfContent(lines), blockLinesOf(block), eolOf(text));
  return lines.join('\n');
}

// The 0-based line and column of a character offset in `text`.
function positionOf(text, index) {
  const before = text.slice(0, index);
  const newlines = before.split('\n').length - 1;
  return { line: newlines, column: index - (before.lastIndexOf('\n') + 1) };
}

// Splice `insertion` into the line array at one position; a multi-line insertion keeps the file's line
// ending and leaves the rest of the target line untouched.
function spliceText(lines, index, column, insertion, eol) {
  const original = lines[index] ?? '';
  const segments = insertion.split('\n');
  if (segments.length === 1) {
    lines[index] = original.slice(0, column) + insertion + original.slice(column);
    return;
  }
  const tail = original.slice(column);
  const rest = segments.slice(1);
  const last = rest.pop();
  lines[index] = original.slice(0, column) + segments[0];
  const added = rest.map((segment) => `${segment}${eol}`);
  added.push(`${last}${tail}`);
  lines.splice(index + 1, 0, ...added);
}

// The next free task number: one past the highest number the file's task lines or its graph names.
export function nextTaskNumber(tasksText) {
  const text = String(tasksText ?? '');
  const numbers = parseTasks(text).order.map(Number);
  for (const wave of parseGraph(text).waves) {
    const tasks = Array.isArray(wave?.tasks) ? wave.tasks : [];
    for (const task of tasks) {
      numbers.push(Number(task));
    }
  }
  let highest = 0;
  for (const number of numbers) {
    if (Number.isFinite(number) && number > highest) {
      highest = number;
    }
  }
  return String(highest + 1);
}

// One JSON token, with its character span in the source text.
function jsonTokens(text) {
  const tokens = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '"') {
      let end = index + 1;
      while (end < text.length && text[end] !== '"') {
        end += text[end] === '\\' ? 2 : 1;
      }
      tokens.push({ type: 'string', start: index, end, value: JSON.parse(text.slice(index, end + 1)) });
      index = end + 1;
      continue;
    }
    if ('{}[],:'.includes(char)) {
      tokens.push({ type: char, start: index, end: index });
      index += 1;
      continue;
    }
    if (/[-0-9]/.test(char)) {
      let end = index;
      while (end < text.length && /[-+.eE0-9]/.test(text[end])) {
        end += 1;
      }
      tokens.push({ type: 'number', start: index, end: end - 1, value: Number(text.slice(index, end)) });
      index = end;
      continue;
    }
    index += 1;
  }
  return tokens;
}

// The span of the `tasks` array of the wave whose `id` is `wave`, inside the graph's JSON text.
function findWaveTasksArray(json, wave) {
  const tokens = jsonTokens(json);
  const wavesAt = tokens.findIndex((token) => token.type === 'string' && token.value === 'waves');
  if (wavesAt === -1 || tokens[wavesAt + 1]?.type !== ':' || tokens[wavesAt + 2]?.type !== '[') {
    return null;
  }

  let index = wavesAt + 3;
  while (index < tokens.length && tokens[index].type !== ']') {
    if (tokens[index].type !== '{') {
      index += 1;
      continue;
    }
    let end = index;
    let depth = 0;
    for (; end < tokens.length; end += 1) {
      if (tokens[end].type === '{' || tokens[end].type === '[') {
        depth += 1;
      } else if (tokens[end].type === '}' || tokens[end].type === ']') {
        depth -= 1;
        if (depth === 0) {
          break;
        }
      }
    }

    let id = null;
    for (let cursor = index; cursor < end; cursor += 1) {
      const token = tokens[cursor];
      if (token.type === 'string' && token.value === 'id' && tokens[cursor + 1]?.type === ':') {
        const value = tokens[cursor + 2];
        id = value?.type === 'string' ? value.value : String(value?.value);
      }
    }

    if (id === String(wave)) {
      for (let cursor = index; cursor < end; cursor += 1) {
        const token = tokens[cursor];
        if (token.type === 'string' && token.value === 'tasks' && tokens[cursor + 1]?.type === ':') {
          const open = tokens[cursor + 2];
          if (open?.type !== '[') {
            return null;
          }
          let close = cursor + 2;
          let arrayDepth = 0;
          for (; close < tokens.length; close += 1) {
            if (tokens[close].type === '[') {
              arrayDepth += 1;
            } else if (tokens[close].type === ']') {
              arrayDepth -= 1;
              if (arrayDepth === 0) {
                break;
              }
            }
          }
          return close < tokens.length ? { open: open.start, close: tokens[close].start } : null;
        }
      }
      return null;
    }

    index = end === index ? index + 1 : end + 1;
  }
  return null;
}

// Add one number to the named wave's `tasks` array, preserving the block's own indentation: a
// multi-line array gains one line at the same indent as its last item, a single-line array gains
// `, "<n>"` after the last item.
function addTaskToGraph(lines, json, wave, number) {
  const span = findWaveTasksArray(json, wave);
  if (span === null) {
    return false;
  }
  const inner = json.slice(span.open + 1, span.close);
  const value = `"${number}"`;
  const eol = lines.some((line) => line.endsWith('\r')) ? '\r' : '';
  let at;
  let insertion;

  if (inner.trim() === '') {
    at = span.open + 1;
    insertion = value;
  } else {
    at = span.open + 1 + inner.replace(/\s+$/, '').length;
    if (inner.includes('\n')) {
      const lineStart = json.lastIndexOf('\n', at - 1) + 1;
      const indent = /^[ \t]*/.exec(json.slice(lineStart))[0];
      insertion = `,\n${indent}${value}`;
    } else {
      const separator = /,\s*/.exec(inner);
      insertion = `${separator === null ? ', ' : separator[0]}${value}`;
    }
  }

  const stripped = lines.map(stripCr).join('\n');
  const base = stripped.indexOf(json);
  if (base === -1) {
    return false;
  }
  const position = positionOf(stripped, base + at);
  spliceText(lines, position.line, position.column, insertion, eol);
  return true;
}

// The 0-based line the block is inserted at: after the last task of the wave, else before the first
// task of a later wave, else before the graph heading.
function taskInsertionIndex(text, waves, waveIndex) {
  const { order, items } = parseTasks(text);
  const waveOf = new Map();
  for (let index = 0; index < waves.length; index += 1) {
    const tasks = Array.isArray(waves[index]?.tasks) ? waves[index].tasks : [];
    for (const task of tasks) {
      waveOf.set(String(task), index);
    }
  }

  let lastOfWave = -1;
  for (const number of order) {
    if (waveOf.get(String(number)) === waveIndex) {
      lastOfWave = items.get(number).block.end;
    }
  }
  if (lastOfWave !== -1) {
    return lastOfWave;
  }

  for (const number of order) {
    const owner = waveOf.get(String(number));
    if (owner !== undefined && owner > waveIndex) {
      return items.get(number).block.start - 1;
    }
  }

  const heading = findGraphBlock(text);
  if (heading.found) {
    return heading.startLine - 1;
  }
  return endOfContent(splitLines(text));
}

/**
 * Place a task block at the end of a wave's run and add its number to that wave in the graph.
 *
 * `tasksText` is the whole `tasks.md`; `block` is the block text with its number already written; the
 * returned text carries both edits. A wave the graph does not define is `E_WAVE_UNKNOWN`, and nothing
 * is written by the caller when this throws.
 */
export function appendTask(tasksText, { wave, block } = {}) {
  const text = String(tasksText ?? '');
  const parsedBlock = parseTasks(String(block ?? ''));
  const number = parsedBlock.order[0];
  if (number === undefined) {
    throw new CliError('E_INTERNAL', 'the task block carries no task line');
  }

  const graph = parseGraph(text);
  if (!graph.found || graph.error !== null || typeof graph.json !== 'string') {
    throw new CliError('E_WAVE_UNKNOWN', `the dependency graph is absent or unreadable, so wave ${wave} does not exist`);
  }
  const waveIndex = graph.waves.findIndex((entry) => String(entry?.id) === String(wave));
  if (waveIndex === -1) {
    throw new CliError('E_WAVE_UNKNOWN', `the dependency graph defines no wave ${wave}`);
  }

  const lines = splitLines(text);
  if (!addTaskToGraph(lines, graph.json, wave, number)) {
    throw new CliError('E_WAVE_UNKNOWN', `wave ${wave} carries no tasks array`);
  }

  const at = taskInsertionIndex(text, graph.waves, waveIndex);
  insertBlock(lines, at, blockLinesOf(block), eolOf(text));
  return lines.join('\n');
}

// Rewrite a block's header line with an assigned number and an open marker, so an amendment block
// authored with a placeholder number becomes a real task. Every other line is kept verbatim.
function renumberBlock(block, number) {
  const lines = String(block ?? '').replace(/\r\n/g, '\n').split('\n');
  const match = /^- \[[ ~x]\](\*?) ([^\s]+)\. (.*)$/.exec(lines[0] ?? '');
  if (match === null) {
    return null;
  }
  lines[0] = `- [ ]${match[1]} ${number}. ${match[3]}`;
  return lines.join('\n');
}

/**
 * Append the tasks of an amendment in one new final wave.
 *
 * The blocks land at the end of the task list (after the last task, before `## Task Dependency
 * Graph`), each takes the next number through `nextTaskNumber`, and the graph gains one wave whose
 * `id` is one past the highest and whose `dependsOn` names that highest wave. Both edits come back in
 * one text, so the tasks and the graph can never disagree; the numbering is this command's, never a
 * second counter.
 *
 * Returns `{ text, numbers, wave }`: `numbers` is the assignment in block order (`[]` when no block
 * was given) and `wave` the new wave id (`null` when no block was given), so `amend apply` prints what
 * it wrote.
 */
export function appendWave(tasksText, { blocks } = {}) {
  const text = String(tasksText ?? '');
  const blockList = Array.isArray(blocks) ? blocks.map((block) => String(block ?? '')) : [];
  if (blockList.length === 0) {
    return { text, numbers: [], wave: null };
  }

  const graph = parseGraph(text);
  if (!graph.found || graph.error !== null || typeof graph.json !== 'string') {
    throw new CliError('E_AMEND_BAD_TASKS', 'the dependency graph is absent or unreadable, so a new wave cannot be added');
  }

  const numbers = [];
  const renumbered = [];
  let next = Number(nextTaskNumber(text));
  for (const block of blockList) {
    const number = String(next);
    const rewritten = renumberBlock(block, number);
    if (rewritten === null) {
      throw new CliError('E_AMEND_BAD_TASKS', 'a "## New tasks" block carries no task line');
    }
    numbers.push(number);
    renumbered.push(rewritten);
    next += 1;
  }

  const ids = graph.waves.map((wave) => Number(wave?.id)).filter((id) => Number.isInteger(id));
  const highest = ids.length === 0 ? -1 : Math.max(...ids);
  const wave = highest + 1;
  const dependsOn = highest === -1 ? [] : [highest];

  const lines = splitLines(text);
  const eol = eolOf(text);

  // The new wave follows the last task of the file, whichever wave it belongs to.
  const parsed = parseTasks(text);
  let at = 0;
  for (const number of parsed.order) {
    at = Math.max(at, parsed.items.get(number).block.end);
  }

  const flattened = [];
  renumbered.forEach((block, index) => {
    if (index > 0) {
      flattened.push('');
    }
    flattened.push(...blockLinesOf(block));
  });
  insertBlock(lines, at, flattened, eol);

  // The wave is spliced into the graph JSON the way `appendTask` splices a number: token spans over
  // the graph's own text, then one insertion into the line array.
  const json = graph.json;
  const tokens = jsonTokens(json);
  const wavesAt = tokens.findIndex((token) => token.type === 'string' && token.value === 'waves');
  if (wavesAt === -1 || tokens[wavesAt + 1]?.type !== ':' || tokens[wavesAt + 2]?.type !== '[') {
    throw new CliError('E_AMEND_BAD_TASKS', 'the dependency graph carries no waves array');
  }

  let close = wavesAt + 2;
  let depth = 0;
  for (; close < tokens.length; close += 1) {
    if (tokens[close].type === '[') {
      depth += 1;
    } else if (tokens[close].type === ']') {
      depth -= 1;
      if (depth === 0) {
        break;
      }
    }
  }
  if (close >= tokens.length) {
    throw new CliError('E_AMEND_BAD_TASKS', 'the dependency graph does not close its waves array');
  }

  const openAt = tokens[wavesAt + 2].start;
  const closeAt = tokens[close].start;
  const inner = json.slice(openAt + 1, closeAt);
  const entry = `{ "id": ${wave}, "tasks": [${numbers.map((number) => `"${number}"`).join(', ')}], "dependsOn": [${dependsOn.join(', ')}] }`;

  let insertion;
  if (inner.includes('\n')) {
    const lastLineStart = json.lastIndexOf('\n', closeAt - 1) + 1;
    const indent = `${/^[ \t]*/.exec(json.slice(lastLineStart))[0]}  `;
    insertion = `${inner.trim() === '' ? '' : ','}\n${indent}${entry}`;
  } else {
    insertion = inner.trim() === '' ? entry : `, ${entry}`;
  }

  const insertAt = json.slice(0, closeAt).replace(/\s+$/, '').length;
  const stripped = lines.map(stripCr).join('\n');
  const base = stripped.indexOf(json);
  if (base === -1) {
    throw new CliError('E_AMEND_BAD_TASKS', 'the dependency graph is unreadable');
  }
  const position = positionOf(stripped, base + insertAt);
  spliceText(lines, position.line, position.column, insertion, eol);

  return { text: lines.join('\n'), numbers, wave };
}

// Whether an HTML comment is still open at the end of `line`, given the state it started in. Every
// marker is read in order, so `<!-- ... -->` on one line closes where it opened and a marker inside a
// comment never opens a nested one.
function commentAfter(line, open) {
  let rest = line;
  let inside = open;
  for (;;) {
    const marker = inside ? '-->' : '<!--';
    const at = rest.indexOf(marker);
    if (at === -1) {
      return inside;
    }
    rest = rest.slice(at + marker.length);
    inside = !inside;
  }
}

// The structure of a document as it is actually read: a level-two heading inside an HTML comment or a
// fenced code block is an example, never a section. A shipped template keeps its optional `## New
// tasks` example inside `<!-- ... -->`, so treating that text as a heading would put a fragment inside
// the comment. Returns the live heading indices and, per line, whether the line is live content
// (entirely outside every comment) rather than a comment region.
function scanLines(lines) {
  const live = new Array(lines.length).fill(false);
  const headings = [];
  let fence = null;
  let comment = false;

  for (let index = 0; index < lines.length; index += 1) {
    const line = stripCr(lines[index] ?? '');
    const fenceMatch = FENCE.exec(line);
    if (fence !== null) {
      // Inside a fence every marker is literal; the close is the same run of the opening character.
      live[index] = true;
      if (fenceMatch !== null && fenceMatch[1][0] === fence.char && fenceMatch[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    if (!comment && fenceMatch !== null) {
      fence = { char: fenceMatch[1][0], length: fenceMatch[1].length };
      live[index] = true;
      continue;
    }
    if (!comment && H2.test(line)) {
      headings.push(index);
    }
    const wasOpen = comment;
    comment = commentAfter(line, comment);
    live[index] = !wasOpen && !comment;
  }

  return { live, headings };
}

// The index of the next live level-two heading after `from`, or the line count.
function sectionEnd(lines, from) {
  const { headings } = scanLines(lines);
  for (const index of headings) {
    if (index > from) {
      return index;
    }
  }
  return lines.length;
}

// The first live level-two heading that matches `pattern`.
function findSection(lines, pattern) {
  const { headings } = scanLines(lines);
  for (const index of headings) {
    if (pattern.test(stripCr(lines[index] ?? ''))) {
      return index;
    }
  }
  return -1;
}

// The index just past the last non-blank live line between `from` and `end`. A comment is not content,
// so an optional example kept at the bottom of a section never becomes the insertion point.
function endOfSection(lines, from, end) {
  const { live } = scanLines(lines);
  let index = end - 1;
  while (index > from && (stripCr(lines[index] ?? '').trim() === '' || !live[index])) {
    index -= 1;
  }
  return Math.max(index + 1, from + 1);
}

function nextSequence(text, pattern) {
  let highest = 0;
  for (const line of splitLines(text)) {
    const match = pattern.exec(stripCr(line));
    if (match !== null) {
      highest = Math.max(highest, Number(match[1]));
    }
  }
  return String(highest + 1);
}

// A requirement lands after the last requirement block, before any later heading.
function appendRequirement(text, block) {
  const lines = splitLines(text);
  let last = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (REQUIREMENT_HEADING.test(stripCr(lines[index] ?? ''))) {
      last = index;
    }
  }

  let at = endOfContent(lines);
  if (last !== -1) {
    for (let index = last + 1; index < lines.length; index += 1) {
      if (H1_TO_H3.test(stripCr(lines[index] ?? ''))) {
        at = index;
        break;
      }
    }
  }
  insertBlock(lines, at, blockLinesOf(block), eolOf(text));
  return lines.join('\n');
}

// A fragment lands at the end of `## Fragments`; a file without the section gains one.
function appendFragment(text, block) {
  const lines = splitLines(text);
  const eol = eolOf(text);
  const heading = findSection(lines, /^##\s+Fragments\s*$/);
  if (heading === -1) {
    insertBlock(lines, endOfContent(lines), ['## Fragments', '', ...blockLinesOf(block)], eol);
    return lines.join('\n');
  }
  const end = sectionEnd(lines, heading);
  insertBlock(lines, endOfSection(lines, heading, end), blockLinesOf(block), eol);
  return lines.join('\n');
}

// One error row lands after the last row of the last table in `## Errors`; a missing section or table
// is created, because the error row is what makes the contract complete.
function appendErrorRow(text, code, block) {
  const lines = splitLines(text);
  const eol = eolOf(text);
  const row = blockLinesOf(fill(block, { '<CODE>': code }));
  const table = ['| Code | Condition | Exit |', '| --- | --- | --- |'];
  const heading = findSection(lines, /^##\s+Errors\s*$/);

  if (heading === -1) {
    insertBlock(lines, endOfContent(lines), ['## Errors', '', ...table, ...row], eol);
    return lines.join('\n');
  }

  const end = sectionEnd(lines, heading);
  let lastRow = -1;
  for (let index = heading + 1; index < end; index += 1) {
    if (stripCr(lines[index] ?? '').startsWith('|')) {
      lastRow = index;
    }
  }

  if (lastRow === -1) {
    insertBlock(lines, endOfSection(lines, heading, end), table.concat(row), eol);
    return lines.join('\n');
  }

  lines.splice(lastRow + 1, 0, ...row.map((line) => `${line}${eol}`));
  return lines.join('\n');
}

function scaffoldContract(specDir, domain) {
  const file = path.join(specDir, 'contracts', `${domain}.md`);
  if (existsSync(file)) {
    throw new CliError('E_DOMAIN_EXISTS', `contracts/${domain}.md already exists`, EXIT_FINDINGS);
  }
  writeAtomic(file, fill(readBlock('contract'), { '<domain>': domain }));
  return file;
}

function domainOf(flags) {
  const domain = flags.domain;
  if (domain === undefined || domain === '') {
    throw usage('missing --domain');
  }
  if (!DOMAIN_PATTERN.test(domain)) {
    throw usage(`--domain '${domain}' must match ${DOMAIN_PATTERN.source}`);
  }
  return domain;
}

function waveOf(flags) {
  const wave = flags.wave;
  if (wave === undefined || wave === '') {
    throw usage('missing --wave');
  }
  if (!/^\d+$/.test(wave)) {
    throw new CliError('E_WAVE_UNKNOWN', `--wave '${wave}' names no wave the graph defines`);
  }
  return wave;
}

function amendmentFileOf(specDir, number) {
  if (!/^\d{3}$/.test(number)) {
    throw usage(`--amendment '${number}' must be three digits, as in 001`);
  }
  const directory = path.join(specDir, AMENDMENT_DIR);
  const name = existsSync(directory)
    ? readdirSync(directory).find((entry) => entry.startsWith(`${number}-`) && entry.endsWith('.md'))
    : undefined;
  if (name === undefined) {
    throw usage(`no amendment file matches '${number}'`);
  }
  return path.join(directory, name);
}

function emit(kind, file, number, wave, projectRoot, json) {
  const shown = display(file, projectRoot);
  if (json) {
    const payload = { event: 'result', command: 'add', kind, path: shown };
    if (number !== undefined) {
      payload.number = number;
    }
    if (wave !== undefined) {
      payload.wave = wave;
    }
    process.stdout.write(`${JSON.stringify(payload)}\n`);
    return;
  }
  process.stdout.write(number === undefined ? `${shown}\n` : `${shown} ${number}\n`);
}

export async function run(name, argv, globals) {
  const { positionals, flags } = parseArgs(argv);
  if (positionals.length === 0) {
    throw usage('missing <spec>');
  }
  if (positionals.length === 1) {
    throw usage('missing <kind>');
  }
  if (positionals.length > 2) {
    throw usage(`unexpected argument '${positionals[2]}'`);
  }
  const [spec, kind] = positionals;
  if (!KINDS.includes(kind)) {
    throw new CliError('E_BLOCK_KIND', `'${kind}' is not one of the eight addable kinds: ${KINDS.join(', ')}`);
  }

  const projectRoot = path.resolve(globals.dir);
  const specsDir = resolveSpecsDir({ config: readConfig(globals.dir) });
  const specDir = resolveSpec(projectRoot, specsDir, spec);

  let file;
  let number;
  let wave;

  if (kind === 'task') {
    const waveName = waveOf(flags);
    const tasksFile = path.join(specDir, 'tasks.md');
    if (!existsSync(tasksFile)) {
      throw new CliError('E_SPEC_NOT_FOUND', `${display(specDir, projectRoot)} holds no tasks.md`);
    }
    const text = readText(tasksFile);
    number = nextTaskNumber(text);
    const block = fill(readBlock('task'), { '<N>': number });
    writeAtomic(tasksFile, appendTask(text, { wave: waveName, block }));
    file = tasksFile;
    wave = Number(waveName);
  } else if (kind === 'requirement') {
    const intentFile = path.join(specDir, 'intent.md');
    if (!existsSync(intentFile)) {
      throw new CliError('E_SPEC_NOT_FOUND', `${display(specDir, projectRoot)} holds no intent.md`);
    }
    const text = readText(intentFile);
    number = nextSequence(text, REQUIREMENT_HEADING);
    writeAtomic(intentFile, appendRequirement(text, fill(readBlock('requirement'), { '<N>': number })));
    file = intentFile;
  } else if (kind === 'question') {
    const grillFile = path.join(specDir, 'grill.md');
    const text = existsSync(grillFile) ? readText(grillFile) : '';
    number = nextSequence(text, QUESTION_HEADING);
    writeAtomic(grillFile, appendBlock(text, fill(readBlock('question'), { '<N>': number })));
    file = grillFile;
  } else if (kind === 'round') {
    const reviewFile = path.join(specDir, 'review.md');
    const text = existsSync(reviewFile) ? readText(reviewFile) : '';
    number = nextSequence(text, ROUND_HEADING);
    const block = fill(readBlock('round'), { '<N>': number, '<date>': today() });
    writeAtomic(reviewFile, appendBlock(text, block));
    file = reviewFile;
  } else if (kind === 'deviation') {
    if (flags.task === undefined || flags.task === '') {
      throw usage('missing --task for a deviation');
    }
    const deviationsFile = path.join(specDir, 'deviations.md');
    const text = existsSync(deviationsFile) ? readText(deviationsFile) : '';
    number = nextSequence(text, DEVIATION_HEADING);
    const block = fill(readBlock('deviation'), { '<N>': number, '<date>': today() })
      .replace(/^- task: .*$/m, `- task: ${flags.task}`);
    writeAtomic(deviationsFile, appendBlock(text, block));
    file = deviationsFile;
  } else if (kind === 'contract') {
    file = scaffoldContract(specDir, domainOf(flags));
  } else if (kind === 'error-code') {
    const domain = domainOf(flags);
    if (flags.code === undefined || flags.code === '') {
      throw usage('missing --code for an error code');
    }
    const contractFile = path.join(specDir, 'contracts', `${domain}.md`);
    if (!existsSync(contractFile)) {
      throw new CliError('E_DOMAIN_NOT_FOUND', `contracts/${domain}.md does not exist`);
    }
    const text = readText(contractFile);
    writeAtomic(contractFile, appendErrorRow(text, flags.code, readBlock('error-code')));
    file = contractFile;
    number = flags.code;
  } else {
    if (flags.amendment === undefined || flags.amendment === '') {
      throw usage('missing --amendment for a fragment');
    }
    file = amendmentFileOf(specDir, flags.amendment);
    writeAtomic(file, appendFragment(readText(file), readBlock('fragment')));
  }

  emit(kind, file, number, wave, projectRoot, globals.json);
  return EXIT_OK;
}
