import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  EXEC_ERROR_CODES,
  EXEC_EVENTS,
  EXEC_SCHEMA_VERSION,
  EXEC_STATES,
  createExecEventLog,
  newStatus,
  readStatus,
  statusPath,
  updateStatus,
  writeStatus,
} from '../../src/execution/events.js';
import { createEventLog } from '../../src/orchestration/flow-events.js';

function withRoot(fn) {
  const root = mkdtempSync(path.join(tmpdir(), 'speclevel-exec-events-'));
  try {
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function readLines(file) {
  return readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
}

test('constants are frozen and carry the declared values', () => {
  assert.equal(EXEC_SCHEMA_VERSION, 1);
  assert.equal(Object.isFrozen(EXEC_EVENTS), true);
  assert.equal(Object.isFrozen(EXEC_STATES), true);
  assert.equal(Object.isFrozen(EXEC_ERROR_CODES), true);
  assert.ok(EXEC_EVENTS.includes('exec_started'));
  assert.ok(EXEC_EVENTS.includes('status_updated'));
  assert.ok(EXEC_STATES.includes('awaiting-next-wave'));
  assert.ok(EXEC_STATES.includes('changes-requested'));
  assert.ok(EXEC_ERROR_CODES.includes('claimed-task'));
  assert.ok(EXEC_ERROR_CODES.includes('run-active'));
});

test('event log appends JSONL with schemaVersion 1 and strips undefined', () => {
  withRoot((root) => {
    const log = createExecEventLog({ projectRoot: root, runId: 'run-1', now: () => '2026-12-16T10:00:00.000Z' });
    assert.equal(log.events, '.speclevel/runs/run-1.jsonl');
    assert.equal(log.path, path.join(root, '.speclevel', 'runs', 'run-1.jsonl'));

    const first = log.append({ event: 'exec_started', spec: 'demo', reason: undefined, nested: { keep: 1, drop: undefined } });
    const second = log.append({ event: 'task_done', task: '1', schemaVersion: undefined });
    assert.equal(log.eventsList.length, 2);
    assert.deepEqual(log.eventsList[0], first);

    const lines = readLines(log.path);
    assert.equal(lines.length, 2);
    assert.deepEqual(lines[0], {
      ts: '2026-12-16T10:00:00.000Z',
      runId: 'run-1',
      command: 'exec',
      schemaVersion: 1,
      event: 'exec_started',
      spec: 'demo',
      nested: { keep: 1 },
    });
    assert.equal('reason' in lines[0], false);
    assert.equal('drop' in lines[0].nested, false);
    assert.equal(lines[1].schemaVersion, 1);
    assert.equal(lines[1].command, 'exec');
    assert.equal(lines[1].event, 'task_done');
    assert.equal(second.event, 'task_done');
  });
});

test('event log rejects unknown events and non-object fields', () => {
  withRoot((root) => {
    const log = createExecEventLog({ projectRoot: root, runId: 'run-2' });
    assert.throws(() => log.append({ event: 'not_an_event' }));
    assert.throws(() => log.append(null));
    assert.throws(() => log.append({ event: 'flow_started' }));
    assert.equal(log.eventsList.length, 0);
  });
});

test('a flow event log works unchanged beside the exec log in .speclevel/runs', () => {
  withRoot((root) => {
    const execLog = createExecEventLog({ projectRoot: root, runId: 'exec-run', now: () => '2026-12-16T10:00:00.000Z' });
    const flowLog = createEventLog({ projectRoot: root, runId: 'flow-run', now: () => '2026-12-16T10:00:01.000Z' });
    execLog.append({ event: 'exec_started', spec: 'demo' });
    flowLog.append({ event: 'flow_started', spec: 'demo' });

    const execLines = readLines(execLog.path);
    assert.equal(execLines.length, 1);
    assert.equal(execLines[0].command, 'exec');
    assert.equal(execLines[0].schemaVersion, 1);
    assert.equal(execLines[0].event, 'exec_started');

    const flowLines = readLines(flowLog.path);
    assert.equal(flowLines.length, 1);
    assert.equal(flowLines[0].command, 'flow');
    assert.equal(flowLines[0].event, 'flow_started');
    assert.deepEqual(readdirSync(path.join(root, '.speclevel', 'runs')).sort(), ['exec-run.jsonl', 'flow-run.jsonl']);
  });
});

test('status path validates the spec slug', () => {
  withRoot((root) => {
    const expected = path.join(root, '.speclevel', 'exec', 'demo', 'status.json');
    assert.equal(statusPath({ projectRoot: root, spec: 'demo' }), expected);
    assert.throws(() => statusPath({ projectRoot: root, spec: '../escape' }));
    assert.throws(() => statusPath({ projectRoot: root, spec: 'a/b' }));
    assert.throws(() => statusPath({ projectRoot: root, spec: '' }));
  });
});

test('newStatus returns the versioned shape and normalizes scope', () => {
  const status = newStatus({
    spec: 'demo',
    runId: 'run-1',
    scope: { kind: 'wave', wave: '2' },
    now: '2026-12-16T10:00:00.000Z',
  });
  assert.deepEqual(status, {
    schemaVersion: 1,
    spec: 'demo',
    runId: 'run-1',
    scope: { kind: 'wave', wave: 2 },
    state: 'running',
    phase: 'preflight',
    wave: null,
    task: null,
    role: null,
    startedAt: '2026-12-16T10:00:00.000Z',
    updatedAt: '2026-12-16T10:00:00.000Z',
    finishedAt: null,
    attempts: {},
    guards: [],
    graph: { planned: null, changed: null },
    timingsMs: { total: 0, byPhase: {} },
    sizes: { promptBytes: 0, guideBytes: 0, graphBytes: 0, estimatedTokens: 0 },
    finalReview: null,
    reason: null,
    lastEvent: null,
  });

  const tasks = newStatus({
    spec: 'demo',
    runId: 'run-2',
    scope: { kind: 'tasks', tasks: [1, '2'] },
    state: 'review-pending',
    phase: 'final-review',
  });
  assert.deepEqual(tasks.scope, { kind: 'tasks', tasks: ['1', '2'] });
  assert.equal(tasks.state, 'review-pending');
  assert.equal(tasks.phase, 'final-review');
});

test('updateStatus returns a new object, merges timingsMs one level and refreshes updatedAt', () => {
  const base = newStatus({ spec: 'demo', runId: 'run-1', scope: { kind: 'spec' }, now: '2026-12-16T10:00:00.000Z' });
  const next = updateStatus(base, {
    task: '1',
    timingsMs: { total: 1200 },
    guards: [{ id: 'verify', ok: true }],
  }, '2026-12-16T10:01:00.000Z');

  assert.notEqual(next, base);
  assert.equal(base.task, null);
  assert.equal(base.timingsMs.total, 0);
  assert.equal(next.task, '1');
  assert.deepEqual(next.timingsMs, { total: 1200, byPhase: {} });
  assert.deepEqual(next.guards, [{ id: 'verify', ok: true }]);
  assert.equal(next.updatedAt, '2026-12-16T10:01:00.000Z');
  assert.equal(next.startedAt, '2026-12-16T10:00:00.000Z');
  assert.equal(next.schemaVersion, 1);
});

test('writeStatus and readStatus roundtrip atomically without tmp residue', () => {
  withRoot((root) => {
    assert.equal(readStatus({ projectRoot: root, spec: 'demo' }), null);

    const status = newStatus({ spec: 'demo', runId: 'run-1', scope: { kind: 'spec' }, now: '2026-12-16T10:00:00.000Z' });
    const written = writeStatus({ projectRoot: root, spec: 'demo', status, now: '2026-12-16T10:02:00.000Z' });
    assert.equal(written.schemaVersion, 1);
    assert.equal(written.updatedAt, '2026-12-16T10:02:00.000Z');

    const dirEntries = readdirSync(path.dirname(statusPath({ projectRoot: root, spec: 'demo' })));
    assert.deepEqual(dirEntries, ['status.json']);

    const read = readStatus({ projectRoot: root, spec: 'demo' });
    assert.deepEqual(read, written);

    writeStatus({ projectRoot: root, spec: 'demo', status: updateStatus(read, { state: 'done', phase: 'closed' }) });
    const reread = readStatus({ projectRoot: root, spec: 'demo' });
    assert.equal(reread.state, 'done');
    assert.equal(reread.phase, 'closed');
  });
});
