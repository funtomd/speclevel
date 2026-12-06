// Architecture-to-contract link checker.
//
// An architecture file must carry five level-two sections and must name every
// contract file that sits in its `contracts/` directory in backticks, while
// naming no contract that is absent. The directory listing is read through the
// Tree port, so this module never imports the filesystem and stays testable
// against an in-memory tree.

import { makeFinding } from '../findings.js';

export const REQUIRED_SECTIONS = Object.freeze([
  'Components',
  'Data Model',
  'Error Model',
  'CLI Surface',
  'Testing',
]);

const CONTRACTS_DIR = 'contracts';
// A backticked contract path: under `contracts/`, ending in `.md`, no spaces and
// no empty segment. `contracts/sub/x.md` is a valid reference; `contracts/x` is
// prose, because a reference is written with `.md`.
const CONTRACT_REF = /^contracts\/(?:[^/\s]+\/)*[^/\s]+\.md$/;
const HEADING = /^##[ \t]+(\S.*?)[ \t]*$/;
const TICKED = /`([^`]+)`/g;

function splitLines(text) {
  return text.split(/\r?\n/);
}

// Every level-two heading, in document order. `body` is the text between this
// heading and the next level-two heading, joined with newlines.
export function parseSections(text) {
  if (typeof text !== 'string' || text === '') {
    return [];
  }
  const lines = splitLines(text);
  const sections = [];
  let current = null;
  for (let index = 0; index < lines.length; index += 1) {
    const match = HEADING.exec(lines[index]);
    if (match) {
      if (current) {
        current.body = current.bodyLines.join('\n');
      }
      current = { title: match[1], line: index + 1, bodyLines: [] };
      sections.push(current);
    } else if (current) {
      current.bodyLines.push(lines[index]);
    }
  }
  if (current) {
    current.body = current.bodyLines.join('\n');
  }
  return sections.map((section) => ({
    title: section.title,
    line: section.line,
    body: section.body,
  }));
}

// Every backticked `contracts/<name>.md` path, unique, in first-appearance
// order. A backticked path that merely ends in `.md` but is not under
// `contracts/` is not a reference.
export function parseContractRefs(text) {
  return collectRefs(text).map((ref) => ref.path);
}

function collectRefs(text) {
  if (typeof text !== 'string' || text === '') {
    return [];
  }
  const lines = splitLines(text);
  const refs = [];
  const seen = new Set();
  for (let index = 0; index < lines.length; index += 1) {
    TICKED.lastIndex = 0;
    let match;
    while ((match = TICKED.exec(lines[index])) !== null) {
      const candidate = match[1].trim();
      if (!CONTRACT_REF.test(candidate) || seen.has(candidate)) {
        continue;
      }
      seen.add(candidate);
      refs.push({ path: candidate, line: index + 1 });
    }
  }
  return refs;
}

function lastSegment(target) {
  const parts = target.split('/');
  return parts[parts.length - 1];
}

// Findings for one architecture file. `tree` is the Tree port and `dir` is the
// specification directory relative to the project root (`specs/<name>`); the
// only filesystem access is the listing of `<dir>/contracts`.
export function checkArchitecture({ text, file = 'architecture.md', tree, dir } = {}) {
  const absent = text === null || text === undefined || text.trim() === '';
  if (absent) {
    return [makeFinding('ARCH_MISSING', file, null, 'architecture.md is missing')];
  }

  const findings = [];
  const titles = parseSections(text).map((section) => section.title);
  for (const required of REQUIRED_SECTIONS) {
    if (!titles.some((title) => title.startsWith(required))) {
      findings.push(
        makeFinding(
          'ARCH_MISSING_SECTION',
          file,
          null,
          `architecture.md has no "${required}" section`,
        ),
      );
    }
  }

  const contractsDir = dir ? `${dir}/${CONTRACTS_DIR}` : CONTRACTS_DIR;
  const present = tree.list(contractsDir).filter((name) => name.endsWith('.md'));
  const presentSet = new Set(present);
  const refs = collectRefs(text);
  const referenced = new Set(refs.map((ref) => lastSegment(ref.path)));

  for (const name of present) {
    if (!referenced.has(name)) {
      findings.push(
        makeFinding(
          'ARCH_UNREFERENCED_CONTRACT',
          file,
          null,
          `contract "${name}" is not referenced from architecture.md`,
        ),
      );
    }
  }

  for (const ref of refs) {
    if (!presentSet.has(lastSegment(ref.path))) {
      findings.push(
        makeFinding(
          'ARCH_UNKNOWN_CONTRACT',
          file,
          ref.line,
          `architecture.md references missing contract "${ref.path}"`,
        ),
      );
    }
  }

  findings.sort(compareFindings);
  return findings;
}

function compareFindings(a, b) {
  const byLine = compareLines(a.line, b.line);
  if (byLine !== 0) {
    return byLine;
  }
  if (a.code === b.code) {
    return 0;
  }
  return a.code < b.code ? -1 : 1;
}

function compareLines(a, b) {
  const left = a === null || a === undefined ? null : a;
  const right = b === null || b === undefined ? null : b;
  if (left === right) {
    return 0;
  }
  if (left === null) {
    return -1;
  }
  if (right === null) {
    return 1;
  }
  return left - right;
}
