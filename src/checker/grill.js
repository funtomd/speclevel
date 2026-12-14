// `grill.md` checker: question blocks, their answers and their changes.
//
// Pure by contract: text in, findings out. It reads no filesystem, touches no
// process or console, and returns a finding list instead of throwing. The
// placeholder word list is imported from the `intent.md` checker so both
// checkers read one definition; it is re-exported, not copied (see
// specs/speclevel-mvp/contracts/spec-format.md, "Two fixed word lists").

import { makeFinding } from '../findings.js';
import { PLACEHOLDER_MARKERS } from './intent.js';

export { PLACEHOLDER_MARKERS };

export const QUESTION_HEADING = /^###\s+Q(\d+)\.\s+(\S.*)$/;

// A question block ends at the next heading of any level used by the spec.
const HEADING = /^#{1,4}\s/;
const ANSWER_MARKER = /^\*\*Answer(?: \(recommended\))?\.\*\*/;
const RECOMMENDED_ANSWER_MARKER = /^\*\*Answer \(recommended\)\.\*\*/;
const CHANGE_MARKER = /^\*\*Change\.\*\*/;
const RECOMMENDED_MARKER = /^\*\*Recommended\.\*\*/;
const CLARIFY_MARKER = 'NEEDS CLARIFICATION';

// The same whole-word rule as the `intent.md` checker: a letter, a digit, `_`
// or `-` on either side means the match is part of a longer token. `\b` cannot
// be used because it treats Cyrillic letters as non-word characters.
const WORD_CHAR = '[\\p{L}\\p{N}_-]';

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wordPattern(term) {
  return new RegExp(`(?<!${WORD_CHAR})${escapeRegExp(term)}(?!${WORD_CHAR})`, 'iu');
}

const PLACEHOLDER_PATTERNS = PLACEHOLDER_MARKERS.map((marker) =>
  marker === '???' ? { marker, pattern: null } : { marker, pattern: wordPattern(marker) },
);
const CLARIFY_PATTERN = wordPattern(CLARIFY_MARKER);

function findPlaceholder(text) {
  for (const entry of PLACEHOLDER_PATTERNS) {
    const found = entry.pattern === null ? text.includes(entry.marker) : entry.pattern.test(text);
    if (found) {
      return entry.marker;
    }
  }
  return null;
}

function asText(text) {
  if (text === null || text === undefined) {
    return '';
  }
  return typeof text === 'string' ? text : String(text);
}

/**
 * The paragraph that starts on the first line carrying `marker` inside a
 * question block. It runs to the next blank line, the next bold marker or the
 * end of the block, and is trimmed.
 */
function readParagraph(body, marker) {
  const start = body.findIndex((entry) => marker.test(entry.text));
  if (start === -1) {
    return '';
  }

  const parts = [body[start].text.replace(marker, '')];
  for (let index = start + 1; index < body.length; index += 1) {
    const line = body[index].text;
    if (line.trim() === '' || ANSWER_MARKER.test(line) || CHANGE_MARKER.test(line)) {
      break;
    }
    parts.push(line);
  }
  return parts.join('\n').trim();
}

/**
 * Split the questions out of a `grill.md` text.
 *
 * A question is a `### Q<N>. <text>` heading; its block runs to the next
 * heading of any level. `id` is the digits as a string, `line` is 1-based the
 * heading's line, `text` is the heading text after `Q<N>. `, and `answer`,
 * `recommended` and `change` are the trimmed paragraphs after `**Answer.**`,
 * `**Recommended.**` and `**Change.**` (empty when the marker is absent).
 * `answered` is true for a non-empty answer without a placeholder marker;
 * `hasChange` is true when a non-empty `Change` paragraph exists.
 */
export function parseQuestions(text) {
  const lines = asText(text).split('\n');
  const blocks = [];
  let current = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].replace(/\r$/, '');
    const lineNumber = index + 1;

    if (HEADING.test(line)) {
      current = null;
      const match = QUESTION_HEADING.exec(line);
      if (match !== null) {
        current = { id: match[1], line: lineNumber, text: match[2].trim(), body: [] };
        blocks.push(current);
      }
      continue;
    }

    if (current !== null) {
      current.body.push({ line: lineNumber, text: line });
    }
  }

  return blocks.map((block) => {
    const answer = readParagraph(block.body, ANSWER_MARKER);
    const answerLine = block.body.find((entry) => ANSWER_MARKER.test(entry.text));
    const recommended = readParagraph(block.body, RECOMMENDED_MARKER);
    const change = readParagraph(block.body, CHANGE_MARKER);
    return {
      id: block.id,
      line: block.line,
      text: block.text,
      answer,
      answerRecommended: answerLine !== undefined && RECOMMENDED_ANSWER_MARKER.test(answerLine.text),
      recommended,
      change,
      answered: answer !== '' && findPlaceholder(answer) === null,
      hasChange: change !== '',
    };
  });
}

// The words of a paragraph, lower-cased and stripped of punctuation and spacing: two paragraphs
// that differ only in the marks around them are the same text to a reader.
function words(text) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * Whether an answer is the recommendation beside it: after case and punctuation are dropped, the
 * answer is the whole recommendation or its opening words. A recommendation the author copied into
 * the answer recorded the agent's own guess as the owner's decision, so the round decided nothing.
 * A differently worded answer - however short - is not a repeat and produces nothing.
 */
function repeatsRecommendation(answer, recommended) {
  const said = words(answer);
  const proposed = words(recommended);
  if (said === '' || proposed === '') {
    return false;
  }
  return proposed === said || proposed.startsWith(`${said} `);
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
  return 0;
}

// True when a Change paragraph names a requirement, a criterion number or a contract path or file
// name: the three links a task bundle uses to select the decision it carries.
function changeLinked(change) {
  const text = asText(change);
  return /\bRequirement\s+\d+\b/i.test(text)
    || /(?<![\d.])\d+\.\d+\b/.test(text)
    || /\b[\w.-]+\.md\b/i.test(text);
}

/**
 * Check one `grill.md` text and return its findings, sorted by file, then line
 * (null first), then code. A missing or empty text is a single GRILL_MISSING
 * finding: the other checks describe a file that exists.
 */
export function checkGrill(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const file = typeof input.file === 'string' && input.file !== '' ? input.file : 'grill.md';
  const findings = [];

  const push = (code, line, message) => {
    findings.push(makeFinding(code, file, line, message));
  };

  if (input.text === null || input.text === undefined) {
    push('GRILL_MISSING', null, 'grill.md is missing');
    return findings;
  }

  const text = asText(input.text);
  if (text.trim() === '') {
    push('GRILL_MISSING', null, 'grill.md is empty');
    return findings;
  }

  const questions = parseQuestions(text);
  const answered = questions.filter((question) => question.answered).length;
  if (answered < 3) {
    push(
      'GRILL_TOO_FEW',
      null,
      `grill.md holds ${answered} answered question(s), fewer than the three required`,
    );
  }

  for (const question of questions) {
    if (!question.answered) {
      const why = question.answer === '' ? 'an empty answer' : 'a placeholder marker';
      push('GRILL_UNANSWERED', question.line, `question Q${question.id} has ${why}`);
      push('CLARIFY_OPEN', question.line, `question Q${question.id} is still open with ${why}`);
    } else if (!question.answerRecommended && repeatsRecommendation(question.answer, question.recommended)) {
      // An answer marked as the recommendation is openly the agent's proposal; only an unmarked
      // answer that copies the recommendation pretends to be the owner's word.
      push(
        'GRILL_ANSWER_IS_RECOMMENDATION',
        question.line,
        'the answer repeats the recommendation; the owner decided nothing here',
      );
    }
    if (!question.hasChange) {
      push('GRILL_NO_CHANGE', question.line, `question Q${question.id} has no Change paragraph`);
    } else if (!changeLinked(question.change)) {
      push(
        'GRILL_CHANGE_UNLINKED',
        question.line,
        `question Q${question.id} has a Change paragraph naming no requirement, criterion or contract, so no task bundle selects it`,
      );
    }
  }

  findings.sort(compareFindings);
  return findings;
}

/**
 * Scan the specification artifacts for the literal `NEEDS CLARIFICATION` marker. Each line carrying
 * it produces one CLARIFY_OPEN finding at that 1-based line; `files` carries the flat artifact texts
 * and `contracts` the `{ file, text }` entries under `contracts/`. The caller decides which artifacts
 * are in scope: the clarify gate passes only the open and touched ones (`src/clarify-scope.js`).
 */
export function checkClarifyMarkers({ files = {}, contracts = [] } = {}) {
  const entries = [
    { file: 'intent.md', text: files?.intent },
    { file: 'brief.md', text: files?.brief },
    { file: 'architecture.md', text: files?.architecture },
    { file: 'tasks.md', text: files?.tasks },
    ...(Array.isArray(contracts) ? contracts : []),
  ];
  const findings = [];
  for (const entry of entries) {
    if (typeof entry?.text !== 'string') {
      continue;
    }
    const lines = entry.text.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      if (CLARIFY_PATTERN.test(lines[index].replace(/\r$/, ''))) {
        const line = index + 1;
        findings.push(makeFinding(
          'CLARIFY_OPEN',
          entry.file,
          line,
          `${entry.file}:${line} still carries a ${CLARIFY_MARKER} marker`,
        ));
      }
    }
  }
  findings.sort(compareFindings);
  return findings;
}
