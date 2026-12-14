// Proofs for `retro` and `retro apply` (contracts/amendments.md, "The `retro` verb" and "Applying
// one"): the reading form prints one line per finding and writes nothing; the applying form stamps
// one finding, changes one line and commits one path; and a refusal leaves the file as it was.
// Every case builds a throwaway git repository in an OS temp directory and spawns the real binary.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');
const RETRO = path.join('specs', 'demo', 'retro.md');
const INTENT = '---\nkind: heavy\nstatus: grilled\nupdated: 2026-12-01\n---\n\n# Intent: demo\n';

const RETRO_TEXT = [
  '# Retro: demo',
  '',
  '## Finding 1',
  '',
  '- **Kind.** mechanical',
  '- **Evidence.** `tasks.md:41` — the check printed `TASK_DUPLICATE_OUTPUT`.',
  '- **Proposal.** checker rule `TASK_DUPLICATE_OUTPUT_ACROSS_WAVES`',
  '',
  '## Finding 2',
  '',
  '- **Kind.** judgement',
  '- **Evidence.** `review.md:12` — the round accepted a misses line.',
  '- **Proposal.** reviewer standard "does a seam\'s misses line name a blind spot?"',
  '',
].join('\n');

function git(cwd, args) {
  const result = spawnSync(
    'git',
    ['-c', 'user.name=Retro Test', '-c', 'user.email=retro@example.test', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout;
}

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

// A repository with one specification carrying a retro and a second one without.
function repository() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-retro-'));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'user.name', 'Retro Test']);
  git(dir, ['config', 'user.email', 'retro@example.test']);
  write(dir, 'specs/demo/intent.md', INTENT);
  write(dir, RETRO, RETRO_TEXT);
  write(dir, 'specs/other/intent.md', INTENT);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-qm', 'base']);
  return dir;
}

function cli(dir, args) {
  return runCli([...args, '--dir', dir], { cwd: dir });
}

function retro(dir) {
  return readFileSync(path.join(dir, RETRO), 'utf8');
}

cases("the reading form prints one line per finding, with the edits a rule needs (+2)", {
  "the reading form prints one line per finding, with the edits a rule needs": () => {
  const dir = repository();
  try {
    const result = cli(dir, ['retro', 'demo']);
    assert.equal(result.status, 0, `retro exits 0, got ${result.status}: ${result.stderr}`);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, [
      'demo#1  mechanical  open      checker rule TASK_DUPLICATE_OUTPUT_ACROSS_WAVES',
      '  add: one row to the finding catalogue (src/findings.js), and one fixture beside it (test/fixtures/task-duplicate-output-across-waves/)',
      'demo#2  judgement   open      reviewer standard "does a seam\'s misses line name a blind spot?"',
      '',
    ].join('\n'));
    assert.equal(retro(dir), RETRO_TEXT, 'the reading form writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a specification with no retro prints nothing and exits 0, and an unknown one is E_SPEC_NOT_FOUND": () => {
  const dir = repository();
  try {
    const empty = cli(dir, ['retro', 'other']);
    assert.equal(empty.status, 0);
    assert.equal(empty.stdout, '', 'a specification with no retro prints nothing');
    assert.equal(empty.stderr, '');

    const unknown = cli(dir, ['retro', 'ghost']);
    assert.equal(unknown.status, 2);
    assert.equal(unknown.stdout, '');
    assert.match(unknown.stderr, /^E_SPEC_NOT_FOUND: /);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--json prints one object with the findings array": () => {
  const dir = repository();
  try {
    const result = cli(dir, ['retro', 'demo', '--json']);
    assert.equal(result.status, 0);
    const payload = JSON.parse(result.stdout);
    assert.deepEqual(Object.keys(payload), ['event', 'command', 'spec', 'findings']);
    assert.equal(payload.findings.length, 2);
    assert.deepEqual(payload.findings[0].proposal, { kind: 'rule', id: 'TASK_DUPLICATE_OUTPUT_ACROSS_WAVES' });
    assert.deepEqual(payload.findings[1].proposal, {
      kind: 'standard',
      question: "does a seam's misses line name a blind spot?",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("apply stamps one finding, changes one line and commits one path (+2)", {
  "apply stamps one finding, changes one line and commits one path": () => {
  const dir = repository();
  try {
    const commits = Number(git(dir, ['rev-list', '--count', 'HEAD']).trim());
    const result = cli(dir, ['retro', 'apply', 'demo', '1']);
    assert.equal(result.status, 0, `apply exits 0, got ${result.status}: ${result.stderr}`);
    assert.match(result.stdout, /^retro apply demo 1: applied \d{4}-\d{2}-\d{2} in specs\/demo\/retro\.md$/m);
    assert.match(result.stdout, /src\/findings\.js.*test\/fixtures\/task-duplicate-output-across-waves\//, 'the two edits');

    const before = RETRO_TEXT.split('\n');
    const after = retro(dir).split('\n');
    assert.equal(after.length, before.length + 1, 'one line is added');
    const at = after.findIndex((line) => line.startsWith('- **Applied.** '));
    assert.notEqual(at, -1, 'the applied line was written');
    assert.equal(after[at], `- **Applied.** ${new Date().toISOString().slice(0, 10)}`);
    assert.deepEqual(after.filter((_, index) => index !== at), before, 'every other line is unchanged');

    assert.equal(Number(git(dir, ['rev-list', '--count', 'HEAD']).trim()), commits + 1, 'one commit');
    assert.equal(git(dir, ['show', '--name-only', '--format=', 'HEAD']).trim(), 'specs/demo/retro.md');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an index that names no finding, or one already applied, is E_USAGE and writes nothing": () => {
  const dir = repository();
  try {
    const absent = cli(dir, ['retro', 'apply', 'demo', '9']);
    assert.equal(absent.status, 2);
    assert.match(absent.stderr, /^E_USAGE: no finding '9'/);
    assert.equal(retro(dir), RETRO_TEXT);

    assert.equal(cli(dir, ['retro', 'apply', 'demo', '1']).status, 0);
    const stamped = retro(dir);
    const again = cli(dir, ['retro', 'apply', 'demo', '1']);
    assert.equal(again.status, 2);
    assert.match(again.stderr, /^E_USAGE: finding 1 .* is already applied/);
    assert.equal(retro(dir), stamped, 'a second stamp touches nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a tree carrying another change is E_DIRTY at exit 1 and nothing is written": () => {
  const dir = repository();
  try {
    write(dir, 'notes.md', 'draft\n');
    const result = cli(dir, ['retro', 'apply', 'demo', '1']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^E_DIRTY: notes\.md has an uncommitted change;/);
    assert.equal(retro(dir), RETRO_TEXT);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



test('a commit git cannot make is E_GIT at exit 2 and the file is restored', () => {
  const dir = repository();
  try {
    write(dir, path.join('.git', 'index.lock'), '');
    const result = cli(dir, ['retro', 'apply', 'demo', '1']);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^E_GIT: specs\/demo\/retro\.md was restored: /);
    assert.equal(retro(dir), RETRO_TEXT, 'the half-applied stamp is gone');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
