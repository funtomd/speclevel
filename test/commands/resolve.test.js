// Proofs for `resolve` (Requirements 2.2, 2.3, 2.4, 2.5): the printed line with and without a
// lane, the derived slug, the question for a miss, the JSON object and the usage refusal. Every
// case spawns the real binary against a throwaway project, so the command boundary and the tree
// reading behind the named lane are exercised, not a hand-built call.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { verbCommands } from '../../src/verbs.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');

// A project with one heavy specification and one light one, so a named lane resolves to both
// kinds and the read-only guarantee has a tree to leave untouched.
function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-resolve-'));
  const heavy = path.join(dir, 'specs', 'billing');
  mkdirSync(heavy, { recursive: true });
  writeFileSync(
    path.join(heavy, 'intent.md'),
    '---\nkind: heavy\nstatus: in-progress\nupdated: 2026-12-08\nrevision: 1\n---\n\n# Intent: billing\n',
  );
  const light = path.join(dir, 'specs', 'fix-redirect');
  mkdirSync(light, { recursive: true });
  writeFileSync(
    path.join(light, 'brief.md'),
    '---\nkind: light\ntype: bug\nstatus: approved\nupdated: 2026-12-08\n---\n\n# Brief: fix-redirect\n',
  );
  return dir;
}

function resolve(dir, args) {
  return spawnSync(process.execPath, [CLI, '--dir', dir, 'resolve', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
}

// Every file under `dir`, relative and sorted, so a command that writes anything is a visible diff.
function snapshot(dir) {
  const found = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name);
      const relative = path.relative(dir, absolute).split(path.sep).join('/');
      found.push(relative);
      if (entry.isDirectory()) {
        walk(absolute);
      }
    }
  };
  walk(dir);
  return found.sort();
}

test('a resolved text prints one line with the lane it read', () => {
  const dir = project();
  try {
    const result = resolve(dir, ['write a spec for billing', '--slug', 'billing']);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, 'spec billing, heavy lane\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a resolved text without a lane prints the verb and the slug only', () => {
  const dir = project();
  try {
    const continue_ = resolve(dir, ['continue']);
    assert.equal(continue_.status, 0);
    assert.equal(continue_.stdout, 'go continue\n');

    const status = resolve(dir, ['where are we']);
    assert.equal(status.status, 0);
    assert.equal(status.stdout, 'status\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the derived slug is printed when no --slug is given', () => {
  const dir = project();
  try {
    const spec = resolve(dir, ['write a spec for billing']);
    assert.equal(spec.stdout, 'spec write-spec-billing, heavy lane\n');

    const fix = resolve(dir, ['fix a bug']);
    assert.equal(fix.stdout, 'fix fix-bug, light lane\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a named specification supplies the lane of a `go` or `review`', () => {
  const dir = project();
  try {
    assert.equal(resolve(dir, ['continue billing', '--slug', 'billing']).stdout, 'go billing, heavy lane\n');
    assert.equal(
      resolve(dir, ['review the spec', '--slug', 'fix-redirect']).stdout,
      'review fix-redirect, light lane\n',
    );
    // A slug no specification carries resolves the verb with no lane.
    assert.equal(resolve(dir, ['continue', '--slug', 'nothing-here']).stdout, 'go nothing-here\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a text that matches no row prints the verb list and one question, and exits 0', () => {
  const dir = project();
  try {
    const result = resolve(dir, ['\u0434\u043e\u0431\u0430\u0432\u044c \u043c\u0438\u0433\u0440\u0430\u0446\u0438\u044e \u0442\u043e\u043a\u0435\u043d\u043e\u0432']);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /^speclevel <verb> <argument>\n {2}/);
    for (const command of verbCommands()) {
      assert.ok(result.stdout.includes(command), `the verb list omits ${command}`);
    }
    assert.match(result.stdout, /no verb matches/);
    assert.match(result.stdout, /\?|name one of/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the JSON object carries the contract\'s keys in order for a clean match', () => {
  const dir = project();
  try {
    const result = resolve(dir, ['write a spec for billing', '--slug', 'billing', '--json']);
    assert.equal(result.status, 0);
    const payload = JSON.parse(result.stdout);
    assert.deepEqual(Object.keys(payload), [
      'event', 'command', 'text', 'verb', 'slug', 'lane', 'line', 'matched', 'inferred', 'question', 'verbs',
    ]);
    assert.equal(payload.event, 'result');
    assert.equal(payload.command, 'resolve');
    assert.equal(payload.text, 'write a spec for billing');
    assert.equal(payload.verb, 'spec');
    assert.equal(payload.slug, 'billing');
    assert.equal(payload.lane, 'heavy');
    assert.equal(payload.line, 'spec billing, heavy lane');
    assert.equal(payload.matched, 'write a spec');
    assert.equal(payload.inferred, true);
    assert.equal(payload.question, null);
    assert.deepEqual(payload.verbs, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the JSON object of a miss carries the verb list and one question', () => {
  const dir = project();
  try {
    const result = resolve(dir, ['\u0434\u043e\u0431\u0430\u0432\u044c \u043c\u0438\u0433\u0440\u0430\u0446\u0438\u044e \u0442\u043e\u043a\u0435\u043d\u043e\u0432', '--json']);
    assert.equal(result.status, 0);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.verb, null);
    assert.equal(payload.slug, null);
    assert.equal(payload.line, null);
    assert.equal(payload.question !== null, true);
    assert.deepEqual(payload.verbs, verbCommands());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a missing text is a usage error at exit 2 and writes nothing', () => {
  const dir = project();
  try {
    const before = snapshot(dir);
    const result = resolve(dir, []);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_USAGE: missing <text>/);
    assert.deepEqual(snapshot(dir), before, 'the refusal wrote a file');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the resolution creates nothing', () => {
  const dir = project();
  try {
    const before = snapshot(dir);
    for (const text of ['write a spec for billing', 'continue', 'where are we', 'a sentence no row carries']) {
      resolve(dir, [text]);
    }
    assert.deepEqual(snapshot(dir), before, 'resolve created or removed a file');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
