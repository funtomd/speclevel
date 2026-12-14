// Discoverability: every verb's accepted flags appear in its own `--help` and in `speclevel --help`,
// the `spec` guide and author skill show the one-file authoring markers, `stage --help` names its
// actions, and `stage`/`check` print the specification's status line.

import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runCli } from '../test-support/cli.js';
import { helpText, verbRows } from '../src/verbs.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL = path.join(ROOT, 'assets', 'skills', 'internal', 'speclevel-author', 'SKILL.md');
const CLEAN = fileURLToPath(new URL('./fixtures/clean', import.meta.url));

function cli(args, cwd = ROOT) {
  return runCli(args, { cwd });
}

for (const row of verbRows()) {
  test(`${row.command} --help names every accepted flag`, () => {
    const result = cli([row.command, '--help']);
    assert.equal(result.status, 0, `${row.command} --help exits 0: ${result.stderr}`);
    assert.equal(result.stderr, '');
    for (const flag of row.flags) {
      assert.ok(result.stdout.includes(flag), `${row.command} --help omits ${flag}`);
      assert.ok(row.usage.includes(flag), `${row.command} usage omits ${flag}`);
    }
  });
}

test('speclevel --help prints every verb with its accepted flags', () => {
  const result = cli(['--help']);
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.split('\n');
  for (const row of verbRows()) {
    const index = lines.findIndex((line) => line.startsWith(`  speclevel ${row.command} `)
      || line === `  speclevel ${row.command}`);
    assert.notEqual(index, -1, `--help omits ${row.command}`);
    const flagLine = lines[index + 1] ?? '';
    assert.match(flagLine, /^\s+flags: /, `--help prints no flags line for ${row.command}`);
    for (const flag of row.flags) {
      assert.ok(flagLine.includes(flag), `--help omits ${flag} for ${row.command}`);
    }
  }
  assert.ok(helpText().includes('check'));
});

test('the author skill and spec guide show the block file markers and command', () => {
  const skill = readFileSync(SKILL, 'utf8');
  assert.ok(skill.includes('speclevel author <slug> --file <path>'));
  assert.ok(skill.includes('--file -'));
  for (const marker of ['@@intent', '@@architecture', '@@contracts/<name>', '@@tasks', '@@grill', '@@brief']) {
    assert.ok(skill.includes(marker), `the author skill omits ${marker}`);
  }
  assert.match(skill, /@@intent\n[^\n]+\n@@tasks/);

  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-guide-'));
  try {
    const printed = cli(['spec', 'demo'], dir);
    assert.equal(printed.status, 0, printed.stderr);
    assert.ok(printed.stdout.includes('speclevel author <slug> --file <path>'));
    assert.ok(printed.stdout.includes('--file -'));
    assert.match(printed.stdout, /@@intent.*@@architecture.*@@contracts\/<name>.*@@tasks.*@@grill/);
    assert.match(printed.stdout, /@@brief.*@@tasks.*@@grill/);
    assert.match(printed.stdout, /Three-line example:\n(?:.*\n){3}/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stage --help names its actions and the check --stage recording rule', () => {
  const result = cli(['stage', '--help']);
  assert.equal(result.status, 0, result.stderr);
  for (const flag of ['--agent', '--human', '--reopen', '--note', '--reason']) {
    assert.ok(result.stdout.includes(flag), `stage --help omits ${flag}`);
  }
  assert.match(result.stdout, /check --stage <name>.*records the stage at `agent`/);
});

test('stage and check print the specification status line', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-status-line-'));
  try {
    cpSync(CLEAN, dir, { recursive: true });
    const intentPath = path.join(dir, 'specs', 'demo', 'intent.md');
    const text = readFileSync(intentPath, 'utf8').replace(/^---\n[\s\S]*?\n---/, [
      '---',
      'kind: heavy',
      'status: draft',
      'updated: 2026-12-14',
      'revision: 1',
      'stage-intent: human',
      '---',
    ].join('\n'));
    writeFileSync(intentPath, text);

    const staged = cli(['stage', 'demo'], dir);
    assert.equal(staged.status, 0, staged.stderr);
    assert.match(staged.stdout, /^specs\/demo\s+heavy\s+draft\s+0\/1\b/m);

    const checked = cli(['check', 'specs/demo', '--all'], dir);
    assert.match(checked.stdout, /^specs\/demo\s+heavy\s+draft\s+0\/1\b/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
