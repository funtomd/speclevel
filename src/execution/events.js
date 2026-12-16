// Execution run event log (append-only JSONL beside the flow log) and the versioned
// status JSON under `.speclevel/exec/<spec>/status.json`.

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { writeAtomic } from '../fs-utils.js';

export const EXEC_SCHEMA_VERSION = 1;

export const EXEC_EVENTS = Object.freeze([
  'exec_started',
  'context_packet',
  'turn_started',
  'turn_result',
  'worker_session',
  'handoff',
  'phase_timing',
  'session_reset',
  'validation_failed',
  'guard',
  'task_done',
  'wave_finished',
  'final_review_started',
  'final_review_recorded',
  'exec_paused',
  'exec_finished',
  'refused',
  'status_updated',
]);

export const EXEC_STATES = Object.freeze([
  'running',
  'awaiting-next-wave',
  'review-pending',
  'done',
  'changes-requested',
  'blocked',
  'failed',
  'cancelled',
  'timeout',
]);

export const EXEC_ERROR_CODES = Object.freeze([
  'run-active',
  'run-id-mismatch',
  'claimed-task',
  'resume-requires-reopen',
  'invalid-json',
  'validation-failed',
  'max-attempts',
  'guard-failed',
  'lock-held',
  'spec-not-found',
  'scope-invalid',
  'run-not-found',
  'review-readonly-violated',
  'final-review-missing',
  'timeout',
]);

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
  if (!EXEC_EVENTS.includes(event)) {
    throw new Error(`unknown exec event: ${String(event)}`);
  }
}

export function createExecEventLog({ projectRoot, runId, now = () => new Date().toISOString() } = {}) {
  if (typeof runId !== 'string' || runId === '') {
    throw new Error('runId is required');
  }
  const dir = path.join(projectRoot, '.speclevel', 'runs');
  const file = path.join(dir, `${runId}.jsonl`);
  const events = `.speclevel/runs/${runId}.jsonl`;
  mkdirSync(dir, { recursive: true });
  const eventsList = [];

  const append = (fields) => {
    if (fields === null || typeof fields !== 'object' || Array.isArray(fields)) {
      throw new Error('an event must be an object');
    }
    assertEvent(fields.event);
    const line = stripUndefined({
      ts: now(),
      runId,
      command: 'exec',
      ...fields,
      schemaVersion: EXEC_SCHEMA_VERSION,
    });
    appendFileSync(file, `${JSON.stringify(line)}\n`, 'utf8');
    eventsList.push(line);
    return line;
  };

  return { runId, path: file, events, eventsList, append };
}

function assertSpec(spec) {
  if (typeof spec !== 'string' || spec === '' || spec === '.' || spec === '..' || /[\\/]/.test(spec)
    || !/^[a-z0-9][a-z0-9._-]*$/i.test(spec)) {
    throw new Error(`invalid spec slug: ${String(spec)}`);
  }
}

export function statusPath({ projectRoot, spec } = {}) {
  assertSpec(spec);
  return path.join(projectRoot, '.speclevel', 'exec', spec, 'status.json');
}

export function writeStatus({ projectRoot, spec, status, now = null } = {}) {
  const file = statusPath({ projectRoot, spec });
  const out = {
    ...(status !== null && typeof status === 'object' ? status : {}),
    schemaVersion: EXEC_SCHEMA_VERSION,
    updatedAt: now !== null && now !== undefined ? now : new Date().toISOString(),
  };
  mkdirSync(path.dirname(file), { recursive: true });
  writeAtomic(file, `${JSON.stringify(out, null, 2)}\n`);
  return out;
}

export function readStatus({ projectRoot, spec } = {}) {
  try {
    const file = statusPath({ projectRoot, spec });
    if (!existsSync(file)) {
      return null;
    }
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function newStatus({ spec, runId, scope, state = 'running', phase = 'preflight', now = new Date().toISOString() } = {}) {
  const scopeInput = scope !== null && typeof scope === 'object' ? scope : {};
  const normalizedScope = { kind: scopeInput.kind };
  if (scopeInput.wave !== undefined && scopeInput.wave !== null) {
    normalizedScope.wave = Number(scopeInput.wave);
  }
  if (scopeInput.tasks !== undefined && scopeInput.tasks !== null) {
    normalizedScope.tasks = Array.isArray(scopeInput.tasks)
      ? scopeInput.tasks.map(String)
      : [String(scopeInput.tasks)];
  }
  return {
    schemaVersion: EXEC_SCHEMA_VERSION,
    spec,
    runId,
    scope: normalizedScope,
    state,
    phase,
    wave: null,
    task: null,
    role: null,
    startedAt: now,
    updatedAt: now,
    finishedAt: null,
    attempts: {},
    guards: [],
    graph: { planned: null, changed: null },
    timingsMs: { total: 0, byPhase: {} },
    sizes: { promptBytes: 0, guideBytes: 0, graphBytes: 0, estimatedTokens: 0 },
    finalReview: null,
    reason: null,
    lastEvent: null,
  };
}

export function updateStatus(status, patch, now = new Date().toISOString()) {
  const base = status !== null && typeof status === 'object' ? status : {};
  const change = patch !== null && typeof patch === 'object' ? patch : {};
  const next = { ...base, ...change };
  if (change.timingsMs !== null && typeof change.timingsMs === 'object' && !Array.isArray(change.timingsMs)) {
    next.timingsMs = { ...(base.timingsMs !== null && typeof base.timingsMs === 'object' ? base.timingsMs : {}), ...change.timingsMs };
  }
  next.updatedAt = now;
  return next;
}
