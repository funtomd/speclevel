import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  FLOW_EVENTS,
  FLOW_STEPS,
  createEventLog,
  createRunId,
  formatLiveLine,
  formatOutcomeLine,
  resultObject,
} from '../../src/orchestration/flow-events.js';

function withRoot(fn) {
  const root = mkdtempSync(path.join(tmpdir(), 'speclevel-flow-events-'));
  try {
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function readLines(file) {
  return readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
}

test('run id follows the timestamp-random grammar', () => {
  const id = createRunId(new Date('2026-12-15T10:15:00.000Z'), Buffer.from('ab12cd', 'hex'));
  assert.equal(id, '20261215T101500Z-ab12cd');
});

test('jsonl append writes ts, runId, command, event and strips undefined fields', () => {
  withRoot((root) => {
    const log = createEventLog({ projectRoot: root, runId: '20261215T101500Z-ab12cd', now: () => '2026-12-15T10:15:00.000Z' });
    log.append({ event: 'flow_started', spec: 'demo', reason: undefined, nested: { keep: 1, drop: undefined } });
    log.append({ event: 'turn_result', role: 'author', exit: 0 });
    assert.equal(log.events, '.speclevel/runs/20261215T101500Z-ab12cd.jsonl');
    assert.equal(log.path, path.join(root, '.speclevel', 'runs', '20261215T101500Z-ab12cd.jsonl'));
    const lines = readLines(log.path);
    assert.equal(lines.length, 2);
    assert.deepEqual(lines[0], {
      ts: '2026-12-15T10:15:00.000Z',
      runId: '20261215T101500Z-ab12cd',
      command: 'flow',
      event: 'flow_started',
      spec: 'demo',
      nested: { keep: 1 },
    });
    assert.equal('reason' in lines[0], false);
    assert.equal('drop' in lines[0].nested, false);
    assert.deepEqual(lines[1], {
      ts: '2026-12-15T10:15:00.000Z',
      runId: '20261215T101500Z-ab12cd',
      command: 'flow',
      event: 'turn_result',
      role: 'author',
      exit: 0,
    });
  });
});

test('guard before transition ordering logs guard then spec_created', () => {
  withRoot((root) => {
    const log = createEventLog({ projectRoot: root, runId: 'run-guard', now: () => '2026-12-15T10:15:00.000Z' });
    const result = log.transition({
      step: 'create',
      role: 'author',
      task: undefined,
      guard: { ok: true, checks: [{ id: 'spec-created', ok: true }] },
      event: 'spec_created',
      session: 'ses_1',
      durationMs: 12,
      details: { spec: 'demo' },
    });
    assert.equal(result.ok, true);
    assert.equal(result.transitioned, true);
    const lines = readLines(log.path);
    assert.deepEqual(lines.map((line) => line.event), ['guard', 'spec_created']);
    assert.equal(lines[0].step, 'create');
    assert.equal(lines[0].ok, true);
    assert.deepEqual(lines[0].checks, [{ id: 'spec-created', ok: true }]);
    assert.equal(lines[0].session, 'ses_1');
    assert.equal(lines[0].durationMs, 12);
    assert.equal(lines[0].spec, 'demo');
    assert.equal(lines[1].step, 'create');
  });
});

test('rejected guard logs guard but no transition event', () => {
  withRoot((root) => {
    const log = createEventLog({ projectRoot: root, runId: 'run-reject', now: () => '2026-12-15T10:15:00.000Z' });
    const result = log.transition({
      step: 'worker',
      role: 'worker',
      task: '2',
      guard: { ok: false, checks: [{ id: 'write-set-subset', ok: false }] },
      event: 'task_done',
      details: { task: '2' },
    });
    assert.equal(result.ok, false);
    assert.equal(result.transitioned, false);
    const lines = readLines(log.path);
    assert.deepEqual(lines.map((line) => line.event), ['guard']);
    assert.equal(lines[0].ok, false);
    assert.equal(lines[0].task, '2');
  });
});

test('missing or checks-less guard synthesizes receipt-missing and logs no transition', () => {
  withRoot((root) => {
    const log = createEventLog({ projectRoot: root, runId: 'run-missing', now: () => '2026-12-15T10:15:00.000Z' });
    for (const guard of [null, undefined, { ok: true }]) {
      const result = log.transition({ step: 'worker', guard, event: 'task_done' });
      assert.equal(result.ok, false);
      assert.equal(result.transitioned, false);
      assert.deepEqual(result.guard, { ok: false, checks: [{ id: 'receipt-missing', ok: false }] });
    }
    const lines = readLines(log.path);
    assert.equal(lines.length, 3);
    for (const line of lines) {
      assert.equal(line.event, 'guard');
      assert.equal(line.ok, false);
      assert.deepEqual(line.checks, [{ id: 'receipt-missing', ok: false }]);
    }
    assert.equal(log.transition({ step: 'worker', guard: { ok: true, checks: [] }, event: 'task_done' }).transitioned, false);
    assert.equal(readLines(log.path).length, 4);
  });
});

test('closed step and event sets include the contract names', () => {
  for (const step of ['config', 'create', 'author', 'stage-check', 'open-gate', 'human-gate', 'text-review', 'start', 'task-done', 'closing-verify', 'close']) {
    assert.ok(FLOW_STEPS.includes(step), `step ${step}`);
  }
  for (const event of ['flow_started', 'spec_created', 'turn_result', 'guard', 'gate_opened', 'human_gate', 'approval_recorded', 'task_claimed', 'task_done', 'spec_closed', 'flow_paused', 'flow_finished', 'refused']) {
    assert.ok(FLOW_EVENTS.includes(event), `event ${event}`);
  }
});

test('live step line exact for author, reviewer, worker and no-session forms', () => {
  assert.equal(
    formatLiveLine({ step: 'author', role: 'author', durationMs: 1234, guard: { ok: true, checks: [{ id: 'turn-exit', ok: true }] }, session: 'ses_a' }),
    'flow author · role=author · durationMs=1234 · guard=pass · session=ses_a',
  );
  assert.equal(
    formatLiveLine({ step: 'text-review', role: 'reviewer', durationMs: 50, guard: { ok: true, checks: [{ id: 'review-approved', ok: true }] }, session: 'ses_r' }),
    'flow text-review · role=reviewer · durationMs=50 · guard=pass · session=ses_r',
  );
  assert.equal(
    formatLiveLine({ step: 'worker', role: 'worker', durationMs: 900, guard: { ok: false, checks: [{ id: 'tests', ok: false }] }, session: 'ses_w' }),
    'flow worker · role=worker · durationMs=900 · guard=fail · session=ses_w',
  );
  assert.equal(
    formatLiveLine({ step: 'author', role: undefined, durationMs: 0, guard: null, session: undefined }),
    'flow author · role=- · durationMs=0 · guard=fail · session=-',
  );
});

test('outcome line exact for done, paused and blocked', () => {
  const events = '.speclevel/runs/20261215T101500Z-ab12cd.jsonl';
  const tasks = { done: ['1'], blocked: [], total: 2 };
  assert.equal(
    formatOutcomeLine({ outcome: 'done', spec: 'demo', tasks, events }),
    `flow done · demo · tasks 1/2 · events ${events}`,
  );
  const command = 'speclevel stage demo requirements --human --note "confirm requirements"';
  assert.equal(
    formatOutcomeLine({ outcome: 'paused', spec: 'demo', stage: 'requirements', command, events, tasks }),
    `flow paused · demo · stage requirements · run: ${command} · events ${events}`,
  );
  assert.equal(
    formatOutcomeLine({ outcome: 'blocked', spec: 'demo', reason: 'worker: tests failed', tasks: { done: [], blocked: ['1'], total: 2 }, events }),
    `flow blocked · demo · reason worker: tests failed · tasks 0/2 · events ${events}`,
  );
});

test('result object key order for done, paused and blocked', () => {
  const runId = '20261215T101500Z-ab12cd';
  const events = `.speclevel/runs/${runId}.jsonl`;
  const done = resultObject({ runId, spec: 'demo', outcome: 'done', tasks: { done: ['1', '2'], blocked: [], total: 2 } });
  assert.deepEqual(Object.keys(done), ['event', 'command', 'runId', 'spec', 'outcome', 'tasks', 'events']);
  assert.deepEqual(done, {
    event: 'result',
    command: 'flow',
    runId,
    spec: 'demo',
    outcome: 'done',
    tasks: { done: ['1', '2'], blocked: [], total: 2 },
    events,
  });
  const command = 'speclevel stage demo requirements --human --note "why"';
  const paused = resultObject({ runId, spec: 'demo', outcome: 'paused', next: { stage: 'requirements', command }, tasks: { done: [], blocked: [], total: 2 } });
  assert.deepEqual(Object.keys(paused), ['event', 'command', 'runId', 'spec', 'outcome', 'next', 'tasks', 'events']);
  assert.deepEqual(paused.next, { stage: 'requirements', command });
  assert.equal('reason' in paused, false);
  const blocked = resultObject({ runId, spec: 'demo', outcome: 'blocked', reason: 'guard failed', next: { stage: 'x', command: 'y' }, tasks: { done: [], blocked: ['1'], total: 2 } });
  assert.deepEqual(Object.keys(blocked), ['event', 'command', 'runId', 'spec', 'outcome', 'reason', 'tasks', 'events']);
  assert.equal(blocked.reason, 'guard failed');
  assert.equal('next' in blocked, false);
});
