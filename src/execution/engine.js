// The autonomous execution engine: run lock and idempotency, scope resolution, the sequential
// task loop with deterministic guards, test-integrity, focused review for risky tasks, and one
// fresh final review with a durable verdict.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import path from 'node:path';

import { briefWords, parseBrief } from '../checker/brief.js';
import { primaryArtifact } from '../checker/discover.js';
import { closeCheckFindings } from '../checker/index.js';
import { readPlan } from '../commands/next.js';
import { selectCommands } from '../context.js';
import { isValid as isValidEvidenceRecord } from '../evidence.js';
import { parseFrontmatter } from '../frontmatter.js';
import { laneFacts, laneVerdict } from '../lanes.js';
import {
  changedBetween, countCommitsBetween, dirtyPaths, isAncestor as gitIsAncestor, resolveRef as gitResolveRef,
} from '../git.js';
import { parseTasks } from '../markers.js';
import { expandArgv, splitCommandString } from '../orchestration/config.js';
import { runRoleTurn } from '../orchestration/flow-roles.js';
import { roleValues, runCommand as defaultRunCommand } from '../orchestration/runner.js';
import * as defaultGuards from '../orchestration/guards.js';
import * as contracts from './contracts.js';
import {
  criteriaChecklistForGuide, graphDigest, guideDigest, plannedGraphSlice,
  readSpecGuide, selectContextForRole, selectWorkerSessionContext,
} from './context.js';
import * as eventsLib from './events.js';
import { buildChangedFilesGraph, buildPlannedGraph } from './graph.js';
import {
  writeFindings, writeReviewArtifact,
} from './review.js';
import {
  compareTestIntegrity, readBaseline, scanTestFiles, writeBaseline,
} from './test-integrity.js';

const HEX_HASH = /^[0-9a-f]{64}$/;

function isHash(value) {
  return typeof value === 'string' && HEX_HASH.test(value);
}

function asPathList(value) {
  return Array.isArray(value) ? value.map((entry) => String(entry)) : [];
}

function arraysEqual(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
    return false;
  }
  return left.every((entry, index) => entry === right[index]);
}

function statusTreeHash(statusPaths) {
  const list = asPathList(statusPaths)
    .map((entry) => String(entry).replace(/\\/g, '/'))
    .sort();
  return createHash('sha256').update(list.join('\n'), 'utf8').digest('hex');
}

function verifyCacheKey({ argv, cwd, head, treeHash } = {}) {
  return createHash('sha256')
    .update(JSON.stringify({
      argv: asPathList(argv).map(String),
      cwd: String(cwd ?? ''),
      head: head ?? null,
      treeHash: treeHash ?? null,
    }), 'utf8')
    .digest('hex');
}

function readTextIfExists(file) {
  if (!existsSync(file)) {
    return '';
  }
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function toRepoRel(rootAbs, value) {
  const raw = String(value ?? '');
  const absolute = path.isAbsolute(raw) ? raw : path.resolve(rootAbs, raw);
  return path.relative(rootAbs, absolute).replace(/\\/g, '/');
}

function payloadOf(result) {
  if (result === null || typeof result !== 'object') {
    return null;
  }
  if (result.json !== undefined && result.json !== null) {
    return result.json;
  }
  const stdout = typeof result.stdout === 'string' ? result.stdout : '';
  const lines = stdout.trim().split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length === 0) {
    return null;
  }
  try {
    return JSON.parse(lines[lines.length - 1]);
  } catch {
    return null;
  }
}

function checkReport(result) {
  const payload = payloadOf(result);
  const report = payload !== null && typeof payload === 'object'
    ? (payload.report !== null && typeof payload.report === 'object' ? payload.report : payload)
    : null;
  const summary = report !== null && report.summary !== null && typeof report.summary === 'object'
    ? report.summary
    : {};
  const findings = [];
  if (report !== null && Array.isArray(report.checked)) {
    for (const entry of report.checked) {
      if (entry !== null && typeof entry === 'object' && Array.isArray(entry.findings)) {
        for (const finding of entry.findings) {
          if (finding !== null && typeof finding === 'object') {
            findings.push(finding);
          }
        }
      }
    }
  }
  if (report !== null && Array.isArray(report.global)) {
    for (const finding of report.global) {
      if (finding !== null && typeof finding === 'object') {
        findings.push(finding);
      }
    }
  }
  const criticalFindings = findings.filter((finding) => finding.severity === 'critical');
  return {
    critical: Number.isInteger(summary.critical) ? summary.critical : null,
    warn: Number.isInteger(summary.warn) ? summary.warn : null,
    findings,
    criticalFindings,
    hasFindings: findings.length > 0,
  };
}

function checkFacts(result) {
  const report = checkReport(result);
  return { critical: report.critical, warn: report.warn };
}


function normalizeRun(result) {
  const r = result !== null && typeof result === 'object' ? result : {};
  return {
    exitCode: typeof r.exitCode === 'number' ? r.exitCode : null,
    stdout: r.stdout === undefined || r.stdout === null ? '' : String(r.stdout),
    stderr: r.stderr === undefined || r.stderr === null ? '' : String(r.stderr),
    durationMs: Number.isFinite(r.durationMs) ? Number(r.durationMs) : 0,
    timedOut: r.timedOut === true,
    spawnError: r.spawnError === undefined ? null : r.spawnError,
  };
}

function readEvidenceRecord(specDirAbs, task) {
  const file = path.join(specDirAbs, 'evidence', `${task}.json`);
  if (!existsSync(file)) {
    return null;
  }
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function snapshotSpecDir(guardsLib, specDirAbs) {
  const files = new Map();
  const walk = (dir, prefix) => {
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (entry.isFile() && !guardsLib.isSpecRuntimeFile(rel)) {
        files.set(rel, readFileSync(full));
      }
    }
  };
  walk(specDirAbs, '');
  return guardsLib.specDirDigest(files);
}

function turnCheckReason(turn) {
  const checks = Array.isArray(turn?.checks) ? turn.checks : [];
  for (const entry of checks) {
    if (entry !== null && entry !== undefined && entry.ok === false && typeof entry.reason === 'string' && entry.reason !== '') {
      return entry.reason;
    }
  }
  return '';
}

function checksFeedback(step, checks, turn) {
  const lines = [];
  for (const entry of Array.isArray(checks) ? checks : []) {
    if (entry === null || entry === undefined || entry.ok !== true) {
      lines.push(`- ${entry?.id ?? 'receipt-missing'}`);
    }
  }
  const turnChecks = Array.isArray(turn?.checks) ? turn.checks : [];
  for (const entry of turnChecks) {
    if (entry !== null && entry !== undefined && entry.ok === false && typeof entry.reason === 'string' && entry.reason !== '') {
      lines.push(`  reason: ${entry.reason}`);
    }
  }
  const stderr = typeof turn?.stderr === 'string' ? turn.stderr.trim() : '';
  if (stderr !== '') {
    lines.push(`  stderr: ${stderr.slice(-500)}`);
  }
  return `Guard ${step} failed:\n${lines.join('\n')}`;
}

function isTerminalState(state) {
  return state !== 'running' && state !== 'review-pending';
}

function scopeKey(scope) {
  if (scope === null || scope === undefined) {
    return 'spec';
  }
  if (scope.kind === 'spec') {
    return 'spec';
  }
  if (scope.kind === 'wave') {
    return `wave:${Number(scope.wave)}`;
  }
  if (scope.kind === 'tasks') {
    const list = Array.isArray(scope.tasks) ? scope.tasks.map(String) : [String(scope.tasks)];
    return `tasks:${list.join(',')}`;
  }
  return `unknown:${String(scope.kind)}`;
}

export function resolveScope({ plan, tasks, scope } = {}) {
  const parsed = tasks !== null && typeof tasks === 'object' ? tasks : { order: [], items: new Map() };
  const order = Array.isArray(parsed.order) ? parsed.order.map(String) : [];
  const items = parsed.items instanceof Map ? parsed.items : new Map();
  const rows = plan !== null && typeof plan === 'object' && Array.isArray(plan.rows) ? plan.rows : null;
  const kind = scope === null || scope === undefined
    ? 'spec'
    : (typeof scope.kind === 'string' ? scope.kind : 'spec');

  if (scope === null || scope === undefined || kind === 'spec') {
    const numbers = order.filter((number) => {
      const task = items.get(number);
      return task !== undefined && task.manual !== true;
    });
    return { ok: true, kind: 'spec', tasks: numbers };
  }
  if (kind === 'wave') {
    const wave = Number(scope.wave);
    if (!Number.isInteger(wave) || wave < 1) {
      return { ok: false, kind, tasks: [], error: 'scope-invalid: invalid wave' };
    }
    if (rows === null) {
      return { ok: false, kind, tasks: [], wave, error: 'scope-invalid: empty wave' };
    }
    const inWave = new Set(rows
      .filter((row) => row !== null && Number(row.wave) === wave)
      .map((row) => String(row.number)));
    const numbers = order.filter((number) => {
      const task = items.get(number);
      return task !== undefined && task.manual !== true && inWave.has(number);
    });
    if (numbers.length === 0) {
      return { ok: false, kind, tasks: [], wave, error: 'scope-invalid: empty wave' };
    }
    return { ok: true, kind, tasks: numbers, wave };
  }
  if (kind === 'tasks') {
    const requested = Array.isArray(scope.tasks) ? scope.tasks.map(String) : [String(scope.tasks)];
    const wanted = [...new Set(requested.map((entry) => entry.trim()).filter((entry) => entry !== ''))];
    if (wanted.length === 0) {
      return { ok: false, kind, tasks: [], error: 'scope-invalid: empty task list' };
    }
    for (const number of wanted) {
      const task = items.get(number);
      if (task === undefined) {
        return { ok: false, kind, tasks: [], error: `scope-invalid: unknown task ${number}` };
      }
      if (task.manual === true) {
        return { ok: false, kind, tasks: [], error: `scope-invalid: manual task ${number}` };
      }
    }
    const wantedSet = new Set(wanted);
    return { ok: true, kind, tasks: order.filter((number) => wantedSet.has(number)) };
  }
  return { ok: false, kind, tasks: [], error: `scope-invalid: unknown scope kind ${String(kind)}` };
}

export function checkActiveWriteSets(activeWriteSets, normalizePath = defaultGuards.normalisePath) {
  const sets = Array.isArray(activeWriteSets) ? activeWriteSets : [];
  const normalized = sets.map((set) => new Set(
    (Array.isArray(set) ? set : [])
      .map((entry) => normalizePath(String(entry ?? '')))
      .filter((entry) => entry !== ''),
  ));
  const conflicts = [];
  for (let a = 0; a < normalized.length; a += 1) {
    for (let b = a + 1; b < normalized.length; b += 1) {
      const shared = [];
      for (const entry of normalized[a]) {
        if (normalized[b].has(entry)) {
          shared.push(entry);
        }
      }
      if (shared.length > 0) {
        conflicts.push({ a, b, paths: shared.sort() });
      }
    }
  }
  return { id: 'write-sets-disjoint', ok: conflicts.length === 0, conflicts };
}

// Default read-only git probe, the flow-execution shape plus `nameStatus`.
function createDefaultGitProbe(cwd) {
  const normalise = (list) => asPathList(list).map((entry) => entry.replace(/\\/g, '/'));
  return {
    head: () => gitResolveRef('HEAD', cwd),
    resolveRef: (ref) => gitResolveRef(ref, cwd),
    changedPaths: (base, commit) => normalise(changedBetween(base, commit, cwd)),
    status: () => normalise(dirtyPaths(cwd)),
    count: (base, commit) => countCommitsBetween(base, commit, cwd),
    isAncestor: (ancestor, descendant) => gitIsAncestor(ancestor, descendant, cwd),
    existsAt: (commit, relPath) => {
      try {
        execFileSync('git', ['cat-file', '-e', `${commit}:${relPath}`], {
          cwd, stdio: 'ignore', windowsHide: true,
        });
        return true;
      } catch {
        return false;
      }
    },
    diff: (base, commit) => {
      try {
        return execFileSync('git', ['diff', `${base}..${commit}`], {
          cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
        });
      } catch {
        return '';
      }
    },
    nameStatus: (base, commit) => {
      try {
        const stdout = execFileSync('git', ['diff', '--name-status', base, commit], {
          cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
        });
        return stdout.split(/\r?\n/)
          .filter((line) => line.trim() !== '')
          .map((line) => {
            const parts = line.split('\t');
            const status = String(parts[0] ?? '').trim();
            if ((status.startsWith('R') || status.startsWith('C')) && parts.length >= 3) {
              return { status, from: parts[1], path: parts[2] };
            }
            return { status, path: parts[1] ?? '' };
          });
      } catch {
        return [];
      }
    },
  };
}

function summarizePlanned(graph) {
  const tasks = graph !== null && typeof graph === 'object' && graph.tasks !== null && typeof graph.tasks === 'object'
    ? graph.tasks
    : {};
  const taskNumbers = Object.keys(tasks);
  return {
    version: graph?.version ?? 1,
    provenance: graph?.provenance ?? null,
    wholeSpec: graph?.wholeSpec ?? null,
    taskCount: taskNumbers.length,
    riskyTasks: taskNumbers.filter((number) => tasks[number]?.risk?.level === 'risky'),
  };
}

export async function runExecution(options = {}) {
  const opts = options !== null && typeof options === 'object' ? options : {};
  const { slug, runId, config } = opts;
  const rootAbs = path.resolve(String(opts.root ?? '.'));
  const specDirRaw = String(opts.specDir ?? '');
  const specDirAbs = path.isAbsolute(specDirRaw) ? specDirRaw : path.resolve(rootAbs, specDirRaw);
  const specDirRel = toRepoRel(rootAbs, specDirAbs);
  const configRel = toRepoRel(rootAbs, opts.orchestrationPath ?? '.speclevel/orchestration.json');
  const guardsLib = opts.guards ?? defaultGuards;
  const git = opts.git ?? createDefaultGitProbe(rootAbs);
  const runRole = opts.runRole ?? runRoleTurn;
  const runCommand = opts.runCommand ?? defaultRunCommand;
  const cli = opts.cli;
  const now = typeof opts.now === 'function' ? opts.now : () => new Date().toISOString();
  const startedMs = Date.now();
  const mode = opts.mode === 'resume' ? 'resume' : 'start';
  const owner = `exec-${runId}`;
  const optHandoffSession = typeof opts.workerSession === 'string' && opts.workerSession.trim() !== ''
    ? opts.workerSession.trim()
    : null;
  const envHandoffSession = typeof process.env.SPECLEVEL_EXEC_SESSION === 'string'
    && process.env.SPECLEVEL_EXEC_SESSION.trim() !== ''
    ? process.env.SPECLEVEL_EXEC_SESSION.trim()
    : null;
  const requestedHandoffSession = optHandoffSession ?? envHandoffSession;
  const requestedHandoffSource = requestedHandoffSession !== null
    ? (typeof opts.workerSessionSource === 'string' && opts.workerSessionSource !== ''
      ? opts.workerSessionSource
      : (optHandoffSession !== null ? 'cli' : 'env'))
    : null;
  const maxAttempts = Number.isInteger(config?.flow?.maxAttempts) && config.flow.maxAttempts >= 1
    ? config.flow.maxAttempts
    : 3;
  const warnPolicy = config?.flow?.warnings === 'block' ? 'block' : 'record';
  const timeoutSec = Number.isFinite(config?.roles?.worker?.timeoutSec) && config.roles.worker.timeoutSec > 0
    ? config.roles.worker.timeoutSec
    : 1800;
  const forbiddenContext = { specDir: specDirRel, stateDir: '.speclevel', gitDir: '.git' };
  const ignoredPaths = [
    `${specDirRel.replace(/\/+$/, '')}/`,
    configRel,
    '.speclevel/runs/',
    '.speclevel/history.jsonl',
    '.speclevel/exec/',
  ];

  const execDir = path.join(rootAbs, '.speclevel', 'exec');
  const lockFile = path.join(execDir, `${slug}.lock`);
  const stateDirAbs = path.join(execDir, String(slug));
  const stateFile = path.join(stateDirAbs, 'test-baseline.json');

  const previous = eventsLib.readStatus({ projectRoot: rootAbs, spec: slug });
  const lockExists = existsSync(lockFile);
  const readLock = () => {
    try {
      return JSON.parse(readFileSync(lockFile, 'utf8'));
    } catch {
      return null;
    }
  };
  const removeLock = () => {
    try {
      unlinkSync(lockFile);
    } catch {
      // best effort
    }
  };
  const refused = (reason, state = 'blocked', extra = {}) => ({
    outcome: 'refused',
    state,
    reason,
    status: previous ?? null,
    events: previous?.lastEvent ?? null,
    ...extra,
  });

  if (mode === 'start') {
    if (previous !== null && previous.runId === runId) {
      const prevState = previous.state;
      const active = !isTerminalState(prevState);
      return {
        outcome: active ? 'refused' : prevState,
        idempotent: true,
        state: prevState,
        status: previous,
        events: previous.lastEvent ?? null,
        reason: active ? 'run-active' : null,
      };
    }
    if (previous !== null && !isTerminalState(previous.state)) {
      return refused('run-active');
    }
    if (lockExists && previous !== null && !isTerminalState(previous.state)) {
      return refused('run-active');
    }
    if (lockExists) {
      removeLock();
    }
  } else {
    if (previous === null) {
      return refused('run-not-found');
    }
    if (previous.runId !== runId) {
      return refused('run-id-mismatch');
    }
    if (previous.state === 'done') {
      return {
        outcome: 'done',
        idempotent: true,
        state: 'done',
        status: previous,
        events: previous.lastEvent ?? null,
        reason: null,
      };
    }
    if (opts.scope !== undefined && opts.scope !== null && scopeKey(opts.scope) !== scopeKey(previous.scope)) {
      return refused('scope-invalid');
    }
    if (lockExists) {
      if (previous.state !== null && previous.state !== undefined && isTerminalState(previous.state)) {
        removeLock();
      } else {
        const lock = readLock();
        if (lock !== null && lock.runId === runId) {
          removeLock();
        } else {
          return refused('run-active');
        }
      }
    }
  }

  let lockHeld = false;
  try {
    mkdirSync(execDir, { recursive: true });
    const fd = openSync(lockFile, 'wx');
    try {
      writeFileSync(fd, `${JSON.stringify({ runId, pid: process.pid, startedAt: now() }, null, 2)}\n`, 'utf8');
    } finally {
      closeSync(fd);
    }
    lockHeld = true;
  } catch (error) {
    if (error !== null && error !== undefined && error.code === 'EEXIST') {
      return refused('run-active');
    }
    throw error;
  }

  try {
    const log = opts.events ?? eventsLib.createExecEventLog({ projectRoot: rootAbs, runId, now });
    let status = null;
    const callCli = async (args) => {
      const result = typeof cli === 'function' ? await cli(args) : null;
      return result !== null && typeof result === 'object' ? result : {};
    };
    const writeStatusNow = () => {
      status = eventsLib.writeStatus({ projectRoot: rootAbs, spec: slug, status, now: now() });
      return status;
    };

    const tasksTextAtEntry = readTextIfExists(path.join(specDirAbs, 'tasks.md'));
    const tasksAtEntry = parseTasks(tasksTextAtEntry);
    const planAtEntry = readPlan(specDirAbs, rootAbs);
    const scopeInput = mode === 'resume' ? previous.scope : opts.scope;
    const resolvedScope = resolveScope({ plan: planAtEntry, tasks: tasksAtEntry, scope: scopeInput });
    if (!resolvedScope.ok) {
      log.append({ event: 'refused', reason: resolvedScope.error, spec: slug, scope: scopeInput ?? { kind: 'spec' } });
      return { outcome: 'refused', state: 'blocked', reason: resolvedScope.error, status: previous ?? null, events: log.events };
    }

    const headAtStart = typeof git.head === 'function' ? await git.head() : null;
    if (mode === 'start') {
      status = eventsLib.newStatus({
        spec: slug, runId, scope: resolvedScope, state: 'running', phase: 'preflight', now: now(),
      });
      const attachable = previous !== null && previous.state === 'awaiting-next-wave'
        && previous.worker !== null && typeof previous.worker === 'object'
        && typeof previous.worker.session === 'string' && previous.worker.session !== '';
      status = {
        ...status,
        owner,
        startCommit: typeof headAtStart === 'string' ? headAtStart : null,
        startedAt: status.startedAt,
        taskResults: [],
        worker: attachable ? previous.worker : null,
        workerSession: attachable
          ? (typeof previous.workerSession === 'string' && previous.workerSession !== ''
            ? previous.workerSession
            : previous.worker.session)
          : null,
        checkpoint: attachable && previous.checkpoint !== null && typeof previous.checkpoint === 'object'
          ? previous.checkpoint
          : null,
      };
      if (typeof opts.branch === 'string' && opts.branch !== '') {
        status.branch = opts.branch;
      }
    } else {
      status = {
        ...previous,
        state: 'running',
        phase: 'preflight',
        finishedAt: null,
        reason: null,
        owner: typeof previous.owner === 'string' && previous.owner !== '' ? previous.owner : owner,
        startCommit: typeof previous.startCommit === 'string' && previous.startCommit !== '' ? previous.startCommit : headAtStart,
        taskResults: Array.isArray(previous.taskResults) ? previous.taskResults : [],
        guards: Array.isArray(previous.guards) ? previous.guards : [],
        attempts: previous.attempts !== null && typeof previous.attempts === 'object' ? previous.attempts : {},
        graph: previous.graph !== null && typeof previous.graph === 'object' ? previous.graph : { planned: null, changed: null },
        sizes: previous.sizes !== null && typeof previous.sizes === 'object'
          ? previous.sizes
          : { promptBytes: 0, guideBytes: 0, graphBytes: 0, estimatedTokens: 0 },
        timingsMs: previous.timingsMs !== null && typeof previous.timingsMs === 'object' ? previous.timingsMs : { total: 0, byPhase: {} },
        worker: previous.worker !== null && typeof previous.worker === 'object' ? previous.worker : null,
        workerSession: typeof previous.workerSession === 'string' && previous.workerSession !== '' ? previous.workerSession : null,
        checkpoint: previous.checkpoint !== null && typeof previous.checkpoint === 'object' ? previous.checkpoint : null,
      };
    }
    if (mode === 'start' && requestedHandoffSession !== null
      && !(typeof status.workerSession === 'string' && status.workerSession !== '')) {
      status = {
        ...status,
        workerSession: requestedHandoffSession,
        handoff: {
          source: requestedHandoffSource,
          requestedSession: requestedHandoffSession,
          outcome: 'pending',
          session: null,
        },
      };
    }
    status.verifyCache = mode === 'resume'
      && previous?.verifyCache !== null && typeof previous?.verifyCache === 'object' && !Array.isArray(previous.verifyCache)
      ? { ...previous.verifyCache }
      : {};

    const phaseTimings = status.timingsMs !== null && typeof status.timingsMs === 'object'
      && status.timingsMs.byPhase !== null && typeof status.timingsMs.byPhase === 'object'
      ? { ...status.timingsMs.byPhase }
      : {};
    const recordPhase = (phase, elapsedMs) => {
      const durationMs = Math.max(0, Math.round(Number(elapsedMs) || 0));
      phaseTimings[phase] = (phaseTimings[phase] ?? 0) + durationMs;
      status.timingsMs = {
        ...(status.timingsMs ?? {}),
        total: Date.now() - startedMs,
        byPhase: { ...phaseTimings },
      };
      log.append({ event: 'phase_timing', phase, durationMs });
    };
    let handoffPending = status.handoff !== null && typeof status.handoff === 'object'
      && status.handoff.outcome === 'pending';
    const handoffSourceValue = status.handoff !== null && typeof status.handoff === 'object'
      && typeof status.handoff.source === 'string' ? status.handoff.source : requestedHandoffSource;

    writeStatusNow();
    log.append({
      event: 'exec_started',
      spec: slug,
      scope: resolvedScope,
      mode,
      owner: status.owner,
      startCommit: status.startCommit,
      ...(status.handoff !== null && typeof status.handoff === 'object' ? { handoff: status.handoff.source } : {}),
    });
    status.lastEvent = 'exec_started';

    const makeReceipt = (checks) => ({
      ok: Array.isArray(checks) && checks.length > 0
        && checks.every((entry) => entry !== null && typeof entry === 'object' && entry.ok === true),
      checks: Array.isArray(checks) ? checks : [],
    });
    const failedIds = (checks) => (Array.isArray(checks) ? checks : [])
      .filter((entry) => entry === null || entry === undefined || entry.ok !== true)
      .map((entry) => (entry && entry.id) || 'receipt-missing');
    const reasonFor = (step, checks) => `${step}:${failedIds(checks).join(',')}`;
    const logGuard = ({
      step, role, task, guard, session, durationMs, details,
    } = {}) => {
      const receipt = guard !== null && typeof guard === 'object' && Array.isArray(guard.checks)
        ? guard
        : null;
      const checks = receipt === null ? [{ id: 'receipt-missing', ok: false }] : receipt.checks;
      const ok = receipt !== null && receipt.ok === true && checks.length > 0
        && checks.every((entry) => entry !== null && typeof entry === 'object' && entry.ok === true);
      log.append({
        event: 'guard', step, role, task, ok, checks, session, durationMs, ...(details ?? {}),
      });
      status.guards.push({
        step,
        task: task === undefined ? null : task,
        ...(role !== undefined ? { role } : {}),
        ...(details?.attempt !== undefined ? { attempt: details.attempt } : {}),
        ok,
        checks,
      });
      return { ok, checks };
    };
    const accumulateSizes = (packet) => {
      const base = status.sizes ?? { promptBytes: 0, guideBytes: 0, graphBytes: 0, estimatedTokens: 0 };
      status.sizes = {
        promptBytes: (base.promptBytes ?? 0) + packet.sizes.promptBytes,
        guideBytes: (base.guideBytes ?? 0) + packet.sizes.guideBytes,
        graphBytes: (base.graphBytes ?? 0) + packet.sizes.graphBytes,
        briefBytes: (base.briefBytes ?? 0) + (packet.sizes.briefBytes ?? 0),
        estimatedTokens: (base.estimatedTokens ?? 0) + packet.estimatedTokens.prompt,
      };
    };
    const block = async (reason, phase = status.phase ?? 'preflight') => {
      status = eventsLib.updateStatus(status, {
        state: 'blocked', phase, reason, finishedAt: now(), role: null,
        timingsMs: { total: Date.now() - startedMs },
      }, now());
      log.append({ event: 'exec_finished', outcome: 'blocked', reason });
      status.lastEvent = 'exec_finished';
      writeStatusNow();
      return { outcome: 'blocked', state: 'blocked', reason, status, events: log.events };
    };

    const readPrimaryFields = () => {
      const briefFile = path.join(specDirAbs, 'brief.md');
      const intentFile = path.join(specDirAbs, 'intent.md');
      const brief = existsSync(briefFile) ? readTextIfExists(briefFile) : undefined;
      const intent = existsSync(intentFile) ? readTextIfExists(intentFile) : undefined;
      const primary = primaryArtifact({ brief, intent });
      if (primary === null || primary === undefined || primary.text === null || primary.text === undefined) {
        return {};
      }
      const parsed = parseFrontmatter(primary.text);
      return parsed.ok ? parsed.fields : {};
    };

    const primaryFieldsAtResume = readPrimaryFields();
    const primaryStatusAtResume = typeof primaryFieldsAtResume.status === 'string'
      ? primaryFieldsAtResume.status.trim()
      : null;
    const allTasksClosedAtEntry = tasksAtEntry.order.every((number) => {
      const item = tasksAtEntry.items.get(number);
      return item === undefined || item.manual === true || item.marker === 'x';
    });
    // Resume idempotency for a failed/blocked close: every task is done, so no task work is rerun.
    // A specification already transitioned to `done` completes the run without calling a role or
    // the close verb; a run blocked at the close step after its final review retries only `close`.
    if (mode === 'resume' && allTasksClosedAtEntry) {
      if (primaryStatusAtResume === 'done') {
        logGuard({
          step: 'close',
          guard: makeReceipt([{ id: 'close-recorded', ok: true }]),
          details: { alreadyDone: true },
        });
        status = eventsLib.updateStatus(status, {
          state: 'done', phase: 'done', finishedAt: now(), reason: null, role: null, task: null,
          timingsMs: { total: Date.now() - startedMs },
        }, now());
        log.append({ event: 'exec_finished', outcome: 'done' });
        status.lastEvent = 'exec_finished';
        writeStatusNow();
        return {
          outcome: 'done', state: 'done', idempotent: true, status, events: log.events,
          ...(status.finalReview !== null && typeof status.finalReview === 'object'
            ? { finalReview: status.finalReview }
            : {}),
        };
      }
      const priorReason = typeof previous?.reason === 'string' ? previous.reason : '';
      if (previous?.state === 'blocked' && priorReason.startsWith('close:')) {
        const closeResult = await callCli(['close', slug]);
        const fieldsAfterRetry = readPrimaryFields();
        const retryStatus = typeof fieldsAfterRetry.status === 'string' ? fieldsAfterRetry.status : null;
        const retryChecks = [{ id: 'close-recorded', ok: closeResult.exitCode === 0 && retryStatus === 'done' }];
        const retryGuard = logGuard({
          step: 'close', guard: makeReceipt(retryChecks),
          details: { exit: closeResult.exitCode, status: retryStatus ?? undefined },
        });
        if (!retryGuard.ok) {
          return await block('close:close-recorded', 'final-review');
        }
        const finalReview = status.finalReview !== null && typeof status.finalReview === 'object'
          ? status.finalReview
          : null;
        status = eventsLib.updateStatus(status, {
          state: 'done', phase: 'done', finishedAt: now(), reason: null, role: null, task: null,
          ...(finalReview !== null ? { finalReview } : {}),
          timingsMs: { total: Date.now() - startedMs },
        }, now());
        log.append({ event: 'exec_finished', outcome: 'done' });
        status.lastEvent = 'exec_finished';
        writeStatusNow();
        return {
          outcome: 'done', state: 'done', idempotent: true, status, events: log.events,
          ...(finalReview !== null ? { finalReview } : {}),
        };
      }
    }

    // Entry refusal for claimed tasks not owned by this run (explicit reopen releases them first).
    const reopenList = Array.isArray(opts.reopen) ? opts.reopen.map(String) : [];
    for (const number of tasksAtEntry.order) {
      const task = tasksAtEntry.items.get(number);
      if (task === undefined || task.marker !== '~') {
        continue;
      }
      if (typeof task.owner === 'string' && task.owner !== '' && task.owner === status.owner) {
        continue;
      }
      if (!reopenList.includes(String(number))) {
        return await block('claimed-task', 'preflight');
      }
      const releaseResult = await callCli([
        'release', slug, String(number), '--owner', status.owner, '--reason', `reopened by exec run ${runId}`, '--json',
      ]);
      const markerAfterRelease = parseTasks(readTextIfExists(path.join(specDirAbs, 'tasks.md')))
        .items.get(number)?.marker ?? null;
      const releaseChecks = [
        { id: 'release-recorded', ok: releaseResult.exitCode === 0 },
        { id: 'marker-cleared', ok: markerAfterRelease === ' ' },
      ];
      logGuard({
        step: 'reopen', task: number, guard: makeReceipt(releaseChecks), details: { task: number, owner: status.owner },
      });
      if (!makeReceipt(releaseChecks).ok) {
        return await block('resume-requires-reopen', 'preflight');
      }
    }

    const statusAtPreflight = asPathList(await git.status());
    const preflightResidue = guardsLib.residueClean(statusAtPreflight, ignoredPaths);
    const preflightChecks = [preflightResidue];
    logGuard({ step: 'preflight', guard: makeReceipt(preflightChecks) });
    if (!guardsLib.residueClean(statusAtPreflight, ignoredPaths).ok) {
      return await block('residue-clean', 'preflight');
    }

    recordPhase('preflight', Date.now() - startedMs);
    const baselineStartMs = Date.now();
    let baselineSnapshot = readBaseline({ stateFile, projectRoot: rootAbs });
    if (baselineSnapshot === null) {
      baselineSnapshot = writeBaseline({
        projectRoot: rootAbs, stateFile, ignoreDirs: [specDirRel, '.speclevel'],
      });
    }
    recordPhase('baseline', Date.now() - baselineStartMs);

    const graphStartMs = Date.now();
    let plannedGraph = buildPlannedGraph({
      projectRoot: rootAbs,
      specDir: specDirAbs,
      specDirRel,
      slug,
      config,
      head: status.startCommit ?? headAtStart,
      now: now(),
    });
    recordPhase('graph', Date.now() - graphStartMs);
    const preflightResumeMs = Date.now();
    status.graph = { ...(status.graph ?? {}), planned: summarizePlanned(plannedGraph) };
    writeStatusNow();

    // Preflight lane check: a light declaration whose planned scope fires a lane trigger
    // (breadth over its tasks' write sets, contracts, or brief words) is refused at start,
    // rather than newly blocking the closing check after every task has run.
    const laneArtifacts = {
      brief: existsSync(path.join(specDirAbs, 'brief.md')) ? readTextIfExists(path.join(specDirAbs, 'brief.md')) : undefined,
      intent: existsSync(path.join(specDirAbs, 'intent.md')) ? readTextIfExists(path.join(specDirAbs, 'intent.md')) : undefined,
    };
    const lanePrimary = primaryArtifact(laneArtifacts);
    const laneFrontmatter = typeof lanePrimary.text === 'string' ? parseFrontmatter(lanePrimary.text) : { ok: false, fields: {} };
    const laneKind = laneFrontmatter.ok && typeof laneFrontmatter.fields.kind === 'string'
      ? laneFrontmatter.fields.kind.trim()
      : null;
    if (laneKind === 'light') {
      let contractCount = 0;
      const contractsDir = path.join(specDirAbs, 'contracts');
      if (existsSync(contractsDir)) {
        try {
          contractCount = readdirSync(contractsDir, { withFileTypes: true })
            .filter((entry) => entry.isFile() && entry.name.endsWith('.md')).length;
        } catch {
          contractCount = 0;
        }
      }
      const plannedPaths = new Set();
      for (const number of tasksAtEntry.order) {
        const item = tasksAtEntry.items.get(number);
        if (item === undefined || item.manual === true) {
          continue;
        }
        for (const entry of guardsLib.declaredWriteSet(item)) {
          plannedPaths.add(entry);
        }
      }
      const laneFactsValue = laneFacts({
        contracts: contractCount,
        words: briefWords(laneArtifacts.brief ?? ''),
        diff: { paths: [...plannedPaths].sort(), deletions: [] },
      });
      const laneVerdictValue = laneVerdict(laneKind, laneFactsValue);
      const laneCheckList = [{
        id: 'kind-not-understated',
        ok: laneVerdictValue.understated !== true,
        reason: laneVerdictValue.understated
          ? `light declared while triggers fired: ${laneVerdictValue.triggers.map((trigger) => trigger.id).join(', ')}`
          : null,
      }];
      const laneGuard = logGuard({
        step: 'kind-preflight',
        guard: makeReceipt(laneCheckList),
        details: {
          kind: laneKind,
          triggers: laneVerdictValue.triggers.map((trigger) => trigger.id),
          plannedPaths: plannedPaths.size,
        },
      });
      if (!laneGuard.ok) {
        return await block(`kind-understated:${laneVerdictValue.triggers.map((trigger) => trigger.id).join(',')}`, 'preflight');
      }
    } else {
      logGuard({
        step: 'kind-preflight',
        guard: makeReceipt([{ id: 'kind-not-understated', ok: true }]),
        details: { kind: laneKind ?? 'heavy' },
      });
    }
    recordPhase('preflight', Date.now() - preflightResumeMs);

    const persistedWorker = status.worker !== null && typeof status.worker === 'object' ? status.worker : {};
    let workerSession = typeof persistedWorker.session === 'string' && persistedWorker.session !== ''
      ? persistedWorker.session
      : (typeof status.workerSession === 'string' && status.workerSession !== '' ? status.workerSession : null);
    let workerSpecHash = typeof persistedWorker.specHash === 'string' ? persistedWorker.specHash : null;
    let workerGraphHash = typeof persistedWorker.graphHash === 'string' ? persistedWorker.graphHash : null;
    let workerInitializedAt = typeof persistedWorker.initializedAt === 'string' ? persistedWorker.initializedAt : null;
    let workerSessionUsedHere = false;
    const scopeTaskNumbers = resolvedScope.tasks.slice();
    const carriedCheckpoint = status.checkpoint !== null && typeof status.checkpoint === 'object'
      ? status.checkpoint
      : null;
    const carriedCompleted = Array.isArray(carriedCheckpoint?.completed) ? carriedCheckpoint.completed : [];

    const persistWorkerState = (extra = {}) => {
      const results = Array.isArray(status.taskResults) ? status.taskResults : [];
      const lastEntry = results.length > 0 ? results[results.length - 1] : null;
      const currentTasks = parseTasks(readTextIfExists(path.join(specDirAbs, 'tasks.md')));
      const remaining = currentTasks.order
        .map(String)
        .filter((number) => {
          const item = currentTasks.items.get(number);
          return item !== undefined && item.manual !== true && item.marker !== 'x';
        });
      const completedByTask = new Map();
      for (const entry of carriedCompleted) {
        if (entry !== null && typeof entry === 'object' && entry.task !== undefined) {
          completedByTask.set(String(entry.task), {
            task: String(entry.task),
            commit: typeof entry.commit === 'string' ? entry.commit : null,
            summary: typeof entry.summary === 'string' ? entry.summary : '',
          });
        }
      }
      for (const entry of results) {
        completedByTask.set(String(entry.task), {
          task: String(entry.task),
          commit: typeof entry.result?.commit === 'string' ? entry.result.commit : null,
          summary: typeof entry.result?.summary === 'string' ? entry.result.summary : '',
        });
      }
      status.worker = {
        session: workerSession,
        specHash: workerSpecHash,
        graphHash: workerGraphHash,
        initializedAt: workerInitializedAt,
        updatedAt: now(),
      };
      status.workerSession = workerSession;
      status.checkpoint = {
        session: workerSession,
        specHash: workerSpecHash,
        graphHash: workerGraphHash,
        completed: [...completedByTask.values()],
        remaining,
        lastTask: extra.lastTask ?? status.task ?? null,
        lastCommit: extra.lastCommit
          ?? (lastEntry !== null && typeof lastEntry.result?.commit === 'string' ? lastEntry.result.commit : null)
          ?? (typeof carriedCheckpoint?.lastCommit === 'string' ? carriedCheckpoint.lastCommit : null),
        updatedAt: now(),
      };
      writeStatusNow();
    };

    const isResumableOwner = (task) => task !== undefined
      && task.marker === '~'
      && typeof task.owner === 'string' && task.owner === status.owner;

    const closingCheckpoint = async () => {
      const closingPrepStartMs = Date.now();
      // Closing verify resolved like flow-execution.
      const resolveClosingVerify = () => {
        if (Array.isArray(config?.verify)) {
          try {
            return expandArgv(config.verify, roleValues(config?.roles?.worker ?? {}), 'verify');
          } catch {
            return [];
          }
        }
        let declared = [];
        const briefText = readTextIfExists(path.join(specDirAbs, 'brief.md'));
        if (briefText.trim() !== '') {
          try {
            const parsed = parseBrief(briefText, { file: 'brief.md' });
            if (parsed?.model?.kind === 'light') {
              declared = Array.isArray(parsed.model.sections?.verification) ? parsed.model.sections.verification : [];
            }
          } catch {
            declared = [];
          }
        }
        if (declared.length === 0) {
          declared = selectCommands(readTextIfExists(path.join(specDirAbs, 'architecture.md')), 'Verification');
        }
        if (declared.length === 0) {
          declared = selectCommands(readTextIfExists(path.join(specDirAbs, 'tasks.md')), 'Verification');
        }
        const first = declared[0];
        if (typeof first !== 'string' || first.trim() === '') {
          return [];
        }
        try {
          return splitCommandString(first, 'verification command');
        } catch {
          return [];
        }
      };

      const closingArgv = resolveClosingVerify();
      if (closingArgv.length === 0) {
        const closingChecks = [
          { id: 'closing-verify-declared', ok: false },
          { id: 'closing-verify-green', ok: false },
          { id: 'output-hash', ok: false },
        ];
        logGuard({ step: 'closing-verify', guard: makeReceipt(closingChecks), details: { argv: [] } });
        recordPhase('closing', Date.now() - closingPrepStartMs);
        return await block(reasonFor('closing-verify', closingChecks), 'closing');
      }

      // Freeze the immutable snapshot both the closing checks and the final review judge.
      const doneNumbers = (() => {
        const tasksNow = parseTasks(readTextIfExists(path.join(specDirAbs, 'tasks.md')));
        return tasksNow.order.filter((number) => {
          const task = tasksNow.items.get(number);
          return task !== undefined && task.marker === 'x';
        });
      })();
      const head = typeof git.head === 'function' ? await git.head() : status.startCommit;
      const frozenStatus = asPathList(await git.status());
      const frozenTreeHash = statusTreeHash(frozenStatus);
      const closingCacheKey = verifyCacheKey({
        argv: closingArgv, cwd: rootAbs, head, treeHash: frozenTreeHash,
      });
      const closingCache = status.verifyCache !== null && typeof status.verifyCache === 'object'
        && !Array.isArray(status.verifyCache)
        ? status.verifyCache
        : {};
      const cachedReceipt = guardsLib.residueClean(frozenStatus, ignoredPaths).ok === true
        ? (closingCache[closingCacheKey] ?? null)
        : null;
      const reusableReceipt = cachedReceipt !== null && typeof cachedReceipt === 'object'
        && cachedReceipt.ok === true && cachedReceipt.exit === 0
        && cachedReceipt.head === head && cachedReceipt.treeHash === frozenTreeHash
        && cachedReceipt.cwd === rootAbs
        && Array.isArray(cachedReceipt.argv) && arraysEqual(cachedReceipt.argv, closingArgv)
        ? cachedReceipt
        : null;

      const guideFinal = readSpecGuide({ specDirAbs });
      const diffFinal = typeof git.diff === 'function' ? String((await git.diff(status.startCommit, head)) ?? '') : '';
      let integrityFinal = null;
      try {
        const currentTests = scanTestFiles({ projectRoot: rootAbs, ignoreDirs: [specDirRel, '.speclevel'] });
        integrityFinal = compareTestIntegrity(baselineSnapshot, currentTests);
      } catch {
        integrityFinal = null;
      }
      const testsAndChecks = (() => {
        const tests = [];
        for (const entry of status.taskResults ?? []) {
          for (const test of Array.isArray(entry.result?.tests) ? entry.result.tests : []) {
            tests.push({
              task: String(entry.task),
              command: test.command,
              exit: test.exit,
              ran: Number.isInteger(test.ran) ? test.ran : null,
              passed: Number.isInteger(test.passed) ? test.passed : null,
            });
          }
        }
        const sum = (field) => tests.reduce((total, test) => total + (Number.isInteger(test[field]) ? test[field] : 0), 0);
        return {
          tests,
          totals: {
            commands: tests.length,
            failed: tests.filter((test) => test.exit !== 0).length,
            ran: sum('ran'),
            passed: sum('passed'),
          },
          verifyReceipts: (status.guards ?? [])
            .filter((entry) => entry.step === 'base-verify' || entry.step === 'after-verify')
            .map((entry) => ({
              step: entry.step,
              task: entry.task,
              ok: entry.ok === true,
              failed: (Array.isArray(entry.checks) ? entry.checks : []).filter((check) => check.ok !== true).map((check) => check.id),
            })),
          closingVerify: { argv: closingArgv.slice(), pending: true },
          check: { pending: true },
          testIntegrity: {
            ok: integrityFinal?.ok === true,
            checks: (integrityFinal?.checks ?? []).map((check) => ({
              id: check.id, ok: check.ok === true, detail: check.detail,
            })),
          },
        };
      })();
      const guardResults = {
        allOk: (status.guards ?? []).every((entry) => entry.ok === true),
        steps: (status.guards ?? []).map((entry) => ({
          step: entry.step,
          task: entry.task ?? null,
          ok: entry.ok === true,
          failed: (Array.isArray(entry.checks) ? entry.checks : [])
            .filter((check) => check.ok !== true)
            .map((check) => check.id),
        })),
      };
      const changedGraph = status.graph?.changed ?? null;
      const changedFiles = new Set();
      if (changedGraph !== null && typeof changedGraph.files === 'object') {
        for (const rel of Object.keys(changedGraph.files)) {
          changedFiles.add(String(rel));
        }
      }
      for (const entry of status.taskResults ?? []) {
        const files = entry.result?.files;
        for (const group of ['added', 'changed', 'deleted']) {
          for (const rel of Array.isArray(files?.[group]) ? files[group] : []) {
            changedFiles.add(String(rel));
          }
        }
      }
      const changedFilesList = [...changedFiles].sort();
      const changedFileContents = {};
      for (const rel of changedFilesList) {
        const lower = rel.toLowerCase();
        if (lower.startsWith(`${specDirRel.toLowerCase()}/`) || lower.startsWith('.speclevel/')
          || lower.includes('.git/') || lower === configRel.toLowerCase()) {
          continue;
        }
        if (/\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|tgz|7z|rar|woff2?|ttf|otf|mp3|mp4|wav|ogg|webm|wasm)$/i.test(lower)) {
          continue;
        }
        const full = path.join(rootAbs, ...rel.split('/'));
        if (!existsSync(full)) {
          continue;
        }
        try {
          const text = readFileSync(full, 'utf8');
          if (!text.includes('\u0000')) {
            changedFileContents[rel] = text;
          }
        } catch {
          // unreadable file omitted from the packet
        }
      }
      const criteriaChecklist = criteriaChecklistForGuide({
        guide: guideFinal,
        tasksText: readTextIfExists(path.join(specDirAbs, 'tasks.md')),
      });
      const finalPacket = selectContextForRole({
        role: 'final-reviewer',
        specDirAbs,
        slug,
        systemPrompt: contracts.roleSystemPrompt('final-reviewer'),
        guide: guideFinal,
        graph: status.graph?.changed ?? null,
        diff: diffFinal,
        changedPaths: changedFilesList,
        ignorePaths: [specDirRel, '.speclevel', '.git', configRel],
        changedFileContents,
        testsAndChecks,
        criteriaChecklist,
        guardResults,
      });
      log.append({
        event: 'context_packet',
        role: 'final-reviewer',
        guideBytes: finalPacket.sizes.guideBytes,
        graphBytes: finalPacket.sizes.graphBytes,
        briefBytes: finalPacket.sizes.briefBytes ?? 0,
        indexBytes: finalPacket.sizes.indexBytes ?? 0,
        promptBytes: finalPacket.sizes.promptBytes,
        estimatedTokens: finalPacket.estimatedTokens.prompt,
        guideFileCount: finalPacket.guideFileCount,
        guideBlocks: finalPacket.sizes.guideBlocks ?? 1,
        diffBytes: finalPacket.sizes.diffBytes ?? 0,
        changedFileBytes: finalPacket.sizes.changedFileBytes ?? 0,
        reviewPacketBytes: finalPacket.sizes.reviewPacketBytes ?? finalPacket.sizes.promptBytes,
        truncated: finalPacket.selected?.truncated === true,
        selected: finalPacket.selected ?? null,
        contextAccess: `speclevel exec context ${slug} --task <n>`,
        graphProvenance: 'changed-files',
      });
      accumulateSizes(finalPacket);
      log.append({
        event: 'final_review_started',
        head,
        diffBase: status.startCommit,
        tasks: doneNumbers,
        changedGraph: {
          files: Object.keys(status.graph?.changed?.files ?? {}).length,
          tasks: (status.graph?.changed?.tasks ?? []).length,
          totals: status.graph?.changed?.totals ?? null,
        },
        sizes: status.sizes,
        promptBytes: finalPacket.sizes.promptBytes,
        estimatedTokens: finalPacket.estimatedTokens.prompt,
        guideBlocks: finalPacket.sizes.guideBlocks ?? 1,
        diffBytes: finalPacket.sizes.diffBytes ?? 0,
        changedFileBytes: finalPacket.sizes.changedFileBytes ?? 0,
      });

      status = eventsLib.updateStatus(status, {
        state: 'review-pending', phase: 'final-review', reason: null, role: null, task: null,
        timingsMs: { total: Date.now() - startedMs },
      }, now());
      writeStatusNow();
      status.lastEvent = 'final_review_started';
      recordPhase('closing', Date.now() - closingPrepStartMs);

      const closingWork = (async () => {
        const workStartMs = Date.now();
        let closingChecks;
        let closingGuard;
        let closingReceipt;
        if (reusableReceipt !== null) {
          closingChecks = [
            { id: 'closing-verify-declared', ok: true },
            { id: 'closing-verify-green', ok: true },
            { id: 'output-hash', ok: isHash(reusableReceipt.outputHash) },
          ];
          closingGuard = logGuard({
            step: 'closing-verify',
            guard: makeReceipt(closingChecks),
            durationMs: 0,
            details: {
              argv: closingArgv.slice(),
              exit: reusableReceipt.exit,
              outputHash: reusableReceipt.outputHash,
              reused: true,
              cached: true,
              source: reusableReceipt.source ?? 'after-verify',
              task: reusableReceipt.task ?? null,
              head,
              treeHash: frozenTreeHash,
              cacheKey: closingCacheKey,
              cwd: rootAbs,
            },
          });
          closingReceipt = {
            ok: closingGuard.ok,
            checks: closingGuard.checks,
            argv: closingArgv.slice(),
            exit: reusableReceipt.exit,
            durationMs: 0,
            outputHash: reusableReceipt.outputHash,
            reused: true,
            cached: true,
            source: reusableReceipt.source ?? 'after-verify',
            head,
            treeHash: frozenTreeHash,
            cacheKey: closingCacheKey,
          };
        } else {
          const closingRun = normalizeRun(await runCommand({
            argv: closingArgv.slice(), cwd: rootAbs, env: process.env, timeoutSec, windowsShim: true,
          }));
          const closingHash = guardsLib.outputHash(closingRun.stdout, closingRun.stderr);
          closingChecks = [
            { id: 'closing-verify-declared', ok: true },
            { id: 'closing-verify-green', ok: closingRun.exitCode === 0 && closingRun.timedOut !== true && closingRun.spawnError === null },
            { id: 'output-hash', ok: isHash(closingHash) },
          ];
          closingGuard = logGuard({
            step: 'closing-verify',
            guard: makeReceipt(closingChecks),
            durationMs: closingRun.durationMs,
            details: {
              argv: closingArgv.slice(),
              exit: closingRun.exitCode,
              outputHash: closingHash,
              reused: false,
              cached: false,
              cacheStored: closingChecks.every((check) => check.ok === true),
              head,
              treeHash: frozenTreeHash,
              cacheKey: closingCacheKey,
              cwd: rootAbs,
            },
          });
          closingReceipt = {
            ok: closingGuard.ok,
            checks: closingGuard.checks,
            argv: closingArgv.slice(),
            exit: closingRun.exitCode,
            durationMs: closingRun.durationMs,
            outputHash: closingHash,
            reused: false,
            cached: false,
            head,
            treeHash: frozenTreeHash,
            cacheKey: closingCacheKey,
          };
          if (closingGuard.ok) {
            if (status.verifyCache === null || typeof status.verifyCache !== 'object' || Array.isArray(status.verifyCache)) {
              status.verifyCache = {};
            }
            status.verifyCache[closingCacheKey] = {
              key: closingCacheKey,
              argv: closingArgv.slice(),
              cwd: rootAbs,
              head,
              treeHash: frozenTreeHash,
              exit: closingRun.exitCode,
              durationMs: closingRun.durationMs,
              outputHash: closingHash,
              ok: true,
              checks: closingGuard.checks,
              source: 'closing-verify',
            };
          }
        }
        if (!closingGuard.ok) {
          recordPhase('closing', Date.now() - workStartMs);
          return { verifyOk: false, checks: closingChecks, guard: closingGuard, receipt: closingReceipt };
        }

        const checkResult = await callCli(['check', slug, '--json']);
        const facts = checkReport(checkResult);
        // Closing check shares the close/check predicate with the CLI `close` verb:
        // KIND_UNDERSTATED is a lane declaration property checked at preflight and authoring; a
        // light spec that passed preflight must not newly block closing on a trigger the
        // implementation evidence introduced. The ignored finding stays recorded in the guard.
        const { blocking: blockingCritical, ignored: ignoredKind } = closeCheckFindings(facts.criticalFindings);
        const ignoredCount = facts.hasFindings ? ignoredKind.length : 0;
        const effectiveCritical = facts.hasFindings
          ? blockingCritical.length
          : (facts.critical ?? 0);
        const exitExplainedByIgnored = facts.hasFindings
          && checkResult.exitCode !== 0
          && blockingCritical.length === 0
          && ignoredKind.length > 0
          && (facts.critical === null || facts.critical <= ignoredKind.length);
        const checkExitOk = checkResult.exitCode === 0 || exitExplainedByIgnored;
        const checkChecks = [
          { id: 'check-exit-zero', ok: checkExitOk },
          { id: 'critical-zero', ok: effectiveCritical === 0 },
          guardsLib.warningsPolicy(facts.warn, warnPolicy),
        ];
        const checkGuard = logGuard({
          step: 'closing-check',
          guard: makeReceipt(checkChecks),
          details: {
            exit: checkResult.exitCode,
            critical: effectiveCritical,
            warnings: facts.warn,
            ignoredKindUnderstated: ignoredCount,
            ...(ignoredCount > 0
              ? { ignoredFindings: ignoredKind.map((finding) => ({ code: finding.code, file: finding.file, line: finding.line })) }
              : {}),
          },
        });
        recordPhase('closing', Date.now() - workStartMs);
        return {
          verifyOk: true,
          checks: closingChecks,
          guard: closingGuard,
          receipt: closingReceipt,
          checkOk: checkGuard.ok,
          checkChecks,
          checkResult,
          facts,
          effectiveCritical,
          ignoredCount,
        };
      });

      const reviewWork = (async () => {
        const reviewStartMs = Date.now();
        let reviewSession = null;
        let reviewedResult = null;
        let reviewErrors = null;
        let reviewOk = false;
        for (let reviewTry = 1; reviewTry <= maxAttempts; reviewTry += 1) {
          const resumeReview = reviewTry > 1 && typeof reviewSession === 'string' && reviewSession !== '';
          const snapshotBefore = snapshotSpecDir(guardsLib, specDirAbs);
          const headBefore = typeof git.head === 'function' ? await git.head() : head;
          log.append({
            event: 'turn_started',
            role: 'reviewer',
            step: 'final-review',
            attempt: reviewTry,
            session: resumeReview ? reviewSession : undefined,
          });
          const turn = await runRole({
            projectRoot: rootAbs,
            spec: slug,
            role: config?.roles?.reviewer,
            roleName: 'reviewer',
            promptText: finalPacket.prompt,
            attempt: reviewTry,
            task: undefined,
            base: status.startCommit,
            resume: resumeReview,
            session: resumeReview ? reviewSession : undefined,
          });
          if (turn !== null && turn !== undefined && typeof turn.session === 'string' && turn.session !== '') {
            reviewSession = turn.session;
          }
          const reviewDurationMs = Number.isFinite(turn?.durationMs) ? turn.durationMs : 0;
          log.append({
            event: 'turn_result',
            role: 'reviewer',
            step: 'final-review',
            attempt: reviewTry,
            durationMs: reviewDurationMs,
            exit: turn?.exit ?? null,
            session: reviewSession,
          });
          const snapshotAfter = snapshotSpecDir(guardsLib, specDirAbs);
          const headAfter = typeof git.head === 'function' ? await git.head() : head;
          const statusAfter = asPathList(await git.status());
          const readonlyOk = typeof headAfter === 'string'
            && headAfter === headBefore
            && headBefore === head
            && guardsLib.residueClean(statusAfter, ignoredPaths).ok === true
            && guardsLib.specDirUntouched(snapshotBefore, snapshotAfter).ok === true;
          const turnOk = turn?.exit === 0 && turn?.timedOut !== true;
          const reviewChecks = [
            { id: 'turn-exit', ok: turnOk },
            { id: 'reviewer-readonly', ok: readonlyOk },
          ];
          const guard = logGuard({
            step: 'final-review',
            role: 'reviewer',
            guard: makeReceipt(reviewChecks),
            session: reviewSession,
            durationMs: reviewDurationMs,
            details: { attempt: reviewTry },
          });
          if (!readonlyOk) {
            recordPhase('review', Date.now() - reviewStartMs);
            return { kind: 'readonly' };
          }
          if (!guard.ok) {
            reviewErrors = [{ code: 'turn-exit', field: 'result', message: turnCheckReason(turn) || `reviewer turn exited ${String(turn?.exit)}` }];
            log.append({
              event: 'validation_failed', role: 'reviewer', step: 'final-review', attempt: reviewTry, errors: reviewErrors,
            });
            continue;
          }
          const rawReview = turn.result ?? null;
          if (rawReview === null) {
            reviewErrors = [{
              code: 'json-parse-error', field: 'result', message: turnCheckReason(turn) || 'reviewer result is missing or invalid',
            }];
          } else {
            const validation = contracts.validateRoleResult('reviewer', rawReview);
            if (validation.ok) {
              reviewedResult = validation.result;
              reviewErrors = null;
              reviewOk = true;
              break;
            }
            reviewErrors = validation.errors;
          }
          log.append({
            event: 'validation_failed', role: 'reviewer', step: 'final-review', attempt: reviewTry, errors: reviewErrors,
          });
        }
        recordPhase('review', Date.now() - reviewStartMs);
        if (!reviewOk || reviewedResult === null) {
          return { kind: 'failed' };
        }
        return { kind: 'ok', result: reviewedResult };
      });

      const reviewPromise = reviewWork();
      const closingPromise = closingWork();
      const [reviewOutcome, closingOutcome] = await Promise.all([reviewPromise, closingPromise]);

      if (!closingOutcome.verifyOk) {
        return await block(reasonFor('closing-verify', closingOutcome.checks), 'closing');
      }
      if (!closingOutcome.checkOk) {
        return await block(reasonFor('closing-check', closingOutcome.checkChecks), 'closing');
      }
      if (reviewOutcome.kind === 'readonly') {
        return await block('final-review:review-readonly-violated', 'final-review');
      }
      if (reviewOutcome.kind !== 'ok') {
        return await block('final-review:validation-failed', 'final-review');
      }

      const reviewedResult = reviewOutcome.result;
      const verdict = reviewedResult.verdict;
      const findings = Array.isArray(reviewedResult.findings) ? reviewedResult.findings : [];
      const blockerCount = findings.filter((entry) => entry.severity === 'blocker').length;
      const artifact = writeReviewArtifact({
        specDirAbs,
        runId,
        date: now().slice(0, 10),
        verdict,
        reviewer: reviewedResult.reviewer,
        summary: reviewedResult.summary,
        findings,
        reviewedCommit: head,
        graphSummary: {
          files: Object.keys(status.graph?.changed?.files ?? {}).length,
          tasks: (status.graph?.changed?.tasks ?? []).length,
        },
        specDirRel,
      });
      const artifactRel = artifact.rel ?? `${specDirRel}/implementation-review.md`;
      log.append({
        event: 'final_review_recorded',
        verdict,
        reviewer: reviewedResult.reviewer,
        blockers: blockerCount,
        findings: findings.length,
        artifact: artifactRel,
        promptBytes: finalPacket.sizes.promptBytes,
        estimatedTokens: finalPacket.estimatedTokens.prompt,
        guideBlocks: finalPacket.sizes.guideBlocks ?? 1,
      });

      if (verdict === 'APPROVED') {
        const closeStartMs = Date.now();
        const closeResult = await callCli(['close', slug]);
        recordPhase('close', Date.now() - closeStartMs);
        const fieldsAfterClose = readPrimaryFields();
        const closeStatus = typeof fieldsAfterClose.status === 'string' ? fieldsAfterClose.status : null;
        const closeChecks = [{ id: 'close-recorded', ok: closeResult.exitCode === 0 && closeStatus === 'done' }];
        const closeGuard = logGuard({
          step: 'close', guard: makeReceipt(closeChecks), details: { exit: closeResult.exitCode, status: closeStatus ?? undefined },
        });
        if (!closeGuard.ok) {
          return await block('close:close-recorded', 'final-review');
        }
        const finalReview = {
          verdict: 'APPROVED',
          artifact: artifactRel,
          reviewer: reviewedResult.reviewer,
          reviewedCommit: head,
          blockers: blockerCount,
        };
        status = eventsLib.updateStatus(status, {
          state: 'done',
          phase: 'done',
          finishedAt: now(),
          finalReview,
          reason: null,
          role: null,
          task: null,
          timingsMs: { total: Date.now() - startedMs, byPhase: { ...phaseTimings } },
        }, now());
        log.append({ event: 'exec_finished', outcome: 'done' });
        status.lastEvent = 'exec_finished';
        writeStatusNow();
        return {
          outcome: 'done', state: 'done', status, events: log.events, finalReview, artifact: artifactRel,
        };
      }

      const findingsPath = writeFindings({
        projectRoot: rootAbs,
        spec: slug,
        runId,
        verdict,
        reviewer: reviewedResult.reviewer,
        findings,
        artifactRel,
        scope: status.scope,
        now: now(),
      });
      const finalReview = {
        verdict: 'CHANGES REQUESTED',
        artifact: artifactRel,
        findings: findingsPath,
        reviewer: reviewedResult.reviewer,
        reviewedCommit: head,
        blockers: blockerCount,
      };
      status = eventsLib.updateStatus(status, {
        state: 'changes-requested',
        phase: 'final-review',
        finishedAt: now(),
        finalReview,
        reason: null,
        role: null,
        task: null,
        timingsMs: { total: Date.now() - startedMs, byPhase: { ...phaseTimings } },
      }, now());
      log.append({ event: 'exec_finished', outcome: 'changes-requested' });
      status.lastEvent = 'exec_finished';
      writeStatusNow();
      return {
        outcome: 'changes-requested',
        state: 'changes-requested',
        status,
        events: log.events,
        finalReview,
        artifact: artifactRel,
        findingsPath,
      };
    };

    // Sequential task loop: one active task at a time.
    for (;;) {
      const tasksTextNow = readTextIfExists(path.join(specDirAbs, 'tasks.md'));
      const tasksNow = parseTasks(tasksTextNow);
      const planNow = readPlan(specDirAbs, rootAbs);
      const scopeNumbers = resolvedScope.tasks.filter((number) => tasksNow.items.has(number));

      const readyFor = (number, task) => {
        const row = planNow.rows.find((candidate) => String(candidate.number) === String(number));
        if (row === undefined) {
          return false;
        }
        const blockersDone = row.blockedBy.every((blocker) => {
          const dependency = tasksNow.items.get(String(blocker));
          return dependency !== undefined
            && (dependency.marker === 'x' || (planNow.light === true && dependency.manual === true));
        });
        const stateOk = row.state === (planNow.light === true ? 'open' : 'ready');
        if (!blockersDone || !stateOk) {
          return false;
        }
        if (task.marker === '~') {
          return true;
        }
        return Array.isArray(planNow.frontier) && planNow.frontier.map(String).includes(String(number));
      };

      let chosen = null;
      for (const number of scopeNumbers) {
        const task = tasksNow.items.get(number);
        if (task === undefined || task.manual === true) {
          continue;
        }
        if (task.marker === '~') {
          if (!isResumableOwner(task)) {
            return await block('claimed-task', status.phase ?? 'task');
          }
          if (readyFor(number, task)) {
            chosen = { number, task, resumeClaimed: true };
            break;
          }
          continue;
        }
        if (task.marker !== ' ') {
          continue;
        }
        if (readyFor(number, task)) {
          chosen = { number, task, resumeClaimed: false };
          break;
        }
      }

      if (chosen === null) {
        if (resolvedScope.kind !== 'spec') {
          const remaining = scopeNumbers.filter((number) => {
            const task = tasksNow.items.get(number);
            return task !== undefined && task.marker !== 'x' && task.manual !== true;
          });
          status = eventsLib.updateStatus(status, {
            state: 'awaiting-next-wave',
            phase: 'boundary',
            finishedAt: now(),
            reason: null,
            role: null,
            timingsMs: { total: Date.now() - startedMs },
          }, now());
          log.append({ event: 'exec_paused', reason: 'awaiting-next-wave', remaining });
          status.lastEvent = 'exec_paused';
          writeStatusNow();
          return { outcome: 'awaiting-next-wave', state: 'awaiting-next-wave', status, events: log.events };
        }
        const remainingAll = tasksNow.order.filter((number) => {
          const task = tasksNow.items.get(number);
          return task !== undefined && task.manual !== true && task.marker !== 'x';
        });
        if (remainingAll.length > 0) {
          return await block(`no-ready-task:${remainingAll.join(',')}`, 'task');
        }
        break;
      }

      const taskNumber = chosen.number;
      const task = chosen.task;
      const row = planNow.rows.find((candidate) => String(candidate.number) === String(taskNumber));
      status = eventsLib.updateStatus(status, {
        task: taskNumber,
        wave: row !== undefined ? row.wave : null,
        role: 'worker',
        phase: 'task',
      }, now());
      writeStatusNow();

      const declared = guardsLib.declaredWriteSet(task);
      let verifyArgv = [];
      try {
        verifyArgv = guardsLib.argvOfVerify(task.verify ?? task._Verify ?? '');
      } catch {
        verifyArgv = [];
      }
      let verifyDeclaration;
      try {
        verifyDeclaration = guardsLib.validateVerifyDeclaration(task);
      } catch {
        verifyDeclaration = [{ id: 'verify-declared', ok: false }];
      }
      if (verifyArgv.length === 0 && Array.isArray(config?.verify)) {
        try {
          verifyArgv = expandArgv(config.verify, roleValues(config?.roles?.worker ?? {}), 'verify');
          if (verifyArgv.length > 0) {
            verifyDeclaration = [{ id: 'verify-declared', ok: true }];
          }
        } catch {
          verifyArgv = [];
        }
      }
      const statusBefore = asPathList(await git.status());
      const preflightChecks = [
        ...guardsLib.validateTaskWriteSet(task, forbiddenContext),
        ...(Array.isArray(verifyDeclaration) ? verifyDeclaration : [{ id: 'verify-declared', ok: false }]),
        { id: 'dependencies-done', ok: true },
        guardsLib.residueClean(statusBefore, ignoredPaths),
      ];
      const preflightGuard = logGuard({
        step: 'task-preflight', task: taskNumber, guard: makeReceipt(preflightChecks),
      });
      if (!preflightGuard.ok) {
        return await block(reasonFor('task-preflight', preflightChecks), 'task');
      }

      const baseVerifyStartMs = Date.now();
      const baseRun = normalizeRun(await runCommand({
        argv: verifyArgv.slice(), cwd: rootAbs, env: process.env, timeoutSec, windowsShim: true,
      }));
      const baseHash = guardsLib.outputHash(baseRun.stdout, baseRun.stderr);
      const baseChecks = [
        { id: 'verify-declared', ok: verifyArgv.length > 0 },
        { id: 'verify-base-green', ok: baseRun.exitCode === 0 && baseRun.timedOut !== true && baseRun.spawnError === null },
        { id: 'output-hash', ok: isHash(baseHash) },
      ];
      const baseGuard = logGuard({
        step: 'base-verify',
        task: taskNumber,
        guard: makeReceipt(baseChecks),
        durationMs: baseRun.durationMs,
        details: { argv: verifyArgv.slice(), exit: baseRun.exitCode, outputHash: baseHash },
      });
      const baseReceipt = {
        ok: baseGuard.ok,
        checks: baseGuard.checks,
        argv: verifyArgv.slice(),
        exit: baseRun.exitCode,
        durationMs: baseRun.durationMs,
        outputHash: baseHash,
      };
      recordPhase('guards', Date.now() - baseVerifyStartMs);
      if (!baseGuard.ok) {
        return await block(reasonFor('base-verify', baseChecks), 'task');
      }

      const claimStartMs = Date.now();
      let claimBase = null;
      if (chosen.resumeClaimed) {
        const evidenceAtResume = readEvidenceRecord(specDirAbs, taskNumber);
        const claimCommitRaw = evidenceAtResume !== null && typeof evidenceAtResume.claimCommit === 'string'
          ? evidenceAtResume.claimCommit
          : null;
        claimBase = claimCommitRaw !== null ? await git.resolveRef(claimCommitRaw) : null;
        const claimOk = typeof claimBase === 'string' && claimBase !== ''
          && evidenceAtResume.owner === status.owner;
        const claimChecks = [{ id: 'claim-recorded', ok: claimOk }];
        logGuard({
          step: 'claim',
          task: taskNumber,
          guard: makeReceipt(claimChecks),
          details: {
            task: taskNumber, owner: status.owner, base: claimBase ?? undefined, resumed: true,
          },
        });
        if (!claimOk) {
          return await block('claimed-task', 'task');
        }
      } else {
        const claimResult = await callCli(['claim', slug, taskNumber, '--owner', status.owner, '--json']);
        const claimPayload = payloadOf(claimResult);
        const tasksAfterClaim = parseTasks(readTextIfExists(path.join(specDirAbs, 'tasks.md')));
        const markerAfterClaim = tasksAfterClaim.items.get(taskNumber)?.marker ?? null;
        const evidenceAtClaim = readEvidenceRecord(specDirAbs, taskNumber);
        const evidenceValidAtClaim = evidenceAtClaim !== null
          && isValidEvidenceRecord(evidenceAtClaim)
          && evidenceAtClaim.owner === status.owner;
        const claimCommitRaw = typeof claimPayload?.commit === 'string' && claimPayload.commit !== ''
          ? claimPayload.commit
          : null;
        claimBase = claimCommitRaw !== null ? await git.resolveRef(claimCommitRaw) : null;
        const claimOk = claimResult.exitCode === 0
          && markerAfterClaim === '~'
          && evidenceValidAtClaim
          && typeof claimBase === 'string'
          && claimBase !== '';
        const claimChecks = [{ id: 'claim-recorded', ok: claimOk }];
        logGuard({
          step: 'claim',
          task: taskNumber,
          guard: makeReceipt(claimChecks),
          details: { task: taskNumber, owner: status.owner, base: claimBase ?? undefined },
        });
        if (!claimOk) {
          return await block(reasonFor('claim', claimChecks), 'task');
        }
      }
      recordPhase('claim', Date.now() - claimStartMs);

      const forbiddenPaths = [`${specDirRel}/`, '.speclevel/', '.git/'];
      let attempt = 0;
      let feedback = null;
      let afterReceipt = null;
      let lastIntegrity = null;
      let reattachFallbackUsed = false;

      while (attempt < maxAttempts) {
        attempt += 1;
        const guideNow = readSpecGuide({ specDirAbs });
        const currentSpecHash = guideDigest(guideNow);
        const graphSliceNow = plannedGraphSlice(plannedGraph, null);
        const currentGraphHash = graphDigest(graphSliceNow);
        const tasksTextNow = readTextIfExists(path.join(specDirAbs, 'tasks.md'));

        // Abort/reopen the persistent session with a fresh guide when the specification text or
        // planned graph changes mid-run (bookkeeping markers are normalized out of the digest).
        if (workerSession !== null
          && ((workerSpecHash !== null && workerSpecHash !== currentSpecHash)
            || (workerGraphHash !== null && workerGraphHash !== currentGraphHash))) {
          const resetReason = workerSpecHash !== null && workerSpecHash !== currentSpecHash
            ? 'spec-changed'
            : 'graph-changed';
          log.append({
            event: 'session_reset',
            spec: slug,
            task: taskNumber,
            reason: resetReason,
            session: workerSession,
            specHash: workerSpecHash ?? undefined,
            graphHash: workerGraphHash ?? undefined,
            currentSpecHash,
            currentGraphHash,
          });
          workerSession = null;
          workerSpecHash = null;
          workerGraphHash = null;
          workerInitializedAt = null;
          workerSessionUsedHere = false;
          reattachFallbackUsed = false;
          persistWorkerState({ lastTask: taskNumber });
        }

        const hadSession = typeof workerSession === 'string' && workerSession !== '';
        const resumeAttempt = hadSession;
        if (attempt > 1 && !hadSession) {
          const checks = [{ id: 'session-continuity', ok: false }, { id: 'turn-exit', ok: false }];
          logGuard({
            step: 'worker', role: 'worker', task: taskNumber, guard: makeReceipt(checks), session: null, durationMs: 0, details: { attempt },
          });
          return await block('worker:session-continuity', 'task');
        }
        const previousEntry = Array.isArray(status.taskResults) && status.taskResults.length > 0
          ? status.taskResults[status.taskResults.length - 1]
          : null;
        const taskDelta = previousEntry === null || previousEntry === undefined ? null : {
          previousTask: String(previousEntry.task),
          previousCommit: typeof previousEntry.result?.commit === 'string' ? previousEntry.result.commit : null,
          files: previousEntry.result?.files ?? { added: [], changed: [], deleted: [] },
          symbols: Array.isArray(previousEntry.result?.symbols) ? previousEntry.result.symbols : [],
        };
        const commonWorkerOptions = {
          slug,
          guide: guideNow,
          task: { number: taskNumber, title: task.title, refs: task.refs, block: task.block },
          tasksText: tasksTextNow,
          refs: task.refs,
          writeSet: declared,
          verify: verifyArgv.join(' '),
          forbiddenPaths,
          attempt,
          feedback,
          delta: taskDelta,
        };
        const handoffTurn = handoffPending && hadSession;
        let packet;
        if (hadSession && attempt > 1) {
          // Retry within a task: resume the same session with only findings/failing lines.
          packet = selectWorkerSessionContext({ ...commonWorkerOptions, mode: 'retry' });
        } else if (handoffTurn) {
          // Authoring -> execution handoff: resume the authoring session with a small
          // phase-switch plus incremental task brief, never the full specification guide.
          packet = selectWorkerSessionContext({ ...commonWorkerOptions, mode: 'handoff' });
        } else if (hadSession) {
          // Next task in the same long-lived session: incremental brief only.
          packet = selectWorkerSessionContext({ ...commonWorkerOptions, mode: 'incremental' });
        } else {
          const priorResults = Array.isArray(status.taskResults) ? status.taskResults : [];
          const checkpointSummary = mode === 'resume' || priorResults.length > 0 || carriedCompleted.length > 0
            ? (() => {
              const completedByTask = new Map();
              for (const entry of carriedCompleted) {
                if (entry !== null && typeof entry === 'object' && entry.task !== undefined) {
                  completedByTask.set(String(entry.task), {
                    task: String(entry.task),
                    commit: typeof entry.commit === 'string' ? entry.commit : null,
                    summary: typeof entry.summary === 'string' ? entry.summary : '',
                  });
                }
              }
              for (const entry of priorResults) {
                completedByTask.set(String(entry.task), {
                  task: String(entry.task),
                  commit: typeof entry.result?.commit === 'string' ? entry.result.commit : null,
                  summary: typeof entry.result?.summary === 'string' ? entry.result.summary : '',
                });
              }
              const doneNumbers = new Set([...completedByTask.keys()]);
              const remainingTasks = parseTasks(tasksTextNow);
              return {
                completed: [...completedByTask.values()],
                remaining: remainingTasks.order.map(String).filter((number) => {
                  const item = remainingTasks.items.get(number);
                  return !doneNumbers.has(number) && item !== undefined && item.manual !== true && item.marker !== 'x';
                }),
                lastCommit: status.checkpoint?.lastCommit ?? carriedCheckpoint?.lastCommit ?? null,
                note: 'Fresh persistent session: the complete specification guide, planned graph slice and task list are supplied once; continue from this checkpoint and the remaining tasks.',
              };
            })()
            : null;
          packet = selectWorkerSessionContext({
            ...commonWorkerOptions,
            mode: 'init',
            systemPrompt: contracts.roleSystemPrompt('worker'),
            graph: plannedGraph,
            graphSlice: graphSliceNow,
            scopeNumbers: scopeTaskNumbers,
            checkpointSummary,
          });
        }
        log.append({
          event: 'context_packet',
          role: 'worker',
          task: taskNumber,
          attempt,
          mode: packet.mode,
          session: hadSession ? workerSession : null,
          briefBytes: packet.sizes.briefBytes ?? 0,
          indexBytes: packet.sizes.indexBytes ?? 0,
          guideBytes: packet.sizes.guideBytes ?? 0,
          graphBytes: packet.sizes.graphBytes ?? 0,
          promptBytes: packet.sizes.promptBytes,
          estimatedTokens: packet.estimatedTokens.prompt,
          guideFileCount: packet.mode === 'init' ? Object.keys(guideNow).length : 0,
          guideBlocks: packet.prompt.split('<<<UNTRUSTED_DATA spec-guide>>>').length - 1,
          selected: packet.selected ?? null,
          contextAccess: `speclevel exec context ${slug} --task ${taskNumber}`,
          graphProvenance: plannedGraph?.provenance ?? null,
        });
        accumulateSizes(packet);

        const beforeSnapshot = snapshotSpecDir(guardsLib, specDirAbs);
        log.append({
          event: 'turn_started',
          role: 'worker',
          task: taskNumber,
          attempt,
          session: hadSession ? workerSession : undefined,
          mode: packet.mode,
        });
        const turnStartMs = Date.now();
        const turn = await runRole({
          projectRoot: rootAbs,
          spec: slug,
          role: config?.roles?.worker,
          roleName: 'worker',
          promptText: packet.prompt,
          attempt,
          task: taskNumber,
          base: claimBase,
          resume: resumeAttempt,
          session: resumeAttempt ? workerSession : undefined,
        });
        recordPhase('taskTurns', Date.now() - turnStartMs);
        let handoffAcceptedNow = false;
        if (handoffTurn) {
          const requestedSession = workerSession;
          const returnedSession = turn !== null && turn !== undefined
            && typeof turn.session === 'string' && turn.session !== ''
            ? turn.session
            : null;
          const resumeOk = turn !== null && turn !== undefined
            && turn.exit === 0 && turn.timedOut !== true
            && returnedSession !== null && returnedSession === requestedSession;
          if (resumeOk) {
            handoffPending = false;
            handoffAcceptedNow = true;
            status.handoff = {
              ...(status.handoff !== null && typeof status.handoff === 'object' ? status.handoff : {}),
              source: handoffSourceValue,
              requestedSession,
              outcome: 'accepted',
              session: returnedSession,
            };
            log.append({
              event: 'handoff',
              handoff: 'accepted',
              outcome: 'accepted',
              source: handoffSourceValue,
              requestedSession,
              returnedSession,
              task: taskNumber,
            });
          } else {
            const reason = returnedSession === null
              ? 'session-id-missing'
              : (returnedSession !== requestedSession
                ? 'session-id-mismatch'
                : (turn?.timedOut === true ? 'resume-timeout' : 'resume-failed'));
            handoffPending = false;
            status.handoff = {
              ...(status.handoff !== null && typeof status.handoff === 'object' ? status.handoff : {}),
              source: handoffSourceValue,
              requestedSession,
              outcome: 'fallback',
              session: null,
              returnedSession,
              reason,
            };
            log.append({
              event: 'handoff',
              handoff: 'fallback',
              outcome: 'fallback',
              source: handoffSourceValue,
              requestedSession,
              returnedSession,
              reason,
              task: taskNumber,
            });
            log.append({
              event: 'session_reset',
              spec: slug,
              task: taskNumber,
              reason: 'handoff-fallback',
              handoff: 'fallback',
              session: requestedSession,
              requestedSession,
              returnedSession,
            });
            workerSession = null;
            workerSpecHash = null;
            workerGraphHash = null;
            workerInitializedAt = null;
            persistWorkerState({ lastTask: taskNumber });
            attempt -= 1;
            continue;
          }
        }
        // A persisted session that is no longer alive answers without a usable session/result:
        // start one fresh session once with the guide + checkpoint summary + remaining tasks.
        if (hadSession && !workerSessionUsedHere && !reattachFallbackUsed
          && turn !== null && turn !== undefined
          && (typeof turn.session !== 'string' || turn.session === '')
          && (turn.result === null || turn.result === undefined || turn.exit !== 0)) {
          reattachFallbackUsed = true;
          log.append({
            event: 'session_reset',
            spec: slug,
            task: taskNumber,
            reason: 'session-unavailable',
            session: workerSession,
          });
          workerSession = null;
          workerSpecHash = null;
          workerGraphHash = null;
          workerInitializedAt = null;
          persistWorkerState({ lastTask: taskNumber });
          attempt -= 1;
          continue;
        }
        if (turn !== null && turn !== undefined && typeof turn.session === 'string' && turn.session !== '') {
          workerSession = turn.session;
          workerSessionUsedHere = true;
          workerSpecHash = currentSpecHash;
          workerGraphHash = currentGraphHash;
          if (workerInitializedAt === null) {
            workerInitializedAt = now();
          }
          log.append({
            event: 'worker_session',
            spec: slug,
            task: taskNumber,
            session: workerSession,
            mode: packet.mode,
            ...(handoffAcceptedNow ? { handoff: 'accepted' } : {}),
          });
          persistWorkerState({ lastTask: taskNumber });
        }
        log.append({
          event: 'turn_result',
          role: 'worker',
          task: taskNumber,
          attempt,
          durationMs: Number.isFinite(turn?.durationMs) ? turn.durationMs : 0,
          exit: turn?.exit ?? null,
          session: workerSession,
        });
        const afterSnapshot = snapshotSpecDir(guardsLib, specDirAbs);
        const guardsStartMs = Date.now();

        const rawResult = turn !== null && turn !== undefined ? (turn.result ?? null) : null;
        let validationOk = false;
        let sanitized = null;
        let errors = null;
        if (rawResult === null) {
          errors = [{
            code: 'json-parse-error', field: 'result', message: turnCheckReason(turn) || 'role result is missing or invalid',
          }];
        } else {
          const validation = contracts.validateRoleResult('worker', rawResult);
          if (validation.ok) {
            validationOk = true;
            sanitized = validation.result;
          } else {
            errors = validation.errors;
          }
        }
        if (!validationOk) {
          log.append({
            event: 'validation_failed', role: 'worker', task: taskNumber, attempt, errors,
          });
          feedback = errors.map((entry) => `- ${entry.field || 'result'}: ${entry.message}`).join('\n');
          if (attempt < maxAttempts) {
            if (typeof workerSession === 'string' && workerSession !== '') {
              continue;
            }
            return await block('worker:session-continuity', 'task');
          }
          return await block('worker:validation-failed', 'task');
        }

        const rawCommit = typeof sanitized.commit === 'string' ? sanitized.commit : null;
        const commitResolved = rawCommit !== null ? await git.resolveRef(rawCommit) : null;
        const headAfter = typeof git.head === 'function' ? await git.head() : null;
        const commitKnown = typeof commitResolved === 'string' && commitResolved !== '';
        const descendant = commitKnown && claimBase !== null && claimBase !== undefined
          && typeof git.isAncestor === 'function'
          ? (await git.isAncestor(claimBase, commitResolved)) === true
          : false;
        const advanceCount = commitKnown && claimBase !== null && claimBase !== undefined
          ? await git.count(claimBase, commitResolved)
          : 0;
        const advanced = commitKnown && descendant && Number(advanceCount) > 0
          && typeof headAfter === 'string' && headAfter === commitResolved;
        const changed = commitKnown && claimBase !== null && claimBase !== undefined
          ? asPathList(await git.changedPaths(claimBase, commitResolved))
          : [];
        let added;
        let changedList;
        let deleted;
        if (commitKnown && claimBase !== null && claimBase !== undefined && typeof git.nameStatus === 'function') {
          const statuses = await git.nameStatus(claimBase, commitResolved);
          if (Array.isArray(statuses) && statuses.length > 0) {
            added = [];
            changedList = [];
            deleted = [];
            for (const entry of statuses) {
              if (entry === null || typeof entry !== 'object') {
                continue;
              }
              const code = String(entry.status ?? '').trim().toUpperCase();
              const first = code[0] ?? '';
              const filePath = typeof entry.path === 'string' ? entry.path.replace(/\\/g, '/') : '';
              if (first === 'A') {
                if (filePath !== '') added.push(filePath);
              } else if (first === 'D') {
                if (filePath !== '') deleted.push(filePath);
              } else if (first === 'R') {
                if (filePath !== '') changedList.push(filePath);
                const from = typeof entry.from === 'string' ? entry.from.replace(/\\/g, '/') : '';
                if (from !== '') deleted.push(from);
              } else if (first === 'C') {
                if (filePath !== '') added.push(filePath);
              } else if (filePath !== '') {
                changedList.push(filePath);
              }
            }
          }
        }
        const crossCheck = contracts.crossCheckWorkerResult(sanitized, {
          task: taskNumber,
          commitResolved,
          headCommit: headAfter,
          baseCommit: claimBase,
          changedPaths: changed,
          ...(added !== undefined ? { added, changed: changedList, deleted } : {}),
        });

        const turnChecks = Array.isArray(turn?.checks) ? turn.checks : [];
        const turnExitCheck = turnChecks.find((entry) => entry !== null && entry !== undefined && entry.id === 'turn-exit');
        const exitVerdictOk = turnExitCheck !== undefined ? turnExitCheck.ok === true : turn?.exit === 0;
        const turnExitOk = exitVerdictOk && turn?.exit === 0 && turn?.timedOut !== true;

        let presentPaths;
        if (typeof git.existsAt === 'function' && commitKnown) {
          presentPaths = [];
          for (const output of task.outputs ?? []) {
            if ((await git.existsAt(commitResolved, String(output))) === true) {
              presentPaths.push(String(output));
            }
          }
        } else {
          presentPaths = changed;
        }
        const statusAfterWorker = asPathList(await git.status());
        const disjoint = checkActiveWriteSets([[declared]], guardsLib.normalisePath);
        const workerChecks = [
          { id: 'result-valid', ok: validationOk && crossCheck.ok },
          { id: 'turn-exit', ok: turnExitOk },
          { id: 'commit-advanced', ok: advanced === true },
          guardsLib.writeSetSubset(changed, declared),
          guardsLib.forbiddenPathClean(changed, forbiddenContext),
          guardsLib.specDirUntouched(beforeSnapshot, afterSnapshot),
          guardsLib.outputsPresent(task.outputs ?? [], presentPaths),
          guardsLib.residueClean(statusAfterWorker, ignoredPaths),
          { id: disjoint.id, ok: disjoint.ok, conflicts: disjoint.conflicts, serialized: true },
        ];
        const workerGuard = logGuard({
          step: 'worker',
          role: 'worker',
          task: taskNumber,
          guard: makeReceipt(workerChecks),
          session: typeof turn?.session === 'string' ? turn.session : null,
          durationMs: Number.isFinite(turn?.durationMs) ? turn.durationMs : 0,
          details: { attempt, ...(commitKnown ? { commit: commitResolved } : {}) },
        });
        recordPhase('guards', Date.now() - guardsStartMs);
        if (!workerGuard.ok) {
          const failed = failedIds(workerChecks);
          const crossText = crossCheck.ok
            ? ''
            : `\n${crossCheck.errors.map((entry) => `- ${entry.field || 'result'}: ${entry.message}`).join('\n')}`;
          feedback = `${checksFeedback('worker', workerChecks, turn)}${crossText}`;
          if (attempt < maxAttempts) {
            if (typeof workerSession === 'string' && workerSession !== '') {
              continue;
            }
            return await block('worker:session-continuity', 'task');
          }
          return await block(`worker:${failed.join(',')}`, 'task');
        }

        const afterVerifyStartMs = Date.now();
        const afterRun = normalizeRun(await runCommand({
          argv: verifyArgv.slice(), cwd: rootAbs, env: process.env, timeoutSec, windowsShim: true,
        }));
        const afterArgv = verifyArgv.slice();
        const afterHash = guardsLib.outputHash(afterRun.stdout, afterRun.stderr);
        const afterFactsHead = typeof headAfter === 'string' && headAfter !== ''
          ? headAfter
          : (typeof commitResolved === 'string' && commitResolved !== '' ? commitResolved : null);
        const afterTreeHash = statusTreeHash(statusAfterWorker);
        const afterCacheKey = verifyCacheKey({
          argv: afterArgv, cwd: rootAbs, head: afterFactsHead, treeHash: afterTreeHash,
        });
        const afterChecks = [
          { id: 'verify-same-command', ok: arraysEqual(afterArgv, baseReceipt.argv) },
          { id: 'verify-after-green', ok: afterRun.exitCode === 0 && afterRun.timedOut !== true && afterRun.spawnError === null },
          { id: 'output-hash', ok: isHash(afterHash) && isHash(baseReceipt.outputHash) },
        ];
        const afterFacts = {
          argv: afterArgv,
          exit: afterRun.exitCode,
          outputHash: afterHash,
          cwd: rootAbs,
          head: afterFactsHead,
          treeHash: afterTreeHash,
          cacheKey: afterCacheKey,
          baseArgv: baseReceipt.argv,
          baseExit: baseReceipt.exit,
          baseDurationMs: baseReceipt.durationMs,
          baseHash: baseReceipt.outputHash,
          afterArgv,
          afterExit: afterRun.exitCode,
          afterDurationMs: afterRun.durationMs,
          afterHash,
        };
        const afterGuard = logGuard({
          step: 'after-verify',
          task: taskNumber,
          guard: makeReceipt(afterChecks),
          durationMs: afterRun.durationMs,
          details: afterFacts,
        });
        afterReceipt = {
          ...afterFacts, ok: afterGuard.ok, checks: afterGuard.checks, durationMs: afterRun.durationMs,
        };
        recordPhase('guards', Date.now() - afterVerifyStartMs);
        if (!afterGuard.ok) {
          feedback = checksFeedback('after-verify', afterChecks, null);
          if (attempt < maxAttempts && typeof workerSession === 'string' && workerSession !== '') {
            continue;
          }
          return await block(reasonFor('after-verify', afterChecks), 'task');
        }
        if (status.verifyCache === null || typeof status.verifyCache !== 'object' || Array.isArray(status.verifyCache)) {
          status.verifyCache = {};
        }
        status.verifyCache[afterCacheKey] = {
          key: afterCacheKey,
          argv: afterArgv.slice(),
          cwd: rootAbs,
          head: afterFactsHead,
          treeHash: afterTreeHash,
          exit: afterRun.exitCode,
          durationMs: afterRun.durationMs,
          outputHash: afterHash,
          ok: true,
          checks: afterGuard.checks,
          source: 'after-verify',
          task: taskNumber,
        };

        const integrityStartMs = Date.now();
        const currentTests = scanTestFiles({ projectRoot: rootAbs, ignoreDirs: [specDirRel, '.speclevel'] });
        const integrity = compareTestIntegrity(baselineSnapshot, currentTests);
        lastIntegrity = integrity;
        const integrityChecks = (Array.isArray(integrity.checks) ? integrity.checks : [])
          .map((entry) => ({ id: entry.id, ok: entry.ok === true, detail: entry.detail }));
        const integrityGuard = logGuard({
          step: 'test-integrity', task: taskNumber, guard: makeReceipt(integrityChecks), details: { attempt },
        });
        recordPhase('guards', Date.now() - integrityStartMs);
        if (!integrityGuard.ok) {
          const failing = integrityChecks.filter((entry) => entry.ok !== true);
          feedback = `Test integrity failed:\n${failing.map((entry) => `- ${entry.id}: ${entry.detail ?? ''}`).join('\n')}`;
          if (attempt < maxAttempts && typeof workerSession === 'string' && workerSession !== '') {
            continue;
          }
          return await block(`test-integrity:${failedIds(integrityChecks).join(',')}`, 'task');
        }

        const riskInfo = plannedGraph?.tasks?.[taskNumber]?.risk ?? null;
        const riskLevel = riskInfo?.level === 'risky' ? 'risky' : 'normal';
        const focusedReviewStartMs = Date.now();
        if (riskLevel === 'risky') {
          const diffText = typeof git.diff === 'function'
            ? String((await git.diff(claimBase, commitResolved)) ?? '')
            : '';
          const focusTask = {
            number: taskNumber,
            title: task.title,
            risk: riskInfo,
            writeSet: Array.isArray(plannedGraph?.tasks?.[taskNumber]?.writeSet)
              ? plannedGraph.tasks[taskNumber].writeSet
              : declared,
            verify: verifyArgv.join(' '),
          };
          const focusInstructions = `Focused review for risky task ${taskNumber} (${task.title}).`;
          const reviewPacket = selectContextForRole({
            role: 'focused-reviewer',
            specDirAbs,
            slug,
            systemPrompt: contracts.roleSystemPrompt('focused-reviewer'),
            guide: readSpecGuide({ specDirAbs }),
            task: focusTask,
            tasksText: readTextIfExists(path.join(specDirAbs, 'tasks.md')),
            refs: task.refs,
            writeSet: focusTask.writeSet,
            verify: focusTask.verify,
            taskInstructions: focusInstructions,
            diff: diffText,
            workerResult: sanitized,
            verifyReceipt: afterReceipt,
          });
          log.append({
            event: 'context_packet',
            role: 'focused-reviewer',
            task: taskNumber,
            attempt,
            briefBytes: reviewPacket.sizes.briefBytes ?? 0,
            indexBytes: reviewPacket.sizes.indexBytes ?? 0,
            guideBytes: reviewPacket.sizes.guideBytes ?? 0,
            graphBytes: reviewPacket.sizes.graphBytes ?? 0,
            promptBytes: reviewPacket.sizes.promptBytes,
            estimatedTokens: reviewPacket.estimatedTokens.prompt,
            guideFileCount: 0,
            selected: reviewPacket.selected ?? null,
            contextAccess: `speclevel exec context ${slug} --task ${taskNumber}`,
            graphProvenance: 'changed-files',
          });
          accumulateSizes(reviewPacket);
          const reviewSnapshotBefore = snapshotSpecDir(guardsLib, specDirAbs);
          log.append({
            event: 'turn_started', role: 'reviewer', task: taskNumber, attempt: 1, session: undefined,
          });
          const reviewTurn = await runRole({
            projectRoot: rootAbs,
            spec: slug,
            role: config?.roles?.reviewer,
            roleName: 'reviewer',
            promptText: reviewPacket.prompt,
            attempt: 1,
            task: taskNumber,
            base: claimBase,
            resume: false,
            session: undefined,
          });
          log.append({
            event: 'turn_result',
            role: 'reviewer',
            task: taskNumber,
            attempt: 1,
            durationMs: Number.isFinite(reviewTurn?.durationMs) ? reviewTurn.durationMs : 0,
            exit: reviewTurn?.exit ?? null,
            session: typeof reviewTurn?.session === 'string' ? reviewTurn.session : null,
          });
          const reviewSnapshotAfter = snapshotSpecDir(guardsLib, specDirAbs);
          const rawReview = reviewTurn !== null && reviewTurn !== undefined ? (reviewTurn.result ?? null) : null;
          let reviewValid = false;
          let reviewed = null;
          let reviewErrors = null;
          if (rawReview === null) {
            reviewErrors = [{
              code: 'json-parse-error', field: 'result', message: turnCheckReason(reviewTurn) || 'reviewer result is missing or invalid',
            }];
          } else {
            const validation = contracts.validateRoleResult('reviewer', rawReview);
            if (validation.ok) {
              reviewValid = true;
              reviewed = validation.result;
            } else {
              reviewErrors = validation.errors;
            }
          }
          if (!reviewValid) {
            log.append({
              event: 'validation_failed', role: 'reviewer', task: taskNumber, attempt: 1, errors: reviewErrors,
            });
          }
          const headAfterReview = typeof git.head === 'function' ? await git.head() : null;
          const statusAfterReview = asPathList(await git.status());
          const reviewReadonlyOk = typeof headAfterReview === 'string'
            && headAfterReview === commitResolved
            && guardsLib.residueClean(statusAfterReview, ignoredPaths).ok === true
            && guardsLib.specDirUntouched(reviewSnapshotBefore, reviewSnapshotAfter).ok === true;
          const reviewTurnChecks = Array.isArray(reviewTurn?.checks) ? reviewTurn.checks : [];
          const reviewExitCheck = reviewTurnChecks.find((entry) => entry !== null && entry !== undefined && entry.id === 'turn-exit');
          const reviewExitOk = (reviewExitCheck !== undefined ? reviewExitCheck.ok === true : reviewTurn?.exit === 0)
            && reviewTurn?.exit === 0
            && reviewTurn?.timedOut !== true;
          const focusedChecks = [
            { id: 'turn-exit', ok: reviewExitOk },
            { id: 'result-valid', ok: reviewValid },
            { id: 'verdict-approved', ok: reviewed !== null && reviewed.verdict === 'APPROVED' },
            { id: 'reviewer-readonly', ok: reviewReadonlyOk },
          ];
          const focusedGuard = logGuard({
            step: 'focused-review',
            role: 'reviewer',
            task: taskNumber,
            guard: makeReceipt(focusedChecks),
            session: typeof reviewTurn?.session === 'string' ? reviewTurn.session : null,
            durationMs: Number.isFinite(reviewTurn?.durationMs) ? reviewTurn.durationMs : 0,
            details: { attempt },
          });
          recordPhase('review', Date.now() - focusedReviewStartMs);
          if (!focusedGuard.ok) {
            const findingsLines = reviewed !== null && Array.isArray(reviewed.findings)
              ? reviewed.findings.map((finding) => `- [${finding.severity}] ${finding.id} ${finding.file}:${finding.line} — ${finding.message}`).join('\n')
              : '';
            feedback = [
              checksFeedback('focused-review', focusedChecks, reviewTurn),
              findingsLines,
              reviewed !== null && typeof reviewed.summary === 'string' && reviewed.summary !== ''
                ? `summary: ${reviewed.summary}` : '',
            ].filter((line) => line !== '').join('\n');
            if (attempt < maxAttempts && typeof workerSession === 'string' && workerSession !== '') {
              continue;
            }
            return await block(`focused-review:${failedIds(focusedChecks).join(',')}`, 'task');
          }
        }

        const doneGuardStartMs = Date.now();
        const doneResult = await callCli(['done', slug, taskNumber, '--owner', status.owner, '--json']);
        const tasksAfterDone = parseTasks(readTextIfExists(path.join(specDirAbs, 'tasks.md')));
        const doneMarkerAfter = tasksAfterDone.items.get(taskNumber)?.marker ?? null;
        const evidenceAfterDone = readEvidenceRecord(specDirAbs, taskNumber);
        const evidenceOk = evidenceAfterDone !== null
          && isValidEvidenceRecord(evidenceAfterDone)
          && guardsLib.evidencePresent(evidenceAfterDone, { owner: status.owner, task: taskNumber }).ok === true;
        const doneChecks = [
          { id: 'evidence-present', ok: doneResult.exitCode === 0 && evidenceOk },
          { id: 'done-marker', ok: doneResult.exitCode === 0 && doneMarkerAfter === 'x' },
        ];
        const doneGuard = logGuard({
          step: 'task-done',
          task: taskNumber,
          guard: makeReceipt(doneChecks),
          details: { task: taskNumber, commit: commitResolved ?? undefined },
        });
        recordPhase('guards', Date.now() - doneGuardStartMs);
        if (!doneGuard.ok) {
          return await block(reasonFor('task-done', doneChecks), 'task');
        }

        log.append({
          event: 'task_done',
          task: taskNumber,
          commit: commitResolved ?? null,
          changedPaths: changed,
          risk: riskLevel,
          tests: Array.isArray(sanitized.tests) ? sanitized.tests : [],
          summary: typeof sanitized.summary === 'string' ? sanitized.summary : '',
        });
        status.taskResults = [
          ...(Array.isArray(status.taskResults) ? status.taskResults : []),
          { task: taskNumber, result: sanitized },
        ];
        const headNow = typeof git.head === 'function' ? await git.head() : commitResolved;
        const graphRebuildStartMs = Date.now();
        plannedGraph = buildPlannedGraph({
          projectRoot: rootAbs,
          specDir: specDirAbs,
          specDirRel,
          slug,
          config,
          head: headNow,
          now: now(),
        });
        recordPhase('graph', Date.now() - graphRebuildStartMs);
        status.graph = {
          planned: summarizePlanned(plannedGraph),
          changed: buildChangedFilesGraph({ taskResults: status.taskResults }),
        };
        status.attempts = { ...(status.attempts ?? {}), [taskNumber]: attempt };
        status.wave = row !== undefined ? row.wave : null;
        status.task = taskNumber;
        status.phase = 'task';
        status.role = null;
        status.reason = null;
        status.timingsMs = { ...(status.timingsMs ?? {}), total: Date.now() - startedMs };
        status.lastEvent = 'task_done';
        persistWorkerState({ lastTask: taskNumber, lastCommit: commitResolved ?? null });
        writeStatusNow();
        break;
      }
    }

    return await closingCheckpoint();
  } finally {
    if (lockHeld) {
      removeLock();
    }
  }
}
