// The universal section checker for a custom artifact.
//
// Pure by contract: text in, findings out. It reads no filesystem, spawns no
// process, prints nothing and never throws. A heading counts only as a
// level-two heading (`## `) carrying exactly a declared title; any order is
// accepted and a declared section may appear once, so a second occurrence is
// neither the same section nor a missing one. A fenced code block is opaque: a
// heading or a placeholder inside one is a quoted example, not this artifact's.
// Built-in ids are owned by their own checkers and a `dir` artifact is
// presence-checked by the schema checker, so both produce nothing here.
//
// The placeholder list is imported from `intent.js`, which owns it: a second
// copy of the list would be a defect.

import { makeFinding } from '../findings.js';
import { PLACEHOLDER_MARKERS } from './intent.js';
import { FRAME } from '../schema.js';

const H2_TITLE = /^##\s+(.*?)\s*$/;

// A fenced block: three or more backticks or tildes, at most three leading
// spaces, the rule the task parser applies (src/amend.js:51-53).
const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*(.*)$/;

// 1-based line numbers inside a fence: a quoted example is neither the
// artifact's own heading nor its own placeholder. An unclosed fence runs to
// the end.
function fencedLines(lines) {
  const inside = new Set();
  let fence = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].replace(/\r$/, '');
    const match = FENCE.exec(line);
    if (fence === null) {
      if (match !== null) {
        fence = { char: match[1][0], length: match[1].length };
        inside.add(index + 1);
      }
      continue;
    }
    inside.add(index + 1);
    if (
      match !== null &&
      match[2].trim() === '' &&
      match[1][0] === fence.char &&
      match[1].length >= fence.length
    ) {
      fence = null;
    }
  }
  return inside;
}

function asText(text) {
  if (text === null || text === undefined) {
    return '';
  }
  return typeof text === 'string' ? text : String(text);
}

/**
 * The section findings of one custom artifact.
 *
 * options = {
 *   id,        // the artifact id; a FRAME built-in produces nothing
 *   file,      // the artifact path a finding is reported against
 *   kind,      // 'file' or 'dir'; a dir produces nothing
 *   sections,  // the declared level-two heading titles
 *   text,      // the artifact text
 * }
 *
 * A declared section the text does not carry is one SECTION_MISSING (warn, no
 * line); a line carrying a placeholder marker is one SECTION_PLACEHOLDER
 * (critical) at that line.
 */
export function checkSections(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const id = typeof input.id === 'string' ? input.id : '';
  const file =
    typeof input.file === 'string' && input.file !== '' ? input.file : 'artifact.md';
  const kind = input.kind === undefined ? 'file' : input.kind;
  const sections = Array.isArray(input.sections) ? input.sections : [];

  // Built-in ids belong to their own checkers, a dir is presence-checked by the
  // schema checker, and an artifact that declares no sections has only its
  // presence checked - so all three produce nothing here.
  if (FRAME.includes(id) || kind !== 'file' || sections.length === 0) {
    return [];
  }

  const lines = asText(input.text).split('\n');
  const fenced = fencedLines(lines);
  const present = new Set();
  for (let index = 0; index < lines.length; index += 1) {
    if (fenced.has(index + 1)) {
      continue;
    }
    const match = H2_TITLE.exec(lines[index]);
    if (match !== null) {
      present.add(match[1]);
    }
  }

  const findings = [];
  const reported = new Set();
  for (const title of sections) {
    if (present.has(title) || reported.has(title)) {
      continue;
    }
    reported.add(title);
    findings.push(
      makeFinding('SECTION_MISSING', file, null, `${file} has no "## ${title}" section`),
    );
  }

  for (let index = 0; index < lines.length; index += 1) {
    if (fenced.has(index + 1)) {
      continue;
    }
    const line = lines[index].replace(/\r$/, '');
    for (const marker of PLACEHOLDER_MARKERS) {
      if (line.includes(marker)) {
        findings.push(
          makeFinding(
            'SECTION_PLACEHOLDER',
            file,
            index + 1,
            `unresolved placeholder marker "${marker}"`,
          ),
        );
        break;
      }
    }
  }

  findings.sort(compareFindings);
  return findings;
}

// The report's own order: file, then line (null first), then code.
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
  return 0;
}
