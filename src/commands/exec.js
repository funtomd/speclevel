// `exec <start|status|resume|cancel|fix-tasks> <spec>`: autonomous execution of a specification.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { parseTasks } from '../markers.js';
import {
  flowConfigErrors, readOrchestrationConfig,
} from '../orchestration/config.js';
import { createRunId } from '../orchestration/flow-events.js';
import {
  createExecEventLog, readStatus, writeStatus, updateStatus,
} from '../execution/events.js';
import { resolveContextQuery } from '../execution/context.js';
import { runExecution as defaultRunExecution } from '../execution/engine.js';
import { renderFixTasksArtifact } from '../execution/review.js';
import { NAME_PATTERN } from './new.js';

const CLI_PATH = fileURLToPath(new URL('../../bin/speclevel.js', import.meta.url));
const SUBCOMMANDS = Object.freeze(['start', 'status', 'resume', 'cancel', 'fix-tasks', 'context']);

function usage(description) {
  return new CliError('E_USAGE', description);
}

function parseScope(raw) {
  if (raw === undefined) {
    return { kind: 'spec' };
  }
  const text = String(raw).trim();
  if (text === '' || text === 'spec') {
    return { kind: 'spec' };
  }
  const waveMatch = /^wave:(\d+)$/.exec(text);
  if (waveMatch !== null) {
    const wave = Number(waveMatch[1]);
    if (!Number.isInteger(wave) || wave < 1) {
      throw usage(`invalid --scope '${text}'`);
    }
    return { kind: 'wave', wave };
  }
  const tasksMatch = /^task:(.+)$/.exec(text);
  if (tasksMatch !== null) {
    const tasks = tasksMatch[1].split(',').map((entry) => entry.trim()).filter((entry) => entry !== '');
    if (tasks.length === 0 || tasks.some((entry) => !/^\d+$/.test(entry))) {
      throw usage(`invalid --scope '${text}'`);
    }
    return { kind: 'tasks', tasks };
  }
  throw usage(`invalid --scope '${text}'; expected spec, wave:<n> or task:<n>[,<n>...]`);
}

function parseReopen(raw) {
  if (raw === undefined) {
    return [];
  }
  const list = String(raw).split(',').map((entry) => entry.trim()).filter((entry) => entry !== '');
  if (list.some((entry) => !/^\d+$/.test(entry))) {
    throw usage(`invalid --reopen '${raw}'; expected comma-separated task numbers`);
  }
  return list;
}

function parseArgs(argv) {
  const positionals = [];
  let scope;
  let runId;
  let reopen;
  let orchestration;
  let specsDir;
  let task;
  let stage;
  let file;
  let section;
  let indexFlag;
  let workerSession;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  const valueOf = (token, index, flag) => {
    if (token === flag) {
      const value = tokens[index + 1];
      if (value === undefined) {
        throw usage(`missing value for '${flag}'`);
      }
      return { value, step: 2 };
    }
    return { value: token.slice(flag.length + 1), step: 1 };
  };
  for (let idx = 0; idx < tokens.length; idx += 1) {
    const token = tokens[idx];
    if (token === '--scope' || token.startsWith('--scope=')) {
      const { value, step } = valueOf(token, idx, '--scope');
      scope = value;
      idx += step - 1;
    } else if (token === '--run-id' || token.startsWith('--run-id=')) {
      const { value, step } = valueOf(token, idx, '--run-id');
      runId = value;
      idx += step - 1;
    } else if (token === '--reopen' || token.startsWith('--reopen=')) {
      const { value, step } = valueOf(token, idx, '--reopen');
      reopen = value;
      idx += step - 1;
    } else if (token === '--orchestration' || token.startsWith('--orchestration=')) {
      const { value, step } = valueOf(token, idx, '--orchestration');
      orchestration = value;
      idx += step - 1;
    } else if (token === '--specs-dir' || token.startsWith('--specs-dir=')) {
      const { value, step } = valueOf(token, idx, '--specs-dir');
      specsDir = value;
      idx += step - 1;
    } else if (token === '--task' || token.startsWith('--task=')) {
      const { value, step } = valueOf(token, idx, '--task');
      task = value;
      idx += step - 1;
    } else if (token === '--stage' || token.startsWith('--stage=')) {
      const { value, step } = valueOf(token, idx, '--stage');
      stage = value;
      idx += step - 1;
    } else if (token === '--file' || token.startsWith('--file=')) {
      const { value, step } = valueOf(token, idx, '--file');
      file = value;
      idx += step - 1;
    } else if (token === '--section' || token.startsWith('--section=')) {
      const { value, step } = valueOf(token, idx, '--section');
      section = value;
      idx += step - 1;
    } else if (token === '--worker-session' || token.startsWith('--worker-session=')) {
      const { value, step } = valueOf(token, idx, '--worker-session');
      workerSession = value;
      idx += step - 1;
    } else if (token === '--index') {
      indexFlag = true;
    } else if (token.startsWith('-') && token !== '-') {
      throw usage(`unknown flag '${token}'`);
    } else {
      positionals.push(token);
    }
  }
  if (positionals.length === 0) {
    throw usage('missing <subcommand>');
  }
  const subcommand = positionals[0];
  if (!SUBCOMMANDS.includes(subcommand)) {
    throw usage(`unknown exec subcommand '${subcommand}'; expected ${SUBCOMMANDS.join(', ')}`);
  }
  if (positionals.length < 2) {
    throw usage('missing <spec>');
  }
  if (positionals.length > 2) {
    throw usage(`unexpected argument '${positionals[2]}'`);
  }
  const slug = positionals[1];
  if (!NAME_PATTERN.test(slug)) {
    throw usage(`'${slug}' must match ${NAME_PATTERN.source}`);
  }
  for (const [flag, value] of [
    ['--scope', scope], ['--run-id', runId], ['--reopen', reopen], ['--orchestration', orchestration],
    ['--specs-dir', specsDir], ['--task', task], ['--stage', stage], ['--file', file], ['--section', section],
    ['--worker-session', workerSession],
  ]) {
    if (value !== undefined && value === '') {
      throw usage(`missing value for '${flag}'`);
    }
  }
  return {
    subcommand,
    slug,
    scope,
    runId,
    reopen,
    orchestration,
    specsDir,
    task,
    stage,
    file,
    section,
    workerSession,
    index: indexFlag === true,
  };
}

function createCliPort(root, specsDirFlag) {
  return (args) => {
    const commandArgs = Array.isArray(args) ? args.map(String) : [];
    const argv = [CLI_PATH, '--dir', root, ...commandArgs];
    if (typeof specsDirFlag === 'string' && specsDirFlag !== '' && !commandArgs.includes('--specs-dir')) {
      argv.push('--specs-dir', specsDirFlag);
    }
    const result = spawnSync(process.execPath, argv, {
      cwd: root,
      encoding: 'utf8',
      env: process.env,
      windowsHide: true,
      timeout: 300000,
      maxBuffer: 16 * 1024 * 1024,
    });
    const stdout = typeof result.stdout === 'string' ? result.stdout : '';
    const stderr = typeof result.stderr === 'string' ? result.stderr : '';
    const exitCode = typeof result.status === 'number' ? result.status : 1;
    let json;
    const trimmed = stdout.trim();
    if (trimmed !== '') {
      const lines = trimmed.split(/\r?\n/).filter((line) => line.trim() !== '');
      for (const candidate of [trimmed, lines[lines.length - 1]]) {
        try {
          const parsed = JSON.parse(candidate);
          if (parsed !== null && typeof parsed === 'object') {
            json = parsed;
            break;
          }
        } catch {
          // not the JSON line
        }
      }
    }
    return { exitCode, stdout, stderr, ...(json !== undefined ? { json } : {}) };
  };
}

function taskSummary(specDirAbs) {
  const file = path.join(specDirAbs, 'tasks.md');
  if (!existsSync(file)) {
    return { done: [], blocked: [], total: 0 };
  }
  const parsed = parseTasks(readFileSync(file, 'utf8'));
  const done = [];
  const blocked = [];
  for (const number of parsed.order) {
    const task = parsed.items.get(number);
    if (task === undefined) {
      continue;
    }
    if (task.marker === 'x') {
      done.push(String(number));
    } else if (task.marker === '~') {
      blocked.push(String(number));
    }
  }
  return { done, blocked, total: parsed.order.length };
}

function toPosix(value) {
  return String(value ?? '').replace(/\\/g, '/');
}

function relToRoot(root, target) {
  if (typeof target !== 'string' || target === '') {
    return target;
  }
  const absolute = path.isAbsolute(target) ? target : path.resolve(root, target);
  const rel = toPosix(path.relative(root, absolute));
  return rel.startsWith('..') ? toPosix(target) : rel;
}

function formatStatusLine(status, slug) {
  if (status === null) {
    return `no exec run for ${slug}\n`;
  }
  const task = status.task === null || status.task === undefined ? '-' : status.task;
  return `exec ${status.state} · ${slug} · run ${status.runId} · task ${task} · phase ${status.phase}\n`;
}

function formatOutcomeLine({ outcome, spec, tasks, events, reason }) {
  const done = Array.isArray(tasks?.done) ? tasks.done.length : 0;
  const total = Number(tasks?.total ?? 0);
  const base = `exec ${outcome} · ${spec} · tasks ${done}/${total} · events ${events}`;
  return `${base}${reason !== undefined && reason !== null && reason !== '' ? ` · reason ${reason}` : ''}\n`;
}

function buildResultObject({
  subcommand, spec, runId, outcome, state, reason, tasks, artifact, findings, events,
}) {
  const result = {
    event: 'result',
    command: 'exec',
    subcommand,
    spec,
    runId,
    outcome,
    state,
  };
  if (reason !== undefined && reason !== null && reason !== '') {
    result.reason = reason;
  }
  if (tasks !== undefined && tasks !== null) {
    result.tasks = {
      done: Array.isArray(tasks.done) ? tasks.done : [],
      blocked: Array.isArray(tasks.blocked) ? tasks.blocked : [],
      total: Number(tasks.total ?? 0),
    };
  }
  if (artifact !== undefined && artifact !== null) {
    result.artifact = artifact;
  }
  if (findings !== undefined && findings !== null) {
    result.findings = findings;
  }
  if (events !== undefined && events !== null) {
    result.events = events;
  }
  return result;
}

function isTerminalState(state) {
  return state !== 'running' && state !== 'review-pending';
}

export async function run(name, argv, globals = {}) {
  const deps = globals !== null && typeof globals === 'object' ? globals : {};
  const out = typeof deps.out === 'function' ? deps.out : (text) => process.stdout.write(text);
  const json = deps.json === true;
  const projectRoot = path.resolve(typeof deps.dir === 'string' && deps.dir !== '' ? deps.dir : '.');

  const parsed = parseArgs(argv);
  const slug = parsed.slug;
  const projectConfig = readConfig(projectRoot);
  const specsDir = resolveSpecsDir({ flag: parsed.specsDir, config: projectConfig });
  const specDirAbs = path.resolve(projectRoot, specsDir, slug);
  if (!existsSync(specDirAbs)) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification directory matches '${slug}'`);
  }

  if (parsed.subcommand === 'context') {
    const resolved = resolveContextQuery({
      specDirAbs,
      slug,
      task: parsed.task,
      stage: parsed.stage,
      file: parsed.file,
      section: parsed.section,
      index: parsed.index,
    });
    if (!resolved.ok) {
      if (resolved.error === 'path-not-allowed') {
        throw new CliError('E_CONTEXT_PATH_NOT_ALLOWED', `context path not allowed: ${String(parsed.file ?? '')}`);
      }
      if (resolved.error === 'section-not-found') {
        throw new CliError('E_CONTEXT_SECTION_NOT_FOUND', `context section not found: ${String(parsed.section ?? '')}`);
      }
      if (resolved.error === 'task-not-found') {
        throw new CliError('E_CONTEXT_TASK', `context task not found: ${String(parsed.task ?? '')}`);
      }
      throw new CliError('E_CONTEXT_TASK', `context query failed: ${String(resolved.error ?? 'unknown')}`);
    }
    const data = resolved.data ?? {};
    if (json) {
      out(`${JSON.stringify({
        event: 'result',
        command: 'exec',
        subcommand: 'context',
        spec: slug,
        ...data,
      })}\n`);
      return EXIT_OK;
    }
    const formatIndex = (indexData) => {
      const files = Array.isArray(indexData?.files) ? indexData.files : [];
      return files
        .map((entry) => {
          const headings = Array.isArray(entry.headings) && entry.headings.length > 0
            ? ` — headings: ${entry.headings.join('; ')}`
            : '';
          return `${entry.path}${headings}\n`;
        })
        .join('');
    };
    const formatBlocks = (blocks) => (Array.isArray(blocks)
      ? `${blocks.map((block) => `## ${block.title ?? block.id}\n\n${block.body}`).join('\n\n')}\n`
      : '');
    if (parsed.index === true) {
      out(formatIndex(data));
    } else if (parsed.file !== undefined && parsed.section !== undefined) {
      out(`### ${data.file} — ${data.heading}\n\n${data.text}\n`);
    } else if (parsed.file !== undefined) {
      out(String(data.text ?? ''));
    } else if (parsed.section !== undefined) {
      const matches = Array.isArray(data.matches) ? data.matches : [];
      out(`${matches.map((entry) => `### ${entry.file} — ${entry.heading}\n\n${entry.text}`).join('\n\n')}\n`);
    } else if (parsed.task !== undefined || parsed.stage !== undefined) {
      out(formatBlocks(data.blocks));
    } else {
      out(formatIndex(data));
    }
    return EXIT_OK;
  }

  const orchestration = readOrchestrationConfig(projectRoot, parsed.orchestration);
  const problems = flowConfigErrors(orchestration);
  if (problems.length > 0) {
    throw new CliError('E_CONFIG', problems.join('; '));
  }

  if (parsed.subcommand === 'status') {
    const status = readStatus({ projectRoot, spec: slug });
    if (json) {
      const result = {
        event: 'result',
        command: 'exec',
        subcommand: 'status',
        spec: slug,
        ...(status !== null ? { runId: status.runId, state: status.state } : {}),
        status,
      };
      out(`${JSON.stringify(result)}\n`);
    } else {
      out(formatStatusLine(status, slug));
    }
    return EXIT_OK;
  }

  if (parsed.subcommand === 'cancel') {
    const previous = readStatus({ projectRoot, spec: slug });
    const runId = parsed.runId ?? previous?.runId;
    if (runId === undefined || runId === null || runId === '') {
      throw new CliError('E_NOT_FOUND', `no exec run for '${slug}'`);
    }
    if (previous === null) {
      throw new CliError('E_NOT_FOUND', `no exec run for '${slug}'`);
    }
    let status = previous;
    if (!isTerminalState(previous.state)) {
      const finishedAt = new Date().toISOString();
      status = updateStatus(previous, {
        state: 'cancelled', phase: 'cancelled', finishedAt, reason: null, role: null,
      }, finishedAt);
      const log = createExecEventLog({ projectRoot, runId: previous.runId });
      log.append({ event: 'exec_finished', outcome: 'cancelled' });
      status.lastEvent = 'exec_finished';
      status = writeStatus({ projectRoot, spec: slug, status, now: finishedAt });
      try {
        const lockFile = path.join(projectRoot, '.speclevel', 'exec', `${slug}.lock`);
        if (existsSync(lockFile)) {
          const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
          if (lock !== null && typeof lock === 'object' && lock.runId === previous.runId) {
            unlinkSync(lockFile);
          }
        }
      } catch {
        // best effort lock removal
      }
    }
    if (json) {
      out(`${JSON.stringify(buildResultObject({
        subcommand: 'cancel',
        spec: slug,
        runId: status.runId,
        outcome: status.state,
        state: status.state,
        reason: status.reason ?? null,
        tasks: taskSummary(specDirAbs),
        events: `.speclevel/runs/${status.runId}.jsonl`,
      }))}\n`);
    } else {
      out(`exec ${status.state} · ${slug} · run ${status.runId}\n`);
    }
    return EXIT_OK;
  }

  if (parsed.subcommand === 'fix-tasks') {
    const findingsFile = path.join(projectRoot, '.speclevel', 'exec', slug, 'findings.json');
    if (!existsSync(findingsFile)) {
      throw new CliError('E_NOT_FOUND', `no findings for '${slug}'`);
    }
    const findingsBody = JSON.parse(readFileSync(findingsFile, 'utf8'));
    const runId = parsed.runId ?? findingsBody.runId ?? readStatus({ projectRoot, spec: slug })?.runId;
    if (typeof runId !== 'string' || runId === '') {
      throw new CliError('E_NOT_FOUND', `no findings for '${slug}'`);
    }
    const tasksFile = path.join(specDirAbs, 'tasks.md');
    const parsedTasks = existsSync(tasksFile) ? parseTasks(readFileSync(tasksFile, 'utf8')) : { order: [] };
    const numbers = parsedTasks.order.map((entry) => Number(entry)).filter((entry) => Number.isInteger(entry));
    const startNumber = numbers.length === 0 ? 1 : Math.max(...numbers) + 1;
    const artifact = renderFixTasksArtifact({
      spec: slug, runId, findings: findingsBody.findings ?? [], startNumber,
    });
    const artifactFile = path.join(projectRoot, '.speclevel', 'exec', slug, `fix-tasks-${runId}.md`);
    mkdirSync(path.dirname(artifactFile), { recursive: true });
    writeFileSync(artifactFile, artifact.text, 'utf8');
    const artifactRel = relToRoot(projectRoot, artifactFile);
    if (json) {
      out(`${JSON.stringify({
        event: 'result',
        command: 'exec',
        subcommand: 'fix-tasks',
        spec: slug,
        runId,
        artifact: artifactRel,
        blocks: artifact.blocks,
      })}\n`);
    } else {
      out(`${artifactRel}\n${artifact.blocks.join('\n\n')}\n`);
    }
    return EXIT_OK;
  }

  // start / resume
  let runId;
  let mode;
  let previous = null;
  if (parsed.subcommand === 'start') {
    runId = parsed.runId ?? createRunId();
    mode = 'start';
  } else {
    previous = readStatus({ projectRoot, spec: slug });
    runId = parsed.runId ?? previous?.runId;
    if (runId === undefined || runId === null || runId === '') {
      throw new CliError('E_NOT_FOUND', `no exec run for '${slug}'`);
    }
    mode = 'resume';
  }
  const scope = parseScope(parsed.scope);
  const reopen = parseReopen(parsed.reopen);
  const envSession = typeof process.env.SPECLEVEL_EXEC_SESSION === 'string'
    && process.env.SPECLEVEL_EXEC_SESSION.trim() !== ''
    ? process.env.SPECLEVEL_EXEC_SESSION.trim()
    : null;
  const workerSession = parsed.workerSession !== undefined ? parsed.workerSession.trim() : envSession;
  const workerSessionSource = parsed.workerSession !== undefined ? 'cli' : (envSession !== null ? 'env' : undefined);
  const runExecution = typeof deps.runExecution === 'function' ? deps.runExecution : defaultRunExecution;
  const cli = typeof deps.cli === 'function' ? deps.cli : createCliPort(projectRoot, parsed.specsDir);
  const result = await runExecution({
    root: projectRoot,
    slug,
    specDir: specDirAbs,
    specsDir,
    runId,
    mode,
    scope: parsed.subcommand === 'start' ? scope : (parsed.scope === undefined ? null : scope),
    reopen,
    config: { ...orchestration, stages: projectConfig.stages },
    cli,
    runRole: deps.runRole,
    runCommand: deps.runCommand,
    guards: deps.guards,
    git: deps.git,
    events: deps.events,
    now: typeof deps.now === 'function' ? deps.now : undefined,
    projectRoot,
    orchestrationPath: parsed.orchestration,
    ...(workerSession !== undefined && workerSession !== null ? { workerSession } : {}),
    ...(workerSessionSource !== undefined ? { workerSessionSource } : {}),
  });
  const outcome = result?.outcome ?? 'failed';
  const state = result?.state ?? outcome;
  const reason = result?.reason ?? null;
  const tasks = taskSummary(specDirAbs);
  const events = typeof result?.events === 'string'
    ? result.events
    : (result?.events?.events ?? `.speclevel/runs/${runId}.jsonl`);
  const artifact = result?.artifact !== undefined ? relToRoot(projectRoot, result.artifact) : undefined;
  const findings = result?.findingsPath !== undefined ? relToRoot(projectRoot, result.findingsPath) : undefined;

  if (json) {
    out(`${JSON.stringify(buildResultObject({
      subcommand: parsed.subcommand,
      spec: slug,
      runId,
      outcome,
      state,
      reason,
      tasks,
      artifact,
      findings,
      events,
      ...(result?.idempotent === true ? { idempotent: true } : {}),
    }))}\n`);
  } else {
    out(formatOutcomeLine({
      outcome, spec: slug, tasks, events, reason,
    }));
  }

  if (['done', 'awaiting-next-wave', 'changes-requested'].includes(outcome)) {
    return EXIT_OK;
  }
  return EXIT_FINDINGS;
}
