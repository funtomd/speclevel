// The restricted YAML subset the lane schema and command profile files are written in.
//
// The contract is specs/schema-profiles-explore/contracts/data-files.md: a map at the top
// level, two-space indentation, no tabs, no inline comments, no anchors, no multi-line
// scalars and no quoting rules. A map becomes an object, a list an array and a scalar a
// string; `[]` is the empty list and an empty value is the empty string.
//
// Pure: no filesystem, no process, no paths.

const SKIP = 'indent skips a level (two spaces per level)';
const UNOPENED = 'a scalar cannot open an indented block';

function failure(line, message) {
  return { error: { line, message } };
}

function isItem(content) {
  return content === '-' || content.startsWith('- ');
}

// Every other scalar is the trimmed text itself, colons and `#` included.
function parseScalar(text) {
  return text === '[]' ? [] : text;
}

// The value of an entry whose inline text is `rest`; `next` is the line after it.
function readValue(lines, rest, depth, next) {
  if (rest !== '') {
    if (next < lines.length && lines[next].depth > depth) return failure(lines[next].at, UNOPENED);
    return { value: parseScalar(rest), next };
  }
  if (next >= lines.length || lines[next].depth <= depth) return { value: '', next };
  if (lines[next].depth !== depth + 1) return failure(lines[next].at, SKIP);
  return isItem(lines[next].content) ? parseList(lines, depth + 1, next) : parseMap(lines, depth + 1, next);
}

// Reads `key: value` lines into `obj` until the indentation drops below `depth`.
function parseEntries(lines, depth, start, obj) {
  let index = start;
  while (index < lines.length) {
    const line = lines[index];
    if (line.depth < depth) break;
    if (line.depth > depth) return failure(line.at, SKIP);
    if (isItem(line.content)) return failure(line.at, 'a list item has no parent key');
    const colon = line.content.indexOf(':');
    if (colon === -1) return failure(line.at, 'expected "key: value"');
    const key = line.content.slice(0, colon).trim();
    if (key === '') return failure(line.at, 'a stray colon in a key');
    if (Object.hasOwn(obj, key)) return failure(line.at, `duplicate key "${key}"`);
    const rest = line.content.slice(colon + 1).trim();
    const read = readValue(lines, rest, depth, index + 1);
    if (read.error) return read;
    obj[key] = read.value;
    index = read.next;
  }
  return { next: index };
}

function parseMap(lines, depth, start) {
  const obj = {};
  const stepped = parseEntries(lines, depth, start, obj);
  if (stepped.error) return stepped;
  return { value: obj, next: stepped.next };
}

function parseList(lines, depth, start) {
  const list = [];
  let index = start;
  while (index < lines.length) {
    const line = lines[index];
    if (line.depth < depth) break;
    if (line.depth > depth) return failure(line.at, SKIP);
    if (!isItem(line.content)) return failure(line.at, 'a map entry where a list item is expected');
    const text = line.content.slice(1).trim();
    index += 1;
    const colon = text.indexOf(':');
    if (colon === -1) {
      if (index < lines.length && lines[index].depth > depth) return failure(lines[index].at, UNOPENED);
      list.push(parseScalar(text));
      continue;
    }
    const key = text.slice(0, colon).trim();
    if (key === '') return failure(line.at, 'a stray colon in a key');
    const rest = text.slice(colon + 1).trim();
    let value = parseScalar(rest);
    if (rest === '') {
      const read = readValue(lines, rest, depth, index);
      if (read.error) return read;
      value = read.value;
      index = read.next;
    }
    const item = { [key]: value };
    if (index < lines.length && lines[index].depth > depth) {
      if (lines[index].depth !== depth + 1) return failure(lines[index].at, SKIP);
      const stepped = parseEntries(lines, depth + 1, index, item);
      if (stepped.error) return stepped;
      index = stepped.next;
    }
    list.push(item);
  }
  return { value: list, next: index };
}

function parse(text) {
  const lines = [];
  const raw = text.split(/\r\n|\r|\n/);
  for (let index = 0; index < raw.length; index += 1) {
    const line = raw[index];
    const at = index + 1;
    if (line.includes('\t')) return failure(at, 'a tab character');
    const content = line.trim();
    if (content === '' || content.startsWith('#')) continue;
    const spaces = line.length - line.trimStart().length;
    if (spaces % 2 !== 0) return failure(at, SKIP);
    lines.push({ depth: spaces / 2, content, at });
  }
  if (lines.length === 0) return { value: {} };
  if (lines[0].depth !== 0) return failure(lines[0].at, SKIP);
  return parseMap(lines, 0, 0);
}

// Returns `{ ok: true, value }` or `{ ok: false, error: { line, message } }` and never throws.
export function parseDocument(text) {
  try {
    if (typeof text !== 'string') return { ok: false, error: { line: 1, message: 'expected a string' } };
    const parsed = parse(text);
    if (parsed.error) return { ok: false, error: parsed.error };
    return { ok: true, value: parsed.value };
  } catch (cause) {
    return { ok: false, error: { line: 1, message: `unreadable document: ${cause.message}` } };
  }
}
