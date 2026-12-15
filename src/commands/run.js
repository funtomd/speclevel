// `run <spec>`: drive the ready tasks of a specification through configured runner adapters.
//
// The runner is thin on purpose: it never schedules in parallel (concurrency is validated as 1),
// never calls a model itself, and never touches the bookkeeping files directly. `claim` and `done`
// are invoked through the CLI binary with `--json` so the bookkeeping lock the claim family owns
// applies unchanged; the runner only spawns the configured argv, validates the result commit and
// records an append-only event log under `.speclevel/runs/<id>.jsonl`.
//
// Fail-closed is the whole safety story: a preflight refusal, a failed attempt, a failing verify
// or a critical check never calls `done` and never marks a task complete.

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseAmendment } from '../amend.js';
import { parseBrief } from '../checker/brief.js';
import { discoverSpecs, primaryArtifact } from '../checker/discover.js';
import { checkTree, specLane } from '../checker/index.js';
import { parseRounds } from '../checker/review.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { renderBundle, selectCommands } from '../context.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { parseFrontmatter } from '../frontmatter.js';
import { readText } from '../fs-utils.js';
import {
  currentBranch, dirtyPaths, resolveRef, trackedPaths, untrackedPaths,
} from '../git.js';
import { hasBlockers } from '../lifecycle.js';
import { parseTasks } from '../markers.js';
import {
  DEFAULT_ORCHESTRATION_REL, expandArgv, readOrchestrationConfig, splitCommandString,
} from '../orchestration/config.js';
import {
  prepareAttempt, roleArgv, roleValues, runCommand, validateResult,
} from '../orchestration/runner.js';
import { firstIncomplete, stageMode } from '../stages.js';
import { createTree } from '../tree.js';
import { projectDataFor } from './check.js';
import { buildTaskBundle } from './context.js';
import { readPlan } from './next.js';

const CLI_PATH = fileURLToPath(new URL('../../bin/speclevel.js', import.meta.url));

function usage(description) {
  return new CliError('E_USAGE', description);
}

function parseArgs(argv) {
  const positionals = [];
  let specsDir;
  let orchestration;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--orchestration') {
      const value = tokens[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--orchestration'");
      }
      orchestration = value;
      index += 1;
    } else if (token.startsWith('--orchestration=')) {
      orchestration = token.slice('--orchestration='.length);
    } else if (token === '--specs-dir') {
      const value = tokens[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--specs-dir'");
      }
      specsDir = value;
      index += 1;
    } else if (token.startsWith('--specs-dir=')) {
      specsDir = token.slice('--specs-dir='.length);
    } else if (token === '--json') {
      continue;
    } else if (token.startsWith('-') && token !== '-') {
      throw usage(`unknown flag '${token}'`);
    } else {
      positionals.push(token);
    }
  }
  if (positionals.length === 0) {
    throw usage('missing <spec>');
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  return { spec: positionals[0], specsDir, orchestration };
}

function makeRunId() {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const random = Math.random().toString(36).slice(2, 8);
  return `${stamp}-${random}`;
}

function eventLog(projectRoot, runId) {
  const rel = `.speclevel/runs/${runId}.jsonl`;
  const file = path.join(projectRoot, '.speclevel', 'runs', `${runId}.jsonl`);
  mkdirSync(path.dirname(file), { recursive: true });
  const emit = (event) => {
    const record = { ts: new Date().toISOString(), runId, ...event };
    for (const key of Object.keys(record)) {
      if (record[key] === undefined) {
        delete record[key];
      }
    }
    appendFileSync(file, `${JSON.stringify(record)}\n`);
  };
  return { file, rel, emit };
}

function normalise(value) {
  return String(value).replace(/\\/g, '/').replace(/^\.\//, '');
}

// Repository-relative path of a CLI path, or null when it escapes the project root.
function projectRelative(projectRoot, filePath) {
  if (typeof filePath !== 'string' || filePath === '') {
    return null;
  }
  const absolute = path.isAbsolute(filePath) ? filePath : path.resolve(projectRoot, filePath);
  const relative = path.relative(projectRoot, absolute);
  if (relative === '' || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return null;
  }
  return relative.split(path.sep).join('/');
}

// The tool's own files a fresh project may carry untracked before the first run: the active
// orchestration config and the append-only run logs. A project whose `.gitignore` predates the
// managed block still reaches the rest of preflight; tracked changes and any other untracked file
// stay dirty.
function dirtyBeforeRun(projectRoot, orchestrationPath) {
  const configRel = orchestrationPath === undefined || orchestrationPath === null || orchestrationPath === ''
    ? DEFAULT_ORCHESTRATION_REL.join('/')
    : projectRelative(projectRoot, orchestrationPath);
  const tolerated = (file) => {
    if (trackedPaths([file], projectRoot).length > 0) {
      return false;
    }
    if (configRel !== null && file === configRel) {
      return true;
    }
    return file === '.speclevel/runs/' || file.startsWith('.speclevel/runs/');
  };
  let paths = dirtyPaths(projectRoot);
  if (paths.some((file) => file.endsWith('/'))) {
    // `git status --porcelain` collapses a wholly untracked directory to one `dir/` entry; expand
    // it to the files git actually sees so only a tolerated file is dropped and its siblings stay.
    const untracked = untrackedPaths(projectRoot);
    paths = paths.flatMap((file) => {
      if (!file.endsWith('/')) {
        return [file];
      }
      const under = untracked.filter((entry) => entry.startsWith(file));
      return under.length > 0 ? under : [file];
    });
  }
  return paths.filter((file) => !tolerated(file));
}

// Resolve the spec through the same discovery every reader uses, so `run demo` and `show demo`
// name one directory.
function findSpec(projectRoot, specsDir, specName) {
  const tree = createTree(projectRoot);
  const found = discoverSpecs(tree, specsDir).specs
    .find((spec) => !spec.empty && (spec.name === specName || spec.dir === specName));
  if (found === undefined) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${specName}'`);
  }
  return { tree, found };
}

function checkAll({ projectRoot, specsDir, specDirRel, tree }) {
  const data = projectDataFor(projectRoot, tree);
  const { report } = checkTree({
    rootDir: projectRoot,
    specsDir,
    options: {
      tree,
      target: specDirRel,
      all: true,
      specPathOf: (dir) => path.resolve(projectRoot, dir),
      ...data,
    },
  });
  const critical = report.checked
    .flatMap((entry) => entry.findings)
    .filter((finding) => finding.severity === 'critical');
  return { critical, first: critical[0] ?? null };
}

function formatFinding(finding) {
  const where = finding.line === null || finding.line === undefined
    ? String(finding.file)
    : `${finding.file}:${finding.line}`;
  return `${where} ${finding.code}: ${finding.message}`;
}

// The verification commands the primary artifact declares: the brief's block on the light lane,
// and the architecture's (then the plan's) `## Verification` fence on the heavy lane through the
// one command reader the bundle uses.
function declaredVerification({ light, primary, specDirAbs }) {
  if (light) {
    if (typeof primary.text !== 'string' || primary.text.trim() === '') {
      return [];
    }
    return parseBrief(primary.text, { file: 'brief.md' }).model.sections.verification ?? [];
  }
  const architectureFile = path.join(specDirAbs, 'architecture.md');
  const architecture = existsSync(architectureFile) ? readText(architectureFile) : '';
  const fromArchitecture = selectCommands(architecture, 'Verification');
  if (fromArchitecture.length > 0) {
    return fromArchitecture;
  }
  const tasksFile = path.join(specDirAbs, 'tasks.md');
  const tasks = existsSync(tasksFile) ? readText(tasksFile) : '';
  return selectCommands(tasks, 'Verification');
}

function cliJson(projectRoot, args) {
  const result = spawnSync(process.execPath, [CLI_PATH, ...args, '--dir', projectRoot, '--json'], {
    cwd: projectRoot,
    encoding: 'utf8',
    env: process.env,
    windowsHide: true,
    timeout: 120000,
  });
  if (result.error !== undefined && result.error !== null) {
    return { ok: false, error: String(result.error.message ?? result.error), payload: null };
  }
  const stdout = typeof result.stdout === 'string' ? result.stdout : '';
  const lines = stdout.trim().split(/\r?\n/).filter((line) => line.trim() !== '');
  let payload = null;
  if (lines.length > 0) {
    try {
      payload = JSON.parse(lines[lines.length - 1]);
    } catch {
      payload = null;
    }
  }
  if (result.status !== 0) {
    const stderr = typeof result.stderr === 'string' ? result.stderr.trim() : '';
    return { ok: false, error: stderr || stdout.trim() || `exit ${result.status}`, payload };
  }
  return { ok: true, error: null, payload };
}

function buildPrompt({ projectRoot, tree, specName, specDirRel, taskNumber, roleName, attempt }) {
  const payload = buildTaskBundle({
    projectRoot,
    tree,
    specDir: specDirRel,
    spec: specName,
    taskNumber,
  });
  const header = [
    '# Orchestration task',
    '',
    `Spec: ${specName}`,
    `Task: ${taskNumber}`,
    `Role: ${roleName}`,
    `Attempt: ${attempt}`,
    '',
    '',
  ].join('\n');
  return `${header}${renderBundle(payload)}`;
}

function normalizeCommandOutput(result) {
  const stderr = String(result.stderr ?? '').trim();
  if (stderr !== '') {
    return stderr.split(/\r?\n/).slice(-3).join(' | ');
  }
  const stdout = String(result.stdout ?? '').trim();
  if (stdout !== '') {
    return stdout.split(/\r?\n/).slice(-3).join(' | ');
  }
  return '';
}

function taskBlockedSummary(payload, out, json) {
  if (json) {
    out(`${JSON.stringify(payload)}\n`);
    return;
  }
  const reason = payload.reason === null || payload.reason === undefined ? '' : ` · ${payload.reason}`;
  out(`run ${payload.runId}: blocked${reason}\n`);
  out(`events: ${payload.events}\n`);
}

function taskSuccessSummary(payload, out, json) {
  if (json) {
    out(`${JSON.stringify(payload)}\n`);
    return;
  }
  out(`run ${payload.runId}: ${payload.tasks.done.length}/${payload.tasks.total} done · events ${payload.events}\n`);
}

function manualInstruction({ specName, taskNumber, title }) {
  const heading = title ? `${specName}#${taskNumber} ${title}` : `${specName}#${taskNumber}`;
  return [
    `manual: next task ${heading}`,
    `  speclevel claim ${specName} ${taskNumber} --owner <id>`,
    `  speclevel context ${specName} ${taskNumber}`,
    '',
  ].join('\n');
}

export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const json = options.json === true;
  const rootDir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';
  const projectRoot = path.resolve(rootDir);

  const parsed = parseArgs(argv);
  const projectConfig = readConfig(projectRoot);
  const specsDir = resolveSpecsDir({ flag: parsed.specsDir, config: projectConfig });
  const { tree, found } = findSpec(projectRoot, specsDir, parsed.spec);
  const specName = parsed.spec;
  const specDirRel = found.dir;
  const specDirAbs = path.resolve(projectRoot, specDirRel);
  const lane = specLane({ dir: specDirRel, files: found.files, tree });
  const light = lane === 'light';
  const primary = primaryArtifact(found.files);
  const fields = (() => {
    const parsedPrimary = parseFrontmatter(typeof primary.text === 'string' ? primary.text : '');
    return parsedPrimary.ok ? parsedPrimary.fields : {};
  })();
  const status = found.status ?? (typeof fields.status === 'string' ? fields.status : null);
  const orchestration = readOrchestrationConfig(projectRoot, parsed.orchestration);
  const worker = orchestration.roles.worker;
  const workerTimeoutSec = typeof worker.timeoutSec === 'number' ? worker.timeoutSec : 1800;
  const workerAttempts = Number.isInteger(worker.attempts) ? worker.attempts : 1;
  const workerEnv = worker.env ?? {};

  const runId = makeRunId();
  const baseHead = resolveRef('HEAD', projectRoot);
  if (baseHead === null) {
    throw new CliError('E_GIT', 'git could not resolve HEAD to a commit', 2);
  }
  const branch = currentBranch(projectRoot);

  // The dirty-tree check runs before the event log exists when the project does not ignore
  // `.speclevel/`, so the log itself never makes a clean tree look dirty. A refusal still emits
  // its event through a log created after the check.
  const dirtyBefore = dirtyBeforeRun(projectRoot, parsed.orchestration);
  if (dirtyBefore.length > 0) {
    const log = eventLog(projectRoot, runId);
    log.emit({ event: 'run_started', spec: specName, lane, status, base: baseHead, branch, runner: worker.runner });
    const message = `working tree has uncommitted changes: ${dirtyBefore.slice(0, 5).join(', ')}`
      + `${dirtyBefore.length > 5 ? ` (+${dirtyBefore.length - 5} more)` : ''}`;
    log.emit({ event: 'preflight_failed', code: 'E_DIRTY', reason: message });
    log.emit({ event: 'run_finished', outcome: 'refused', reason: message });
    throw new CliError('E_DIRTY', message, EXIT_FINDINGS);
  }

  const log = eventLog(projectRoot, runId);
  const emit = log.emit;
  emit({
    event: 'run_started',
    spec: specName,
    lane,
    status,
    base: baseHead,
    branch,
    runner: worker.runner,
  });

  const failPreflight = (code, message, exit = EXIT_FINDINGS) => {
    emit({ event: 'preflight_failed', code, reason: message });
    emit({ event: 'run_finished', outcome: 'refused', reason: message });
    throw new CliError(code, message, exit);
  };

  // 1. Mechanical check on the specification with `--all` semantics (drafts and archives included).
  const initialCheck = checkAll({ projectRoot, specsDir, specDirRel, tree });
  if (initialCheck.critical.length > 0) {
    failPreflight(
      'E_PREFLIGHT',
      `check reports ${initialCheck.critical.length} critical finding(s): ${formatFinding(initialCheck.first)}`,
    );
  }

  // 2. Status and the recorded review round.
  if (status !== 'approved' && status !== 'in-progress') {
    failPreflight('E_PREFLIGHT', `specification status is "${status ?? ''}", not approved or in-progress`);
  }
  const reviewFile = path.join(specDirAbs, 'review.md');
  const reviewText = existsSync(reviewFile) ? readText(reviewFile) : '';
  const rounds = parseRounds(reviewText);
  const verdict = typeof fields.verdict === 'string' ? fields.verdict.trim() : '';
  if (rounds.length === 0) {
    failPreflight('E_PREFLIGHT', 'review.md holds no review round');
  }
  if (verdict !== 'APPROVED' || !rounds.some((round) => round.verdict === 'APPROVED')) {
    failPreflight('E_PREFLIGHT', `review verdict is "${verdict || 'unset'}", not APPROVED`);
  }
  if (hasBlockers(fields)) {
    failPreflight('E_PREFLIGHT', `review records open blockers: ${fields.blockers}`);
  }

  // 3. Human gate: the lane's stage walk, or an explicit configured auto gate with a reason.
  const stageWalkMode = stageMode(typeof primary.text === 'string' ? primary.text : '', projectConfig.stages);
  const missingStage = firstIncomplete({ text: typeof primary.text === 'string' ? primary.text : '', lane, mode: stageWalkMode });
  if (missingStage !== null) {
    const gate = orchestration.humanGate ?? { required: 'required' };
    if (gate.required === 'auto') {
      emit({ event: 'human_gate', mode: 'auto', reason: gate.reason });
    } else {
      failPreflight(
        'E_PREFLIGHT',
        `human gate: stage "${missingStage.name}" is ${missingStage.state}, below required "${missingStage.required}"; `
          + 'complete the stage walk or configure humanGate auto with a reason',
      );
    }
  }

  // 4. Per-role preflight command, before the first dispatch.
  if (Array.isArray(worker.preflight) && worker.preflight.length > 0) {
    const argvPreflight = roleArgv(worker, 'preflight');
    const result = await runCommand({
      argv: argvPreflight,
      cwd: projectRoot,
      env: { ...process.env, ...workerEnv },
      timeoutSec: workerTimeoutSec,
    });
    emit({
      event: 'preflight_command',
      role: 'worker',
      command: argvPreflight.join(' '),
      exit: result.exitCode ?? undefined,
      durationMs: result.durationMs,
    });
    if (result.spawnError !== null && result.spawnError !== undefined) {
      failPreflight('E_PREFLIGHT', `preflight command could not start: ${result.spawnError}`);
    }
    if (result.timedOut) {
      failPreflight('E_PREFLIGHT', `preflight command timed out after ${workerTimeoutSec}s`);
    }
    if (result.exitCode !== 0) {
      failPreflight('E_PREFLIGHT', `preflight command exited ${result.exitCode}: ${argvPreflight.join(' ')}`);
    }
  }

  // 5. Verify command: configured first, otherwise the first command the specification declares.
  let verifyArgv;
  if (Array.isArray(orchestration.verify)) {
    verifyArgv = expandArgv(orchestration.verify, roleValues(worker), 'verify');
  } else {
    const declared = declaredVerification({ light, primary, specDirAbs });
    if (declared.length === 0) {
      failPreflight(
        'E_PREFLIGHT',
        'no verify command: configure verify in orchestration.json or declare a Verification command',
      );
    }
    verifyArgv = splitCommandString(declared[0], 'verification command');
  }
  const baseVerify = await runCommand({
    argv: verifyArgv,
    cwd: projectRoot,
    env: process.env,
    timeoutSec: workerTimeoutSec,
  });
  emit({ event: 'verify', phase: 'base', exit: baseVerify.exitCode ?? undefined, durationMs: baseVerify.durationMs });
  if (baseVerify.spawnError !== null && baseVerify.spawnError !== undefined) {
    failPreflight('E_PREFLIGHT', `base verification could not start: ${baseVerify.spawnError}`);
  }
  if (baseVerify.timedOut) {
    failPreflight('E_PREFLIGHT', `base verification timed out after ${workerTimeoutSec}s`);
  }
  if (baseVerify.exitCode !== 0) {
    const detail = normalizeCommandOutput(baseVerify);
    failPreflight(
      'E_PREFLIGHT',
      `base verification exited ${baseVerify.exitCode}${detail === '' ? '' : `: ${detail}`}`,
    );
  }

  // 6. Task shape: inputs must exist at base or be an output of an earlier (done or blocking) task;
  // open amendments naming a task that still has to run refuse the run.
  const tasksFile = path.join(specDirAbs, 'tasks.md');
  const tasksText = existsSync(tasksFile) ? readText(tasksFile) : '';
  const taskSet = parseTasks(tasksText);
  const plan = readPlan(specDirAbs, projectRoot);
  const rowsByNumber = new Map(plan.rows.map((row) => [row.number, row]));
  const doneOutputs = new Set();
  for (const task of taskSet.items.values()) {
    if (task.marker === 'x') {
      for (const output of task.outputs ?? []) doneOutputs.add(normalise(output));
    }
  }
  for (const [number, task] of taskSet.items) {
    if (task.marker !== ' ' || task.manual === true) {
      continue;
    }
    const allowed = new Set(doneOutputs);
    const row = rowsByNumber.get(number);
    for (const blocker of row?.blockedBy ?? []) {
      const dependency = taskSet.items.get(blocker);
      for (const output of dependency?.outputs ?? []) allowed.add(normalise(output));
    }
    for (const input of task.inputs ?? []) {
      const value = normalise(input);
      if (value === '' || existsSync(path.resolve(projectRoot, value)) || allowed.has(value)) {
        continue;
      }
      failPreflight(
        'E_PREFLIGHT',
        `task ${number} input '${value}' is missing at base and is not an output of an earlier task`,
      );
    }
  }
  const amendmentsDir = path.join(specDirAbs, 'amendments');
  if (existsSync(amendmentsDir) && statSync(amendmentsDir).isDirectory()) {
    for (const fileName of readdirSync(amendmentsDir).sort()) {
      if (!fileName.endsWith('.md')) {
        continue;
      }
      const file = path.join(amendmentsDir, fileName);
      if (!statSync(file).isFile()) {
        continue;
      }
      const amendment = parseAmendment(readText(file), file);
      if (amendment.status === 'applied' || amendment.status === 'rejected') {
        continue;
      }
      const affectsOpen = (amendment.affects ?? [])
        .map(String)
        .some((taskNumber) => {
          const task = taskSet.items.get(taskNumber);
          return task !== undefined && task.marker !== 'x';
        });
      if (affectsOpen) {
        failPreflight(
          'E_AMEND_OPEN',
          `an amendment naming a task is still open: ${fileName}; apply or reject it first`,
        );
      }
    }
  }

  const owner = `run-${runId}`;
  const doneTasks = [];
  const blockedTasks = [];
  const total = taskSet.order.length;
  const resultPayload = (outcome, extra = {}) => ({
    event: 'result',
    command: 'run',
    runId,
    spec: specName,
    outcome,
    tasks: { done: [...doneTasks], blocked: [...blockedTasks], total },
    events: log.rel,
    ...extra,
  });

  while (true) {
    const currentTasksText = existsSync(tasksFile) ? readText(tasksFile) : '';
    const currentTasks = parseTasks(currentTasksText);
    const currentPlan = readPlan(specDirAbs, projectRoot);
    const allDone = currentTasks.order.length > 0
      && currentTasks.order.every((number) => {
        const task = currentTasks.items.get(number);
        return task.marker === 'x' || task.manual === true;
      });

    if (currentPlan.next === null) {
      if (allDone) {
        // Closing verification: the verify command and a clean mechanical check.
        const closingVerify = await runCommand({
          argv: verifyArgv,
          cwd: projectRoot,
          env: process.env,
          timeoutSec: workerTimeoutSec,
        });
        emit({
          event: 'verify',
          phase: 'closing',
          exit: closingVerify.exitCode ?? undefined,
          durationMs: closingVerify.durationMs,
        });
        if (closingVerify.spawnError !== null && closingVerify.spawnError !== undefined) {
          const reason = `closing verification could not start: ${closingVerify.spawnError}`;
          emit({ event: 'run_finished', outcome: 'blocked', reason });
          const payload = resultPayload('blocked', { reason });
          taskBlockedSummary(payload, out, json);
          return EXIT_FINDINGS;
        }
        if (closingVerify.timedOut || closingVerify.exitCode !== 0) {
          const reason = closingVerify.timedOut
            ? `closing verification timed out after ${workerTimeoutSec}s`
            : `closing verification exited ${closingVerify.exitCode}`;
          emit({ event: 'run_finished', outcome: 'blocked', reason });
          const payload = resultPayload('blocked', { reason });
          taskBlockedSummary(payload, out, json);
          return EXIT_FINDINGS;
        }
        const closingCheck = checkAll({ projectRoot, specsDir, specDirRel, tree: createTree(projectRoot) });
        emit({
          event: 'check',
          phase: 'closing',
          critical: closingCheck.critical.length,
        });
        if (closingCheck.critical.length > 0) {
          const reason = `closing check reports ${closingCheck.critical.length} critical finding(s): ${formatFinding(closingCheck.first)}`;
          emit({ event: 'run_finished', outcome: 'blocked', reason });
          const payload = resultPayload('blocked', { reason });
          taskBlockedSummary(payload, out, json);
          return EXIT_FINDINGS;
        }
        emit({ event: 'run_finished', outcome: 'success' });
        const payload = resultPayload('success');
        taskSuccessSummary(payload, out, json);
        return EXIT_OK;
      }
      const open = currentTasks.order.filter((number) => {
        const task = currentTasks.items.get(number);
        return task.marker !== 'x' && task.manual !== true;
      });
      const reason = open.length === 0
        ? 'the plan holds no open task'
        : `the plan has no ready task; still open: ${open.join(', ')}`;
      blockedTasks.push(...open.filter((number) => !blockedTasks.includes(number)));
      emit({ event: 'run_finished', outcome: 'blocked', reason });
      const payload = resultPayload('blocked', { reason });
      taskBlockedSummary(payload, out, json);
      return EXIT_FINDINGS;
    }

    const taskNumber = currentPlan.next;
    const currentTask = currentTasks.items.get(taskNumber);

    if (worker.runner === 'manual') {
      emit({ event: 'manual_next', task: taskNumber, role: 'worker' });
      emit({ event: 'run_finished', outcome: 'manual', task: taskNumber });
      if (json) {
        const payload = resultPayload('manual', {
          next: {
            task: taskNumber,
            title: currentTask?.title ?? null,
            commands: [
              `speclevel claim ${specName} ${taskNumber} --owner <id>`,
              `speclevel context ${specName} ${taskNumber}`,
            ],
          },
        });
        out(`${JSON.stringify(payload)}\n`);
      } else {
        out(manualInstruction({ specName, taskNumber, title: currentTask?.title ?? null }));
        out(`run ${runId}: manual handoff · events ${log.rel}\n`);
      }
      return EXIT_OK;
    }

    // Command runner: claim through the CLI, dispatch attempts, validate, verify, then done.
    const claim = cliJson(projectRoot, [
      'claim',
      specName,
      taskNumber,
      '--owner',
      owner,
      ...(parsed.specsDir ? ['--specs-dir', parsed.specsDir] : []),
    ]);
    if (!claim.ok) {
      const reason = `claim failed: ${claim.error}`;
      blockedTasks.push(taskNumber);
      emit({ event: 'task_blocked', task: taskNumber, role: 'worker', reason });
      emit({ event: 'run_finished', outcome: 'blocked', reason });
      const payload = resultPayload('blocked', { reason });
      taskBlockedSummary(payload, out, json);
      return EXIT_FINDINGS;
    }
    const base = resolveRef('HEAD', projectRoot);
    emit({
      event: 'task_claimed',
      task: taskNumber,
      role: 'worker',
      commit: base,
      claimCommit: claim.payload?.commit ?? undefined,
    });

    let taskDone = false;
    let lastReason = null;
    const prompt = buildPrompt({
      projectRoot,
      tree: createTree(projectRoot),
      specName,
      specDirRel,
      taskNumber,
      roleName: 'worker',
      attempt: 1,
    });
    for (let attempt = 1; attempt <= workerAttempts; attempt += 1) {
      const attemptPrompt = attempt === 1 ? prompt : buildPrompt({
        projectRoot,
        tree: createTree(projectRoot),
        specName,
        specDirRel,
        taskNumber,
        roleName: 'worker',
        attempt,
      });
      const temp = prepareAttempt({
        projectRoot,
        spec: specName,
        taskNumber,
        roleName: 'worker',
        attempt,
        base,
        promptText: attemptPrompt,
        roleEnv: workerEnv,
      });
      let outcome;
      let validation;
      try {
        outcome = await runCommand({
          argv: roleArgv(worker, 'command'),
          cwd: projectRoot,
          env: temp.env,
          timeoutSec: workerTimeoutSec,
        });
        if (outcome.spawnError !== null && outcome.spawnError !== undefined) {
          validation = { ok: false, reason: `command could not start: ${outcome.spawnError}`, validation: { ok: false } };
        } else if (outcome.timedOut) {
          validation = { ok: false, reason: `attempt timed out after ${workerTimeoutSec}s`, validation: { ok: false } };
        } else if (outcome.exitCode !== 0) {
          const detail = normalizeCommandOutput(outcome);
          validation = {
            ok: false,
            reason: `command exited ${outcome.exitCode}${detail === '' ? '' : `: ${detail}`}`,
            validation: { ok: false },
          };
        } else {
          validation = validateResult({
            resultPath: temp.resultPath,
            base,
            cwd: projectRoot,
            role: worker,
            task: currentTask,
          });
        }
      } finally {
        temp.cleanup();
      }
      emit({
        event: 'attempt_result',
        task: taskNumber,
        role: 'worker',
        attempt,
        exit: outcome?.exitCode ?? undefined,
        durationMs: outcome?.durationMs,
        commit: validation.validation?.commit,
        validation: validation.validation ?? { ok: false },
        reason: validation.ok ? undefined : validation.reason,
      });
      if (!validation.ok) {
        lastReason = validation.reason;
        emit({ event: 'attempt_failed', task: taskNumber, role: 'worker', attempt, reason: lastReason });
        if (attempt < workerAttempts) {
          continue;
        }
        break;
      }

      // Done verification: the verify command and a clean `check --all`, before `done` is called.
      const taskVerify = await runCommand({
        argv: verifyArgv,
        cwd: projectRoot,
        env: process.env,
        timeoutSec: workerTimeoutSec,
      });
      emit({
        event: 'verify',
        phase: 'task',
        task: taskNumber,
        attempt,
        exit: taskVerify.exitCode ?? undefined,
        durationMs: taskVerify.durationMs,
      });
      let failure = null;
      if (taskVerify.spawnError !== null && taskVerify.spawnError !== undefined) {
        failure = `task verification could not start: ${taskVerify.spawnError}`;
      } else if (taskVerify.timedOut) {
        failure = `task verification timed out after ${workerTimeoutSec}s`;
      } else if (taskVerify.exitCode !== 0) {
        const detail = normalizeCommandOutput(taskVerify);
        failure = `task verification exited ${taskVerify.exitCode}${detail === '' ? '' : `: ${detail}`}`;
      }
      if (failure === null) {
        const checked = checkAll({ projectRoot, specsDir, specDirRel, tree: createTree(projectRoot) });
        emit({
          event: 'check',
          phase: 'task',
          task: taskNumber,
          attempt,
          critical: checked.critical.length,
        });
        if (checked.critical.length > 0) {
          failure = `check reports ${checked.critical.length} critical finding(s): ${formatFinding(checked.first)}`;
        }
      }
      if (failure === null) {
        const done = cliJson(projectRoot, [
          'done',
          specName,
          taskNumber,
          '--owner',
          owner,
          ...(parsed.specsDir ? ['--specs-dir', parsed.specsDir] : []),
        ]);
        if (!done.ok) {
          failure = `done refused: ${done.error}`;
        } else {
          taskDone = true;
          doneTasks.push(taskNumber);
          emit({
            event: 'task_done',
            task: taskNumber,
            role: 'worker',
            attempt,
            commit: validation.validation.commit,
            doneCommit: done.payload?.commit ?? undefined,
          });
        }
      }
      if (!taskDone) {
        lastReason = failure;
        emit({ event: 'attempt_failed', task: taskNumber, role: 'worker', attempt, reason: lastReason });
        if (attempt < workerAttempts) {
          continue;
        }
        break;
      }
      break;
    }

    if (!taskDone) {
      blockedTasks.push(taskNumber);
      emit({ event: 'task_blocked', task: taskNumber, role: 'worker', reason: lastReason });
      emit({ event: 'run_finished', outcome: 'blocked', task: taskNumber, reason: lastReason });
      const payload = resultPayload('blocked', { reason: lastReason, task: taskNumber });
      taskBlockedSummary(payload, out, json);
      return EXIT_FINDINGS;
    }
  }
}
