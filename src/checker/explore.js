// The exploration artifact: the four-section grammar, the `explore:` link of a
// specification, and the scan for a misplaced exploration file
// (specs/schema-profiles-explore/contracts/exploration.md, "### The exploration
// file", "### The link from a specification" and "## Errors").
//
// Pure with respect to the filesystem: every read goes through the Tree port, and
// the placeholder list is imported from the intent checker, so the two checkers
// cannot disagree about what a placeholder is.
//
// Two entry points, because the two rules live in different report buckets: the
// link is a property of one specification, the scan of the specification tree is
// a property of the project and must run once, not once per specification.

import { makeFinding } from '../findings.js';
import { PLACEHOLDER_MARKERS } from './intent.js';

export const EXPLORE_DIR = '.speclevel/explore';

// The grammar, in the order the contract fixes. A missing heading and a heading
// out of order are one finding, never two codes.
export const EXPLORE_HEADINGS = Object.freeze(['Question', 'Options', 'Recommendation', 'Read']);

// The column titles the one table of `## Options` must carry.
export const EXPLORE_COLUMNS = Object.freeze(['Option', 'Cost', 'Risk']);

// A slug names exactly one file under EXPLORE_DIR: lowercase, digits and dashes.
// The pattern also keeps `..` and any path separator out, so a slug that matches
// it can never escape the exploration directory.
const SLUG = /^[a-z][a-z0-9-]{0,63}$/;

// The word boundary of the intent checker: a letter, a digit, `_` or `-` on either
// side makes the marker part of a longer token. `\b` cannot be used because it
// treats Cyrillic letters as non-word characters.
const WORD_CHAR = '[\\p{L}\\p{N}_-]';

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// `???` is punctuation, so it is matched literally like the intent checker does;
// every other marker is a word.
const PLACEHOLDER_PATTERNS = PLACEHOLDER_MARKERS.map((marker) => ({
  marker,
  pattern: marker === '???' ? null : new RegExp(`(?<!${WORD_CHAR})${escapeRegExp(marker)}(?!${WORD_CHAR})`, 'iu'),
}));

// A fenced block: three or more backticks or tildes, at most three leading spaces.
// The rule is the amend parser's (src/amend.js:51-53), implemented here so the
// checker stays free of that command module's `node:fs`.
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

function splitLines(text) {
  return text.split('\n');
}

// The line indexes a fenced block covers, delimiters included. A fence closes on
// the character that opened it with at least the same length; an unclosed fence
// runs to the end of the text.
function fencedLines(lines) {
  const inside = new Array(lines.length).fill(false);
  let fence = null;
  for (let index = 0; index < lines.length; index += 1) {
    const match = FENCE.exec(lines[index].replace(/\r$/, ''));
    if (fence !== null) {
      inside[index] = true;
      if (match !== null && match[1][0] === fence.char && match[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    if (match !== null) {
      fence = { char: match[1][0], length: match[1].length };
      inside[index] = true;
    }
  }
  return inside;
}

function readText(tree, path) {
  if (tree === null || tree === undefined || typeof tree.read !== 'function') {
    return null;
  }
  try {
    const text = tree.read(path);
    return typeof text === 'string' ? text : null;
  } catch {
    return null;
  }
}

function findPlaceholder(line) {
  for (const entry of PLACEHOLDER_PATTERNS) {
    const found = entry.pattern === null ? line.includes(entry.marker) : entry.pattern.test(line);
    if (found) {
      return entry.marker;
    }
  }
  return null;
}

function headingTitle(line) {
  const match = /^##\s+(.*)$/.exec(line);
  return match === null ? null : match[1].trim();
}

// The first line of each grammar heading, 1-based, and the line of the first
// `## Options`.
function headingLines(lines) {
  const at = new Map();
  let optionsAt = null;
  const fenced = fencedLines(lines);
  for (let index = 0; index < lines.length; index += 1) {
    if (fenced[index]) {
      continue;
    }
    const title = headingTitle(lines[index].replace(/\r$/, ''));
    if (title === null) {
      continue;
    }
    if (!at.has(title) && EXPLORE_HEADINGS.includes(title)) {
      at.set(title, index + 1);
    }
    if (title === 'Options' && optionsAt === null) {
      optionsAt = index + 1;
    }
  }
  return { at, optionsAt };
}

// The first table row of the `## Options` section and its cells, or null when the
// section holds no table before the next level-two heading.
function optionsTable(lines, optionsLine) {
  for (let index = optionsLine; index < lines.length; index += 1) {
    const line = lines[index].replace(/\r$/, '');
    if (/^##\s/.test(line)) {
      return null;
    }
    if (line.trimStart().startsWith('|')) {
      return {
        line: index + 1,
        cells: line
          .split('|')
          .map((cell) => cell.trim())
          .filter((cell) => cell !== ''),
      };
    }
  }
  return null;
}

function checkGrammar(file, text, findings) {
  const lines = splitLines(text);
  const { at, optionsAt } = headingLines(lines);
  const problems = [];
  let line = null;

  const missing = EXPLORE_HEADINGS.filter((title) => !at.has(title));
  if (missing.length > 0) {
    problems.push(`missing ${missing.map((title) => `"## ${title}"`).join(', ')}`);
  }

  const present = EXPLORE_HEADINGS.filter((title) => at.has(title));
  const byLine = [...present].sort((left, right) => at.get(left) - at.get(right));
  const broken = present.findIndex((title, index) => title !== byLine[index]);
  if (broken !== -1) {
    problems.push(`headings are out of order: ${byLine.map((title) => `## ${title}`).join(', ')}`);
    line = at.get(byLine[broken]);
  }

  if (optionsAt !== null) {
    const table = optionsTable(lines, optionsAt);
    if (table === null) {
      problems.push('the "## Options" section holds no table');
      line = line ?? optionsAt;
    } else {
      const absent = EXPLORE_COLUMNS.filter((title) => !table.cells.includes(title));
      if (absent.length > 0) {
        problems.push(`the options table lacks the column title ${absent.map((title) => `"${title}"`).join(', ')}`);
        line = line ?? table.line;
      }
    }
  }

  if (problems.length > 0) {
    findings.push(makeFinding('EXPLORE_BAD_SECTION', file, line, problems.join('; ')));
  }
}

function checkPlaceholders(file, text, findings) {
  const lines = splitLines(text);
  const fenced = fencedLines(lines);
  for (let index = 0; index < lines.length; index += 1) {
    if (fenced[index]) {
      continue;
    }
    const marker = findPlaceholder(lines[index].replace(/\r$/, ''));
    if (marker !== null) {
      findings.push(
        makeFinding('EXPLORE_PLACEHOLDER', file, index + 1, `unresolved placeholder marker "${marker}"`),
      );
    }
  }
}

/**
 * The findings of one specification's `explore:` link.
 *
 * `link` is the parsed frontmatter value or its absence; an absent link checks
 * nothing and reports nothing. A value that is not a slug is `EXPLORE_BAD_SLUG`;
 * a slug with no file under `.speclevel/explore/` is `EXPLORE_LINK_UNKNOWN`; an
 * existing file is judged for the grammar and for placeholders.
 */
export function checkExplore({ tree, link } = {}) {
  if (link === null || link === undefined) {
    return [];
  }

  const findings = [];
  if (typeof link !== 'string' || !SLUG.test(link)) {
    findings.push(
      makeFinding(
        'EXPLORE_BAD_SLUG',
        'intent.md',
        null,
        `explore link "${String(link)}" is not a slug matching ${SLUG.source}`,
      ),
    );
    return findings;
  }

  // Without a Tree there is no way to judge existence, and a missing read must not
  // read as a missing file.
  if (tree === null || tree === undefined || typeof tree.read !== 'function') {
    return findings;
  }

  const file = `${EXPLORE_DIR}/${link}.md`;
  const text = readText(tree, file);
  if (text === null) {
    findings.push(
      makeFinding('EXPLORE_LINK_UNKNOWN', file, null, `explore link "${link}" names "${file}", which does not exist`),
    );
    return findings;
  }

  checkGrammar(file, text, findings);
  checkPlaceholders(file, text, findings);
  findings.sort(compareFindings);
  return findings;
}

function markdownFiles(tree, dir, out = []) {
  for (const name of tree.list(dir)) {
    const path = dir === '' ? name : `${dir}/${name}`;
    if (typeof tree.isDir === 'function' && tree.isDir(path)) {
      markdownFiles(tree, path, out);
    } else if (name.endsWith('.md')) {
      out.push(path);
    }
  }
  return out;
}

function normalizeDir(dir) {
  const raw = dir === undefined || dir === null ? '' : String(dir);
  if (raw === '.') {
    return '';
  }
  return raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

/**
 * Every Markdown file under the specification tree that carries all four
 * exploration headings, one `EXPLORE_INSIDE_SPECS` each: such a file is an
 * exploration artifact in the wrong place. A file carrying three headings is an
 * ordinary specification file and reports nothing.
 */
export function scanMisplacedExplore({ tree, specsDir = 'specs' } = {}) {
  if (tree === null || tree === undefined || typeof tree.list !== 'function' || typeof tree.read !== 'function') {
    return [];
  }

  const findings = [];
  for (const path of markdownFiles(tree, normalizeDir(specsDir))) {
    const text = readText(tree, path);
    if (text === null) {
      continue;
    }
    const { at } = headingLines(splitLines(text));
    if (EXPLORE_HEADINGS.every((title) => at.has(title))) {
      findings.push(
        makeFinding('EXPLORE_INSIDE_SPECS', path, null, `"${path}" carries all four exploration headings`),
      );
    }
  }

  findings.sort(compareFindings);
  return findings;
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
    return left - right;
  }
  return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
}
