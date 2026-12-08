// The prose rule: a task block and a brief describe behaviour, so a path or a
// fenced block outside its allowed carrier is a finding (see
// specs/light-lane/contracts/brief.md, "The prose rule" and "What a path-shaped
// token is").
//
// Pure: text in, findings out. It reads no file, spawns nothing and prints
// nothing, and it never throws on a malformed input, because the text it judges
// is a person's work in progress.

import { makeFinding } from '../findings.js';

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const TASK_CARRIER = /^\s*-\s*(?:Files|Outputs|Inputs):/;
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

function taskPathMessage(token) {
  return `path \`${token}\` appears outside a file, output or input line`;
}

function briefPathMessage(token) {
  return `path \`${token}\` appears outside the verification, diagnosis or check reference`;
}

// Strip the wrapping characters the contract names, then the trailing full
// stops. Only the wrapping characters are removed, never the token's stem.
function normalize(raw) {
  return raw.replace(LEADING, '').replace(TRAILING, '');
}

function isPathShaped(token) {
  if (token === '') {
    return false;
  }
  if (DRIVE.test(token)) {
    return true;
  }
  if (SCHEME.test(token)) {
    return false;
  }
  if (token.includes('/') || token.includes('\\')) {
    return true;
  }
  if (token.startsWith('./') || token.startsWith('../') || token.startsWith('~/')) {
    return true;
  }
  for (const extension of EXTENSIONS) {
    // An extension used as a word (`.md` alone) has no stem and is not a path.
    if (token.endsWith(extension) && token.length > extension.length) {
      return true;
    }
  }
  return false;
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
      if (token === '' || seen.has(token) || !isPathShaped(token)) {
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
 * The file, output and input lines are carriers and are not scanned; every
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
    strip: (line) => line,
    pathMessage: taskPathMessage,
  });
}

/**
 * Check a brief body, the text after its frontmatter.
 *
 * Only `## Behaviour` and `## Acceptance` are scanned. The `## Verification`
 * and `## Diagnosis` blocks are carriers, as is the `(check: ...)` span of an
 * acceptance item, which is removed before the line is read as prose.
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
    strip: (line) => line.replace(/\(\s*check:[^)]*\)/g, ''),
    pathMessage: briefPathMessage,
  });
}
