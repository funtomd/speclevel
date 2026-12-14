// The retro checker: one numbered finding is four bold lines, and only the shape
// the finding's kind allows is well formed. The module writes nothing; every
// case here is text in and findings out.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { severityOf } from '../../src/findings.js';
import { checkRetro, parseRetro } from '../../src/checker/retro.js';

const FILE = 'retro.md';

const MECHANICAL = [
  '- **Kind.** mechanical',
  '- **Evidence.** `tasks.md:41` \u2014 two task blocks declared the same output path.',
  '- **Proposal.** checker rule TASK_DUPLICATE_OUTPUT_ACROSS_WAVES',
];

const JUDGEMENT = [
  '- **Kind.** judgement',
  '- **Evidence.** `review.md:12` \u2014 the round accepted a misses line that named nothing.',
  '- **Proposal.** reviewer standard "does a seam\'s misses line name a blind spot?"',
];

// A title, then one `## Finding <N>` block per finding: the heading on line 3 of
// the first block, its kind on 5, its evidence on 6 and its proposal on 7.
function retro(...blocks) {
  const lines = ['# Retro: demo', ''];
  blocks.forEach((block, index) => {
    lines.push(`## Finding ${index + 1}`, '', ...block, '');
  });
  return lines.join('\n');
}

function check(text) {
  return checkRetro({ text, file: FILE });
}

function codes(findings) {
  return findings.map((finding) => finding.code);
}

function lines(findings) {
  return findings.map((finding) => finding.line);
}

cases("a retro of both kinds is clean and its model carries the four lines (+2)", {
  "a retro of both kinds is clean and its model carries the four lines": () => {
  const text = retro(MECHANICAL, JUDGEMENT);
  const parsed = parseRetro(text, FILE);

  assert.deepEqual(check(text), []);
  assert.deepEqual(parsed.findings.map((finding) => finding.id), ['1', '2']);
  assert.deepEqual(parsed.findings.map((finding) => finding.kind), ['mechanical', 'judgement']);
  assert.equal(parsed.findings[0].evidence, '`tasks.md:41` \u2014 two task blocks declared the same output path.');
  assert.deepEqual(parsed.findings[0].proposal, { kind: 'rule', id: 'TASK_DUPLICATE_OUTPUT_ACROSS_WAVES' });
  assert.deepEqual(parsed.findings[1].proposal, {
    kind: 'standard',
    question: "does a seam's misses line name a blind spot?",
  });
  assert.deepEqual(parsed.findings.map((finding) => finding.applied), [null, null]);
},
  "a kind outside the pair is critical at its own line": () => {
  const findings = check(retro(['- **Kind.** opinion', ...MECHANICAL.slice(1)]));

  assert.deepEqual(codes(findings), ['RETRO_BAD_KIND']);
  assert.deepEqual(lines(findings), [5]);
  assert.equal(findings[0].severity, severityOf('RETRO_BAD_KIND'));
  assert.equal(findings[0].file, FILE);
},
  "a mechanical finding without a rule id is critical at its proposal line": () => {
  const standard = [MECHANICAL[0], MECHANICAL[1], '- **Proposal.** reviewer standard "is the answer printed?"'];
  const malformed = [MECHANICAL[0], MECHANICAL[1], '- **Proposal.** checker rule duplicate_output'];

  assert.deepEqual(codes(check(retro(standard))), ['RETRO_NO_RULE_ID']);
  assert.deepEqual(lines(check(retro(standard))), [7]);
  assert.deepEqual(codes(check(retro(malformed))), ['RETRO_NO_RULE_ID']);
},
});



cases("a judgement finding without a standard is critical at its proposal line (+2)", {
  "a judgement finding without a standard is critical at its proposal line": () => {
  const findings = check(retro([JUDGEMENT[0], JUDGEMENT[1], '- **Proposal.** checker rule SEAM_INCOMPLETE']));

  assert.deepEqual(codes(findings), ['RETRO_NO_STANDARD']);
  assert.deepEqual(lines(findings), [7]);
  assert.equal(findings[0].severity, severityOf('RETRO_NO_STANDARD'));
},
  "a missing evidence line is a warning at the block heading": () => {
  const absent = check(retro([MECHANICAL[0], MECHANICAL[2]]));
  const uncited = check(retro([MECHANICAL[0], '- **Evidence.** the round named nothing.', MECHANICAL[2]]));

  assert.deepEqual(codes(absent), ['RETRO_NO_EVIDENCE']);
  assert.deepEqual(lines(absent), [3]);
  assert.equal(absent[0].severity, severityOf('RETRO_NO_EVIDENCE'));
  assert.deepEqual(codes(uncited), ['RETRO_NO_EVIDENCE']);
  assert.deepEqual(lines(uncited), [3], 'an evidence line with no citation is the same advice');
},
  "a retro holding no finding block is one warning at a null line": () => {
  const findings = check('# Retro: demo\n\nNothing was learned this round.\n');

  assert.deepEqual(codes(findings), ['RETRO_NO_FINDINGS']);
  assert.deepEqual(lines(findings), [null]);
  assert.equal(findings[0].severity, severityOf('RETRO_NO_FINDINGS'));
},
});



cases("an absent retro reports nothing (+2)", {
  "an absent retro reports nothing": () => {
  assert.deepEqual(checkRetro({ text: null, file: FILE }), []);
  assert.deepEqual(checkRetro(), []);
},
  "the applied line belongs to the block and is not a grammar slip": () => {
  const text = retro([...MECHANICAL, '- **Applied.** 2026-12-12']);
  const parsed = parseRetro(text, FILE);

  assert.deepEqual(check(text), []);
  assert.equal(parsed.findings[0].applied, '2026-12-12');
},
  "a block with no kind fires both its shape and its evidence, sorted by code": () => {
  const findings = check(retro(['- **Proposal.** checker rule TASK_DUPLICATE_OUTPUT']));

  assert.deepEqual(codes(findings), ['RETRO_BAD_KIND', 'RETRO_NO_EVIDENCE']);
  assert.deepEqual(lines(findings), [3, 3]);
},
});
