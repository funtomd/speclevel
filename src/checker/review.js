// `review.md` checker: review rounds, their dates, agents and verdicts.
//
// Pure by contract: text in, findings out. It reads no filesystem, touches no
// process or console, and returns a finding list instead of throwing. A
// specification without a `review.md` is not a defect — its reviews may live in
// a pull request — so a missing or empty text produces no finding (see
// specs/speclevel-mvp/contracts/spec-format.md, "`review.md` grammar").

import { makeFinding } from '../findings.js';

// A round starts at a level-two heading `## Round <N>` and runs to the next
// level-two heading.
export const ROUND_HEADING = /^##\s+Round\s+(\d+)\b/;

export const REVIEW_VERDICTS = Object.freeze(['APPROVED', 'CHANGES REQUESTED', 'BLOCKED']);

const LEVEL_TWO = /^##(?:\s|$)/;
const DATE_AT_START = /^(\d{4}-\d{2}-\d{2})/;
const VERDICT_LINE = /^\*\*Verdict:\s*([A-Z ]+)\*\*/;
const MODE_PART = /^mode\s+(\S+)$/;
const MODES = Object.freeze(['light', 'heavy']);
// A round's own field line, the same shape the closing command writes.
const FIELD_LINE = /^\s*(?:-\s*)?([A-Za-z_-]+):\s*(.*)$/;
// A round heading separates its parts with an em dash, but a hyphen or a double hyphen is the same
// separator: a shell on Windows writes `-`, and a heading must read the same whichever it used. The
// separator is whitespace-delimited, so a hyphen inside a date (`2026-12-09`) is never a split.
const HEADING_SEPARATOR = /\s+(?:\u2014|-{1,2})\s+/;

function asText(value) {
  if (value === null || value === undefined) {
    return '';
  }
  return typeof value === 'string' ? value : String(value);
}

/** The first verdict line in a round block, or null when no line carries one. */
function findVerdictLine(body) {
  for (const line of body) {
    if (VERDICT_LINE.test(line)) {
      return line;
    }
  }
  return null;
}

/**
 * The mode a verdict line carries, or null.
 *
 * The mode records which pass judged a round and never decides the verdict, so
 * it is provenance, not a finding: a round with no mode, and a round whose value
 * is outside `light|heavy`, both read as `null`.
 */
function readMode(verdictLine) {
  for (const part of verdictLine.split('\u00b7')) {
    const match = MODE_PART.exec(part.trim());
    if (match !== null) {
      return MODES.includes(match[1]) ? match[1] : null;
    }
  }
  return null;
}

/**
 * Split a round heading's tail into its separator-delimited parts.
 *
 * The tail after `## Round <N>` is ` — <date> — <agent>`, where the separator is an em dash, a
 * hyphen or a double hyphen. The first part that starts with a `YYYY-MM-DD` date is the round's date
 * (a trailing ` ~HH:MM` is ignored); the next non-empty part is the agent sentence. When no part
 * carries a date, the first non-empty part is taken as the agent, so the date gap and the agent gap
 * stay independent defects.
 */
function readHeadingTail(tail) {
  const parts = tail.split(HEADING_SEPARATOR).map((part) => part.trim());
  const dateIndex = parts.findIndex((part) => DATE_AT_START.test(part));
  const date = dateIndex === -1 ? null : DATE_AT_START.exec(parts[dateIndex])[1];

  let agent = null;
  for (let index = dateIndex === -1 ? 0 : dateIndex + 1; index < parts.length; index += 1) {
    if (parts[index] !== '') {
      agent = parts[index];
      break;
    }
  }

  return { date, agent };
}

/**
 * Split the review rounds out of a `review.md` text.
 *
 * Each round is `{ number, date, agent, verdict, line, mode, kind, selfReview, mechanical }`:
 * `number` is the digits of the heading as a number, `date` is `YYYY-MM-DD` or null, `agent` is
 * the heading's agent sentence or null, `verdict` is the trimmed value of the first
 * `**Verdict: <V>**` line or null, `line` is the 1-based heading line, `mode` is `light`, `heavy`
 * or null, and the three fields read `null` when absent (`mechanical` is `true` only when the
 * round carries `- mechanical: true`). The model, the counts and the duration on that line stay
 * prose and never enter the object.
 */
export function parseRounds(text) {
  const lines = asText(text).split('\n');
  const rounds = [];
  let current = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].replace(/\r$/, '');
    const lineNumber = index + 1;

    if (LEVEL_TWO.test(line)) {
      current = null;
      const match = ROUND_HEADING.exec(line);
      if (match !== null) {
        const { date, agent } = readHeadingTail(line.slice(match[0].length));
        current = {
          number: Number(match[1]),
          date,
          agent,
          line: lineNumber,
          body: [line],
        };
        rounds.push(current);
      }
      continue;
    }

    if (current !== null) {
      current.body.push(line);
    }
  }

  return rounds.map(({ number, date, agent, line, body }) => {
    const verdictLine = findVerdictLine(body);
    return {
      number,
      date,
      agent,
      verdict: verdictLine === null ? null : VERDICT_LINE.exec(verdictLine)[1].trim(),
      line,
      mode: verdictLine === null ? null : readMode(verdictLine),
      ...readFields(body),
    };
  });
}

// The fields a round's body may carry beyond the verdict: its `kind` (`text`, `close`, a stage walk
// round), the author's `self-review` stamp with its reason, and the `mechanical` marker a round
// written by `finalize` carries so an approval made only of mechanical checks can be told apart
// from an independent review. Absent reads null.
function readFields(body) {
  const fields = { kind: null, selfReview: null, mechanical: null };
  for (const raw of body) {
    const match = FIELD_LINE.exec(raw);
    if (match === null) {
      continue;
    }
    const key = match[1].toLowerCase().replace(/[-_]/g, '');
    const value = match[2].trim();
    if (key === 'kind' && fields.kind === null) {
      fields.kind = value === '' ? null : value;
    } else if (key === 'selfreview' && fields.selfReview === null) {
      fields.selfReview = value === '' ? null : value;
    } else if (key === 'mechanical' && fields.mechanical === null) {
      fields.mechanical = value.toLowerCase() === 'true';
    }
  }
  return fields;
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

/**
 * Check one `review.md` text and return its findings, sorted by file, then line
 * (null first), then code. A missing or empty text produces no finding: a
 * specification without `review.md` is checked for everything else.
 */
export function checkReview(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {};
  const file = typeof input.file === 'string' && input.file !== '' ? input.file : 'review.md';
  const findings = [];

  if (input.text === null || input.text === undefined) {
    return findings;
  }

  const text = asText(input.text);
  if (text.trim() === '') {
    return findings;
  }

  const push = (code, line, message, severity = null) => {
    const finding = makeFinding(code, file, line, message);
    if (severity !== null) {
      finding.severity = severity;
    }
    findings.push(finding);
  };

  const rounds = parseRounds(text);
  let previous = null;
  for (const round of rounds) {
    if (previous !== null && round.number <= previous.number) {
      push(
        'REVIEW_ROUND_OUT_OF_ORDER',
        round.line,
        `round ${round.number} is not greater than the previous round ${previous.number}`,
      );
    }
    previous = round;

    if (round.verdict === null) {
      push('REVIEW_ROUND_NO_VERDICT', round.line, `round ${round.number} carries no verdict line`);
    } else if (!REVIEW_VERDICTS.includes(round.verdict)) {
      push(
        'REVIEW_ROUND_NO_VERDICT',
        round.line,
        `round ${round.number} carries a verdict outside the closed vocabulary: "${round.verdict}"`,
      );
    }

    if (round.date === null) {
      push('REVIEW_ROUND_INCOMPLETE', round.line, `round ${round.number} heading carries no date`);
    }
    if (round.agent === null) {
      push('REVIEW_ROUND_INCOMPLETE', round.line, `round ${round.number} heading names no agent`);
    }
  }

  // A closing round the author wrote under `--self-review` is an honest record with an exception in
  // it: `info` on a plain run, and a warning under `--strict` so a project that forbids self-closing
  // fails on the switch it already has.
  const selfClosed = rounds.filter((round) => round.kind === 'close' && round.selfReview !== null).pop();
  if (selfClosed !== undefined) {
    push(
      'REVIEW_SELF_CLOSED',
      selfClosed.line,
      `closed by the author under self-review: ${selfClosed.selfReview}`,
      input.strict === true ? 'warn' : null,
    );
  }

  findings.sort(compareFindings);
  return findings;
}
