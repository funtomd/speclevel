// Structure checker: the block-structure table of `contracts/spec-format.md`,
// applied to the artifacts one specification actually holds.
//
// The table is the contract of this module — one row per artifact kind and block
// kind, naming the required elements and the identifier a finding from that
// block must carry. Nothing here invents a block kind or an element: an artifact
// kind present with no row is `STRUCTURE_UNDECLARED`, and a block that disagrees
// with its row is `BLOCK_MALFORMED`, both at `critical` (see
// specs/speclevel-mvp/contracts/spec-format.md, "Block structure per artifact",
// and contracts/findings.md).
//
// Blocks are read through the parser their own checker already owns —
// `parseTasks`, `parseRequirements`, `parseErrorRows`, `parseGraph`,
// `parseQuestions`, `parseRounds`, `parseFrontmatter` — so this module never
// grows a second grammar beside them. The one reader it owns is the heading
// scan: the table asks for a section, a requirement, a question, a round and a
// deviation entry by their heading, and those headings must not be counted
// inside a fenced example, which is what a contract's own grammar sample is.
//
// Pure: text in, findings out. No filesystem, no process, no console, no throw.

import { makeFinding } from '../findings.js';
import { parseFrontmatter } from '../frontmatter.js';
import { parseTasks } from '../markers.js';
import { parseRequirements } from './intent.js';
import { parseErrorRows } from './contracts.js';
import { parseGraph } from './graph.js';
import { parseQuestions } from './grill.js';
import { parseRounds } from './review.js';

/** The heading whose table is this module's data source. */
export const STRUCTURE_HEADING = /^###[ \t]+Block structure per artifact[ \t]*#*[ \t]*$/;

const HEADING = /^#{1,6}[ \t]/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const METADATA_LINE = /^\s*-\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/;
const SECTION_HEADING = /^##[ \t]+(\S.*?)[ \t]*$/;
const LEVEL_TWO = /^##[ \t]/;
const LEVEL_TWO_OR_THREE = /^#{2,3}[ \t]/;
const ACCEPTANCE_HEADING = /^####[ \t]+Acceptance Criteria[ \t]*$/;
const DEVIATION_HEADING = /^##[ \t]+D(\d+)\b/;
const FRAGMENTS_HEADING = /^##[ \t]+Fragments[ \t]*$/;
const FRAGMENT_HEADING = /^###[ \t]+`([^`]+)`[ \t]*$/;

// A table row cell is split on `|`; an escaped `\|` and a pipe inside a code
// span are content, not separators. The table in the contract holds no such
// cell today, but a row is data and must not break on one.
function splitRow(line) {
  const text = String(line).trim();
  const cells = [];
  let cell = '';
  let inCode = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (!inCode && char === '\\' && text[index + 1] === '|') {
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
  if (cells.length > 0 && cells[cells.length - 1].trim() === '') {
    cells.pop();
  }
  return cells.map((value) => value.trim());
}

function isSeparator(line) {
  if (!String(line).includes('|')) {
    return false;
  }
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell));
}

// A backticked cell names a path or a block kind; the backticks are Markdown,
// not part of the name. An em dash stands for "no identifier".
function plainCell(value) {
  const text = String(value === undefined || value === null ? '' : value).trim();
  const unbaked = text.replace(/`/g, '').trim();
  return unbaked === '\u2014' || unbaked === '-' ? '' : unbaked;
}

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
}

function stripCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function splitLines(text) {
  return asText(text).split(/\r?\n/);
}

/**
 * Read the `### Block structure per artifact` table.
 *
 * Each data row becomes `{ artifact, block, required, idForm }`: the artifact
 * selector as written (`intent.md`, `contracts/*.md`), the block kind, the
 * comma-separated list of the third column exactly as the cell holds it, and
 * the identifier form with the backticks removed (`task:<n>`, `graph`, and an
 * empty string where the table writes an em dash). A heading that is absent or
 * a table that holds no row is reported in `errors`, never thrown.
 */
export function parseStructureTable(text) {
  const errors = [];
  const kinds = [];
  const lines = splitLines(text);

  let heading = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (STRUCTURE_HEADING.test(stripCr(lines[index]))) {
      heading = index;
      break;
    }
  }
  if (heading === -1) {
    errors.push('no "### Block structure per artifact" heading');
    return { kinds, errors };
  }

  let start = -1;
  for (let index = heading + 1; index + 1 < lines.length; index += 1) {
    const line = stripCr(lines[index]);
    if (HEADING.test(line)) {
      break;
    }
    if (line.includes('|') && isSeparator(stripCr(lines[index + 1]))) {
      start = index;
      break;
    }
  }
  if (start === -1) {
    errors.push('the heading is not followed by a Markdown table');
    return { kinds, errors };
  }

  for (let index = start + 2; index < lines.length; index += 1) {
    const line = stripCr(lines[index]);
    if (!line.includes('|') || isSeparator(line)) {
      if (isSeparator(line)) continue;
      break;
    }
    const cells = splitRow(line);
    if (cells.length < 4) {
      errors.push(`table row ${index + 1} carries ${cells.length} column(s), four are required`);
      continue;
    }
    const artifact = plainCell(cells[0]);
    const block = plainCell(cells[1]);
    const required = cells[2]
      .split(',')
      .map((piece) => piece.trim())
      .filter((piece) => piece !== '');
    const idForm = plainCell(cells[3]);
    if (artifact === '' || block === '') {
      errors.push(`table row ${index + 1} names no artifact or no block kind`);
      continue;
    }
    if (required.length === 0) {
      errors.push(`table row ${index + 1} names no required element`);
    }
    kinds.push({ artifact, block, required, idForm });
  }

  if (kinds.length === 0) {
    errors.push('the structure table holds no row');
  }
  return { kinds, errors };
}

// Every element name the table declares, by the spelling a block carries it
// under. `status` in a frontmatter key and `status` in a deviation field are the
// same declared element; a task carrying `evidence` carries a deviation element
// and therefore one its task row does not allow.
const ELEMENT_NAMES = new Map([
  ['status', 'status'],
  ['updated', 'updated'],
  ['revision', 'revision'],
  ['affects', 'affects'],
  ['evidence', 'evidence'],
  ['task', 'task'],
  ['why', 'why'],
  ['change', 'change'],
  ['code', 'code'],
  ['condition', 'condition'],
  ['marker', 'marker'],
  ['number', 'number'],
  ['title', 'title'],
  ['files', 'files'],
  ['outputs', 'outputs'],
  ['inputs', 'inputs'],
  ['type', 'type'],
  ['requirements', 'requirements'],
  ['tests', 'tests'],
]);

const INTERFACE_SECTIONS = new Map([
  ['interface', 'interface'],
  ['inputs', 'inputs'],
  ['outputs', 'outputs'],
  ['errors', 'errors'],
]);

// The elements a block kind can carry, and the words the third column uses to
// require one. The column is prose (`heading \`### Requirement <N>:\``), so a
// pattern reads the words instead of the backticks: a row edit that stops
// naming an element stops requiring it, which is what "the table is the
// contract" means.
const REQUIRED = Object.freeze({
  frontmatter: {
    status: /status/i,
    updated: /updated/i,
    revision: /revision/i,
    affects: /affects/i,
    evidence: /evidence/i,
  },
  requirement: {
    heading: /heading|requirement/i,
    'acceptance-criteria': /acceptance criteria/i,
    'numbered-item': /numbered item/i,
    check: /\bcheck\b/i,
  },
  section: {
    heading: /heading|##/,
  },
  interface: {
    interface: /interface/i,
    inputs: /inputs/i,
    outputs: /outputs/i,
    errors: /errors/i,
  },
  'error row': {
    code: /\bcode\b/i,
    condition: /condition/i,
  },
  task: {
    marker: /marker/i,
    number: /number/i,
    title: /title/i,
    files: /files/i,
    outputs: /outputs/i,
    inputs: /inputs/i,
    type: /_type|type/i,
    requirements: /requirements/i,
    tests: /tests/i,
  },
  graph: {
    waves: /waves/i,
    id: /\bid\b/i,
    tasks: /tasks/i,
  },
  question: {
    heading: /heading|###[ \t]*q/i,
    answer: /answer/i,
    change: /change/i,
  },
  round: {
    heading: /heading|round/i,
    'verdict-line': /verdict/i,
  },
  entry: {
    heading: /heading|##[ \t]*d/i,
    task: /\btask\b/i,
    status: /status/i,
    evidence: /evidence/i,
    change: /change/i,
    why: /why/i,
  },
  fragment: {
    section: /fragments/i,
    subsection: /subsection/i,
  },
});

// A block of a kind whose required elements the table names.
function requiredNames(row) {
  const model = REQUIRED[row.block];
  if (model === undefined) {
    return [];
  }
  const text = row.required.join(', ');
  return Object.keys(model).filter((name) => model[name].test(text));
}

/**
 * Heading-delimited blocks, as `{ line, match, body }`.
 *
 * A line matching `startRe` opens a block; a later line matching `endRe` closes
 * it. Neither a heading nor the end of a block is recognised inside a fenced
 * code block, so a grammar sample in a contract cannot open a section or end a
 * requirement.
 */
function structuredBlocks(text, startRe, endRe) {
  const lines = splitLines(text);
  const blocks = [];
  let current = null;
  let fence = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = stripCr(lines[index]);
    const fenceMatch = FENCE.exec(line);

    if (fence !== null) {
      if (fenceMatch !== null && fenceMatch[1][0] === fence.char && fenceMatch[1].length >= fence.length) {
        fence = null;
      }
      if (current !== null) {
        current.body.push(line);
      }
      continue;
    }
    if (fenceMatch !== null) {
      fence = { char: fenceMatch[1][0], length: fenceMatch[1].length };
      if (current !== null) {
        current.body.push(line);
      }
      continue;
    }

    const start = startRe.exec(line);
    if (start !== null) {
      current = { line: index + 1, match: start, body: [] };
      blocks.push(current);
      continue;
    }
    if (endRe.test(line)) {
      current = null;
      continue;
    }
    if (current !== null) {
      current.body.push(line);
    }
  }
  return blocks;
}

function metadataElements(bodyLines) {
  const names = new Set();
  for (const line of bodyLines) {
    const match = METADATA_LINE.exec(line);
    if (match === null) {
      continue;
    }
    const name = ELEMENT_NAMES.get(match[1].replace(/^_+|_+$/g, '').toLowerCase());
    if (name !== undefined) {
      names.add(name);
    }
  }
  return names;
}

// The requirement's own body, from its heading to the next level-two or
// level-three heading; used only to see whether it carries the acceptance
// subsection, because the criteria themselves are `parseRequirements`' work.
function hasAcceptanceHeading(text, headingLine) {
  const lines = splitLines(text);
  let fence = null;
  for (let index = headingLine; index < lines.length; index += 1) {
    const line = stripCr(lines[index]);
    const fenceMatch = FENCE.exec(line);
    if (fence !== null) {
      if (fenceMatch !== null && fenceMatch[1][0] === fence.char && fenceMatch[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    if (fenceMatch !== null) {
      fence = { char: fenceMatch[1][0], length: fenceMatch[1].length };
      continue;
    }
    if (LEVEL_TWO_OR_THREE.test(line)) {
      return false;
    }
    if (ACCEPTANCE_HEADING.test(line)) {
      return true;
    }
  }
  return false;
}

const EXTRACTORS = Object.freeze({
  frontmatter(text) {
    const parsed = parseFrontmatter(asText(text));
    const carried = new Set();
    if (parsed.ok) {
      for (const key of Object.keys(parsed.fields)) {
        const name = ELEMENT_NAMES.get(key.trim().toLowerCase());
        if (name !== undefined) {
          carried.add(name);
        }
      }
    }
    return [{ line: 1, values: {}, carried }];
  },

  requirement(text) {
    return parseRequirements(asText(text)).requirements.map((requirement) => {
      const carried = new Set(['heading']);
      if (hasAcceptanceHeading(text, requirement.line)) {
        carried.add('acceptance-criteria');
      }
      if (requirement.criteria.length > 0) {
        carried.add('numbered-item');
        if (requirement.criteria.every((criterion) => criterion.checkRef !== null)) {
          carried.add('check');
        }
      }
      return { line: requirement.line, values: { number: requirement.number }, carried };
    });
  },

  section(text) {
    return structuredBlocks(text, SECTION_HEADING, LEVEL_TWO).map((block) => ({
      line: block.line,
      values: { name: block.match[1] },
      carried: new Set(['heading']),
    }));
  },

  interface(text) {
    const carried = new Set();
    for (const block of structuredBlocks(text, SECTION_HEADING, LEVEL_TWO)) {
      const name = INTERFACE_SECTIONS.get(block.match[1].toLowerCase());
      if (name !== undefined) {
        carried.add(name);
      }
    }
    return [{ line: 1, values: {}, carried }];
  },

  'error row'(text) {
    return parseErrorRows(asText(text)).map((row) => {
      const code = asText(row.code).replace(/`/g, '').trim();
      const carried = new Set();
      if (code !== '') {
        carried.add('code');
      }
      if (row.condition !== null && asText(row.condition).trim() !== '') {
        carried.add('condition');
      }
      return { line: row.line, values: { code }, carried };
    });
  },

  task(text) {
    const lines = splitLines(text);
    const parsed = parseTasks(asText(text));
    return parsed.order.map((number) => {
      const task = parsed.items.get(number);
      const body = lines.slice(task.block.start - 1, task.block.end).map(stripCr);
      const carried = new Set(['marker', 'number', 'title']);
      for (const name of metadataElements(body)) {
        carried.add(name);
      }
      return { line: task.line, values: { number }, carried };
    });
  },

  graph(text) {
    const graph = parseGraph(asText(text));
    if (!graph.found || graph.error !== null) {
      return [];
    }
    const waves = Array.isArray(graph.waves) ? graph.waves : [];
    const carried = new Set(['waves']);
    if (waves.every((wave) => wave !== null && typeof wave === 'object' && !Array.isArray(wave) && 'id' in wave)) {
      carried.add('id');
    }
    if (waves.every((wave) => wave !== null && typeof wave === 'object' && Array.isArray(wave.tasks))) {
      carried.add('tasks');
    }
    return [{ line: graph.line === null ? 1 : graph.line, values: {}, carried }];
  },

  question(text) {
    return parseQuestions(asText(text)).map((question) => {
      const carried = new Set(['heading']);
      if (question.answered) {
        carried.add('answer');
      }
      if (question.hasChange) {
        carried.add('change');
      }
      return { line: question.line, values: { number: question.id }, carried };
    });
  },

  round(text) {
    return parseRounds(asText(text)).map((round) => {
      const carried = new Set(['heading']);
      if (round.verdict !== null && round.verdict !== '') {
        carried.add('verdict-line');
      }
      return { line: round.line, values: { number: round.number }, carried };
    });
  },

  entry(text) {
    return structuredBlocks(text, DEVIATION_HEADING, LEVEL_TWO).map((block) => {
      const carried = new Set(['heading']);
      for (const name of metadataElements(block.body)) {
        carried.add(name);
      }
      return { line: block.line, values: { number: block.match[1] }, carried };
    });
  },

  fragment(text) {
    const sections = structuredBlocks(text, FRAGMENTS_HEADING, LEVEL_TWO);
    const blocks = [];
    for (const section of sections) {
      for (let index = 0; index < section.body.length; index += 1) {
        const match = FRAGMENT_HEADING.exec(section.body[index]);
        if (match !== null) {
          blocks.push({
            line: section.line + index + 1,
            values: { file: match[1] },
            carried: new Set(['section', 'subsection']),
          });
        }
      }
    }
    return blocks;
  },
});

// The artifact kind a file on disk belongs to: the flat artifacts of the spec
// directory keep their file name, and every file directly under `contracts/` or
// `amendments/` belongs to that directory's kind.
function artifactKind(file) {
  const path = asText(file).replace(/\\/g, '/').replace(/^\.\//, '');
  if (/^contracts\/[^/]+\.md$/.test(path)) {
    return 'contracts';
  }
  if (/^amendments\/[^/]+\.md$/.test(path)) {
    return 'amendments';
  }
  const segments = path.split('/');
  return segments[segments.length - 1];
}

function artifactKey(cell) {
  const cleaned = asText(cell).replace(/`/g, '').trim();
  if (cleaned.startsWith('contracts/')) {
    return 'contracts';
  }
  if (cleaned.startsWith('amendments/')) {
    return 'amendments';
  }
  return cleaned;
}

// `<N>`, `<n>`, `<code>`, `<name>` and `<file>` are the identifier form's
// placeholders; a block fills the one it knows.
function identifier(row, values) {
  const form = asText(row.idForm);
  if (form === '') {
    return row.block;
  }
  return form.replace(/<([A-Za-z]+)>/g, (whole, key) => {
    let value;
    if (key === 'N' || key === 'n') {
      value = values.number;
    } else if (key === 'code') {
      value = values.code;
    } else if (key === 'name') {
      value = values.name;
    } else if (key === 'file') {
      value = values.file;
    }
    return value === undefined || value === null ? whole : String(value);
  });
}

function quoted(names) {
  return names.map((name) => `"${name}"`).join(', ');
}

function compareFindings(a, b) {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  const left = a.line === null || a.line === undefined ? null : a.line;
  const right = b.line === null || b.line === undefined ? null : b.line;
  if (left !== right) {
    if (left === null) return -1;
    if (right === null) return 1;
    return left < right ? -1 : 1;
  }
  if (a.code !== b.code) {
    return a.code < b.code ? -1 : 1;
  }
  if (a.message === b.message) {
    return 0;
  }
  return a.message < b.message ? -1 : 1;
}

/**
 * Check a specification's artifacts against the structure table.
 *
 * `files` is the artifacts the specification holds, `{ file, text }` each, with
 * the path relative to the specification directory. `structure` is the parsed
 * table or its raw text. Every artifact kind without a row is
 * `STRUCTURE_UNDECLARED`; every block that lacks a required element, or carries
 * one its row does not allow, is `BLOCK_MALFORMED` at the block's first line,
 * with the block identifier in the message. The result is sorted by file, then
 * line (null first), then code.
 */
export function checkStructure({ files, structure } = {}) {
  const table = typeof structure === 'string' ? parseStructureTable(structure) : structure;
  const kinds = table !== null && typeof table === 'object' && Array.isArray(table.kinds) ? table.kinds : [];
  const list = Array.isArray(files) ? files : [];
  const findings = [];

  for (const entry of list) {
    if (entry === null || typeof entry !== 'object') {
      continue;
    }
    const file = asText(entry.file);
    const text = asText(entry.text);
    const kind = artifactKind(file);
    const rows = kinds.filter((row) => artifactKey(row.artifact) === kind);

    if (rows.length === 0) {
      findings.push(
        makeFinding(
          'STRUCTURE_UNDECLARED',
          file,
          null,
          `no row of the structure table declares the artifact "${kind}"`,
        ),
      );
      continue;
    }

    for (const row of rows) {
      const extractor = EXTRACTORS[row.block];
      if (extractor === undefined) {
        continue;
      }
      const required = requiredNames(row);
      for (const block of extractor(text)) {
        const id = identifier(row, block.values);
        const missing = required.filter((name) => !block.carried.has(name));
        const foreign = [...block.carried].filter((name) => !required.includes(name));

        if (missing.length > 0) {
          const noun = missing.length === 1 ? 'element' : 'elements';
          findings.push(
            makeFinding(
              'BLOCK_MALFORMED',
              file,
              block.line,
              `${id} lacks the required ${noun} ${quoted(missing)}`,
            ),
          );
        }
        if (foreign.length > 0) {
          findings.push(
            makeFinding(
              'BLOCK_MALFORMED',
              file,
              block.line,
              `${id} carries an element its declared structure does not allow: ${quoted(foreign)}`,
            ),
          );
        }
      }
    }
  }

  findings.sort(compareFindings);
  return findings;
}
