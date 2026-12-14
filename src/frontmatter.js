// The only module that edits a specification file, and only inside its leading
// frontmatter block: every byte outside the block is returned unchanged.
//
// The supported grammar is the flat subset described in contracts/spec-format.md:
// `---` on the first line, `key: value` pairs, and a later line that is exactly
// `---`. Nothing here touches the filesystem.

const OPENING = '---';

const BOM = '\uFEFF';

// A byte-order mark is an encoding artefact, not the file's first character. A BOM-led artifact must
// be read exactly like a clean one, so every reader and writer drops it before the block scan; the
// writer guard in `fs-utils.writeAtomic` refuses to put one back.
export function stripBom(text) {
  return typeof text === 'string' && text.startsWith(BOM) ? text.slice(1) : text;
}

// Returns the first line break at or after `from` as { index, end }, where
// `index` is its first character and `end` is the first character after it.
// CRLF is a single break; a lone CR is accepted as one too.
function findLineBreak(text, from) {
  for (let i = from; i < text.length; i += 1) {
    const char = text[i];
    if (char === '\n') return { index: i, end: i + 1 };
    if (char === '\r') {
      if (text[i + 1] === '\n') return { index: i, end: i + 2 };
      return { index: i, end: i + 1 };
    }
  }
  return null;
}

// Parses the inside of a block into an ordered Map. A later duplicate keeps its
// first position and takes the last value. A line without a colon and a line
// with an empty key are not field pairs and are skipped.
function parseFields(blockText) {
  const fields = new Map();
  const lines = blockText.split(/\r\n|\r|\n/);
  for (const line of lines) {
    if (line === '') continue;
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim();
    if (key === '') continue;
    fields.set(key, line.slice(colon + 1).trim());
  }
  return fields;
}

// Locates the leading block. Returns null when the text does not open with a
// `---` line followed by a later line that is exactly `---`.
function scan(text) {
  if (typeof text !== 'string' || text.length === 0) return null;
  const firstBreak = findLineBreak(text, 0);
  if (!firstBreak) return null;
  if (text.slice(0, firstBreak.index) !== OPENING) return null;

  const eol = text.slice(firstBreak.index, firstBreak.end);
  let pos = firstBreak.end;
  while (pos <= text.length) {
    const lineBreak = findLineBreak(text, pos);
    const lineEnd = lineBreak ? lineBreak.index : text.length;
    if (text.slice(pos, lineEnd) === OPENING) {
      return {
        eol,
        bodyStart: lineBreak ? lineBreak.end : text.length,
        fields: parseFields(text.slice(firstBreak.end, pos)),
      };
    }
    if (!lineBreak) return null;
    pos = lineBreak.end;
  }
  return null;
}

function toEntries(fields) {
  if (fields instanceof Map) return [...fields.entries()];
  if (Array.isArray(fields)) return fields;
  return Object.entries(fields ?? {});
}

function renderValue(value) {
  if (value === null || value === undefined) return '';
  return String(value);
}

// `{ fields, bodyStart, ok }`. A flat `key: value` block; a value is the trimmed
// text after the first colon, an empty value is `''`. `bodyStart` is the index of
// the first character after the closing `---` line, its line break included.
// Anything unparsable returns `{ fields: {}, bodyStart: 0, ok: false }` and never
// throws.
export function parseFrontmatter(text) {
  const block = scan(stripBom(text));
  if (!block) return { fields: {}, bodyStart: 0, ok: false };
  return {
    fields: Object.fromEntries(block.fields),
    bodyStart: block.bodyStart,
    ok: true,
  };
}

// The 1-based line of a frontmatter field, or null. This locates a line; the value itself still
// comes from `parseFrontmatter`.
export function fieldLine(text, key) {
  const block = scan(stripBom(typeof text === 'string' ? text : ''));
  if (!block) return null;
  const lines = text.split(/\r\n|\r|\n/);
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === OPENING) return null;
    const colon = line.indexOf(':');
    if (colon !== -1 && line.slice(0, colon).trim() === key) return index + 1;
  }
  return null;
}

// The two evidence modes a primary artifact may declare. `optional` is the default: a criterion
// still names a proof, but a test it names may be written by a task later, so a missing file or
// fragment is a warning rather than a critical. `required` keeps the strict reading. `--strict`
// turns every warning of either mode into a failure, so a project has one switch.
export const EVIDENCE_MODES = Object.freeze(['required', 'optional']);

// The mode a specification declares in the frontmatter of its primary artifact (`intent.md` for a
// heavy one, `brief.md` for a light one). An absent field is `optional`; a value that names neither
// mode is also read as `optional` and reported by the caller, which owns the finding. `value` is the
// raw trimmed text or null when the field is absent, and `line` is where it sits.
export function evidenceMode(text) {
  const parsed = parseFrontmatter(text);
  const raw = parsed.ok && typeof parsed.fields.evidence === 'string'
    ? parsed.fields.evidence.trim()
    : '';
  if (raw === '') {
    return { mode: 'optional', value: null, line: null };
  }
  return {
    mode: EVIDENCE_MODES.includes(raw) ? raw : 'optional',
    value: raw,
    line: fieldLine(text, 'evidence'),
  };
}

// The block text including both `---` lines, without a trailing line break.
export function stringifyBlock(fields, eol = '\n') {
  const lines = [OPENING];
  for (const [key, value] of toEntries(fields)) {
    const rendered = renderValue(value);
    lines.push(rendered === '' ? `${key}:` : `${key}: ${rendered}`);
  }
  lines.push(OPENING);
  return lines.join(eol);
}

// Rewrites only the block and returns every byte outside it unchanged. A known
// key keeps its position and takes the new value; a new key is appended. A
// `null`, `undefined` or empty value is written as `key:`. The block keeps the
// line ending it already used, and a text without a block receives one at the
// very start.
export function setFields(text, patch) {
  const input = stripBom(typeof text === 'string' ? text : '');
  const values = toEntries(patch).map(([key, value]) => [key, renderValue(value)]);
  const block = scan(input);

  if (!block) {
    return `${stringifyBlock(values, '\n')}\n${input}`;
  }

  const merged = new Map(block.fields);
  for (const [key, value] of values) merged.set(key, value);

  return `${stringifyBlock(merged, block.eol)}${block.eol}${input.slice(block.bodyStart)}`;
}

// Removes the named keys from the leading block and keeps every other byte unchanged: a block that
// does not open leaves the text exactly as it was.
export function removeFields(text, keys) {
  const input = stripBom(typeof text === 'string' ? text : '');
  const block = scan(input);
  if (!block) {
    return input;
  }
  const remove = new Set((Array.isArray(keys) ? keys : [keys]).map(String));
  const kept = [...block.fields.entries()].filter(([key]) => !remove.has(key));
  return `${stringifyBlock(kept, block.eol)}${block.eol}${input.slice(block.bodyStart)}`;
}
