import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readForbiddenNames } from '../src/checker/principles.js';
import { localDelegation, resolveBinding } from '../src/delegation.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SOURCE = readFileSync(new URL('../src/delegation.js', import.meta.url), 'utf8');

const ENVELOPE = {
  spec: 'demo',
  task: 41,
  bundle: { sections: [] },
  files: ['src/delegation.js'],
  owner: 'agent-1',
  cwd: '.',
};

// The closed forbidden-name list is data in the principles contract; this test
// reads it instead of repeating it, so no name enters this file as a literal.
function forbiddenNames() {
  const names = [];
  for (const spec of readdirSync(join(ROOT, 'specs'))) {
    const file = join(ROOT, 'specs', spec, 'contracts', 'principles.md');
    if (existsSync(file)) {
      names.push(...readForbiddenNames(readFileSync(file, 'utf8')));
    }
  }
  return names;
}

// A name matters only as a whole word, bounded by whitespace, punctuation or a
// path separator, so an ordinary phrase that contains it does not trip.
function namesWholeWord(text, name) {
  const escaped = name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
  return new RegExp(`(?<![A-Za-z0-9-])${escaped}(?![A-Za-z0-9-])`, 'i').test(text);
}

test('resolveBinding returns null when no usable binding is injected', () => {
  assert.equal(resolveBinding(), null);
  assert.equal(resolveBinding(null), null);
  assert.equal(resolveBinding({}), null);
  assert.equal(resolveBinding({ binding: null }), null);
});

test('resolveBinding returns null for a half-implemented binding', () => {
  const half = { spawn() {}, wait() {} };
  assert.equal(resolveBinding({ binding: half }), null);
  assert.equal(resolveBinding({ binding: { spawn() {}, wait() {}, collect: 'later' } }), null);
});

test('resolveBinding returns the object itself when all three operations are its own functions', () => {
  const binding = { spawn() {}, wait() {}, collect() {} };
  assert.equal(resolveBinding({ binding }), binding);
});

test('resolveBinding ignores an operation that is only inherited', () => {
  const binding = Object.create({ spawn() {}, wait() {}, collect() {} });
  assert.equal(resolveBinding({ binding }), null);
});

test('localDelegation works in place and reports the round trip as done', async () => {
  const delegation = localDelegation();
  assert.equal(delegation.note, 'D_NO_BINDING');

  const handle = await delegation.spawn(ENVELOPE);
  assert.equal(handle.task, 41);
  assert.equal(handle.owner, 'agent-1');

  const result = await delegation.wait(handle);
  assert.deepEqual(result, { exitCode: 0, log: '', changedFiles: [] });

  const outcome = await delegation.collect(result);
  assert.equal(outcome.task, 41);
  assert.equal(outcome.status, 'done');
  assert.equal(outcome.exitCode, 0);
  assert.ok(outcome.log.startsWith('D_NO_BINDING'));
});

test('localDelegation marks a non-zero exit as failed and keeps the log', async () => {
  const delegation = localDelegation();
  await delegation.spawn({ ...ENVELOPE, task: '7' });

  const outcome = await delegation.collect({ exitCode: 1, log: 'verification failed', changedFiles: [] });
  assert.equal(outcome.task, '7');
  assert.equal(outcome.status, 'failed');
  assert.equal(outcome.exitCode, 1);
  assert.ok(outcome.log.startsWith('D_NO_BINDING'));
  assert.ok(outcome.log.includes('verification failed'));
});

test('localDelegation leaves changedFiles untouched', async () => {
  const delegation = localDelegation(ENVELOPE);
  const result = { exitCode: 0, log: '', changedFiles: ['src/delegation.js'] };

  const outcome = await delegation.collect(result);
  assert.deepEqual(result.changedFiles, ['src/delegation.js']);
  assert.equal('changedFiles' in outcome, false);
});

test('localDelegation does not throw without an envelope or a result', async () => {
  const delegation = localDelegation(null);

  const handle = await delegation.spawn();
  assert.equal(handle.task, undefined);
  assert.equal(handle.owner, undefined);

  const result = await delegation.wait();
  assert.equal(result.exitCode, 0);

  const outcome = await delegation.collect();
  assert.equal(typeof outcome.status, 'string');
  assert.ok(outcome.log.startsWith('D_NO_BINDING'));
});

test('the module has no import statement at all', () => {
  assert.doesNotMatch(SOURCE, /^\s*import\b/m);
  assert.doesNotMatch(SOURCE, /\bfrom\s+['"]/);
  assert.doesNotMatch(SOURCE, /\brequire\s*\(/);
});

test('the module reports no execution code beyond the in-place note', () => {
  const codes = SOURCE.match(/\bD_[A-Z_]+\b/g) ?? [];
  assert.deepEqual([...new Set(codes)], ['D_NO_BINDING']);
});

test('the module names no forbidden name from the principles contract', () => {
  const names = forbiddenNames();
  assert.ok(names.length > 0, 'the principles contract carries the closed forbidden-name list');
  for (const name of names) {
    assert.equal(namesWholeWord(SOURCE, name), false, 'src/delegation.js names a forbidden name');
  }
});
