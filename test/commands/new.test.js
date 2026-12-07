// Proofs for `new` (Requirements 3.1-3.3, 3.5): the scaffold, the refusals and the template rules.
//
// Every case spawns the real binary against a fresh temporary project, so the proof covers the
// command boundary as well as the command module.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');

// The five artifacts a scaffold must produce, in the order the command writes them.
const ARTIFACTS = Object.freeze([
  'intent.md',
  'architecture.md',
  'tasks.md',
  'grill.md',
  path.join('contracts', 'example.md'),
]);

function project() {
  return mkdtempSync(path.join(tmpdir(), 'speclevel-new-'));
}

function cli(cwd, args) {
  return spawnSync(process.execPath, [CLI, 'new', ...args, '--dir', cwd], { cwd, encoding: 'utf8' });
}

function read(dir, relative) {
  return readFileSync(path.join(dir, relative), 'utf8');
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

// A scaffolding case owns a temporary project for the duration of one test and always removes it.
function inProject(body) {
  const dir = project();
  try {
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('new creates the five artifacts with the slug and today\'s ISO date substituted', () => {
  inProject((dir) => {
    const result = cli(dir, ['store-admin']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');

    for (const relative of ARTIFACTS) {
      const file = path.join(dir, 'specs', 'store-admin', relative);
      assert.ok(existsSync(file), `${relative} was not created`);
      assert.doesNotMatch(readFileSync(file, 'utf8'), /\{\{(name|date)\}\}/, `${relative} kept a known token`);
    }

    const intent = read(dir, 'specs/store-admin/intent.md');
    assert.match(intent, /^# Intent: store-admin$/m);
    assert.match(intent, new RegExp(`^updated: ${today()}$`, 'm'));
    assert.match(read(dir, 'specs/store-admin/tasks.md'), /^# Tasks: store-admin$/m);
    assert.match(read(dir, 'specs/store-admin/architecture.md'), /^# Architecture: store-admin$/m);
    assert.match(read(dir, 'specs/store-admin/grill.md'), /^# Grill: store-admin$/m);

    const lines = result.stdout.trimEnd().split('\n');
    assert.equal(lines.length, ARTIFACTS.length, result.stdout);
    assert.ok(lines.every((line) => /^created specs\/store-admin\//.test(line)), result.stdout);
  });
});

test('a second run without --force is E_SPEC_EXISTS and changes nothing', () => {
  inProject((dir) => {
    assert.equal(cli(dir, ['store-admin']).status, 0);
    const before = read(dir, 'specs/store-admin/intent.md');

    const second = cli(dir, ['store-admin']);
    assert.equal(second.status, 1);
    assert.equal(second.stdout, '');
    assert.match(second.stderr, /^E_SPEC_EXISTS: /);
    assert.equal(read(dir, 'specs/store-admin/intent.md'), before);
  });
});

test('--force rewrites every artifact of an existing specification', () => {
  inProject((dir) => {
    assert.equal(cli(dir, ['store-admin']).status, 0);
    writeFileSync(path.join(dir, 'specs', 'store-admin', 'intent.md'), 'local edit\n');

    const forced = cli(dir, ['store-admin', '--force']);
    assert.equal(forced.status, 0, forced.stderr);
    const intent = read(dir, 'specs/store-admin/intent.md');
    assert.match(intent, /^# Intent: store-admin$/m);
    assert.doesNotMatch(intent, /local edit/);
    assert.match(forced.stdout, /^replaced specs\/store-admin\/intent\.md$/m);
  });
});

test('an invalid name is E_BAD_NAME, exits 2 and builds no path', () => {
  inProject((dir) => {
    for (const name of ['../escape', 'Bad_Name', '']) {
      const result = cli(dir, [name]);
      assert.equal(result.status, 2, `${JSON.stringify(name)} exited ${result.status}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^E_BAD_NAME: /);
    }
    assert.equal(existsSync(path.join(dir, 'specs')), false, 'a refused name wrote the specs root');
    assert.equal(existsSync(path.resolve(dir, '..', 'escape')), false, 'a refused name escaped the project');
  });
});

test('a project template wins file by file and an unknown token survives unchanged', () => {
  inProject((dir) => {
    mkdirSync(path.join(dir, 'specs', '_template'), { recursive: true });
    writeFileSync(path.join(dir, 'specs', '_template', 'grill.md'), '# Grill: {{name}}\n\n{{other}}\n');

    const result = cli(dir, ['store-admin']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(read(dir, 'specs/store-admin/grill.md'), '# Grill: store-admin\n\n{{other}}\n');
    // The other four artifacts still come from the bundled set.
    assert.match(read(dir, 'specs/store-admin/intent.md'), /^# Intent: store-admin$/m);
    assert.match(read(dir, 'specs/store-admin/tasks.md'), /^# Tasks: store-admin$/m);
  });
});

test('--json returns one result object with an action per created file', () => {
  inProject((dir) => {
    const result = cli(dir, ['store-admin', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trimEnd().split('\n').length, 1, 'the result is one line');

    const payload = JSON.parse(result.stdout);
    assert.equal(payload.event, 'result');
    assert.equal(payload.command, 'new');
    assert.equal(payload.actions.length, ARTIFACTS.length);
    assert.deepEqual(
      payload.actions.map((action) => action.status),
      ARTIFACTS.map(() => 'created'),
    );
    assert.equal(payload.actions[0].path, 'specs/store-admin/intent.md');
    for (const action of payload.actions) {
      assert.ok(existsSync(path.join(dir, action.path)), `${action.path} is reported but absent`);
    }
  });
});
