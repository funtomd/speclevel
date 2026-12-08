// The command boundary is what wave 0 ships, so most tests spawn the real binary and judge its exit
// code and its two streams; the Node version gate is proven through the injection instead, so the
// suite never needs a second Node install.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { main } from '../src/cli.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = fileURLToPath(new URL('../bin/speclevel.js', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const COMMANDS = [
  'init', 'new', 'check', 'status', 'start', 'ship',
  'context', 'plan', 'lane', 'baseline', 'raise', 'add', 'amend', 'claim', 'done', 'release',
];

// A Node version below the gate, in the exact shape `process.versions.node` uses.
const OLD_NODE = '18.19.0';

function cli(args) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: 'utf8' });
}

// The sink pair `main` accepts as `deps.io`, plus the concatenated text each one received.
function sink() {
  const written = { out: '', err: '' };
  return {
    io: {
      out: (text) => { written.out += text; },
      err: (text) => { written.err += text; },
    },
    out: () => written.out,
    err: () => written.err,
  };
}

test('--version prints the manifest version as one semver line', () => {
  const result = cli(['--version']);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, `${manifest.version}\n`);
});

test('--help names the sixteen command forms and the global flags', () => {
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

test('the Node gate refuses a command with E_NODE_VERSION on stderr and nothing on stdout', async () => {
  const captured = sink();
  const code = await main(['check'], { nodeVersion: OLD_NODE, io: captured.io });
  assert.equal(code, 2);
  assert.equal(captured.out(), '');
  assert.match(captured.err(), /^E_NODE_VERSION:/);
});

test('--version runs ahead of the Node gate', async () => {
  const captured = sink();
  const code = await main(['--version'], { nodeVersion: OLD_NODE, io: captured.io });
  assert.equal(code, 0);
  assert.equal(captured.err(), '');
  assert.equal(captured.out(), `${manifest.version}\n`);
});

test('--help runs ahead of the Node gate', async () => {
  const captured = sink();
  const code = await main(['--help'], { nodeVersion: OLD_NODE, io: captured.io });
  assert.equal(code, 0);
  assert.equal(captured.err(), '');
  assert.match(captured.out(), /^speclevel\n/);
});

test('an unknown command is rejected ahead of the Node gate', async () => {
  const captured = sink();
  const code = await main(['nope'], { nodeVersion: OLD_NODE, io: captured.io });
  assert.equal(code, 2);
  assert.equal(captured.out(), '');
  assert.match(captured.err(), /^E_USAGE: unknown command 'nope'/);
});

test('--version after a global flag is still the version form', async () => {
  const captured = sink();
  const code = await main(['--json', '--version'], { nodeVersion: OLD_NODE, io: captured.io });
  assert.equal(code, 0);
  assert.equal(captured.err(), '');
  assert.equal(captured.out(), `${manifest.version}\n`);
});

test('an unknown flag before --version stays a usage error', async () => {
  const captured = sink();
  const code = await main(['--bogus', '--version'], { nodeVersion: OLD_NODE, io: captured.io });
  assert.equal(code, 2);
  assert.equal(captured.out(), '');
  assert.match(captured.err(), /^E_USAGE: unknown flag '--bogus'/);
});
