// The prose rules: a task block and a brief describe behaviour, so a path or a
// fenced block outside its allowed carrier is a finding (see
// specs/light-lane/contracts/brief.md, "The prose rule" and "What a path-shaped
// token is"); and a paragraph that counts a closed set while naming fewer
// backticked values than it counts is a finding too (see
// specs/set-unvalued/contracts/sets.md, "The counted set").
//
// Pure: text in, findings out. It reads no file, spawns nothing and prints
// nothing, and it never throws on a malformed input, because the text it judges
// is a person's work in progress.

import { makeFinding } from '../findings.js';
import {
  COUNT_WORDS,
  SET_NOUNS,
  claimsClosedSetUnbound,
  combinedSetClaimMessage,
  countedSetUnvalued,
  setUnvaluedMessage,
} from './setclaim.js';

export { COUNT_WORDS, SET_NOUNS };

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const TASK_CARRIER = /^\s*-\s*(?:Files|Outputs|Inputs|Modifies):/;
const SECTION = /^##[ \t]+(.+?)[ \t]*$/;

// The closed extension list of the contract, "What a path-shaped token is".
const EXTENSIONS = Object.freeze([
  '.md', '.markdown', '.txt', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.json', '.jsonl', '.yaml', '.yml', '.sql', '.py', '.go', '.rs', '.java',
  '.cs', '.sh', '.ps1', '.vue', '.css', '.html',
]);

// A token carrying a URI scheme (`https://`, `node:fs`, `spec:name`) is not a
// path, whatever else it contains. A single letter followed by `:` and a
// separator is a Windows drive, not a scheme: `C:\src\a.js` is a path.
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const DRIVE = /^[A-Za-z]:[\\/]/;
const LEADING = /^[`"'(\[<>,;]+/;
const TRAILING = /[`"')\]>,;.]+$/;

const PROSE_CODE_MESSAGE = 'a fenced block appears outside the verification and diagnosis blocks';

// `n/a` is vocabulary, not a path: the edge-matrix grammar allows a literal `n/a` cell.
const NOT_A_PATH = /^n\/a$/i;

// A declaration span: `(check: ...)` or `(bound: ...)`, the two forms a criterion uses to name what
// compares it. The span is a declaration, not prose, so the path inside it is never a `PROSE_PATH`
// subject - the tool's own advice to write `(bound: <path>)` must not be reported as a path in prose.
const DECLARATION = /\(\s*(?:check|bound):[^)]*\)/g;

function withoutDeclarations(line) {
  return line.replace(DECLARATION, '');
}

function taskPathMessage(token) {
  return `path \`${token}\` appears outside a file, output or input line`;
}

function briefPathMessage(token) {
  return `path \`${token}\` appears outside the verification, diagnosis or check declaration`;
}

// Strip the wrapping characters the contract names, then the trailing full
// stops. Only the wrapping characters are removed, never the token's stem.
function normalize(raw) {
  return raw.replace(LEADING, '').replace(TRAILING, '');
}

function hasExtension(segment) {
  for (const extension of EXTENSIONS) {
    // An extension used as a word (`.md` alone) has no stem and is not a path.
    if (segment.endsWith(extension) && segment.length > extension.length) {
      return true;
    }
  }
  return false;
}

function isPathShaped(token, exists) {
  if (token === '' || NOT_A_PATH.test(token)) {
    return false;
  }
  if (DRIVE.test(token)) {
    return true;
  }
  if (SCHEME.test(token)) {
    return false;
  }
  if (token.includes('\\')) {
    return true;
  }
  if (token.startsWith('./') || token.startsWith('../') || token.startsWith('~/')) {
    return true;
  }
  if (token.includes('/')) {
    const segments = token.split('/');
    if (hasExtension(segments[segments.length - 1])) {
      return true;
    }
    if (segments.length >= 3) {
      return true;
    }
    // A plain two-word pair (`disabled/enabled`) is prose unless the tree holds a path by that name.
    return typeof exists === 'function' && exists(token) === true;
  }
  return hasExtension(token);
}

function asOptions(options) {
  return options !== null && typeof options === 'object' ? options : {};
}

// One scanner, two carriers. `config.scanned(line)` answers the fence question
// (is a fence at this line allowed?), `config.observe(line)` updates any
// section state and answers whether the line is prose, and `config.strip(line)`
// removes the carriers embedded in a line before it is read as prose.
function scan(text, options, config) {
  const source = text === null || text === undefined ? '' : String(text);
  const lines = source.split(/\r?\n/);
  const file = options.file ?? config.defaultFile;
  const startLine = Number.isInteger(options.startLine) ? options.startLine : 1;
  const exists = typeof options.exists === 'function' ? options.exists : null;
  const findings = [];
  let fence = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const lineNumber = startLine + index;

    if (fence !== null) {
      const close = FENCE_CLOSE.exec(line);
      if (close !== null && close[1][0] === fence.char && close[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }

    const open = FENCE_OPEN.exec(line);
    if (open !== null) {
      if (config.scanned(line)) {
        findings.push(makeFinding('PROSE_CODE', file, lineNumber, PROSE_CODE_MESSAGE));
      }
      fence = { char: open[1][0], length: open[1].length };
      continue;
    }

    if (!config.observe(line)) {
      continue;
    }

    const seen = new Set();
    for (const chunk of config.strip(line).split(/\s+/)) {
      if (chunk === '') {
        continue;
      }
      const token = normalize(chunk);
      if (token === '' || seen.has(token) || !isPathShaped(token, exists)) {
        continue;
      }
      seen.add(token);
      findings.push(makeFinding('PROSE_PATH', file, lineNumber, config.pathMessage(token)));
    }
  }

  findings.sort((a, b) => a.line - b.line);
  return findings;
}

/**
 * Check one whole task block, header line first, as `parseTaskBlock` returns it.
 *
 * The file, output, input and modifies lines are carriers and are not scanned; every
 * other line — the header, the criteria, the metadata lines — is prose. A
 * `PROSE_PATH` is reported once per offending token at the line it sits on.
 *
 * `options.file` is the name reported in a finding and `options.startLine` is
 * the 1-based line number of the text's first line inside that file.
 */
export function checkTaskBlock(text, options = {}) {
  return scan(text, asOptions(options), {
    defaultFile: 'tasks.md',
    scanned: (line) => !TASK_CARRIER.test(line),
    observe: (line) => !TASK_CARRIER.test(line),
    strip: withoutDeclarations,
    pathMessage: taskPathMessage,
  });
}

/**
 * Check a brief body, the text after its frontmatter.
 *
 * Only `## Behaviour` and `## Acceptance` are scanned. The `## Verification`
 * and `## Diagnosis` blocks are carriers, as is the `(check: ...)` or `(bound: ...)`
 * span of an acceptance item, which is removed before the line is read as prose.
 */
export function checkBriefBody(text, options = {}) {
  let section = null;
  const scanned = () => section === 'behaviour' || section === 'acceptance';

  return scan(text, asOptions(options), {
    defaultFile: 'brief.md',
    scanned,
    observe: (line) => {
      const heading = SECTION.exec(line);
      if (heading !== null) {
        section = heading[1].trim().toLowerCase();
        return false;
      }
      return scanned();
    },
    strip: withoutDeclarations,
    pathMessage: briefPathMessage,
  });
}

// The artifact kinds that quote what was said rather than state a contract (the grilled log, the
// review ledger, the deviations ledger): a record's text is never scanned, and this set is the only
// place that exclusion lives. Its members are the names `artifactForPath` returns, so the dispatch
// hands the scan that name unchanged.
export const RECORD_KINDS = Object.freeze(['grill', 'review', 'deviations']);

const HEADING = /^ {0,3}#{1,6}(?:\s|$)/;
const TABLE_ROW = /^\s*\|/;

// A paragraph is a run of consecutive lines that are none of: blank, a fence or a line inside one,
// a heading, a table row, and a file, output or input line of a task block.
function isParagraphLine(line) {
  return line.trim() !== ''
    && !HEADING.test(line)
    && !TABLE_ROW.test(line)
    && !TASK_CARRIER.test(line);
}

// The one finding a paragraph yields, or null: its first counted set, judged against the number of
// backticked tokens the whole paragraph carries. A paragraph that also states a closed set with no
// binding names both requirements in one finding, so one edit satisfies both rules at once.
function setFindingOf(paragraph, file) {
  const text = paragraph.map((line) => line.text).join('\n');
  const counted = countedSetUnvalued(text);
  if (counted === null) {
    return null;
  }
  const line = paragraph[0].number + text.slice(0, counted.index).split('\n').length - 1;
  const message = claimsClosedSetUnbound(text)
    ? combinedSetClaimMessage(counted.count, counted.noun)
    : setUnvaluedMessage(counted.count, counted.noun);
  return makeFinding('SET_UNVALUED', file, line, message);
}

/**
 * Check one normative artifact for a counted set it does not name.
 *
 * `text` is the artifact's whole text, `file` the name a finding reports and `kind` the artifact
 * kind the dispatch assigned: a text handed as a kind in `RECORD_KINDS` yields no finding, which is
 * the only place the exclusion of the grilled log, the review ledger and the deviations ledger lives.
 * One finding per paragraph, at the line its count is on; a paragraph that counts nothing, or names
 * at least as many backticked tokens as it counts, is silent.
 */
export function checkSetParagraphs(text, file = 'artifact.md', kind = 'normative') {
  if (RECORD_KINDS.includes(kind)) {
    return [];
  }
  const source = text === null || text === undefined ? '' : String(text);
  const lines = source.split(/\r?\n/);
  const findings = [];
  let fence = null;
  let paragraph = [];

  const flush = () => {
    if (paragraph.length > 0) {
      const finding = setFindingOf(paragraph, file);
      if (finding !== null) {
        findings.push(finding);
      }
    }
    paragraph = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];

    if (fence !== null) {
      const close = FENCE_CLOSE.exec(line);
      if (close !== null && close[1][0] === fence.char && close[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }

    const open = FENCE_OPEN.exec(line);
    if (open !== null) {
      flush();
      fence = { char: open[1][0], length: open[1].length };
      continue;
    }

    if (!isParagraphLine(line)) {
      flush();
      continue;
    }

    paragraph.push({ text: line, number: index + 1 });
  }
  flush();

  return findings;
}
