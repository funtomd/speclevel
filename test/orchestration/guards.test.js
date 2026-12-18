// The pure guard library: paths, write sets, hashes, round parsing, result shapes and receipts.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  approvalRecorded,
  argvOfVerify,
  checkIds,
  declaredWriteSet,
  evidencePresent,
  forbiddenPathClean,
  forbiddenPathReason,
  ignoredPathsFor,
  independentReview,
  missingReceipt,
  normalisePath,
  outputHash,
  outputsPresent,
  parseFlowRounds,
  receipt,
  residueClean,
  reviewApproved,
  reviewResultMatch,
  reviewRoundAppended,
  reviewerDistinct,
  specDirDigest,
  specDirUntouched,
  validateAuthorResult,
  validateReviewerResult,
  validateTaskWriteSet,
  validateVerifyDeclaration,
  validateWorkerResult,
  warningsPolicy,
  writeSetSubset,
} from '../../src/orchestration/guards.js';

const CONTEXT = { specDir: 'specs/demo', configPath: '.speclevel/orchestration.json' };

function flowRound({ number = 1, date = '2026-12-15', agent = 'spec-gate', kind = 'text', reviewer = 'spec-gate', task = null, base = null, verdict = 'APPROVED', blockers = 0 } = {}) {
  const lines = [
    `## Round ${number} — ${date} — ${agent}`,
    '',
    `- kind: ${kind}`,
    ...(reviewer === null ? [] : [`- reviewer: ${reviewer}`]),
    ...(task !== null ? [`- task: ${task}`] : []),
    ...(base !== null ? [`- base: ${base}`] : []),
    '',
    `**Verdict: ${verdict}** · ${blockers} blockers · mode heavy`,
  ];
  return `${lines.join('\n')}\n`;
}

test('checkIds is frozen and holds the closed contract list', () => {
  assert.equal(Object.isFrozen(checkIds), true);
  assert.equal(checkIds.length, 43);
  assert.equal(new Set(checkIds).size, checkIds.length);
  assert.equal(checkIds[0], 'config-valid');
  assert.equal(checkIds.at(-1), 'receipt-missing');
  for (const id of ['write-set-subset', 'forbidden-path-clean', 'review-round-appended', 'evidence-present', 'independent-review', 'approval-fresh']) {
    assert.ok(checkIds.includes(id), id);
  }
});

test('receipt is ok only for a non-empty list of passing checks', () => {
  assert.equal(receipt([{ id: 'turn-exit', ok: true }]).ok, true);
  assert.equal(receipt([{ id: 'turn-exit', ok: true }, { id: 'write-set-subset', ok: false }]).ok, false);
  assert.equal(receipt([]).ok, false);
  assert.equal(receipt(null).ok, false);
});

test('receipt-missing fails closed', () => {
  assert.deepEqual(missingReceipt(), { ok: false, checks: [{ id: 'receipt-missing', ok: false }] });
  assert.equal(missingReceipt().ok, false);
});

test('normalisePath normalises separators, dots and trailing slash', () => {
  assert.equal(normalisePath('.\\src\\a.js'), 'src/a.js');
  assert.equal(normalisePath('./src//b/'), 'src/b/');
  assert.equal(normalisePath('src/x/../y.js'), 'src/y.js');
  assert.equal(normalisePath('  '), '');
});

test('declaredWriteSet unions arrays and comma lists, normalised and deduped', () => {
  const fromArrays = declaredWriteSet({ files: ['./src/a.js', 'test/a.test.js'], outputs: ['src/a.js'], modifies: ['lib/b.js'] });
  assert.deepEqual(fromArrays, ['lib/b.js', 'src/a.js', 'test/a.test.js']);
  const fromStrings = declaredWriteSet({ files: 'src/a.js, .\\src\\b.js', outputs: 'src/a.js' });
  assert.deepEqual(fromStrings, ['src/a.js', 'src/b.js']);
  assert.deepEqual(declaredWriteSet({}), []);
});

test('forbiddenPathReason rejects spec directory, state directory and git metadata', () => {
  assert.match(forbiddenPathReason('specs/demo/intent.md', CONTEXT), /specification directory/);
  assert.match(forbiddenPathReason('specs/demo', CONTEXT), /specification directory/);
  assert.match(forbiddenPathReason('.speclevel/history.jsonl', CONTEXT), /state directory/);
  assert.match(forbiddenPathReason('.git/config', CONTEXT), /git metadata/);
  assert.match(forbiddenPathReason('specs/demo/x.md', { specsDir: 'specs', slug: 'demo' }), /specification directory/);
  assert.equal(forbiddenPathReason('src/a.js', CONTEXT), null);
  assert.equal(forbiddenPathReason('specs/other/x.md', CONTEXT), null);
  assert.equal(forbiddenPathReason('.github/workflows/ci.yml', CONTEXT), null);
});

test('validateTaskWriteSet requires a non-empty set without forbidden paths', () => {
  const good = receipt(validateTaskWriteSet({ files: ['src/a.js'], outputs: ['test/a.test.js'] }, CONTEXT));
  assert.equal(good.ok, true);
  assert.equal(good.checks[0].id, 'task-write-set-valid');
  const empty = receipt(validateTaskWriteSet({ files: [], outputs: [], modifies: [] }, CONTEXT));
  assert.equal(empty.ok, false);
  const forbidden = receipt(validateTaskWriteSet({ files: ['src/a.js', '.git/hooks/pre-commit'] }, CONTEXT));
  assert.equal(forbidden.ok, false);
  const specEdit = receipt(validateTaskWriteSet({ files: ['specs/demo/intent.md'] }, CONTEXT));
  assert.equal(specEdit.ok, false);
});

test('validateVerifyDeclaration requires a non-empty _Verify command', () => {
  assert.equal(receipt(validateVerifyDeclaration({ verify: 'node --test test/a.test.js' })).ok, true);
  assert.equal(receipt(validateVerifyDeclaration({ verify: '' })).ok, false);
  assert.equal(receipt(validateVerifyDeclaration({})).ok, false);
  assert.deepEqual(argvOfVerify('node --test "test/a b.test.js"'), ['node', '--test', 'test/a b.test.js']);
  assert.deepEqual(argvOfVerify(''), []);
});

test('output-hash returns the exact SHA-256 vector of stdout, newline, stderr', () => {
  assert.equal(
    outputHash('hello', 'world'),
    '26c60a61d01db5836ca70fefd44a6a016620413c8ef5f259a6c5612d4f79d3b8',
  );
  assert.equal(
    outputHash('a=b', 'c'),
    '2d5b932edadb93e915e3ff3bd2a244b905e960fdb7a1ea03d4853f8270a49dfe',
  );
  assert.equal(outputHash('', ''), outputHash(undefined, undefined));
});

test('specDirDigest hashes file bytes and changes only when a file changes', () => {
  const before = specDirDigest(new Map([['intent.md', 'one'], ['contracts/flow.md', 'two']]));
  const same = specDirDigest({ 'intent.md': 'one', 'contracts/flow.md': Buffer.from('two') });
  assert.deepEqual(before, same);
  assert.match(before['intent.md'], /^[0-9a-f]{64}$/);
  const changed = specDirDigest([['intent.md', 'one changed'], ['contracts/flow.md', 'two']]);
  assert.notEqual(changed['intent.md'], before['intent.md']);
  assert.equal(changed['contracts/flow.md'], before['contracts/flow.md']);
  assert.equal(specDirUntouched(before, same).ok, true);
  assert.equal(specDirUntouched(before, changed).ok, false);
});

test('specDirDigest ignores runtime run files at the spec root but still sees spec artifacts', () => {
  const before = specDirDigest({ 'intent.md': 'one', 'review.md': 'round 1', 'evidence/1.json': '{"task":"1"}' });
  const runtimeAdded = specDirDigest({
    'intent.md': 'one', 'review.md': 'round 1', 'evidence/1.json': '{"task":"1"}', '.run.json': '{"verb":"check"}', '.run.jsonl': '{"verb":"check"}\n',
  });
  assert.deepEqual(runtimeAdded, before);
  assert.equal(specDirUntouched(before, runtimeAdded).ok, true);

  assert.equal(specDirUntouched(before, specDirDigest({ 'intent.md': 'changed', 'review.md': 'round 1', 'evidence/1.json': '{"task":"1"}' })).ok, false);
  assert.equal(specDirUntouched(before, specDirDigest({ 'intent.md': 'one', 'review.md': 'round 2', 'evidence/1.json': '{"task":"1"}' })).ok, false);
  assert.equal(specDirUntouched(before, specDirDigest({ 'intent.md': 'one', 'review.md': 'round 1', 'evidence/1.json': '{"task":"2"}' })).ok, false);
});

test('write-set-subset rejects empty changed list and paths outside the declared set', () => {
  assert.equal(writeSetSubset(['src/a.js'], ['src/a.js']).ok, true);
  assert.equal(writeSetSubset(['src/a.js'], ['src/']).ok, true);
  assert.equal(writeSetSubset(['src/a.js'], ['lib/a.js']).ok, false);
  assert.equal(writeSetSubset([], ['src/a.js']).ok, false);
  assert.equal(writeSetSubset(['src/a.js']).ok, false);
  assert.equal(writeSetSubset(['src/a.js'], { files: ['src/a.js'] }).id, 'write-set-subset');
});

test('forbidden-path-clean fails on a changed path under any forbidden directory', () => {
  assert.equal(forbiddenPathClean(['src/a.js'], CONTEXT).ok, true);
  assert.equal(forbiddenPathClean([], CONTEXT).ok, true);
  assert.equal(forbiddenPathClean(['specs/demo/intent.md'], CONTEXT).ok, false);
  assert.equal(forbiddenPathClean(['.speclevel/runs/x.jsonl'], CONTEXT).ok, false);
  assert.equal(forbiddenPathClean(['.git/index'], CONTEXT).ok, false);
});

test('outputs-present fails on a missing declared output', () => {
  assert.equal(outputsPresent(['src/a.js', 'test/a.test.js'], ['src/a.js', './test/a.test.js', 'other.js']).ok, true);
  assert.equal(outputsPresent(['src/a.js', 'test/a.test.js'], ['src/a.js']).ok, false);
  assert.equal(outputsPresent([], []).ok, true);
});

test('residue-clean tolerates only paths inside the ignored paths', () => {
  const ignored = ignoredPathsFor(CONTEXT);
  assert.equal(residueClean([], ignored).ok, true);
  assert.equal(residueClean(['specs/demo/intent.md', '.speclevel/orchestration.json', '.speclevel/runs/a.jsonl', '.speclevel/history.jsonl'], ignored).ok, true);
  assert.equal(residueClean(['src/a.js'], ignored).ok, false);
  assert.equal(residueClean(['.speclevel/other.json'], ignored).ok, false);
  assert.equal(residueClean(['specs/other/x.md'], ignored).ok, false);
});

test('parseFlowRounds parses a full gate round with every field', () => {
  const { rounds, problems } = parseFlowRounds(flowRound({ number: 1, kind: 'gate', reviewer: 'rev-1', task: 3, base: 'abc1234', verdict: 'CHANGES REQUESTED', blockers: 2, agent: 'rev-1' }));
  assert.deepEqual(problems, []);
  assert.deepEqual(rounds, [{
    number: 1,
    date: '2026-12-15',
    agent: 'rev-1',
    kind: 'gate',
    reviewer: 'rev-1',
    task: 3,
    base: 'abc1234',
    verdict: 'CHANGES REQUESTED',
    blockers: 2,
  }]);
});

test('parseFlowRounds accepts the singular blocker spelling', () => {
  const text = flowRound({ blockers: 1, verdict: 'BLOCKED' }).replace('1 blockers', '1 blocker');
  const { rounds, problems } = parseFlowRounds(text);
  assert.deepEqual(problems, []);
  assert.equal(rounds[0].blockers, 1);
});

test('parseFlowRounds ignores human:requirements and close rounds beside a valid flow round', () => {
  const text = [
    '## Round 1 — 2026-12-15 — human',
    '',
    '- kind: human:requirements',
    '',
    '**Verdict: APPROVED** · 0 blockers · mode heavy',
    '',
    '## Round 2 — 2026-12-15 — spec-gate',
    '',
    '- kind: text',
    '- reviewer: spec-gate',
    '',
    '**Verdict: APPROVED** · 0 blockers · mode heavy',
    '',
    '## Round 3 — 2026-12-15 — closer',
    '',
    '- kind: close',
    '',
    '## Round 4 — 2026-12-15 — rev-2',
    '',
    '- kind: gate',
    '- reviewer: rev-2',
    '- task: 4',
    '- base: deadbeef',
    '',
    '**Verdict: APPROVED** · 0 blockers · mode heavy',
  ].join('\n');
  const { rounds, problems } = parseFlowRounds(text);
  assert.deepEqual(problems, []);
  assert.deepEqual(rounds.map((round) => round.number), [2, 4]);
  assert.equal(rounds[0].reviewer, 'spec-gate');
  assert.equal(rounds[1].task, 4);
});

test('parseFlowRounds reports a missing heading agent on a flow round', () => {
  const text = '## Round 1 — 2026-12-15\n\n- kind: text\n- reviewer: spec-gate\n\n**Verdict: APPROVED** · 0 blockers · mode heavy\n';
  const { rounds, problems } = parseFlowRounds(text);
  assert.equal(rounds.length, 1);
  assert.equal(rounds[0].agent, null);
  assert.ok(problems.some((line) => /heading agent/.test(line)));
});

test('parseFlowRounds reports a missing reviewer field on a flow round', () => {
  const text = flowRound({ reviewer: null });
  const { problems } = parseFlowRounds(text);
  assert.ok(problems.some((line) => /missing reviewer/.test(line)));
});

test('parseFlowRounds reports a duplicate field on a flow round', () => {
  const text = flowRound().replace('- reviewer: spec-gate', '- reviewer: spec-gate\n- reviewer: other');
  const { problems } = parseFlowRounds(text);
  assert.ok(problems.some((line) => /duplicate reviewer/.test(line)));
});

test('parseFlowRounds reports an unparsable blocker count', () => {
  const text = flowRound().replace('· 0 blockers', '· many blockers');
  const { problems } = parseFlowRounds(text);
  assert.ok(problems.some((line) => /blocker count/.test(line)));
});

test('parseFlowRounds reports a non-sequential flow round number', () => {
  const text = flowRound({ number: 3 });
  const { problems } = parseFlowRounds(text);
  assert.ok(problems.some((line) => /out of sequence/.test(line)));
});

test('parseFlowRounds reports APPROVED with non-zero blockers', () => {
  const { problems } = parseFlowRounds(flowRound({ verdict: 'APPROVED', blockers: 1 }));
  assert.ok(problems.some((line) => /APPROVED/.test(line)));
});

test('parseFlowRounds reports a gate round missing task or base fields', () => {
  const missingTask = flowRound({ kind: 'gate' });
  assert.ok(parseFlowRounds(missingTask).problems.some((line) => /missing task/.test(line)));
  const missingBase = flowRound({ kind: 'gate', task: 3 });
  assert.ok(parseFlowRounds(missingBase).problems.some((line) => /missing base/.test(line)));
});

test('parseFlowRounds skips fenced examples', () => {
  const text = `${flowRound()}\n\`\`\`\n## Round 9 — bad heading\n- kind: text\n\`\`\`\n`;
  const { rounds, problems } = parseFlowRounds(text);
  assert.deepEqual(problems, []);
  assert.equal(rounds.length, 1);
});

test('validateAuthorResult accepts the valid shape and rejects invalid ones', () => {
  assert.equal(validateAuthorResult({ summary: 'wrote intent' }), true);
  assert.equal(validateAuthorResult({ session: 'ses_1', summary: 'wrote' }), true);
  assert.equal(validateAuthorResult(null), false);
  assert.equal(validateAuthorResult({ summary: '' }), false);
  assert.equal(validateAuthorResult({ summary: 'ok', session: '' }), false);
});

test('validateWorkerResult rejects a failing test exit and other invalid shapes', () => {
  const valid = { commit: 'abc1234', tests: [{ command: 'npm test', exit: 0 }], summary: 'done', session: 'ses_1' };
  assert.equal(validateWorkerResult(valid), true);
  assert.equal(validateWorkerResult({ ...valid, tests: [{ command: 'npm test', exit: 1 }] }), false);
  assert.equal(validateWorkerResult({ ...valid, commit: 'XYZ' }), false);
  assert.equal(validateWorkerResult({ ...valid, commit: 'abc12' }), false);
  assert.equal(validateWorkerResult({ ...valid, tests: 'npm test' }), false);
  assert.equal(validateWorkerResult({ ...valid, tests: [{ command: '', exit: 0 }] }), false);
  assert.equal(validateWorkerResult({ ...valid, summary: '' }), false);
  assert.equal(validateWorkerResult([]), false);
});

test('validateReviewerResult rejects invalid shapes', () => {
  const valid = { verdict: 'APPROVED', blockers: 0, reviewer: 'spec-gate', summary: 'ok' };
  assert.equal(validateReviewerResult(valid), true);
  assert.equal(validateReviewerResult({ ...valid, verdict: 'MAYBE' }), false);
  assert.equal(validateReviewerResult({ ...valid, blockers: -1 }), false);
  assert.equal(validateReviewerResult({ ...valid, blockers: 1.5 }), false);
  assert.equal(validateReviewerResult({ ...valid, reviewer: ' ' }), false);
  assert.equal(validateReviewerResult({ ...valid, summary: '' }), false);
  assert.equal(validateReviewerResult(undefined), false);

  const v4Approved = { verdict: 'APPROVED', reviewer: 'rev-1', summary: 'ok', findings: [], testsReviewed: [] };
  const v4Changes = {
    verdict: 'CHANGES REQUESTED',
    reviewer: 'rev-1',
    summary: 'one blocker',
    findings: [{ id: 'F1', severity: 'blocker', file: 'src/a.js', line: 1, message: 'bad' }],
    testsReviewed: [],
  };
  assert.equal(validateReviewerResult(v4Approved), true);
  assert.equal(validateReviewerResult(v4Changes), true);
  assert.equal(validateReviewerResult({
    ...v4Approved,
    findings: [{ id: 'F1', severity: 'blocker', file: 'src/a.js', line: 1, message: 'bad' }],
  }), false, 'APPROVED with a blocker finding is rejected');
  assert.equal(validateReviewerResult({ ...v4Changes, findings: [] }), false, 'CHANGES REQUESTED with no finding is rejected');
  assert.equal(validateReviewerResult({ ...v4Changes, findings: 'nope' }), false);
});

test('reviewResultMatch derives blockers from findings when the result has no blockers field', () => {
  const round = { agent: 'rev-1', reviewer: 'rev-1', verdict: 'CHANGES REQUESTED', blockers: 1 };
  const result = {
    verdict: 'CHANGES REQUESTED',
    reviewer: 'rev-1',
    summary: 'one blocker',
    findings: [{ id: 'F1', severity: 'blocker', file: 'src/a.js', line: 1, message: 'bad' }],
    testsReviewed: [],
  };
  assert.equal(reviewResultMatch(round, result).ok, true);
  assert.equal(reviewResultMatch({ ...round, blockers: 0 }, result).ok, false);
});

test('review-round-appended rejects a missing, wrongly numbered or wrong-kind round', () => {
  const first = flowRound({ number: 1 });
  assert.equal(reviewRoundAppended(0, first, { kind: 'text' }).ok, true);
  assert.equal(reviewRoundAppended(1, first, { kind: 'text' }).ok, false);
  const wrongNumber = `${first}${flowRound({ number: 3 })}`;
  assert.equal(reviewRoundAppended(1, wrongNumber, { kind: 'text' }).ok, false);
  const wrongKind = `${first}${flowRound({ number: 2, kind: 'gate', task: 3, base: 'abc1234' })}`;
  assert.equal(reviewRoundAppended(1, wrongKind, { kind: 'gate' }).ok, true);
  assert.equal(reviewRoundAppended(1, wrongKind, { kind: 'text' }).ok, false);
  assert.equal(reviewRoundAppended(0, first, { kind: 'gate' }).ok, false);
  assert.equal(reviewRoundAppended(1, `${first}${flowRound({ number: 2 })}${flowRound({ number: 3 })}`, {}).ok, false);
});

test('review-result-match checks verdict, blockers and both reviewer fields', () => {
  const round = { agent: 'rev-1', reviewer: 'rev-1', verdict: 'APPROVED', blockers: 0 };
  const result = { reviewer: 'rev-1', verdict: 'APPROVED', blockers: 0 };
  assert.equal(reviewResultMatch(round, result).ok, true);
  assert.equal(reviewResultMatch(round, { ...result, verdict: 'BLOCKED' }).ok, false);
  assert.equal(reviewResultMatch(round, { ...result, blockers: 1 }).ok, false);
  assert.equal(reviewResultMatch({ ...round, agent: 'other' }, result).ok, false);
  assert.equal(reviewResultMatch({ ...round, reviewer: 'other' }, result).ok, false);
  assert.equal(reviewResultMatch(round, { ...result, reviewer: '' }).ok, false);
});

test('reviewer-distinct rejects self review and an empty reviewer id', () => {
  assert.equal(reviewerDistinct('rev-1', ['ses_author', 'ses_worker']).ok, true);
  assert.equal(reviewerDistinct('ses_worker', ['ses_author', 'ses_worker']).ok, false);
  assert.equal(reviewerDistinct('ses_author', 'ses_author').ok, false);
  assert.equal(reviewerDistinct('', ['ses_worker']).ok, false);
  assert.equal(reviewerDistinct(null, ['ses_worker']).ok, false);
  assert.equal(reviewerDistinct('rev-1', null).ok, true);
});

test('review-approved requires APPROVED and zero blockers', () => {
  assert.equal(reviewApproved({ verdict: 'APPROVED', blockers: 0 }).ok, true);
  assert.equal(reviewApproved('APPROVED', 0).ok, true);
  assert.equal(reviewApproved({ verdict: 'APPROVED', blockers: 1 }).ok, false);
  assert.equal(reviewApproved({ verdict: 'CHANGES REQUESTED', blockers: 0 }).ok, false);
});

test('approval-recorded requires matching reviewer and agreed_by in frontmatter', () => {
  const fm = { status: 'approved', verdict: 'APPROVED', blockers: 0, reviewer: 'rev-1', agreed_by: 'rev-1' };
  assert.equal(approvalRecorded(fm, 'rev-1').ok, true);
  assert.equal(approvalRecorded({ ...fm, agreed_by: 'other' }, 'rev-1').ok, false);
  assert.equal(approvalRecorded({ ...fm, status: 'draft' }, 'rev-1').ok, false);
  assert.equal(approvalRecorded({ ...fm, blockers: 1 }, 'rev-1').ok, false);
  assert.equal(approvalRecorded(fm, '').ok, false);
});

test('evidence-present validates the record, owner and non-null doneAt', () => {
  const record = {
    task: '3',
    owner: 'flow-20261215T101500Z-ab12cd',
    claimedAt: '2026-12-15T10:00:00Z',
    claimCommit: 'abc1234',
    doneAt: '2026-12-15T11:00:00Z',
    files: ['src/a.js'],
  };
  const expected = { task: 3, runId: '20261215T101500Z-ab12cd' };
  assert.equal(evidencePresent(record, expected).ok, true);
  assert.equal(evidencePresent({ ...record, doneAt: null }, expected).ok, false);
  assert.equal(evidencePresent({ ...record, owner: 'flow-other' }, expected).ok, false);
  assert.equal(evidencePresent({ ...record, task: '4' }, expected).ok, false);
  assert.equal(evidencePresent(null, expected).ok, false);
  assert.equal(evidencePresent({ ...record, files: 'src/a.js' }, expected).ok, false);
  assert.equal(evidencePresent(record, { ...expected, doneAt: '2026-12-15T12:00:00Z' }).ok, false);
});

test('warnings-policy accepts record and blocks warnings under block', () => {
  assert.equal(warningsPolicy(3, 'record').ok, true);
  assert.equal(warningsPolicy(0, 'block').ok, true);
  assert.equal(warningsPolicy(1, 'block').ok, false);
  assert.equal(warningsPolicy(-1, 'record').ok, false);
  assert.equal(warningsPolicy(0, 'other').ok, false);
  assert.equal(warningsPolicy({ warnings: 2 }, 'record').ok, true);
});

test('independent-review fails only when the latest APPROVED text round is mechanical', () => {
  const mechanical = [
    '## Round 1 — 2026-12-18 — speclevel-review',
    '',
    '- kind: text',
    '- mechanical: true',
    '- reviewer: speclevel-review',
    '',
    '**Verdict: APPROVED** · mode heavy · 0 blockers',
    '',
  ].join('\n');
  assert.deepEqual(independentReview(''), { id: 'independent-review', ok: true });
  assert.equal(independentReview('no rounds yet').ok, true);
  assert.equal(independentReview(mechanical).ok, false);
  const laterHuman = `${mechanical}\n## Round 2 — 2026-12-18 — human\n\n- kind: human:requirements\n- note: approved\n\n**Verdict: APPROVED** · 0 blockers\n`;
  assert.equal(independentReview(laterHuman).ok, false, 'a human stage round does not replace the text round');
  const independent = `${mechanical}\n## Round 2 — 2026-12-18 — speclevel-review\n\n- kind: text\n- reviewer: speclevel-review\n\n**Verdict: APPROVED** · mode heavy · 0 blockers\n`;
  assert.equal(independentReview(independent).ok, true, 'a later non-mechanical APPROVED round passes');
  const changes = `${mechanical}\n## Round 2 — 2026-12-18 — speclevel-review\n\n- kind: text\n- reviewer: speclevel-review\n\n**Verdict: CHANGES REQUESTED** · 1 blockers\n`;
  assert.equal(independentReview(changes).ok, false, 'a later CHANGES REQUESTED round leaves the mechanical approval latest');
  const explicitFalse = '## Round 1 — 2026-12-18 — speclevel-review\n\n- kind: text\n- mechanical: false\n\n**Verdict: APPROVED** · mode heavy · 0 blockers\n';
  assert.equal(independentReview(explicitFalse).ok, true, 'mechanical false is not a mechanical approval');
});

test('every helper check id belongs to checkIds', () => {
  const produced = [
    writeSetSubset([], []),
    forbiddenPathClean([], CONTEXT),
    outputsPresent([], []),
    residueClean([], []),
    specDirUntouched({}, {}),
    reviewRoundAppended(0, flowRound()),
    reviewResultMatch({}, {}),
    reviewerDistinct('', []),
    independentReview(''),
    reviewApproved('', 0),
    approvalRecorded({}, ''),
    evidencePresent(null),
    warningsPolicy(0, 'record'),
    validateTaskWriteSet({}, CONTEXT)[0],
    validateVerifyDeclaration({})[0],
  ];
  for (const entry of produced) {
    assert.ok(checkIds.includes(entry.id), entry.id);
  }
});
