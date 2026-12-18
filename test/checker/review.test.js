import test from 'node:test';
import { cases } from '../../test-support/table.js';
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

const CLOSING = `# Review: demo

## Round 3 — 2026-12-09 — speclevel-review

- kind: close
- reviewer: agent-3

**Verdict: APPROVED** · 0 blockers · 4.0 min
`;

function replaced(fixture, from, to) {
  const text = fixture.replace(from, to);
  assert.notEqual(text, fixture, `fixture replacement "${from}" did not apply`);
  return text;
}

cases("a clean review.md with three ascending rounds produces no finding (+2)", {
  "a clean review.md with three ascending rounds produces no finding": () => {
  assert.deepEqual(checkReview({ text: CLEAN }), []);
},
  "parseRounds reads number, date, agent, verdict, 1-based heading line and mode": () => {
  assert.deepEqual(parseRounds(CLEAN), [
    {
      number: 1,
      date: '2026-12-01',
      agent: '`spec-check` on `model-a`',
      verdict: 'CHANGES REQUESTED',
      line: 3,
      mode: null,
      kind: null,
      selfReview: null,
      mechanical: null,
    },
    {
      number: 2,
      date: '2026-12-02',
      agent: '`spec-check` on `model-a`',
      verdict: 'CHANGES REQUESTED',
      line: 9,
      mode: null,
      kind: null,
      selfReview: null,
      mechanical: null,
    },
    {
      number: 3,
      date: '2026-12-03',
      agent: '`spec-oracle` on `model-b`',
      verdict: 'APPROVED',
      line: 15,
      mode: null,
      kind: null,
      selfReview: null,
      mechanical: null,
    },
  ]);
},
  "a round carrying mode light parses the mode and produces no finding": () => {
  const text = replaced(CLEAN, '**Verdict: APPROVED**', '**Verdict: APPROVED** · mode light');
  assert.equal(parseRounds(text)[2].mode, 'light');
  assert.deepEqual(checkReview({ text }), []);
},
});



test('a round carrying - mechanical: true parses the marker as boolean true', () => {
  const text = replaced(
    CLEAN,
    '## Round 3 — 2026-12-03 — `spec-oracle` on `model-b`\n',
    '## Round 3 — 2026-12-03 — `spec-oracle` on `model-b`\n\n- kind: text\n- mechanical: true\n',
  );
  const round = parseRounds(text)[2];
  assert.equal(round.mechanical, true);
  assert.equal(round.kind, 'text');
  assert.equal(parseRounds(CLEAN)[2].mechanical, null);
  assert.deepEqual(checkReview({ text }), []);
});

cases("a round carrying mode heavy parses the mode (+2)", {
  "a round carrying mode heavy parses the mode": () => {
  const text = replaced(
    CLEAN,
    '**Verdict: APPROVED**',
    '**Verdict: APPROVED** · mode heavy · 0 blockers · 4.0 min',
  );
  assert.equal(parseRounds(text)[2].mode, 'heavy');
  assert.deepEqual(checkReview({ text }), []);
},
  "a mode outside light and heavy reads as null and produces no finding": () => {
  const text = replaced(CLEAN, '**Verdict: APPROVED**', '**Verdict: APPROVED** · mode sideway');
  assert.equal(parseRounds(text)[2].mode, null);
  assert.deepEqual(checkReview({ text }), []);
},
  "a closing round keeps its shape and carries mode null when it has none": () => {
  assert.deepEqual(parseRounds(CLOSING), [
    {
      number: 3,
      date: '2026-12-09',
      agent: 'speclevel-review',
      verdict: 'APPROVED',
      line: 3,
      mode: null,
      kind: 'close',
      selfReview: null,
      mechanical: null,
    },
  ]);
  assert.deepEqual(checkReview({ text: CLOSING }), []);
},
});



cases("ROUND_HEADING matches a numbered round but not a near-miss or a deeper heading (+2)", {
  "ROUND_HEADING matches a numbered round but not a near-miss or a deeper heading": () => {
  assert.equal(ROUND_HEADING.test('## Round 10 — 2026-12-03 — agent'), true);
  assert.equal(ROUND_HEADING.test('### Round 3 — 2026-12-03 — agent'), false);
  assert.equal(ROUND_HEADING.test('## Roundup'), false);
  assert.equal(ROUND_HEADING.test('## Round 3x'), false);
},
  "REVIEW_ROUND_OUT_OF_ORDER: a round number no greater than the previous one": () => {
  const repeated = replaced(CLEAN, '## Round 2 —', '## Round 1 —');
  assert.deepEqual(pairs(checkReview({ text: repeated })), [['REVIEW_ROUND_OUT_OF_ORDER', 9]]);

  const decreasing = replaced(CLEAN, '## Round 3 —', '## Round 2 —');
  assert.deepEqual(pairs(checkReview({ text: decreasing })), [['REVIEW_ROUND_OUT_OF_ORDER', 15]]);
},
  "REVIEW_ROUND_NO_VERDICT: a round without a verdict line": () => {
  const text = replaced(CLEAN, '**Verdict: APPROVED**\n\n', '');
  assert.deepEqual(pairs(checkReview({ text })), [['REVIEW_ROUND_NO_VERDICT', 15]]);
},
});

test("the two real rounds parse with their dates and agents (+1)", { skip: LIVE_REVIEW.missing || false }, async () => {
  // the two real rounds parse with their dates and agents
  await (() => {
  const rounds = parseRounds(LIVE_REVIEW.text);
  assert.equal(rounds.length, 2);
  assert.deepEqual(
    rounds.map((round) => [round.number, round.date, round.agent, round.verdict, round.mode]),
    [
      [1, '2026-12-06', '`spec-check` on `opencode-go/deepseek-v4.1-flash`', 'CHANGES REQUESTED', null],
      [2, '2026-12-06', 'same agent and model', 'CHANGES REQUESTED', null],
    ],
  );
})();
  // the real review.md of this specification produces no finding
  await (() => {
  const text = LIVE_REVIEW.text;
  assert.ok(text.length > 1000, 'the fixture is the specification this task implements');
  assert.deepEqual(checkReview({ text, file: 'specs/speclevel-mvp/review.md' }), []);
})();
});




cases("REVIEW_ROUND_NO_VERDICT: a verdict word outside the closed vocabulary (+2)", {
  "REVIEW_ROUND_NO_VERDICT: a verdict word outside the closed vocabulary": () => {
  const text = replaced(CLEAN, '**Verdict: APPROVED**', '**Verdict: LGTM**');
  assert.deepEqual(pairs(checkReview({ text })), [['REVIEW_ROUND_NO_VERDICT', 15]]);
},
  "REVIEW_ROUND_INCOMPLETE: a heading without a date is one finding": () => {
  const text = replaced(CLEAN, '## Round 3 — 2026-12-03 —', '## Round 3 —');
  const findings = checkReview({ text });
  assert.deepEqual(pairs(findings), [['REVIEW_ROUND_INCOMPLETE', 15]]);
  assert.match(findings[0].message, /no date/);
},
  "REVIEW_ROUND_INCOMPLETE: a heading without an agent is one finding": () => {
  const text = replaced(
    CLEAN,
    '## Round 3 — 2026-12-03 — `spec-oracle` on `model-b`',
    '## Round 3 — 2026-12-03',
  );
  const findings = checkReview({ text });
  assert.deepEqual(pairs(findings), [['REVIEW_ROUND_INCOMPLETE', 15]]);
  assert.match(findings[0].message, /no agent/);
},
});



cases("findings come sorted by file, then line (null first), then code (+2)", {
  "findings come sorted by file, then line (null first), then code": () => {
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
},
  "an absent or empty review.md produces no finding": () => {
  for (const text of [undefined, null, '', '  \n\n']) {
    assert.deepEqual(checkReview({ text }), []);
  }
},
  "severity comes from the catalogue and the file argument is reported": () => {
  const text = replaced(CLEAN, '**Verdict: APPROVED**', '**Verdict: LGTM**');
  const [finding] = checkReview({ text, file: 'specs/x/review.md' });
  assert.equal(finding.file, 'specs/x/review.md');
  assert.equal(finding.severity, severityOf('REVIEW_ROUND_NO_VERDICT'));
  assert.equal(severityOf('REVIEW_ROUND_OUT_OF_ORDER'), 'critical');
  assert.equal(severityOf('REVIEW_ROUND_NO_VERDICT'), 'critical');
  assert.equal(severityOf('REVIEW_ROUND_INCOMPLETE'), 'warn');
  assert.deepEqual([...REVIEW_VERDICTS], ['APPROVED', 'CHANGES REQUESTED', 'BLOCKED']);
},
});



cases("a closing round the author wrote under self-review is an info finding, and --strict escalates it (+2)", {
  "a closing round the author wrote under self-review is an info finding, and --strict escalates it": () => {
  const text = replaced(
    CLOSING,
    '- reviewer: agent-3',
    '- reviewer: agent-3\n- self-review: one session, no second agent was reachable',
  );
  const [round] = parseRounds(text);
  assert.equal(round.kind, 'close');
  assert.equal(round.selfReview, 'one session, no second agent was reachable');

  const [finding] = checkReview({ text });
  assert.equal(finding.code, 'REVIEW_SELF_CLOSED');
  assert.equal(finding.line, 3, 'the finding sits on the closing round heading');
  assert.equal(finding.severity, 'info');
  assert.equal(finding.message, 'closed by the author under self-review: one session, no second agent was reachable');

  const [strict] = checkReview({ text, strict: true });
  assert.equal(strict.code, 'REVIEW_SELF_CLOSED');
  assert.equal(strict.severity, 'warn', '--strict escalates the observation to a warning');
},
  "a round without the self-review stamp produces no REVIEW_SELF_CLOSED": () => {
  assert.deepEqual(checkReview({ text: CLOSING, strict: true }), []);
},
  "a round heading reads the same date and agent with an em dash, a double hyphen or a hyphen": () => {
  const separators = ['\u2014', '--', '-'];
  for (const separator of separators) {
    const text = `# Review: demo\n\n## Round 1 ${separator} 2026-12-09 ${separator} spec-check on model\n\n**Verdict: APPROVED** \u00b7 0 blockers\n`;
    const [round] = parseRounds(text);
    assert.equal(round.date, '2026-12-09', `date with ${JSON.stringify(separator)}`);
    assert.equal(round.agent, 'spec-check on model', `agent with ${JSON.stringify(separator)}`);
    assert.deepEqual(checkReview({ text }), [], `no finding with ${JSON.stringify(separator)}`);
  }
},
});
