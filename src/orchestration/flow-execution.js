// The flow execution engine: the task loop (preflight, base verify, claim, worker turn with
// receipts, after verify, task check, read-only task review, `done` by the script) and the closing
// (`closing-verify`, full check, `close`). Every step is decided by a receipt; the engine never
// stashes, resets, commits or cleans the worker's tree and never calls `ship`.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { parseBrief } from '../checker/brief.js';
import { primaryArtifact } from '../checker/discover.js';
import { closeCheckFindings } from '../checker/index.js';
import { buildTaskBundle } from '../commands/context.js';
import { listProjectFiles } from '../execution/file-scan.js';
import { isTestFile as isTestFilePath } from '../execution/test-integrity.js';
import { readPlan } from '../commands/next.js';
import { renderBundle, selectCommands } from '../context.js';
import { isValid as isValidEvidenceRecord } from '../evidence.js';
import { parseFrontmatter } from '../frontmatter.js';
import {
  changedBetween, countCommitsBetween, dirtyPaths, isAncestor as gitIsAncestor, resolveRef as gitResolveRef,
} from '../git.js';
import { parseTasks } from '../markers.js';
import { createTree } from '../tree.js';
import { expandArgv, splitCommandString } from './config.js';
import { createEventLog, transition } from './flow-events.js';
import { taskReviewPrompt, workerPrompt } from './flow-prompts.js';
import { runRoleTurn } from './flow-roles.js';
import { roleValues, runCommand as defaultRunCommand } from './runner.js';
import * as defaultGuards from './guards.js';

const HEX_HASH = /^[0-9a-f]{64}$/;

function isHash(value) {
  return typeof value === 'string' && HEX_HASH.test(value);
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

function asPathList(value) {
  return Array.isArray(value) ? value.map((entry) => String(entry)) : [];
}

function arraysEqual(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
    return false;
  }
  return left.every((entry, index) => entry === right[index]);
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

function checkFacts(result) {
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
  return {
    critical: Number.isInteger(summary.critical) ? summary.critical : null,
    warn: Number.isInteger(summary.warn) ? summary.warn : null,
    findings,
    criticalFindings: findings.filter((finding) => finding.severity === 'critical'),
  };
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

function onlyReviewMdDiffers(before, after) {
  const left = before ?? {};
  const right = after ?? {};
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (left[key] !== right[key] && key !== 'review.md') {
      return false;
    }
  }
  return true;
}

function highestRoundNumber(text) {
  let max = 0;
  let fence = null;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch !== null) {
      const marker = fenceMatch[1][0];
      if (fence === null) {
        fence = marker;
      } else if (fence === marker) {
        fence = null;
      }
      continue;
    }
    if (fence !== null) {
      continue;
    }
    const heading = /^##\s+Round\s+(\d+)\b/.exec(line);
    if (heading !== null) {
      max = Math.max(max, Number(heading[1]));
    }
  }
  return max;
}

function roundBlock(text, number) {
  const lines = String(text ?? '').split(/\r?\n/);
  const out = [];
  let capturing = false;
  let fence = null;
  for (const line of lines) {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch !== null) {
      const marker = fenceMatch[1][0];
      if (fence === null) {
        fence = marker;
      } else if (fence === marker) {
        fence = null;
      }
      if (capturing) {
        out.push(line);
      }
      continue;
    }
    if (fence === null) {
      const heading = /^##\s+Round\s+(\d+)\b/.exec(line);
      if (heading !== null) {
        if (capturing) {
          break;
        }
        if (Number(heading[1]) === number) {
          capturing = true;
          out.push(line);
        }
        continue;
      }
      if (capturing && /^##(?:\s|$)/.test(line)) {
        break;
      }
    }
    if (capturing) {
      out.push(line);
    }
  }
  return out.join('\n').trim();
}

function lastApprovedRoundText(guardsLib, reviewText) {
  if (String(reviewText ?? '').trim() === '') {
    return '';
  }
  const parsed = guardsLib.parseFlowRounds(reviewText);
  const approved = parsed.rounds.filter((round) => round.verdict === 'APPROVED' && round.blockers === 0);
  if (approved.length === 0) {
    return '';
  }
  const last = approved.reduce((winner, round) => (round.number > winner.number ? round : winner));
  return roundBlock(reviewText, last.number);
}

function sectionBody(payload, key) {
  const sections = Array.isArray(payload?.sections) ? payload.sections : [];
  const section = sections.find((entry) => entry !== null && entry !== undefined && entry.key === key);
  return section === undefined ? '' : String(section.body ?? '');
}

function taskBlockText(tasksText, task) {
  if (task?.block === undefined || task.block === null) {
    return '';
  }
  const lines = String(tasksText ?? '').split(/\r?\n/);
  return lines.slice(task.block.start - 1, task.block.end).join('\n').trim();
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

// Default read-only git probe. `existsAt` is the `outputs-present` probe: `git cat-file -e
// <commit>:<path>`; `diff` is `git diff <base>..<commit>` for the task review prompt.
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
  };
}

export async function runExecutionEngine(options = {}) {
  const opts = options !== null && typeof options === 'object' ? options : {};
  const { slug, runId, config } = opts;
  const rootAbs = path.resolve(String(opts.root ?? '.'));
  const specDirRaw = String(opts.specDir ?? '');
  const specDirAbs = path.isAbsolute(specDirRaw) ? specDirRaw : path.resolve(rootAbs, specDirRaw);
  const specDirRel = toRepoRel(rootAbs, specDirAbs);
  const configRel = toRepoRel(rootAbs, opts.orchestrationPath ?? '.speclevel/orchestration.json');
  const guardsLib = opts.guards ?? defaultGuards;
  const runRole = opts.runRole ?? runRoleTurn;
  const runCommand = opts.runCommand ?? defaultRunCommand;
  const git = opts.git ?? createDefaultGitProbe(rootAbs);
  const log = opts.events ?? createEventLog({ projectRoot: rootAbs, runId });
  const cli = opts.cli;
  const owner = `flow-${runId}`;
  const maxAttempts = Number.isInteger(config?.flow?.maxAttempts) && config.flow.maxAttempts >= 1
    ? config.flow.maxAttempts
    : 3;
  const warnPolicy = config?.flow?.warnings === 'block' ? 'block' : 'record';
  const timeoutSec = Number.isFinite(config?.roles?.worker?.timeoutSec) && config.roles.worker.timeoutSec > 0
    ? config.roles.worker.timeoutSec
    : 1800;
  const ignoredPaths = guardsLib.ignoredPathsFor({
    specDir: specDirRel,
    configPath: configRel,
    stateDir: '.speclevel',
  });
  const forbiddenContext = { specDir: specDirRel, stateDir: '.speclevel', gitDir: '.git' };

  const blocked = (reason) => ({ outcome: 'blocked', reason });
  const callCli = async (args) => {
    const result = typeof cli === 'function' ? await cli(args) : null;
    return result !== null && typeof result === 'object' ? result : {};
  };
  const makeReceipt = (checks) => ({
    ok: Array.isArray(checks) && checks.length > 0
      && checks.every((entry) => entry !== null && typeof entry === 'object' && entry.ok === true),
    checks: Array.isArray(checks) ? checks : [],
  });
  const failedIds = (checks) => (Array.isArray(checks) ? checks : [])
    .filter((entry) => entry === null || entry === undefined || entry.ok !== true)
    .map((entry) => (entry && entry.id) || 'receipt-missing');
  const reasonFor = (step, checks) => `${step}:${failedIds(checks).join(',')}`;
  const logGuard = ({ step, role, task, guard, session, durationMs, details } = {}) => {
    const base = guard !== null && guard !== undefined && typeof guard === 'object' && Array.isArray(guard.checks)
      ? guard
      : null;
    const checks = base === null ? [{ id: 'receipt-missing', ok: false }] : base.checks;
    const ok = base !== null && base.ok === true && checks.length > 0
      && checks.every((entry) => entry !== null && typeof entry === 'object' && entry.ok === true);
    log.append({
      event: 'guard', step, role, task, ok, checks, session, durationMs, ...(details ?? {}),
    });
    return { ...(base ?? {}), ok, checks };
  };

  const readTasksText = () => readTextIfExists(path.join(specDirAbs, 'tasks.md'));
  const readReviewText = () => readTextIfExists(path.join(specDirAbs, 'review.md'));
  const readGrillText = () => readTextIfExists(path.join(specDirAbs, 'grill.md'));
  const readSpecGuide = () => {
    const guide = {};
    const walk = (dir, prefix) => {
      let entries = [];
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
        if (entry.isDirectory()) {
          walk(path.join(dir, entry.name), rel);
        } else if (entry.isFile() && entry.name.endsWith('.md')) {
          guide[rel] = readTextIfExists(path.join(dir, entry.name));
        }
      }
    };
    walk(specDirAbs, '');
    return guide;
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
      declared = selectCommands(readTasksText(), 'Verification');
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

  // Entry refusal: a task claimed by someone else stops the run before anything else happens.
  const initialTasks = parseTasks(readTasksText());
  if ([...initialTasks.items.values()].some((task) => task.marker === '~')) {
    return blocked('claimed-task');
  }

  const initialFields = readPrimaryFields();
  if (initialFields.status === 'approved') {
    const branchWanted = typeof opts.branch === 'string' && opts.branch.trim() !== ''
      ? opts.branch.trim()
      : `feature/${slug}`;
    const startResult = await callCli(['start', slug, '--branch', branchWanted]);
    const afterFields = readPrimaryFields();
    const statusAfter = typeof afterFields.status === 'string' ? afterFields.status : null;
    const branchAfter = typeof afterFields.branch === 'string' ? afterFields.branch.trim() : '';
    const startGuard = logGuard({
      step: 'start',
      guard: makeReceipt([{
        id: 'start-recorded',
        ok: startResult.exitCode === 0 && statusAfter === 'in-progress' && branchAfter !== '',
      }]),
      details: { status: statusAfter ?? undefined, branch: branchAfter || undefined },
    });
    if (!startGuard.ok) {
      return blocked(reasonFor('start', startGuard.checks));
    }
  }

  while (true) {
    const tasksText = readTasksText();
    const tasks = parseTasks(tasksText);
    if ([...tasks.items.values()].some((task) => task.marker === '~')) {
      return blocked('claimed-task');
    }
    const plan = readPlan(specDirAbs, rootAbs);
    const nextNumber = plan.next === null || plan.next === undefined ? null : String(plan.next);
    if (nextNumber === null) {
      const openAll = plan.rows.filter((row) => {
        const entry = tasks.items.get(String(row.number));
        return entry !== undefined && entry.marker === ' ';
      });
      if (openAll.length === 0) {
        break;
      }
      const firstOpen = tasks.items.get(String(openAll[0].number));
      if (firstOpen !== undefined && firstOpen.manual === true) {
        return blocked('manual-task');
      }
      return blocked(`no-ready-task:${openAll.map((row) => String(row.number)).join(',')}`);
    }
    const taskNumber = nextNumber;
    const task = tasks.items.get(taskNumber);
    if (task === undefined) {
      return blocked(`no-ready-task:${taskNumber}`);
    }
    if (task.manual === true) {
      return blocked('manual-task');
    }

    const row = plan.rows.find((candidate) => String(candidate.number) === taskNumber);
    const blockersDone = row !== undefined && row.blockedBy.every((blocker) => {
      const dependency = tasks.items.get(String(blocker));
      return dependency !== undefined
        && (dependency.marker === 'x' || (plan.light === true && dependency.manual === true));
    });
    const ready = row !== undefined
      && row.state === (plan.light === true ? 'open' : 'ready')
      && Array.isArray(plan.frontier)
      && plan.frontier.map(String).includes(taskNumber);
    const dependenciesOk = blockersDone && ready;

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
    const statusBefore = asPathList(await git.status());
    const preflightChecks = [
      ...guardsLib.validateTaskWriteSet(task, forbiddenContext),
      ...(Array.isArray(verifyDeclaration) ? verifyDeclaration : [{ id: 'verify-declared', ok: false }]),
      { id: 'dependencies-done', ok: dependenciesOk },
      guardsLib.residueClean(statusBefore, ignoredPaths),
    ];
    const preflightGuard = logGuard({ step: 'task-preflight', task: taskNumber, guard: makeReceipt(preflightChecks) });
    if (!preflightGuard.ok) {
      return blocked(reasonFor('task-preflight', preflightGuard.checks));
    }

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
    if (!baseGuard.ok) {
      return blocked(reasonFor('base-verify', baseGuard.checks));
    }

    const claimResult = await callCli(['claim', slug, taskNumber, '--owner', owner, '--json']);
    const claimPayload = payloadOf(claimResult);
    const tasksAfterClaim = parseTasks(readTasksText());
    const markerAfterClaim = tasksAfterClaim.items.get(taskNumber)?.marker ?? null;
    const evidenceAtClaim = readEvidenceRecord(specDirAbs, taskNumber);
    const evidenceValidAtClaim = evidenceAtClaim !== null
      && isValidEvidenceRecord(evidenceAtClaim)
      && evidenceAtClaim.owner === owner;
    const claimCommitRaw = typeof claimPayload?.commit === 'string' && claimPayload.commit !== ''
      ? claimPayload.commit
      : null;
    const claimBase = claimCommitRaw !== null ? await git.resolveRef(claimCommitRaw) : null;
    const claimOk = claimResult.exitCode === 0
      && markerAfterClaim === '~'
      && evidenceValidAtClaim
      && typeof claimBase === 'string'
      && claimBase !== '';
    const claimGuard = makeReceipt([{ id: 'claim-recorded', ok: claimOk }]);
    const claimTransition = transition(log, {
      step: 'claim',
      task: taskNumber,
      guard: claimGuard,
      event: 'task_claimed',
      details: { task: taskNumber, owner, base: claimBase ?? undefined, claimCommit: claimBase ?? undefined },
    });
    if (!claimTransition.ok) {
      return blocked(reasonFor('claim', claimGuard.checks));
    }

    const tree = createTree(rootAbs);
    const bundlePayload = buildTaskBundle({
      projectRoot: rootAbs, tree, specDir: specDirRel, spec: slug, taskNumber,
    });
    const renderedBundle = renderBundle(bundlePayload);
    const requirementsBody = sectionBody(bundlePayload, 'requirements');
    const contractsBody = sectionBody(bundlePayload, 'contracts');
    const grillText = readGrillText();
    const specGuide = readSpecGuide();
    const forbiddenPaths = [`${specDirRel}/`, '.speclevel/', '.git/'];
    const baselineTestFiles = (() => {
      try {
        return listProjectFiles({
          projectRoot: rootAbs, maxFiles: 5000, filter: (rel) => isTestFilePath(rel),
        });
      } catch {
        return declared.filter(isTestFilePath);
      }
    })();

    let attempt = 0;
    let workerSession = null;
    let feedback = null;

    while (true) {
      attempt += 1;
      const beforeSnapshot = snapshotSpecDir(guardsLib, specDirAbs);
      const lastApproved = lastApprovedRoundText(guardsLib, readReviewText());
      let prompt = workerPrompt({
        spec: slug,
        task: taskNumber,
        attempt,
        base: claimBase,
        bundle: renderedBundle,
        grillText,
        lastApprovedRound: lastApproved,
        writeSet: declared,
        verify: task.verify ?? '',
        forbiddenPaths,
        specGuide,
        baselineTestFiles,
      });
      if (typeof feedback === 'string' && feedback !== '') {
        prompt = `${prompt}\n## Previous attempt findings\n\n${feedback}\n`;
      }
      const resume = attempt > 1;
      let turn;
      if (resume && (typeof workerSession !== 'string' || workerSession === '')) {
        const checks = [
          { id: 'session-continuity', ok: false },
          { id: 'turn-exit', ok: false },
        ];
        logGuard({ step: 'worker', role: 'worker', task: taskNumber, guard: makeReceipt(checks), session: null, durationMs: 0 });
        return blocked('worker:session-continuity');
      }
      turn = await runRole({
        projectRoot: rootAbs,
        spec: slug,
        role: config?.roles?.worker,
        roleName: 'worker',
        promptText: prompt,
        attempt,
        task: taskNumber,
        base: claimBase,
        resume,
        session: resume ? workerSession : undefined,
      });
      if (turn !== null && turn !== undefined && typeof turn.session === 'string' && turn.session !== '') {
        workerSession = turn.session;
      }

      const afterSnapshot = snapshotSpecDir(guardsLib, specDirAbs);
      const turnChecks = Array.isArray(turn?.checks) ? turn.checks : [];
      const turnExitCheck = turnChecks.find((entry) => entry !== null && entry !== undefined && entry.id === 'turn-exit');
      const resultValid = turn !== null && turn !== undefined
        && turn.result !== null && turn.result !== undefined
        && guardsLib.validateWorkerResult(turn.result);
      const exitOk = turnExitCheck !== undefined ? turnExitCheck.ok === true : turn?.exit === 0;
      const turnExitOk = exitOk && turn?.exit === 0 && turn?.timedOut !== true && resultValid === true;
      const workerChecks = [{ id: 'turn-exit', ok: turnExitOk }];
      if (resume) {
        const scCheck = turnChecks.find((entry) => entry !== null && entry !== undefined && entry.id === 'session-continuity');
        const scOk = scCheck !== undefined
          ? scCheck.ok === true
          : (typeof workerSession === 'string' && workerSession !== '');
        workerChecks.push({ id: 'session-continuity', ok: scOk });
      }
      workerChecks.push(guardsLib.specDirUntouched(beforeSnapshot, afterSnapshot));

      const rawCommit = typeof turn?.result?.commit === 'string' ? turn.result.commit : null;
      const commitResolved = rawCommit !== null ? await git.resolveRef(rawCommit) : null;
      const headAfterWorker = await git.head();
      const descendant = claimBase !== null && claimBase !== undefined && typeof commitResolved === 'string'
        ? (typeof git.isAncestor === 'function' ? (await git.isAncestor(claimBase, commitResolved)) === true : true)
        : false;
      const advanceCount = claimBase !== null && claimBase !== undefined && typeof commitResolved === 'string'
        ? await git.count(claimBase, commitResolved)
        : 0;
      const commitAdvancedOk = typeof commitResolved === 'string' && commitResolved !== ''
        && descendant === true
        && Number(advanceCount) > 0
        && typeof headAfterWorker === 'string'
        && headAfterWorker === commitResolved;
      workerChecks.push({ id: 'commit-advanced', ok: commitAdvancedOk });

      const changed = typeof commitResolved === 'string' && claimBase !== null && claimBase !== undefined
        ? asPathList(await git.changedPaths(claimBase, commitResolved))
        : [];
      workerChecks.push(guardsLib.writeSetSubset(changed, declared));
      workerChecks.push(guardsLib.forbiddenPathClean(changed, forbiddenContext));

      let presentPaths;
      if (typeof git.existsAt === 'function' && typeof commitResolved === 'string') {
        presentPaths = [];
        for (const output of task.outputs ?? []) {
          if ((await git.existsAt(commitResolved, String(output))) === true) {
            presentPaths.push(String(output));
          }
        }
      } else {
        presentPaths = changed;
      }
      workerChecks.push(guardsLib.outputsPresent(task.outputs ?? [], presentPaths));
      const statusAfterWorker = asPathList(await git.status());
      workerChecks.push(guardsLib.residueClean(statusAfterWorker, ignoredPaths));

      const workerGuard = logGuard({
        step: 'worker',
        role: 'worker',
        task: taskNumber,
        guard: makeReceipt(workerChecks),
        session: typeof turn?.session === 'string' ? turn.session : null,
        durationMs: Number.isFinite(turn?.durationMs) ? turn.durationMs : 0,
        details: {
          attempt,
          ...(typeof commitResolved === 'string' && commitResolved !== '' ? { commit: commitResolved } : {}),
        },
      });
      if (!workerGuard.ok) {
        if (attempt >= maxAttempts) {
          return blocked(reasonFor('worker', workerChecks));
        }
        feedback = checksFeedback('worker', workerChecks, turn);
        continue;
      }

      const afterRun = normalizeRun(await runCommand({
        argv: verifyArgv.slice(), cwd: rootAbs, env: process.env, timeoutSec, windowsShim: true,
      }));
      const afterArgv = verifyArgv.slice();
      const afterHash = guardsLib.outputHash(afterRun.stdout, afterRun.stderr);
      const afterChecks = [
        { id: 'verify-same-command', ok: arraysEqual(afterArgv, baseReceipt.argv) },
        { id: 'verify-after-green', ok: afterRun.exitCode === 0 && afterRun.timedOut !== true && afterRun.spawnError === null },
        { id: 'output-hash', ok: isHash(afterHash) && isHash(baseReceipt.outputHash) },
      ];
      const afterFacts = {
        argv: afterArgv,
        exit: afterRun.exitCode,
        outputHash: afterHash,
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
      const afterReceipt = { ...afterFacts, ok: afterGuard.ok, checks: afterGuard.checks, durationMs: afterRun.durationMs };
      if (!afterGuard.ok) {
        return blocked(reasonFor('after-verify', afterGuard.checks));
      }

      const checkResult = await callCli(['check', slug, '--json']);
      const facts = checkFacts(checkResult);
      const taskCheckChecks = [
        { id: 'check-exit-zero', ok: checkResult.exitCode === 0 },
        { id: 'critical-zero', ok: facts.critical === 0 },
        guardsLib.warningsPolicy(facts.warn, warnPolicy),
      ];
      const taskCheckGuard = logGuard({
        step: 'task-check',
        task: taskNumber,
        guard: makeReceipt(taskCheckChecks),
        details: { exit: checkResult.exitCode, critical: facts.critical, warnings: facts.warn },
      });
      const taskCheckReceipt = {
        ...taskCheckGuard,
        exit: checkResult.exitCode,
        critical: facts.critical,
        warnings: facts.warn,
      };
      if (!taskCheckGuard.ok) {
        return blocked(reasonFor('task-check', taskCheckChecks));
      }

      const reviewBeforeText = readReviewText();
      const beforeRoundNumber = highestRoundNumber(reviewBeforeText);
      const snapshotBeforeReview = snapshotSpecDir(guardsLib, specDirAbs);
      const diffText = typeof git.diff === 'function' && typeof commitResolved === 'string' && claimBase !== null
        ? String((await git.diff(claimBase, commitResolved)) ?? '')
        : '';
      const reviewPrompt = taskReviewPrompt({
        slug,
        task: taskNumber,
        base: claimBase,
        taskBlock: taskBlockText(tasksText, task),
        requirements: requirementsBody,
        contracts: contractsBody === '' ? '' : [{ path: 'contracts', text: contractsBody }],
        diff: diffText,
        verifyReceipt: afterReceipt,
        checkReceipt: taskCheckReceipt,
        roundCount: beforeRoundNumber,
        specGuide,
      });
      let reviewGuard;
      let reviewTurn;
      let reviewChecks;
      let addedRound;
      let reviewAfterText;
      for (let reviewTry = 1; reviewTry <= maxAttempts; reviewTry += 1) {
        reviewTurn = await runRole({
          projectRoot: rootAbs,
          spec: slug,
          role: config?.roles?.reviewer,
          roleName: 'reviewer',
          promptText: reviewPrompt,
          attempt: beforeRoundNumber + 1,
          task: taskNumber,
          base: claimBase,
          resume: false,
          session: undefined,
        });
        const reviewTurnChecks = Array.isArray(reviewTurn?.checks) ? reviewTurn.checks : [];
        const reviewTurnExitCheck = reviewTurnChecks.find((entry) => entry !== null && entry !== undefined && entry.id === 'turn-exit');
        const reviewResultValid = reviewTurn !== null && reviewTurn !== undefined
          && reviewTurn.result !== null && reviewTurn.result !== undefined
          && guardsLib.validateReviewerResult(reviewTurn.result);
        const reviewExitOk = reviewTurnExitCheck !== undefined ? reviewTurnExitCheck.ok === true : reviewTurn?.exit === 0;
        const reviewTurnOk = reviewExitOk && reviewTurn?.exit === 0 && reviewTurn?.timedOut !== true && reviewResultValid === true;

        const headAfterReview = await git.head();
        const statusAfterReview = asPathList(await git.status());
        const reviewResidueOk = guardsLib.residueClean(statusAfterReview, ignoredPaths).ok === true;
        const snapshotAfterReview = snapshotSpecDir(guardsLib, specDirAbs);
        const readonlyOk = typeof headAfterReview === 'string'
          && headAfterReview === commitResolved
          && reviewResidueOk
          && onlyReviewMdDiffers(snapshotBeforeReview, snapshotAfterReview);
        reviewAfterText = readReviewText();
        const appendedCheck = guardsLib.reviewRoundAppended(beforeRoundNumber, reviewAfterText, {
          kind: 'gate', task: taskNumber, base: claimBase,
        });
        const parsedRoundsAfter = guardsLib.parseFlowRounds(reviewAfterText);
        addedRound = parsedRoundsAfter.rounds.find((entry) => entry.number === beforeRoundNumber + 1) ?? null;
        const resultMatchCheck = guardsLib.reviewResultMatch(addedRound, reviewTurn?.result ?? null);
        const approvedCheck = guardsLib.reviewApproved(addedRound);
        const distinctCheck = guardsLib.reviewerDistinct(
          reviewTurn?.result?.reviewer,
          workerSession ? [workerSession] : [],
        );
        reviewChecks = [
          { id: 'turn-exit', ok: reviewTurnOk },
          { id: 'reviewer-readonly', ok: readonlyOk },
          appendedCheck,
          resultMatchCheck,
          approvedCheck,
          distinctCheck,
        ];
        const reviewDurationMs = Number.isFinite(reviewTurn?.durationMs) ? reviewTurn.durationMs : 0;
        const reviewSession = typeof reviewTurn?.session === 'string' ? reviewTurn.session : null;
        reviewGuard = logGuard({
          step: 'task-review',
          role: 'reviewer',
          task: taskNumber,
          guard: makeReceipt(reviewChecks),
          session: reviewSession,
          durationMs: reviewDurationMs,
          details: {
            round: beforeRoundNumber + 1,
            attempt: reviewTry,
            ...(typeof commitResolved === 'string' && commitResolved !== '' ? { commit: commitResolved } : {}),
          },
        });
        log.append({
          event: 'turn_result',
          step: 'task-review',
          role: 'reviewer',
          task: taskNumber,
          attempt: reviewTry,
          round: beforeRoundNumber + 1,
          exit: reviewTurn?.exit ?? null,
          durationMs: reviewDurationMs,
          session: reviewSession,
          summary: reviewTurn?.result?.summary,
        });
        if (reviewTurnOk !== true && addedRound === null) {
          if (reviewTry < maxAttempts) {
            continue;
          }
          return blocked('task-review:turn-exit');
        }
        break;
      }
      if (!reviewGuard.ok) {
        if (attempt >= maxAttempts) {
          return blocked(reasonFor('task-review', reviewChecks));
        }
        const blockText = addedRound !== null ? roundBlock(reviewAfterText, addedRound.number) : '';
        feedback = blockText !== ''
          ? `Task review rejected the attempt with this round:\n\n${blockText}`
          : checksFeedback('task-review', reviewChecks, reviewTurn);
        continue;
      }

      const doneResult = await callCli(['done', slug, taskNumber, '--owner', owner, '--json']);
      const donePayload = payloadOf(doneResult);
      const tasksAfterDone = parseTasks(readTasksText());
      const doneMarkerOk = tasksAfterDone.items.get(taskNumber)?.marker === 'x';
      const evidenceAfterDone = readEvidenceRecord(specDirAbs, taskNumber);
      let evidenceOk = false;
      if (evidenceAfterDone !== null && isValidEvidenceRecord(evidenceAfterDone)) {
        evidenceOk = guardsLib.evidencePresent(evidenceAfterDone, { owner, task: taskNumber }).ok === true;
      }
      const doneExitOk = doneResult.exitCode === 0;
      const doneChecks = [
        { id: 'evidence-present', ok: doneExitOk && evidenceOk },
        { id: 'done-marker', ok: doneExitOk && doneMarkerOk },
      ];
      const doneTransition = transition(log, {
        step: 'task-done',
        task: taskNumber,
        guard: makeReceipt(doneChecks),
        event: 'task_done',
        details: {
          task: taskNumber,
          commit: commitResolved ?? undefined,
          doneCommit: typeof donePayload?.commit === 'string' ? donePayload.commit : undefined,
        },
      });
      if (!doneTransition.ok) {
        return blocked(reasonFor('task-done', doneChecks));
      }
      break;
    }
  }

  const closingArgv = resolveClosingVerify();
  if (closingArgv.length === 0) {
    const closingGuard = logGuard({
      step: 'closing-verify',
      guard: makeReceipt([
        { id: 'closing-verify-declared', ok: false },
        { id: 'closing-verify-green', ok: false },
        { id: 'output-hash', ok: false },
      ]),
      details: { argv: [] },
    });
    return blocked(reasonFor('closing-verify', closingGuard.checks));
  }
  const closingRun = normalizeRun(await runCommand({
    argv: closingArgv.slice(), cwd: rootAbs, env: process.env, timeoutSec, windowsShim: true,
  }));
  const closingHash = guardsLib.outputHash(closingRun.stdout, closingRun.stderr);
  const closingChecks = [
    { id: 'closing-verify-declared', ok: closingArgv.length > 0 },
    { id: 'closing-verify-green', ok: closingRun.exitCode === 0 && closingRun.timedOut !== true && closingRun.spawnError === null },
    { id: 'output-hash', ok: isHash(closingHash) },
  ];
  const closingGuard = logGuard({
    step: 'closing-verify',
    guard: makeReceipt(closingChecks),
    durationMs: closingRun.durationMs,
    details: { argv: closingArgv.slice(), exit: closingRun.exitCode, outputHash: closingHash },
  });
  if (!closingGuard.ok) {
    return blocked(reasonFor('closing-verify', closingGuard.checks));
  }

  const closeCheckResult = await callCli(['check', slug, '--json']);
  const closeFacts = checkFacts(closeCheckResult);
  // The close/check predicate is shared with the CLI close verb and the exec engine: at close a
  // KIND_UNDERSTATED finding is reported as ignored, never blocking, and every other critical
  // finding blocks with the command's non-zero exit.
  const { blocking: closeBlocking, ignored: closeIgnored } = closeCheckFindings(closeFacts.criticalFindings);
  const closeEffectiveCritical = closeFacts.critical === null
    ? null
    : Math.max(0, closeFacts.critical - closeIgnored.length);
  const closeExitExplained = closeCheckResult.exitCode !== 0
    && closeBlocking.length === 0
    && closeIgnored.length > 0
    && closeEffectiveCritical === 0;
  const closeChecks = [
    { id: 'check-exit-zero', ok: closeCheckResult.exitCode === 0 || closeExitExplained },
    { id: 'critical-zero', ok: closeEffectiveCritical === 0 && closeBlocking.length === 0 },
    guardsLib.warningsPolicy(closeFacts.warn, warnPolicy),
  ];
  let closeResult = null;
  let closeStatus = null;
  if (closeChecks.every((entry) => entry.ok === true)) {
    closeResult = await callCli(['close', slug]);
    const fieldsAfterClose = readPrimaryFields();
    closeStatus = typeof fieldsAfterClose.status === 'string' ? fieldsAfterClose.status : null;
  }
  const closeRecordedOk = closeResult !== null && closeResult.exitCode === 0 && closeStatus === 'done';
  const finalCloseChecks = [...closeChecks, { id: 'close-recorded', ok: closeRecordedOk }];
  const closeTransition = transition(log, {
    step: 'close',
    guard: makeReceipt(finalCloseChecks),
    event: 'spec_closed',
  });
  if (!closeTransition.ok) {
    return blocked(reasonFor('close', finalCloseChecks));
  }
  return { outcome: 'done' };
}
