// Source-clause coverage: every sentence of the verbatim request in `source:` is answered by a
// criterion, an out-of-scope quote or a grill question in the intent's `## Source Clauses` table.
//
// Pure: text, the intent's criterion ids and the grill text in, findings out.

import { makeFinding } from '../findings.js';
import { fieldLine, parseFrontmatter } from '../frontmatter.js';
import { maskComments, stripTicks, tablesIn } from './boundaries.js';

const SOURCE_CLAUSES_HEADING = /^##\s+Source Clauses\s*$/;
const OUT_OF_SCOPE_HEADING = /^##\s+Out of Scope\s*$/;
const ANY_H2 = /^##\s/;
const CRITERIA_ANSWER = /^\d+\.\d+(?:\s*,\s*\d+\.\d+)*$/;
const OUT_OF_SCOPE_ANSWER = /^out of scope:\s*"(.+)"$/i;
const GRILL_ANSWER = /^grill:\s*Q(\d+)$/i;
const GRILL_HEADING = /^###\s+Q(\d+)\./;

function asText(value) {
  return value === null || value === undefined ? '' : String(value);
}

function normalizeSpace(value) {
  return asText(value).replace(/\s+/g, ' ').trim();
}

// Both sides of every containment test go through this, so a clause copied with the source's
// trailing punctuation, different case, extra whitespace, dash variant or surrounding quotes still
// matches the sentence it came from. Trailing punctuation goes before any quote stripping so a
// closing inline-code backtick survives a sentence whose period splitSentences already removed,
// and only a matching surrounding pair is removed so that backtick is never mistaken for a quote.
function normalizeClause(value) {
  let text = asText(value)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.,;:!?]+$/, '')
    .trim();
  const first = text[0];
  const last = text[text.length - 1];
  if (text.length >= 2 && first === last && (first === '"' || first === "'" || first === '`')) {
    text = text.slice(1, -1).trim().replace(/[.,;:!?]+$/, '').trim();
  }
  return text.replace(/[\u2013\u2014\u2212]/g, '-').toLowerCase();
}

function splitSentences(source) {
  return normalizeSpace(source)
    .split(/[.!?]\s+/)
    .map((sentence) => sentence.trim().replace(/[.!?]+$/, '').trim())
    .filter((sentence) => sentence !== '');
}

function sectionBody(lines, heading) {
  const start = lines.findIndex((line) => heading.test(line.text));
  if (start === -1) {
    return null;
  }
  const out = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    if (ANY_H2.test(lines[index].text)) {
      break;
    }
    out.push(lines[index]);
  }
  return out;
}

function grillQuestions(grill) {
  const ids = new Set();
  for (const line of asText(grill).split(/\r?\n/)) {
    const match = GRILL_HEADING.exec(line.replace(/\r$/, ''));
    if (match !== null) {
      ids.add(match[1]);
    }
  }
  return ids;
}

function sourceClausesTable(lines) {
  const section = sectionBody(lines, SOURCE_CLAUSES_HEADING);
  if (section === null) {
    return null;
  }
  for (const table of tablesIn(section)) {
    const columns = table.columns.map((cell) => stripTicks(cell).toLowerCase());
    if (columns.length === 2 && columns[0] === 'clause' && columns[1] === 'answer') {
      return table;
    }
  }
  return null;
}

/**
 * Check the `## Source Clauses` table of `intent.md` against its `source:` frontmatter, the parsed
 * requirement criterion ids (`"1.1"`) and the questions of `grill.md`. A source that is absent or
 * empty reports nothing, because a specification written before the field existed keeps passing.
 */
export function checkSourceClauses({ text, file = 'intent.md', criterionIds = [], grill = null } = {}) {
  const sourceText = asText(text);
  const parsed = parseFrontmatter(sourceText);
  if (!parsed.ok) {
    return [];
  }
  const rawSource = parsed.fields.source;
  if (typeof rawSource !== 'string' || rawSource.trim() === '') {
    return [];
  }

  const source = normalizeClause(rawSource);
  const sentences = splitSentences(rawSource);
  const sourceLine = fieldLine(sourceText, 'source');
  const rawLines = sourceText.split(/\r?\n/).map((line, index) => ({
    line: index + 1,
    text: line.replace(/\r$/, ''),
  }));
  const lines = maskComments(rawLines);
  const findings = [];
  const table = sourceClausesTable(lines);
  if (table === null) {
    findings.push(makeFinding(
      'SOURCE_CLAUSE_UNCOVERED',
      file,
      sourceLine,
      `the source has ${sentences.length} sentence(s) and no source-clauses table`,
    ));
    return findings;
  }

  const knownCriteria = new Set([...criterionIds].map(String));
  const knownQuestions = grillQuestions(grill);
  const outOfScope = normalizeClause(
    (sectionBody(lines, OUT_OF_SCOPE_HEADING) ?? []).map((line) => line.text).join('\n'),
  );
  const validClauses = [];

  for (const row of table.rows) {
    const rawClause = stripTicks(asText(row.cells[0]));
    const clause = normalizeClause(rawClause);
    const answer = asText(row.cells[1]).replace(/`/g, '').trim();
    let rowValid = true;

    if (clause === '') {
      findings.push(makeFinding(
        'SOURCE_CLAUSE_UNCOVERED',
        file,
        row.line,
        'source-clauses row leaves the clause empty',
      ));
      rowValid = false;
    } else if (!source.includes(clause)) {
      findings.push(makeFinding(
        'SOURCE_CLAUSE_UNCOVERED',
        file,
        row.line,
        `source-clauses clause "${clause}" is not a verbatim substring of source`,
      ));
      rowValid = false;
    }

    if (CRITERIA_ANSWER.test(answer)) {
      for (const id of answer.split(',').map((part) => part.trim())) {
        if (!knownCriteria.has(id)) {
          findings.push(makeFinding(
            'SOURCE_CLAUSE_UNCOVERED',
            file,
            row.line,
            `source-clauses answer names criterion ${id}, which does not exist`,
          ));
          rowValid = false;
        }
      }
    } else {
      const outOfScopeMatch = OUT_OF_SCOPE_ANSWER.exec(answer);
      const grillMatch = GRILL_ANSWER.exec(answer);
      if (outOfScopeMatch !== null) {
        const quote = normalizeClause(outOfScopeMatch[1]);
        if (quote === '' || clause === '' || !clause.includes(quote)) {
          findings.push(makeFinding(
            'SOURCE_CLAUSE_UNCOVERED',
            file,
            row.line,
            `source-clauses out-of-scope quote "${outOfScopeMatch[1]}" is not a substring of the row's clause`,
          ));
          rowValid = false;
        }
        if (quote === '' || !outOfScope.includes(quote)) {
          findings.push(makeFinding(
            'SOURCE_CLAUSE_UNCOVERED',
            file,
            row.line,
            `source-clauses out-of-scope quote "${outOfScopeMatch[1]}" is missing from the Out of Scope section`,
          ));
          rowValid = false;
        }
      } else if (grillMatch !== null) {
        if (!knownQuestions.has(grillMatch[1])) {
          findings.push(makeFinding(
            'SOURCE_CLAUSE_UNCOVERED',
            file,
            row.line,
            `source-clauses answer names grill question Q${grillMatch[1]}, which does not exist`,
          ));
          rowValid = false;
        }
      } else {
        findings.push(makeFinding(
          'SOURCE_CLAUSE_UNCOVERED',
          file,
          row.line,
          `source-clauses answer "${answer}" is neither a criterion reference, an out-of-scope quote nor a grill question`,
        ));
        rowValid = false;
      }
    }

    if (rowValid) {
      validClauses.push(clause);
    }
  }

  for (const sentence of sentences) {
    const normalizedSentence = normalizeClause(sentence);
    if (validClauses.some((clause) => normalizedSentence.includes(clause))) {
      continue;
    }
    findings.push(makeFinding(
      'SOURCE_CLAUSE_UNCOVERED',
      file,
      sourceLine,
      `source sentence "${sentence}" is not answered by any criterion, out-of-scope entry or grill question`,
    ));
  }

  return findings;
}
