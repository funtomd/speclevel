// Flow event log, guard gateway, live step line, outcome line and final result object.
// The log is one append-only JSONL file per invocation under `.speclevel/runs/`.

import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export const FLOW_STEPS = Object.freeze([
  'config',
  'create',
  'author',
  'stage-check',
  'check-all',
  'open-gate',
  'human-gate',
  'text-review',
  'approval',
  'start',
  'task-preflight',
  'base-verify',
  'claim',
  'worker',
  'after-verify',
  'task-check',
  'task-review',
  'task-done',
  'closing-verify',
  'close',
]);

export const FLOW_EVENTS = Object.freeze([
  'flow_started',
  'spec_created',
  'turn_result',
  'guard',
  'stage_checked',
  'gate_opened',
  'human_gate',
  'approval_recorded',
  'task_claimed',
  'task_done',
  'spec_closed',
  'flow_paused',
  'flow_finished',
  'refused',
]);

// Timestamp-random run id grammar: `20261215T101500Z-ab12cd`.
export function createRunId(date = new Date(), random = randomBytes(3)) {
  const stamp = date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  return `${stamp}-${random.toString('hex')}`;
}

function stripUndefined(value) {
  if (Array.isArray(value)) {
    return value.map(stripUndefined);
  }
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const [key, entry] of Object.entries(value)) {
      if (entry !== undefined) {
        out[key] = stripUndefined(entry);
      }
    }
    return out;
  }
  return value;
}

function assertEvent(event) {
  if (!FLOW_EVENTS.includes(event)) {
    throw new Error(`unknown flow event: ${event}`);
  }
}

function assertStep(step) {
  if (!FLOW_STEPS.includes(step)) {
    throw new Error(`unknown flow step: ${step}`);
  }
}

function receiptOk(guard) {
  if (guard === null || guard === undefined || typeof guard !== 'object' || !Array.isArray(guard.checks)) {
    return false;
  }
  return (
    guard.ok === true &&
    guard.checks.length > 0 &&
    guard.checks.every((entry) => entry !== null && typeof entry === 'object' && entry.ok === true)
  );
}

export function normalizeGuard(guard) {
  if (guard === null || guard === undefined || typeof guard !== 'object' || !Array.isArray(guard.checks)) {
    return { ok: false, checks: [{ id: 'receipt-missing', ok: false }] };
  }
  return { ...guard, ok: receiptOk(guard), checks: guard.checks };
}

export function createEventLog({ projectRoot, runId = createRunId(), now = () => new Date().toISOString() } = {}) {
  const dir = path.join(projectRoot, '.speclevel', 'runs');
  const file = path.join(dir, `${runId}.jsonl`);
  const events = `.speclevel/runs/${runId}.jsonl`;
  mkdirSync(dir, { recursive: true });

  const append = (fields) => {
    if (fields === null || typeof fields !== 'object' || Array.isArray(fields)) {
      throw new Error('an event must be an object');
    }
    assertEvent(fields.event);
    const line = stripUndefined({ ts: now(), runId, command: 'flow', ...fields });
    appendFileSync(file, `${JSON.stringify(line)}\n`, 'utf8');
    return line;
  };

  const log = {
    runId,
    path: file,
    events,
    append,
    transition(input) {
      return transition(log, input);
    },
  };
  return log;
}

// Guard gateway: log the `guard` event first; log the transition event only on a passing receipt.
export function transition(log, { step, role, task, guard, event: transitionEvent, session, durationMs, details = {} } = {}) {
  assertStep(step);
  assertEvent(transitionEvent);
  const receipt = normalizeGuard(guard);
  log.append({ event: 'guard', step, role, task, ok: receipt.ok, checks: receipt.checks, session, durationMs, ...details });
  if (!receipt.ok) {
    return { ok: false, guard: receipt, transitioned: false };
  }
  log.append({ event: transitionEvent, step, ...details });
  return { ok: true, guard: receipt, transitioned: true };
}

export function formatLiveLine({ step, role, durationMs, guard, session } = {}) {
  return [
    `flow ${step}`,
    `role=${role || '-'}`,
    `durationMs=${Number(durationMs ?? 0)}`,
    `guard=${receiptOk(guard) ? 'pass' : 'fail'}`,
    `session=${session || '-'}`,
  ].join(' · ');
}

export function formatOutcomeLine({ outcome, spec, tasks, events, reason, stage, command } = {}) {
  const done = Array.isArray(tasks?.done) ? tasks.done.length : Number(tasks?.done ?? 0);
  const total = Number(tasks?.total ?? 0);
  if (outcome === 'done') {
    return `flow done · ${spec} · tasks ${done}/${total} · events ${events}`;
  }
  if (outcome === 'paused') {
    return `flow paused · ${spec} · stage ${stage} · run: ${command} · events ${events}`;
  }
  if (outcome === 'blocked') {
    return `flow blocked · ${spec} · reason ${reason} · tasks ${done}/${total} · events ${events}`;
  }
  throw new Error(`unknown flow outcome: ${outcome}`);
}

export function resultObject({ runId, spec, outcome, reason, next, tasks, events } = {}) {
  const result = {
    event: 'result',
    command: 'flow',
    runId,
    spec,
    outcome,
  };
  if (outcome === 'blocked' && reason !== undefined) {
    result.reason = reason;
  }
  if (outcome === 'paused' && next !== undefined) {
    result.next = { stage: next.stage, command: next.command };
  }
  result.tasks = {
    done: tasks?.done ?? [],
    blocked: tasks?.blocked ?? [],
    total: tasks?.total ?? 0,
  };
  result.events = events ?? `.speclevel/runs/${runId}.jsonl`;
  return stripUndefined(result);
}
