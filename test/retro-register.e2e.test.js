// Proofs for the retro register end to end (Requirements 2.1, 3.2): one stamp writes one line and
// one commit, a second stamp on the same finding is refused and leaves the file as the first left it,
// and both graders of the unit fail the check at their own lines — the mechanical finding with no
// rule id at its proposal line, the rejected record with no reason at its reason line.
//
// The project is built in an OS temp directory and spawns the real binary, the way the amendment
// lane's end-to-end cases do, so nothing here reads or writes this checkout.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../test-support/cli.js';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');
const SPEC = path.join('specs', 'demo');

function today() {
  return new Date().toISOString().slice(0, 10);
}

function git(cwd, args) {
  const result = spawnSync(
    'git',
    [
      '-c', 'user.name=Retro E2E',
      '-c', 'user.email=retro@example.test',
      '-c', 'commit.gpgsign=false',
      ...args,
    ],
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

const INTENT = [
  '---',
  'status: grilled',
  'updated: 2026-12-07',
  'revision: 1',
  '---',
  '',
  '# Intent: demo',
  '',
  '## Scope',
  '',
  'One finding, stamped once.',
  '',
].join('\n');

// Finding 1 is a well-formed mechanical finding, which is the one the stamp applies. Finding 2
// proposes no rule id, which is the grader the check must report at its own proposal line.
const RETRO = [
  '# Retro: demo',
  '',
  '## Finding 1',
  '',
  '- **Kind.** mechanical',
  '- **Evidence.** src/demo.js:12',
  '- **Proposal.** checker rule `DEMO_RULE`',
  '',
  '## Finding 2',
  '',
  '- **Kind.** mechanical',
  '- **Evidence.** src/demo.js:20',
  '- **Proposal.** none',
  '',
].join('\n');

// A rejected record that states everything but its reason, which is the register's grader.
const RECORD = [
  '# Rejected: widen the demo',
  '',
  '- **Requested.** A second command.',
  '- **Refused.** 2026-12-01 by Ada',
  '- **Reason.**',
  '- **Reopen when.** the demo has two commands',
  '',
].join('\n');

// Build one throwaway project holding the two findings and the one register record, all committed,
// so the stamp starts from a clean tree.
function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-retro-e2e-'));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'user.name', 'Retro E2E']);
  git(dir, ['config', 'user.email', 'retro@example.test']);
  git(dir, ['config', 'commit.gpgsign', 'false']);

  write(dir, 'README.md', '# Demo\n');
  write(dir, path.join(SPEC, 'intent.md'), INTENT);
  write(dir, path.join(SPEC, 'retro.md'), RETRO);
  write(dir, path.join(SPEC, 'amendments', 'rejected', '001-widen.md'), RECORD);

  git(dir, ['add', '-A']);
  git(dir, ['commit', '-qm', 'base']);
  return dir;
}

function cli(dir, args) {
  return runCli([...args, '--dir', dir], { cwd: dir });
}

function read(dir, ...parts) {
  return readFileSync(path.join(dir, ...parts), 'utf8');
}

function commitCount(dir) {
  return Number(git(dir, ['rev-list', '--count', 'HEAD']).trim());
}

// The repository-relative paths the commit at HEAD carries, sorted.
function commitPaths(dir) {
  return git(dir, ['show', '--name-only', '--format=', 'HEAD'])
    .trim()
    .split('\n')
    .sort();
}

// The check's report, off the last line of its stdout.
function reportOf(result) {
  return JSON.parse(result.stdout.trimEnd().split('\n').pop()).report;
}

// The 1-based line of one fixture line, so the assertion reads the position the file itself holds.
function lineOf(text, needle) {
  return text.split('\n').indexOf(needle) + 1;
}

// The index of the one line `after` adds, and why the rest is `before` untouched.
function assertOneLineAdded(before, after, added) {
  const beforeLines = before.split('\n');
  const afterLines = after.split('\n');
  assert.equal(afterLines.length, beforeLines.length + 1, 'the stamp adds exactly one line');
  let same = 0;
  while (same < beforeLines.length && beforeLines[same] === afterLines[same]) {
    same += 1;
  }
  assert.equal(afterLines[same], added, 'the one added line is the applied line');
  assert.deepEqual(afterLines.filter((_line, index) => index !== same), beforeLines, 'every other line is unchanged');
}

function inProject(body) {
  const dir = project();
  try {
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

cases("a finding is stamped in one line and one commit (+2)", {
  "a finding is stamped in one line and one commit": () => {
  inProject((dir) => {
    const before = read(dir, SPEC, 'retro.md');
    const commits = commitCount(dir);

    const result = cli(dir, ['retro', 'apply', 'demo', '1', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout.trimEnd().split('\n').pop()), {
      event: 'result',
      command: 'retro',
      spec: 'demo',
      finding: 1,
      applied: today(),
      path: 'specs/demo/retro.md',
    });

    assertOneLineAdded(before, read(dir, SPEC, 'retro.md'), `- **Applied.** ${today()}`);
    assert.equal(commitCount(dir), commits + 1, 'exactly one commit appears');
    assert.deepEqual(commitPaths(dir), ['specs/demo/retro.md']);
    assert.equal(
      git(dir, ['log', '-1', '--format=%B']).trim(),
      `retro apply demo 1: applied ${today()}`,
    );
  });
},
  "a second stamp on the same finding is refused and the file is untouched": () => {
  inProject((dir) => {
    assert.equal(cli(dir, ['retro', 'apply', 'demo', '1']).status, 0);
    const stamped = read(dir, SPEC, 'retro.md');
    const commits = commitCount(dir);

    const result = cli(dir, ['retro', 'apply', 'demo', '1']);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stderr, 'E_USAGE: finding 1 in specs/demo/retro.md is already applied\n');
    assert.equal(read(dir, SPEC, 'retro.md'), stamped, 'the refusal leaves the file as the first stamp left it');
    assert.equal(commitCount(dir), commits, 'the refusal adds no commit');
  });
},
  "a mechanical finding without a rule id fails the check at its proposal line": () => {
  inProject((dir) => {
    const result = cli(dir, ['check', SPEC, '--json']);
    assert.equal(result.status, 1, result.stderr);
    const findings = reportOf(result).checked[0].findings;
    const finding = findings.find((entry) => entry.code === 'RETRO_NO_RULE_ID');
    assert.ok(finding, findings.map((entry) => entry.code).join(', '));
    assert.equal(finding.line, lineOf(RETRO, '- **Proposal.** none'));
  });
},
});



test('a rejected record without a reason fails the check at its reason line', () => {
  inProject((dir) => {
    const result = cli(dir, ['check', SPEC, '--json']);
    assert.equal(result.status, 1, result.stderr);
    const findings = reportOf(result).checked[0].findings;
    const finding = findings.find((entry) => entry.code === 'AMENDMENT_NO_REASON');
    assert.ok(finding, findings.map((entry) => entry.code).join(', '));
    assert.equal(finding.line, lineOf(RECORD, '- **Reason.**'));
  });
});
