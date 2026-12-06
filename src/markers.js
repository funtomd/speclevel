// Task-line grammar: the single parser and the single writer of a task line.
//
// `tasks.md` is read by the graph checker, the forward checker, `plan`,
// `context` and the three claim commands, and written by the claim commands
// alone. Keeping the grammar in one module is what stops those readers and
// writers from drifting apart (see specs/speclevel-mvp/architecture.md).
//
// Pure: text in, values out. The module reads no file, spawns nothing and
// prints nothing.

export const MARKERS = Object.freeze([' ', '~', 'x']);
export const TASK_TYPES = Object.freeze(['backend', 'ui', 'docs']);
export const TASK_TESTS = Object.freeze(['yes', 'no', 'mvp']);

// A task line starts in column 0: `- [<marker>][*] <n>. <title>`. The `*`
// marks an optional task. The title must hold at least one non-space byte.
const TASK_LINE = /^- \[([ ~x])\](?:\*)? ([0-9]+)\. (\S.*)$/;

// A claimed line ends with `<!-- owner: <id> -->`; trailing spaces after it
// are tolerated so a hand-edited file still parses.
const OWNER_SUFFIX = /[ \t]*<!--[ \t]*owner:[ \t]*([^<>\s]+)[ \t]*-->[ \t]*$/;

// A block metadata line, indented under the task line.
const FIELD_LINE = /^\s*-\s*(Files|Outputs|Inputs|_Type|_Tests|_Requirements):\s*(.*)$/;

// A level-two heading ends a task block. `### ` does not, and neither does a
// heading inside a fenced code block.
const HEADING = /^##(?:[ \t]|$)/;

// A fenced code block: three or more backticks or tildes, at most three
// leading spaces.
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

const MANUAL_PREFIX = /^\[M\](?:[ \t]|$)/;
const REFERENCE = /^[0-9]+\.[0-9]+[a-z]?$/;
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

// `Outputs:` and `Inputs:` accept the literal word `none` for an empty list.
function listValue(value) {
  return value.trim().toLowerCase() === 'none' ? [] : tickedPaths(value);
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
  const fields = { files: [], outputs: [], inputs: [], type: null, tests: null, refs: [] };
  for (const rawLine of blockLines) {
    const match = FIELD_LINE.exec(stripCr(rawLine));
    if (match === null) {
      continue;
    }
    const name = match[1];
    const value = fieldValue(match[2]);
    if (name === 'Files') {
      fields.files = tickedPaths(value);
    } else if (name === 'Outputs') {
      fields.outputs = listValue(value);
    } else if (name === 'Inputs') {
      fields.inputs = listValue(value);
    } else if (name === '_Type') {
      fields.type = TASK_TYPES.includes(value) ? value : null;
    } else if (name === '_Tests') {
      fields.tests = TASK_TESTS.includes(value) ? value : null;
    } else if (name === '_Requirements') {
      fields.refs = referenceList(value);
    }
  }
  return fields;
}

/**
 * Parse one task line, or one whole task block.
 *
 * The first line must be the task header `- [<marker>][*] <n>. <title>`; a
 * string that does not start with one yields null. When the string carries the
 * block's following lines too, `Files:`, `Outputs:`, `Inputs:`, `_Type:`,
 * `_Tests:` and `_Requirements:` are read from them; on a bare header line the
 * lists are empty and the two enums are null.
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
    type: fields.type,
    tests: fields.tests,
    refs: fields.refs,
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
      type: marker.type,
      tests: marker.tests,
      refs: marker.refs,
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
