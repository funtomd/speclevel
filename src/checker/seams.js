// Seam-section checker.
//
// A specification that declares `kind: heavy` states where its tests can sit in a `## Seams`
// section of its architecture: one numbered block per boundary, or one `none — <reason>` line.
// Whether the section exists is the architecture checker's rule; this module owns the grammar of
// its body (`specs/seams/contracts/seams.md`, "The section" and "The `none` form"). The declared
// `kind` never reaches this file: a section that exists is judged, and one that is absent is not
// this checker's finding.

import { makeFinding } from '../findings.js';
import { parseSections } from './architecture.js';

const BLOCK_HEADING = /^###[ \t]+Seam[ \t]+([0-9]+):[ \t]*(\S.*)$/;
// The contract names a field "bold-prefixed", so the list marker the examples use is optional.
const FIELD = /^[ \t]*(?:[-*+][ \t]+)?\*\*(Interface|Catches|Misses|Status)\.?\*\*[ \t]*(.*)$/;
const FIELDS = Object.freeze(['Interface', 'Catches', 'Misses', 'Status']);
const STATUSES = Object.freeze(['confirmed', 'unconfirmed']);
// The one-line form, with the em dash the contract's example writes.
const NONE = /^none[ \t]*\u2014[ \t]*(.*)$/;

function incomplete(file, line, message) {
  return makeFinding('SEAM_INCOMPLETE', file, line, message);
}

// The section's lines with their 1-based lines in the whole file: the heading sits on
// `section.line`, so the body's first line is the one after it.
function bodyLines(section) {
  return section.body.split('\n').map((text, index) => ({ text, line: section.line + 1 + index }));
}

// The findings of one block. A heading off the shape is reported alone: the block was not read,
// so its fields say nothing. The first block with a number keeps it; the second is the finding.
function blockFindings(block, seen, file) {
  const heading = BLOCK_HEADING.exec(block.heading);
  if (heading === null) {
    return [incomplete(file, block.line, 'a seam heading must read "### Seam <n>: <name>"')];
  }
  const number = Number.parseInt(heading[1], 10);
  if (number < 1) {
    return [incomplete(file, block.line, 'a seam number must be a positive integer')];
  }
  if (seen.has(number)) {
    return [incomplete(file, block.line, `seam ${number} is declared twice`)];
  }
  seen.add(number);
  const missing = FIELDS.filter((field) => !block.fields.has(field));
  if (missing.length > 0) {
    return [incomplete(file, block.line, `seam ${number} lacks ${missing.join(', ')}`)];
  }
  const status = block.fields.get('Status');
  if (!STATUSES.includes(status)) {
    return [incomplete(file, block.line, `seam ${number} has status "${status}", not confirmed or unconfirmed`)];
  }
  return [];
}

/**
 * The findings of the `## Seams` section of `text`, or an empty list when the file carries none.
 * `file` is the name the findings report.
 */
export function checkSeams({ text, file = 'architecture.md' } = {}) {
  if (typeof text !== 'string' || text === '') {
    return [];
  }
  const section = parseSections(text).find((entry) => entry.title.startsWith('Seams'));
  if (section === undefined) {
    return [];
  }

  const body = bodyLines(section);
  const nonBlank = body.filter((entry) => entry.text.trim() !== '');
  if (nonBlank.length === 0) {
    return [incomplete(file, section.line, 'the "Seams" section is empty')];
  }

  // Without a block the only well-formed body is the single `none — <reason>` line; anything else
  // is cited at its first offending line.
  if (!nonBlank.some((entry) => /^###[ \t]/.test(entry.text))) {
    if (nonBlank.length === 1) {
      const match = NONE.exec(nonBlank[0].text.trim());
      if (match !== null && match[1].trim() !== '') {
        return [];
      }
    }
    return [incomplete(file, nonBlank[0].line, 'the section body is neither a seam block nor the "none \u2014 <reason>" line')];
  }

  const findings = [];
  const noneLine = body.find((entry) => /^none(?![A-Za-z])/.test(entry.text.trim()));
  if (noneLine !== undefined) {
    findings.push(incomplete(file, noneLine.line, 'a "none" line sits beside seam blocks'));
  }

  const seen = new Set();
  let block = null;
  const flush = () => {
    if (block !== null) {
      findings.push(...blockFindings(block, seen, file));
    }
  };
  for (const entry of body) {
    if (/^###[ \t]/.test(entry.text)) {
      flush();
      block = { line: entry.line, heading: entry.text, fields: new Map() };
      continue;
    }
    if (block === null) {
      continue;
    }
    const field = FIELD.exec(entry.text);
    if (field !== null && !block.fields.has(field[1])) {
      block.fields.set(field[1], field[2].trim());
    }
  }
  flush();

  return findings.sort((a, b) => a.line - b.line);
}
