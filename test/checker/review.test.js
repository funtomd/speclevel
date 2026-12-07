import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { severityOf } from '../../src/findings.js';
import {
  REVIEW_VERDICTS,
  ROUND_HEADING,
  checkReview,
  parseRounds,
} from '../../src/checker/review.js';

const REAL_REVIEW = new URL('../../specs/speclevel-mvp/review.md', import.meta.url);

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so the two real-review tests skip with the missing path instead of failing the suite.
const LIVE_REVIEW = (() => {
  try {
    return { text: readFileSync(REAL_REVIEW, 'utf8'), missing: null };
  } catch {
    return { text: null, missing: 'the live specification is absent: specs/speclevel-mvp/review.md' };
  }
})();

const CLEAN = `# Review: demo

## Round 1 — 2026-12-01 ~10:00 — \`spec-check\` on \`model-a\`

**Verdict: CHANGES REQUESTED** · 3 blockers · 1 non-blocker

1. \`tasks.md:10\` — fix the wave order.

## Round 2 — 2026-12-02 ~11:30 — \`spec-check\` on \`model-a\`

**Verdict: CHANGES REQUESTED** · 1 blocker

Everything else is settled.

## Round 3 — 2026-12-03 — \`spec-oracle\` on \`model-b\`

**Verdict: APPROVED**

No blockers.
`;

const pairs = (findings) => findings.map((finding) => [finding.code, finding.line]);

function replaced(fixture, from, to) {
  const text = fixture.replace(from, to);
  assert.notEqual(text, fixture, `fixture replacement "${from}" did not apply`);
  return text;
}

test('a clean review.md with three ascending rounds produces no finding', () => {
  assert.deepEqual(checkReview({ text: CLEAN }), []);
});

test('parseRounds reads number, date, agent, verdict and 1-based heading line', () => {
  assert.deepEqual(parseRounds(CLEAN), [
    {
      number: 1,
      date: '2026-12-01',
      agent: '`spec-check` on `model-a`',
      verdict: 'CHANGES REQUESTED',
      line: 3,
    },
    {
      number: 2,
      date: '2026-12-02',
      agent: '`spec-check` on `model-a`',
      verdict: 'CHANGES REQUESTED',
      line: 9,
    },
    {
      number: 3,
      date: '2026-12-03',
      agent: '`spec-oracle` on `model-b`',
      verdict: 'APPROVED',
      line: 15,
    },
  ]);
});

test('ROUND_HEADING matches a numbered round but not a near-miss or a deeper heading', () => {
  assert.equal(ROUND_HEADING.test('## Round 10 — 2026-12-03 — agent'), true);
  assert.equal(ROUND_HEADING.test('### Round 3 — 2026-12-03 — agent'), false);
  assert.equal(ROUND_HEADING.test('## Roundup'), false);
  assert.equal(ROUND_HEADING.test('## Round 3x'), false);
});

test('the two real rounds parse with their dates and agents', { skip: LIVE_REVIEW.missing || false }, () => {
  const rounds = parseRounds(LIVE_REVIEW.text);
  assert.equal(rounds.length, 2);
  assert.deepEqual(
    rounds.map((round) => [round.number, round.date, round.agent, round.verdict]),
    [
      [1, '2026-12-06', '`spec-check` on `opencode-go/deepseek-v4.1-flash`', 'CHANGES REQUESTED'],
      [2, '2026-12-06', 'same agent and model', 'CHANGES REQUESTED'],
    ],
  );
});

test('the real review.md of this specification produces no finding', { skip: LIVE_REVIEW.missing || false }, () => {
  const text = LIVE_REVIEW.text;
  assert.ok(text.length > 1000, 'the fixture is the specification this task implements');
  assert.deepEqual(checkReview({ text, file: 'specs/speclevel-mvp/review.md' }), []);
});

test('REVIEW_ROUND_OUT_OF_ORDER: a round number no greater than the previous one', () => {
  const repeated = replaced(CLEAN, '## Round 2 —', '## Round 1 —');
  assert.deepEqual(pairs(checkReview({ text: repeated })), [['REVIEW_ROUND_OUT_OF_ORDER', 9]]);

  const decreasing = replaced(CLEAN, '## Round 3 —', '## Round 2 —');
  assert.deepEqual(pairs(checkReview({ text: decreasing })), [['REVIEW_ROUND_OUT_OF_ORDER', 15]]);
});

test('REVIEW_ROUND_NO_VERDICT: a round without a verdict line', () => {
  const text = replaced(CLEAN, '**Verdict: APPROVED**\n\n', '');
  assert.deepEqual(pairs(checkReview({ text })), [['REVIEW_ROUND_NO_VERDICT', 15]]);
});

test('REVIEW_ROUND_NO_VERDICT: a verdict word outside the closed vocabulary', () => {
  const text = replaced(CLEAN, '**Verdict: APPROVED**', '**Verdict: LGTM**');
  assert.deepEqual(pairs(checkReview({ text })), [['REVIEW_ROUND_NO_VERDICT', 15]]);
});

test('REVIEW_ROUND_INCOMPLETE: a heading without a date is one finding', () => {
  const text = replaced(CLEAN, '## Round 3 — 2026-12-03 —', '## Round 3 —');
  const findings = checkReview({ text });
  assert.deepEqual(pairs(findings), [['REVIEW_ROUND_INCOMPLETE', 15]]);
  assert.match(findings[0].message, /no date/);
});

test('REVIEW_ROUND_INCOMPLETE: a heading without an agent is one finding', () => {
  const text = replaced(
    CLEAN,
    '## Round 3 — 2026-12-03 — `spec-oracle` on `model-b`',
    '## Round 3 — 2026-12-03',
  );
  const findings = checkReview({ text });
  assert.deepEqual(pairs(findings), [['REVIEW_ROUND_INCOMPLETE', 15]]);
  assert.match(findings[0].message, /no agent/);
});

test('findings come sorted by file, then line (null first), then code', () => {
  const text = [
    '## Round 2 — 2026-12-01 — agent',
    '**Verdict: APPROVED**',
    '## Round 1 — agent',
    '1. a later-looking round',
    '',
  ].join('\n');
  assert.deepEqual(pairs(checkReview({ text, file: 'specs/x/review.md' })), [
    ['REVIEW_ROUND_INCOMPLETE', 3],
    ['REVIEW_ROUND_NO_VERDICT', 3],
    ['REVIEW_ROUND_OUT_OF_ORDER', 3],
  ]);
});

test('an absent or empty review.md produces no finding', () => {
  for (const text of [undefined, null, '', '  \n\n']) {
    assert.deepEqual(checkReview({ text }), []);
  }
});

test('severity comes from the catalogue and the file argument is reported', () => {
  const text = replaced(CLEAN, '**Verdict: APPROVED**', '**Verdict: LGTM**');
  const [finding] = checkReview({ text, file: 'specs/x/review.md' });
  assert.equal(finding.file, 'specs/x/review.md');
  assert.equal(finding.severity, severityOf('REVIEW_ROUND_NO_VERDICT'));
  assert.equal(severityOf('REVIEW_ROUND_OUT_OF_ORDER'), 'critical');
  assert.equal(severityOf('REVIEW_ROUND_NO_VERDICT'), 'critical');
  assert.equal(severityOf('REVIEW_ROUND_INCOMPLETE'), 'warn');
  assert.deepEqual([...REVIEW_VERDICTS], ['APPROVED', 'CHANGES REQUESTED', 'BLOCKED']);
});
