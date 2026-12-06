// The command boundary is the only thing wave 0 ships, so these tests spawn the real binary and
// judge its exit code and its two streams.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = fileURLToPath(new URL('../bin/speclevel.js', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const COMMANDS = [
  'init', 'new', 'check', 'status', 'start', 'ship',
  'context', 'plan', 'baseline', 'claim', 'done', 'release',
];

function cli(args) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: 'utf8' });
}

test('--version prints the manifest version as one semver line', () => {
  const result = cli(['--version']);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, `${manifest.version}\n`);
});

test('--help names the twelve command forms and the global flags', () => {
  const result = cli(['--help']);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  for (const name of COMMANDS) {
    assert.match(result.stdout, new RegExp(`^\\s+speclevel ${name}\\b`, 'm'), `--help omits ${name}`);
  }
  for (const flag of ['--dir', '--json', '--help', '--version']) {
    assert.ok(result.stdout.includes(flag), `--help omits ${flag}`);
  }
});

test('an unknown command is a usage error on stderr', () => {
  const result = cli(['nope']);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^E_USAGE: unknown command 'nope'/);
});

test('an unknown flag after the command is a usage error on stderr', () => {
  const result = cli(['check', '--bogus']);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^E_USAGE: unknown flag '--bogus'/);
});

test('a global flag is accepted before the command', () => {
  const result = cli(['--json', '--version']);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, `${manifest.version}\n`);
});
