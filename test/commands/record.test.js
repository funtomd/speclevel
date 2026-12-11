// `record` (specs/schema-profiles-explore/contracts/record.md): the one writer of the fields the
// merge gate reads.
//
// Every case builds a throwaway project and calls the command module. The four fields are copied
// from the last round of the ledger, never from a flag: a round that says APPROVED with blockers
// above zero is a contradiction, a round with no verdict line is bad, and a ledger whose last
// heading is not the highest numbered one is stale. Every refusal writes nothing and exits 2.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { run as recordRun } from '../../src/commands/record.js';

const TODAY = new Date().toISOString().slice(0, 10);

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function project(ledger) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-record-'));
  write(
    dir,
    'specs/demo/intent.md',
    ['---', 'kind: heavy', 'status: grilled', 'updated: 2026-12-01', 'revision: 1', '---', '', '# Intent: demo', '', 'The demo specification.', ''].join('\n'),
  );
  if (ledger !== null) {
    write(dir, 'specs/demo/review.md', ledger);
  }
  return dir;
}

function round(number, date, verdict, blockers) {
  return [
    `## Round ${number} \u2014 ${date} \u2014 speclevel-review on \`model\``,
    '',
    `**Verdict: ${verdict}** \u00b7 ${blockers} blockers \u00b7 2 non-blockers \u00b7 4.0 min`,
    '',
    'Everything below the verdict line is prose.',
    '',
  ].join('\n');
}

function ledgerOf(...rounds) {
  return rounds.join('\n');
}

async function record(dir, argv) {
  const printed = [];
  const code = await recordRun('record', argv, { dir, out: (text) => printed.push(text) });
  return { code, stdout: printed.join('') };
}

function intentText(dir) {
  return readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8');
}

// The block including both `---` lines, so a test can compare it byte for byte.
function block(text) {
  return text.slice(0, text.indexOf('\n---', 4) + 4);
}

function frontmatter(text) {
  const cut = text.indexOf('\n---', 4) + 4;
  const lines = text.slice(4, cut - 4).split('\n').filter((line) => line !== '');
  return Object.fromEntries(lines.map((line) => {
    const colon = line.indexOf(':');
    return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
  }));
}

test('an approved round writes the four fields, records the scope and moves the status to approved', async () => {
  const dir = project(ledgerOf(round(1, '2026-12-08', 'CHANGES REQUESTED', 1), round(2, '2026-12-09', 'APPROVED', 0)));
  try {
    const result = await record(dir, ['demo', '--scope', 'intent.md, tasks.md, contracts/cli.md']);
    assert.equal(result.code, 0);
    assert.equal(
      result.stdout,
      `record demo \u00b7 round 2 \u00b7 verdict APPROVED \u00b7 reviewed 2026-12-09 \u00b7 blockers 0 \u00b7 scope 3 path(s) \u00b7 status approved\n`,
    );

    const text = intentText(dir);
    assert.equal(
      block(text),
      [
        '---',
        'kind: heavy',
        'status: approved',
        `updated: ${TODAY}`,
        'revision: 1',
        'verdict: APPROVED',
        'reviewed: 2026-12-09',
        'blockers: 0',
        'scope: intent.md, tasks.md, contracts/cli.md',
        '---',
      ].join('\n'),
      'every other field survives byte for byte and the four joined the block',
    );
    assert.equal(text.slice(block(text).length), '\n\n# Intent: demo\n\nThe demo specification.\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the two later verdicts record the date and the count and leave the status exactly as it was', async () => {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'CHANGES REQUESTED', 2), round(2, '2026-12-10', 'BLOCKED', 1)));
  try {
    const result = await record(dir, ['demo', '--scope', 'intent.md']);
    assert.equal(result.code, 0);
    assert.equal(result.stdout.includes('status unchanged'), true);

    const fields = frontmatter(intentText(dir));
    assert.equal(fields.status, 'grilled', 'the status a review found is left where it was');
    assert.equal(fields.verdict, 'BLOCKED');
    assert.equal(fields.reviewed, '2026-12-10');
    assert.equal(fields.blockers, '1');
    assert.equal(fields.scope, 'intent.md');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an APPROVED that contradicts its own blocker count is a contradiction and writes nothing', async () => {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'APPROVED', 3)));
  try {
    const before = intentText(dir);
    await assert.rejects(
      record(dir, ['demo', '--scope', 'intent.md']),
      (error) => error.code === 'E_RECORD_CONTRADICTION' && error.exit === 2,
    );
    assert.equal(intentText(dir), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a last round with no verdict line is bad and writes nothing', async () => {
  const dir = project(['## Round 1 \u2014 2026-12-09 \u2014 speclevel-review', '', 'Nothing judged.', ''].join('\n'));
  try {
    const before = intentText(dir);
    await assert.rejects(
      record(dir, ['demo', '--scope', 'intent.md']),
      (error) => error.code === 'E_RECORD_BAD_VERDICT' && error.exit === 2,
    );
    assert.equal(intentText(dir), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a ledger with no round and a ledger whose rounds are out of order are both refused', async () => {
  const empty = project('# Review\n\nNo round yet.\n');
  const stale = project(ledgerOf(round(2, '2026-12-09', 'APPROVED', 0), round(1, '2026-12-08', 'APPROVED', 0)));
  try {
    const emptyBefore = intentText(empty);
    await assert.rejects(
      record(empty, ['demo', '--scope', 'intent.md']),
      (error) => error.code === 'E_RECORD_NO_ROUND',
    );
    assert.equal(intentText(empty), emptyBefore);

    const staleBefore = intentText(stale);
    await assert.rejects(
      record(stale, ['demo', '--scope', 'intent.md']),
      (error) => error.code === 'E_RECORD_NOT_LAST',
    );
    assert.equal(intentText(stale), staleBefore);
  } finally {
    rmSync(empty, { recursive: true, force: true });
    rmSync(stale, { recursive: true, force: true });
  }
});

test('a round with no scope is refused rather than recorded', async () => {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'APPROVED', 0)));
  try {
    const before = intentText(dir);
    for (const argv of [['demo'], ['demo', '--scope', '  ,  ']]) {
      await assert.rejects(
        record(dir, argv),
        (error) => error.code === 'E_RECORD_NO_SCOPE' && error.exit === 2,
      );
      assert.equal(intentText(dir), before);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a slug no specification carries is E_SPEC_NOT_FOUND at exit 2', async () => {
  const dir = project(ledgerOf(round(1, '2026-12-09', 'APPROVED', 0)));
  try {
    await assert.rejects(
      record(dir, ['ghost', '--scope', 'intent.md']),
      (error) => error.code === 'E_SPEC_NOT_FOUND' && error.exit === 2,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
