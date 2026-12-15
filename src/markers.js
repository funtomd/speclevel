// Marker grammar: the single parser and the single writer of a task line, of
// the brief's `State:` line and, with it, the light lane's lifecycle pair.
//
// `tasks.md` is read by the graph checker, the forward checker, `plan`,
// `context` and the three claim commands, and written by the claim commands
// alone. Keeping the grammar in one module is what stops those readers and
// writers from drifting apart (see specs/speclevel-mvp/architecture.md).
//
// Pure: text in, values out. The module reads no file, spawns nothing and
// prints nothing.

import { transition } from './lifecycle.js';

export const MARKERS = Object.freeze([' ', '~', 'x']);
export const TASK_TYPES = Object.freeze(['backend', 'ui', 'docs']);
export const TASK_TESTS = Object.freeze(['yes', 'no', 'mvp']);
export const BRIEF_STATES = Object.freeze(['open', 'claimed', 'done']);

// A task line starts in column 0: `- [<marker>][*] <n>. <title>`. The `*`
// marks an optional task. The title must hold at least one non-space byte.
const TASK_LINE = /^- \[([ ~x])\](?:\*)? ([0-9]+)\. (\S.*)$/;

// A claimed line ends with `<!-- owner: <id> -->`; trailing spaces after it
// are tolerated so a hand-edited file still parses.
const OWNER_SUFFIX = /[ \t]*<!--[ \t]*owner:[ \t]*([^<>\s]+)[ \t]*-->[ \t]*$/;

// A block metadata line, indented under the task line.
const FIELD_LINE = /^\s*-\s*(Files|Outputs|Inputs|Modifies|_BlockedBy|_Type|_Tests|_Requirements|_Verify):\s*(.*)$/;

// The two grammars of the declared blocker: a task number of this plan, and a
// `<spec>#<task>` id a brief names.
const TASK_ID = /^[0-9]+$/;
const BRIEF_ID = /^[^\s#]+#[^\s#]+$/;

// A level-two heading ends a task block. `### ` does not, and neither does a
// heading inside a fenced code block.
const HEADING = /^##(?:[ \t]|$)/;

// A fenced code block: three or more backticks or tildes, at most three
// leading spaces.
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

// The brief's state line: `State:` in column 0, one whitespace-delimited value,
// then optionally the same `<!-- owner: <id> -->` suffix a task line carries. A
// prefixed or indented `State:` is prose, and a line carrying trailing prose
// names no state: the reader refuses to guess one instead of handing prose back
// as a value. The writer recognises the same line, so the two never disagree
// about which line of a brief is the state line.
const STATE_LINE = /^State:(?:\s+(\S+))?[ \t]*$/;

const MANUAL_PREFIX = /^\[M\](?:[ \t]|$)/;
// A criterion reference: the heavy lane writes `N.M`, the light lane cites a bare acceptance unit
// `N`, so both are accepted here and `requirementOf` reads the leading number either way.
const REFERENCE = /^[0-9]+(?:\.[0-9]+[a-z]?)?$/;
const TICKED = /`([^`]+)`/g;

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
}

function stripCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function splitLines(text) {
  return asText(text).split(/\r?\n/);
}

// A metadata value is written as `_Type: backend_`, where the trailing
// underscore closes the italics that opened before the field name. Dropping it
// is the only normalisation; the rest of the value is kept as written.
function fieldValue(raw) {
  const trimmed = raw.trim();
  return trimmed.endsWith('_') ? trimmed.slice(0, -1).trimEnd() : trimmed;
}

// One `_Verify:` command: trimmed, with the markdown ticks around a ticked command dropped the
// same way `Files:` drops them from its paths. The command stays one string; splitting it into
// argv is the guard library's job.
function commandValue(raw) {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('`') && trimmed.endsWith('`')) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

// Every backticked path on one metadata line, in order, deduplicated.
function tickedPaths(value) {
  const paths = [];
  const seen = new Set();
  TICKED.lastIndex = 0;
  let match;
  while ((match = TICKED.exec(value)) !== null) {
    const path = match[1].trim();
    if (path !== '' && !seen.has(path)) {
      seen.add(path);
      paths.push(path);
    }
  }
  return paths;
}

// One path list on `Files:`, `Outputs:`, `Inputs:` or `Modifies:`. Backticks are the preferred
// spelling and are read first; a value with no backticks is split on commas, so a plain list is
// still heard. The empty value and the word `none` both declare an empty list.
function pathList(value) {
  const text = value.trim();
  if (text === '' || text.toLowerCase() === 'none') {
    return [];
  }
  const ticked = tickedPaths(text);
  if (ticked.length > 0) {
    return ticked;
  }
  const paths = [];
  const seen = new Set();
  for (const part of text.split(',')) {
    const path = part.trim();
    if (path !== '' && !seen.has(path)) {
      seen.add(path);
      paths.push(path);
    }
  }
  return paths;
}

/**
 * Read one `_BlockedBy:` value, whichever grammar wrote it.
 *
 * A task block lists task numbers of its own specification, exposed sorted
 * numerically so two runs of the plan agree; a brief (`grammar` `'brief'`)
 * lists `<spec>#<task>` ids and keeps the order they are written in, because
 * resolving a specification is the caller's job. The empty value and the word
 * `none` both declare nothing. The reader never throws: a piece that fits
 * neither shape is returned in `malformed`, for the caller to report with the
 * line it sits on.
 */
export function parseBlockedBy(value, grammar = 'task') {
  const text = fieldValue(asText(value));
  if (text === '' || text.toLowerCase() === 'none') {
    return { ids: [], malformed: [] };
  }
  const brief = grammar === 'brief';
  const ids = [];
  const malformed = [];
  const seen = new Set();
  for (const part of text.split(',')) {
    const piece = part.trim();
    if (piece === '' || seen.has(piece)) {
      continue;
    }
    if (!(brief ? BRIEF_ID : TASK_ID).test(piece)) {
      malformed.push(piece);
      continue;
    }
    seen.add(piece);
    ids.push(piece);
  }
  if (!brief) {
    ids.sort((a, b) => Number(a) - Number(b));
  }
  return { ids, malformed };
}

function referenceList(value) {
  const refs = [];
  const seen = new Set();
  for (const part of value.split(',')) {
    const ref = part.trim();
    if (REFERENCE.test(ref) && !seen.has(ref)) {
      seen.add(ref);
      refs.push(ref);
    }
  }
  return refs;
}

function parseHeader(rawLine) {
  const line = stripCr(asText(rawLine));
  const match = TASK_LINE.exec(line);
  if (match === null) {
    return null;
  }
  const marker = match[1];
  const number = match[2];
  let rest = match[3];

  let owner = null;
  const ownerMatch = OWNER_SUFFIX.exec(rest);
  if (ownerMatch !== null) {
    owner = ownerMatch[1];
    rest = rest.slice(0, ownerMatch.index);
  }

  let title = rest.trimEnd();
  let manual = false;
  if (MANUAL_PREFIX.test(title)) {
    manual = true;
    title = title.replace(/^\[M\][ \t]*/, '').trimEnd();
  }

  return { number, marker, owner, manual, title };
}

function parseFields(blockLines) {
  const fields = {
    files: [],
    outputs: [],
    inputs: [],
    modifies: [],
    blockedBy: { ids: [], malformed: [] },
    type: null,
    tests: null,
    refs: [],
    verify: '',
  };
  for (const rawLine of blockLines) {
    const match = FIELD_LINE.exec(stripCr(rawLine));
    if (match === null) {
      continue;
    }
    const name = match[1];
    const value = fieldValue(match[2]);
    if (name === 'Files') {
      fields.files = pathList(value);
    } else if (name === 'Outputs') {
      fields.outputs = pathList(value);
    } else if (name === 'Inputs') {
      fields.inputs = pathList(value);
    } else if (name === 'Modifies') {
      fields.modifies = pathList(value);
    } else if (name === '_BlockedBy') {
      fields.blockedBy = parseBlockedBy(value);
    } else if (name === '_Type') {
      fields.type = TASK_TYPES.includes(value) ? value : null;
    } else if (name === '_Tests') {
      fields.tests = TASK_TESTS.includes(value) ? value : null;
    } else if (name === '_Requirements') {
      fields.refs = referenceList(value);
    } else if (name === '_Verify') {
      fields.verify = commandValue(value);
    }
  }
  return fields;
}

/**
 * Read one brief state line.
 *
 * `State:` sits in column 0 and carries one value, optionally followed by the
 * same `<!-- owner: <id> -->` suffix a task line carries. The value is returned
 * trimmed and exactly as written, including a value outside `BRIEF_STATES`, so
 * the caller reports `BRIEF_NO_STATE`; the reader never throws and never
 * guesses. A line that only mentions the word — indented, prefixed, or carrying
 * trailing prose — is not the state line and yields null. `lineNumber` is the
 * 1-based line the state line sits on and is stored as `line`.
 */
export function parseStateLine(line, lineNumber = null) {
  const text = stripCr(asText(line));
  let body = text;
  let owner = null;
  const ownerMatch = OWNER_SUFFIX.exec(body);
  if (ownerMatch !== null) {
    owner = ownerMatch[1];
    body = body.slice(0, ownerMatch.index);
  }
  const match = STATE_LINE.exec(body);
  if (match === null) {
    return null;
  }
  return {
    state: match[1] === undefined ? '' : match[1],
    owner,
    line: lineNumber === null || lineNumber === undefined ? null : lineNumber,
  };
}

/**
 * Parse one task line, or one whole task block.
 *
 * The first line must be the task header `- [<marker>][*] <n>. <title>`; a
 * string that does not start with one yields null. When the string carries the
 * block's following lines too, `Files:`, `Outputs:`, `Inputs:`, `Modifies:`,
 * `_BlockedBy:`, `_Type:`, `_Tests:`, `_Requirements:` and `_Verify:` are read from them; on a
 * bare header line the lists are empty, `blockedBy` declares nothing, `verify` is empty and the
 * two enums are null.
 *
 * `lineNumber` is the 1-based line the header sits on and is stored as `line`.
 */
export function parseTaskLine(line, lineNumber = null) {
  const lines = splitLines(line);
  const header = parseHeader(lines[0]);
  if (header === null) {
    return null;
  }
  const fields = parseFields(lines.slice(1));
  return {
    number: header.number,
    marker: header.marker,
    owner: header.owner,
    manual: header.manual,
    files: fields.files,
    outputs: fields.outputs,
    inputs: fields.inputs,
    modifies: fields.modifies,
    blockedBy: fields.blockedBy,
    type: fields.type,
    tests: fields.tests,
    refs: fields.refs,
    verify: fields.verify,
    title: header.title,
    line: lineNumber === null || lineNumber === undefined ? null : lineNumber,
  };
}

/**
 * Read the block that starts at `startIndex` (0-based).
 *
 * A block runs from the task line to the last line before the next task line
 * or the next `## ` heading. Lines inside a fenced code block are part of the
 * block, so a fence cannot end it. Returns `{ start, end, lines }`, where
 * `start` and `end` are 1-based and inclusive.
 */
export function parseTaskBlock(lines, startIndex) {
  const list = Array.isArray(lines) ? lines : splitLines(lines);
  const start = startIndex;
  let end = startIndex;
  let fenceChar = null;
  let fenceLength = 0;

  for (let index = startIndex + 1; index < list.length; index += 1) {
    const line = stripCr(asText(list[index]));
    const fence = FENCE.exec(line);
    if (fenceChar !== null) {
      end = index;
      if (fence !== null && fence[1][0] === fenceChar && fence[1].length >= fenceLength) {
        fenceChar = null;
        fenceLength = 0;
      }
      continue;
    }
    if (fence !== null) {
      fenceChar = fence[1][0];
      fenceLength = fence[1].length;
      end = index;
      continue;
    }
    if (HEADING.test(line) || TASK_LINE.test(line)) {
      break;
    }
    end = index;
  }

  return {
    start: start + 1,
    end: end + 1,
    lines: list.slice(start, end + 1),
  };
}

// The index of the fence that opens at `startIndex`, or the last line index
// when the fence never closes.
function fenceEnd(list, startIndex) {
  const open = FENCE.exec(stripCr(asText(list[startIndex])));
  const char = open[1][0];
  const length = open[1].length;
  for (let index = startIndex + 1; index < list.length; index += 1) {
    const match = FENCE.exec(stripCr(asText(list[index])));
    if (match !== null && match[1][0] === char && match[1].length >= length) {
      return index;
    }
  }
  return list.length - 1;
}

/**
 * Split a `tasks.md` text into its task blocks.
 *
 * Returns `{ order, items, byLine }`:
 *   - `order` — unique task numbers in first-appearance order;
 *   - `items` — number to the first `TaskBlock` carrying it;
 *   - `byLine` — every task line number to its task number, so a repeated
 *     number stays visible even though `items` keeps one block.
 *
 * A `TaskBlock` is the marker plus `block: { start, end }`, both 1-based and
 * inclusive. Lines inside a fenced code block are not scanned for tasks.
 */
export function parseTasks(text) {
  const list = splitLines(text);
  const order = [];
  const items = new Map();
  const byLine = new Map();

  let index = 0;
  while (index < list.length) {
    const line = stripCr(asText(list[index]));
    if (FENCE.test(line)) {
      index = fenceEnd(list, index) + 1;
      continue;
    }
    if (!TASK_LINE.test(line)) {
      index += 1;
      continue;
    }

    const block = parseTaskBlock(list, index);
    const marker = parseTaskLine(block.lines.join('\n'), block.start);
    const task = {
      number: marker.number,
      marker: marker.marker,
      owner: marker.owner,
      manual: marker.manual,
      title: marker.title,
      line: marker.line,
      files: marker.files,
      outputs: marker.outputs,
      inputs: marker.inputs,
      modifies: marker.modifies,
      blockedBy: marker.blockedBy,
      type: marker.type,
      tests: marker.tests,
      refs: marker.refs,
      verify: marker.verify,
      block: { start: block.start, end: block.end },
    };

    if (!items.has(task.number)) {
      items.set(task.number, task);
      order.push(task.number);
    }
    byLine.set(task.line, task.number);

    index = block.end;
  }

  return { order, items, byLine };
}

/**
 * The unit state a plan's markers derive (contracts/brief.md, "The state line").
 *
 * `claimed` while any block is `[~]`, `done` when every block is `[x]` or manual, and `open`
 * otherwise — a plan with no block reads `open`, which its own check already reports as
 * `TASK_NO_TASKS`. Accepts a `Map` of number to task (a `parseTasks().items`) or an array.
 */
export function planStateOf(tasks) {
  const list = tasks instanceof Map
    ? [...tasks.values()]
    : Array.isArray(tasks)
      ? tasks
      : [];
  if (list.some((task) => task !== null && typeof task === 'object' && task.marker === '~')) {
    return 'claimed';
  }
  if (
    list.length > 0
    && list.every((task) => task !== null && typeof task === 'object'
      && (task.marker === 'x' || task.manual === true))
  ) {
    return 'done';
  }
  return 'open';
}

/**
 * Rewrite one task line, changing exactly what the patch names.
 *
 * - `{ marker }` replaces the character inside the brackets;
 * - `{ marker, owner }` also sets or replaces the `<!-- owner: <id> -->`
 *   suffix;
 * - `{ owner }` alone changes the suffix only; a null owner removes it.
 *
 * Every other byte of the line — title, optional `*`, trailing spaces, a
 * trailing carriage return — is preserved verbatim.
 */
export function rewriteLine(line, patch = {}) {
  const original = asText(line);
  const carriageReturn = original.endsWith('\r') ? '\r' : '';
  let body = carriageReturn === '' ? original : original.slice(0, -1);
  const options = patch !== null && typeof patch === 'object' ? patch : {};
  const hasMarker = Object.prototype.hasOwnProperty.call(options, 'marker');
  const hasOwner = Object.prototype.hasOwnProperty.call(options, 'owner');

  // Only a task line is rewritten. Anything else is returned unchanged, so the
  // writer can never turn prose into a claimed line.
  if (!/^- \[[ ~x]\](?:\*)? [0-9]+\. /.test(body)) {
    return original;
  }

  if (hasMarker) {
    if (!MARKERS.includes(options.marker)) {
      throw new TypeError(`unknown task marker: ${String(options.marker)}`);
    }
    const at = 3;
    body = `${body.slice(0, at)}${options.marker}${body.slice(at + 1)}`;
  }

  if (hasOwner) {
    const trailing = /[ \t]*$/.exec(body)[0];
    let content = body.slice(0, body.length - trailing.length);
    const existing = OWNER_SUFFIX.exec(content);
    if (existing !== null) {
      content = content.slice(0, existing.index);
    }
    if (options.owner !== null && options.owner !== undefined && options.owner !== '') {
      content = `${content.replace(/[ \t]+$/, '')} <!-- owner: ${options.owner} -->`;
    }
    body = `${content}${trailing}`;
  }

  return `${body}${carriageReturn}`;
}

// The index of the first state line outside a fenced block, or -1. Fences are
// tracked the way `parseTasks` tracks them, so a `State:` line inside one is not
// the brief's state line, and the writer uses the reader's grammar, so a line
// the reader refuses is never rewritten either.
function stateLineIndex(list) {
  let index = 0;
  while (index < list.length) {
    const line = stripCr(asText(list[index]));
    if (FENCE.test(line)) {
      index = fenceEnd(list, index) + 1;
      continue;
    }
    if (parseStateLine(line) !== null) {
      return index;
    }
    index += 1;
  }
  return -1;
}

/**
 * Rewrite the brief's one state line, changing exactly what the patch names.
 *
 * - `{ state }` replaces the value and keeps the owner suffix as written;
 * - `{ state, owner }` also sets or replaces the `<!-- owner: <id> -->` suffix;
 * - `{ state, owner: null }` replaces the value and drops the suffix.
 *
 * Every other byte of the text — the other lines, their line endings, a trailing
 * carriage return — is preserved verbatim. Returns `{ text, line }`, where
 * `line` is the 1-based number of the line rewritten, or null when the text
 * carries no state line (the text is then returned byte-identical). A line the
 * reader refuses — indented, prefixed or carrying trailing prose — is not the
 * state line and is left untouched. A state outside `BRIEF_STATES` throws a
 * TypeError, the way `rewriteLine` refuses an unknown marker.
 */
export function rewriteState(text, patch = {}) {
  const options = patch !== null && typeof patch === 'object' ? patch : {};
  if (!BRIEF_STATES.includes(options.state)) {
    throw new TypeError(`unknown brief state: ${String(options.state)}`);
  }
  const hasOwner = Object.prototype.hasOwnProperty.call(options, 'owner');
  const list = asText(text).split('\n');
  const index = stateLineIndex(list);
  if (index === -1) {
    return { text: asText(text), line: null };
  }

  const original = list[index];
  const carriageReturn = original.endsWith('\r') ? '\r' : '';
  const body = carriageReturn === '' ? original : original.slice(0, -1);
  const trailing = /[ \t]*$/.exec(body)[0];
  const content = body.slice(0, body.length - trailing.length);
  let suffix = '';
  const existing = OWNER_SUFFIX.exec(content);
  if (existing !== null) {
    suffix = content.slice(existing.index);
  }
  if (hasOwner) {
    suffix = options.owner !== null && options.owner !== undefined && options.owner !== ''
      ? ` <!-- owner: ${options.owner} -->`
      : '';
  }

  list[index] = `State: ${options.state}${suffix}${trailing}${carriageReturn}`;
  return { text: list.join('\n'), line: index + 1 };
}

/**
 * Rewrite the light lane's lifecycle state pair in one text.
 *
 * The primary artifact's frontmatter `status` and the brief's `State:` line are one fact told
 * twice, so every move that writes either writes both here rather than on two sides: `target` runs
 * the lifecycle guard (`src/lifecycle.js`), which owns the field patch and the refusal of a
 * backward move, and `state` rewrites the `State:` line to the plan's derived value (`owner` is
 * passed through to `rewriteState`). Returns `{ text, from, to, changed }`, where `from` and `to`
 * are the guard's states (null when no `target` was named) and `changed` is true when either half
 * moved; a move that names neither returns the text byte-identical.
 */
export function rewriteLifecycle(text, patch = {}) {
  const options = patch !== null && typeof patch === 'object' ? patch : {};
  const source = asText(text);
  let next = source;
  let from = null;
  let to = null;
  if (options.target !== undefined) {
    const moved = transition(source, options);
    next = moved.text;
    from = moved.from;
    to = moved.to;
  }
  if (options.state !== undefined) {
    const statePatch = { state: options.state };
    if (Object.hasOwn(options, 'owner')) {
      statePatch.owner = options.owner;
    }
    next = rewriteState(next, statePatch).text;
  }
  return { text: next, from, to, changed: next !== source };
}
