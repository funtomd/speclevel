// Architecture-to-contract link checker.
//
// An architecture file must carry four level-two sections and must name every
// contract file that sits in its `contracts/` directory in backticks, while
// naming no contract that is absent. The directory listing is read through the
// Tree port, so this module never imports the filesystem and stays testable
// against an in-memory tree.
//
// `CLI Surface` is optional: a project with no command of its own has no section to write, and the
// section it used to force the test command into is `Verification` instead. When the section is
// present it is accepted like any other and nothing about it is judged.

import { makeFinding } from '../findings.js';

export const REQUIRED_SECTIONS = Object.freeze([
  'Components',
  'Data Model',
  'Error Model',
  'Testing',
]);

// The extended set, applied only when the primary artifact declares `kind: heavy`. The writer's
// declaration decides, never the lane a run resolves: a specification written before the lane
// format declares no `kind` and keeps the four base sections (specs/seams/contracts/seams.md,
// "When the section is required"). `Verification` holds the commands that prove the work; a heavy
// specification owes it for the same reason it owes a seam list.
export const HEAVY_SECTIONS = Object.freeze([...REQUIRED_SECTIONS, 'Verification', 'Seams']);

// The two sections `evidence: optional` does not require. When either is present it is still checked
// as before; only its absence stops being a finding, because a project may prove a criterion with a
// command or an observable rather than a test.
export const EVIDENCE_OPTIONAL_SECTIONS = Object.freeze(['Testing', 'Seams']);

const CONTRACTS_DIR = 'contracts';
// A contract reference is a flat `contracts/<name>.md`: one `<name>` segment
// with no slash or backslash and no dot-only segment. A nested path such as
// `contracts/sub/x.md`, or one that ascends like `contracts/../cli.md`, is
// prose rather than a reference; `contracts/x` is prose too, because a
// reference is written with `.md`.
const CONTRACT_REF = /^contracts\/([^/\\\s]+)\.md$/;
const HEADING = /^##[ \t]+(\S.*?)[ \t]*$/;
const TICKED = /`([^`]+)`/g;

// A flat contract path — exactly `contracts/<name>.md`, where `<name>` is a
// single segment that is neither `.` nor `..`.
function isContractRef(candidate) {
  const match = CONTRACT_REF.exec(candidate);
  if (match === null) {
    return false;
  }
  const name = match[1];
  return name !== '.' && name !== '..';
}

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

// Every backticked flat `contracts/<name>.md` path, unique, in first-appearance
// order. A backticked path that merely ends in `.md` but is not under
// `contracts/` is not a reference, and neither is a nested or ascending path.
// With `dir` (the spec directory, e.g. `specs/x`) a path prefixed with it —
// `<dir>/contracts/<name>.md` — is accepted and normalized to `contracts/<name>.md`.
export function parseContractRefs(text, dir) {
  return collectRefs(text, dir).map((ref) => ref.path);
}

function normalizeRef(candidate, dir) {
  if (!dir) {
    return candidate;
  }
  const prefix = `${String(dir).replace(/\/+$/, '')}/`;
  return candidate.startsWith(prefix) ? candidate.slice(prefix.length) : candidate;
}

function collectRefs(text, dir) {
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
      const candidate = normalizeRef(match[1].trim(), dir);
      if (!isContractRef(candidate) || seen.has(candidate)) {
        continue;
      }
      seen.add(candidate);
      refs.push({ path: candidate, line: index + 1 });
    }
  }
  return refs;
}

// Findings for one architecture file. `tree` is the Tree port, `dir` is the
// specification directory relative to the project root (`specs/<name>`) and
// `declared` is the `kind` the primary artifact declares (null when it declares
// none); the only filesystem access is the listing of `<dir>/contracts`.
// `evidence` is the mode the primary artifact declares: under `optional` the
// `Testing` and `Seams` sections are not required, and a caller that names no
// mode keeps the strict reading.
export function checkArchitecture({ text, file = 'architecture.md', tree, dir, declared = null, evidence = 'required' } = {}) {
  const absent = typeof text !== 'string' || text.trim() === '';
  if (absent) {
    return [makeFinding('ARCH_MISSING', file, null, 'architecture.md is missing')];
  }

  const findings = [];
  const titles = parseSections(text).map((section) => section.title);
  const declaredSections = declared === 'heavy' ? HEAVY_SECTIONS : REQUIRED_SECTIONS;
  const required = evidence === 'optional'
    ? declaredSections.filter((section) => !EVIDENCE_OPTIONAL_SECTIONS.includes(section))
    : declaredSections;
  for (const requiredSection of required) {
    if (!titles.some((title) => title.startsWith(requiredSection))) {
      findings.push(
        makeFinding(
          'ARCH_MISSING_SECTION',
          file,
          null,
          `architecture.md has no "${requiredSection}" section`,
        ),
      );
    }
  }

  const contractsDir = dir ? `${dir}/${CONTRACTS_DIR}` : CONTRACTS_DIR;
  const present = tree
    .list(contractsDir)
    .filter((name) => name.endsWith('.md'))
    .filter((name) => !tree.isDir(`${contractsDir}/${name}`))
    .map((name) => `${CONTRACTS_DIR}/${name}`);
  const presentSet = new Set(present);
  const refs = collectRefs(text, dir);
  const referenced = new Set(refs.map((ref) => ref.path));

  for (const path of present) {
    if (!referenced.has(path)) {
      findings.push(
        makeFinding(
          'ARCH_UNREFERENCED_CONTRACT',
          file,
          null,
          `contract "${path}" is not referenced from architecture.md`,
        ),
      );
    }
  }

  for (const ref of refs) {
    if (!presentSet.has(ref.path)) {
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
