import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SCHEMAS, SCHEMA_NAMES, assertValid, validate } from '../src/schema.js';
import { CliError } from '../src/exit.js';

const FIXTURES = fileURLToPath(new URL('./fixtures/schemas/', import.meta.url));

function fixture(file) {
  return JSON.parse(readFileSync(path.join(FIXTURES, file), 'utf8'));
}

// The seven base payloads the fixture corpus covers, in the contract's order. No `start` payload
// is declared: the lifecycle verb prints its one result line and the work batch arrives with its
// own emitter, so a schema for it here would describe output nothing writes.
const BASE_NAMES = Object.freeze([
  'report', 'plan', 'bundle', 'evidence', 'runstate', 'lifecycle', 'amendment',
]);

// The path and the reason fragment each invalid fixture must produce.
const INVALID = {
  report: { path: 'summary.critical', says: 'is declared integer' },
  plan: { path: 'tasks[1].state', says: 'is not one of' },
  bundle: { path: 'verification.checks', says: 'is required but missing' },
  evidence: { path: 'task', says: 'is not a decimal string' },
  runstate: { path: 'pid', says: 'is declared integer' },
  lifecycle: { path: 'updated', says: 'is not a YYYY-MM-DD date' },
  amendment: { path: 'affects', says: 'must hold at least 1 item' },
};

test('SCHEMA_NAMES lists the seven payloads, and nothing the binary does not emit', () => {
  assert.deepEqual([...SCHEMA_NAMES], [
    'report', 'plan', 'bundle', 'evidence', 'runstate', 'lifecycle', 'amendment',
  ]);
  assert.ok(Object.isFrozen(SCHEMA_NAMES), 'the name list cannot be edited');
  for (const name of SCHEMA_NAMES) {
    assert.equal(SCHEMAS[name].type, 'object', name);
    assert.ok(Array.isArray(SCHEMAS[name].required), `${name} declares its required keys`);
  }
});

test('every base schema has a valid and an invalid fixture, and both are valid JSON', () => {
  const files = new Set(readdirSync(FIXTURES));
  for (const name of BASE_NAMES) {
    for (const kind of ['valid', 'invalid']) {
      const file = `${name}.${kind}.json`;
      assert.ok(files.has(file), `${file} exists`);
      assert.equal(typeof fixture(file), 'object', `${file} parses`);
    }
  }
  assert.equal(files.size, BASE_NAMES.length * 2, 'no fixture outside the seven base payloads');
});

for (const name of BASE_NAMES) {
  test(`${name}: the valid fixture passes and the invalid one names its path`, () => {
    assert.deepEqual(validate(name, fixture(`${name}.valid.json`)), { ok: true });

    const result = validate(name, fixture(`${name}.invalid.json`));
    assert.equal(result.ok, false);
    assert.equal(result.path, INVALID[name].path);
    assert.equal(typeof result.reason, 'string', 'the reason is a sentence');
    assert.ok(result.reason.startsWith(INVALID[name].path), `the reason names the path: ${result.reason}`);
    assert.ok(result.reason.includes(INVALID[name].says), result.reason);
  });
}

// `start` prints one `name: from -> to` line today; the work batch and its payload are a later
// task's work. The pin is here so the schema cannot come back before the emitter that writes it,
// because a declared payload nothing validates is a contract with no implementation behind it.
test('no start payload is declared before its emitter ships', () => {
  assert.equal(SCHEMA_NAMES.includes('start'), false);
  assert.equal(Object.hasOwn(SCHEMAS, 'start'), false);
  assert.throws(
    () => validate('start', { event: 'result', command: 'start' }),
    /unknown payload schema: start/,
  );
});


test('validate never coerces: a string is not a boolean, a number is not a string, "1" is not 1', () => {
  const report = fixture('report.valid.json');
  assert.equal(validate('report', { ...report, ok: 'false' }).ok, false);
  assert.equal(validate('report', { ...report, summary: { ...report.summary, warn: '3' } }).ok, false);

  const evidence = fixture('evidence.valid.json');
  assert.equal(validate('evidence', { ...evidence, owner: 7 }).ok, false);

  const plan = fixture('plan.valid.json');
  const [first, second] = plan.tasks;
  const coerced = { ...plan, tasks: [{ ...first, number: '15' }, second] };
  const result = validate('plan', coerced);
  assert.equal(result.ok, false);
  assert.equal(result.path, 'tasks[0].number');
  assert.match(result.reason, /is declared integer, found string/);

  const runstate = fixture('runstate.valid.json');
  assert.equal(validate('runstate', { ...runstate, args: [1] }).ok, false);
  assert.equal(validate('runstate', { ...runstate, pid: 12.5 }).ok, false);
});

test('a missing required key is a mismatch at that key, and an extra key is allowed', () => {
  const plan = fixture('plan.valid.json');
  const { drifted, ...missing } = plan;
  const result = validate('plan', missing);
  assert.equal(result.ok, false);
  assert.equal(result.path, 'drifted');
  assert.match(result.reason, /is required but missing/);
  assert.deepEqual(validate('plan', { ...plan, note: 'forward compatible' }), { ok: true });

  const bundle = fixture('bundle.valid.json');
  const { checks, ...withoutChecks } = bundle.verification;
  assert.equal(validate('bundle', { ...bundle, verification: withoutChecks }).path, 'verification.checks');
  assert.equal(validate('bundle', { ...bundle, verification: { ...bundle.verification, extra: true } }).ok, true);
});

test('a value outside its closed set is a mismatch, and every declared value is accepted', () => {
  const lifecycle = fixture('lifecycle.valid.json');
  const result = validate('lifecycle', { ...lifecycle, status: 'shipping' });
  assert.equal(result.ok, false);
  assert.equal(result.path, 'status');
  assert.match(result.reason, /is not one of draft, grilled, approved, in-progress, shipped, archived, superseded/);
  for (const status of ['draft', 'grilled', 'approved', 'in-progress', 'shipped', 'archived', 'superseded']) {
    assert.deepEqual(validate('lifecycle', { ...lifecycle, status }), { ok: true }, status);
  }

  const amendment = fixture('amendment.valid.json');
  for (const status of ['draft', 'approved', 'applied', 'rejected']) {
    assert.deepEqual(validate('amendment', { ...amendment, status }), { ok: true }, status);
  }

  const plan = fixture('plan.valid.json');
  for (const state of ['ready', 'blocked', 'already-implemented', 'open', 'claimed', 'done']) {
    const tasks = [{ ...plan.tasks[0], state }];
    assert.deepEqual(validate('plan', { ...plan, tasks }), { ok: true }, state);
  }
  const outside = validate('plan', { ...plan, tasks: [{ ...plan.tasks[0], state: 'shipping' }] });
  assert.equal(outside.ok, false);
  assert.equal(outside.path, 'tasks[0].state');
  assert.match(outside.reason, /is not one of ready, blocked, already-implemented, open, claimed, done/);
});

test('a closed set inside an array names the indexed path', () => {
  const report = fixture('report.valid.json');
  const broken = { ...report, checked: [{ ...report.checked[0], status: 'reviewed' }] };
  const result = validate('report', broken);
  assert.equal(result.ok, false);
  assert.equal(result.path, 'checked[0].status');
  assert.match(result.reason, /is not one of/);

  const runstate = fixture('runstate.valid.json');
  const badEvent = { ...runstate, events: [{ ...runstate.events[0], state: 'paused' }] };
  assert.equal(validate('runstate', badEvent).path, 'events[0].state');
});

test('the union with null accepts both members and nothing else', () => {
  const plan = fixture('plan.valid.json');
  assert.deepEqual(validate('plan', { ...plan, next: null }), { ok: true });
  assert.equal(validate('plan', { ...plan, next: 15 }).path, 'next');

  const evidence = fixture('evidence.valid.json');
  assert.equal(validate('evidence', { ...evidence, doneAt: '2026-12-07T10:40:00.000Z' }).ok, true);
  assert.equal(validate('evidence', { ...evidence, claimCommit: 0 }).path, 'claimCommit');
});

test('a payload that is not an object is a mismatch at the root', () => {
  const result = validate('report', []);
  assert.equal(result.ok, false);
  assert.equal(result.path, '');
  assert.match(result.reason, /payload is declared object, found array/);
  assert.match(validate('report', null).reason, /payload is declared object, found null/);
});

test('an unknown schema name is a programmer error, not a refused payload', () => {
  assert.throws(() => validate('nope', {}), (error) => {
    assert.equal(error instanceof CliError, false, 'a programmer error is not a CliError');
    assert.match(error.message, /unknown payload schema: nope/);
    return true;
  });
  assert.throws(() => validate('constructor', {}), /unknown payload schema: constructor/);
});

test('assertValid returns the payload, or throws E_INTERNAL naming the reason and the path', () => {
  const lifecycle = fixture('lifecycle.valid.json');
  assert.equal(assertValid('lifecycle', lifecycle), lifecycle);

  assert.throws(() => assertValid('lifecycle', { ...lifecycle, revision: '1' }), (error) => {
    assert.ok(error instanceof CliError);
    assert.equal(error.code, 'E_INTERNAL');
    assert.equal(error.exit, 2, 'a malformed payload exits 2');
    assert.match(error.description, /^revision is declared integer, found string at revision$/);
    return true;
  });
});
