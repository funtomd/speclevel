// `flow <spec>`: run or resume the scripted specification cycle.
//
// The command owns entry checks, creation through `new`, phase selection, the run log
// (`flow_started`, the config guard, `flow_finished`), port wiring and the two output shapes.
// The engines own every guard and transition inside a phase.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { parseFrontmatter, stripBom } from '../frontmatter.js';
import { readText } from '../fs-utils.js';
import { dirtyPaths, untrackedPaths } from '../git.js';
import { parseTasks } from '../markers.js';
import {
  DEFAULT_ORCHESTRATION_REL, flowConfigErrors, readOrchestrationConfig,
} from '../orchestration/config.js';
import { runAuthoringEngine as defaultAuthoringEngine } from '../orchestration/flow-authoring.js';
import { runExecutionEngine as defaultExecutionEngine } from '../orchestration/flow-execution.js';
import {
  createEventLog, createRunId, formatLiveLine, formatOutcomeLine, resultObject,
  transition as runTransition,
} from '../orchestration/flow-events.js';
import { receipt } from '../orchestration/guards.js';
import { NAME_PATTERN } from './new.js';

const CLI_PATH = fileURLToPath(new URL('../../bin/speclevel.js', import.meta.url));
const KINDS = Object.freeze(['light', 'heavy']);
const PRIMARY_FILES = Object.freeze(['intent.md', 'requirements.md', 'brief.md']);
const NOOP_DONE = Object.freeze(['done', 'shipped', 'archived']);

function usage(description) {
  return new CliError('E_USAGE', description);
}

function parseArgs(argv) {
  const positionals = [];
  let source;
  let sourceFile;
  let kind;
  let branch;
  let orchestration;
  let specsDir;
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
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--source' || token.startsWith('--source=')) {
      const { value, step } = valueOf(token, index, '--source');
      source = value;
      index += step - 1;
    } else if (token === '--source-file' || token.startsWith('--source-file=')) {
      const { value, step } = valueOf(token, index, '--source-file');
      sourceFile = value;
      index += step - 1;
    } else if (token === '--kind' || token.startsWith('--kind=')) {
      const { value, step } = valueOf(token, index, '--kind');
      kind = value;
      index += step - 1;
    } else if (token === '--branch' || token.startsWith('--branch=')) {
      const { value, step } = valueOf(token, index, '--branch');
      branch = value;
      index += step - 1;
    } else if (token === '--orchestration' || token.startsWith('--orchestration=')) {
      const { value, step } = valueOf(token, index, '--orchestration');
      orchestration = value;
      index += step - 1;
    } else if (token === '--specs-dir' || token.startsWith('--specs-dir=')) {
      const { value, step } = valueOf(token, index, '--specs-dir');
      specsDir = value;
      index += step - 1;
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
  const slug = positionals[0];
  if (!NAME_PATTERN.test(slug)) {
    throw usage(`'${slug}' must match ${NAME_PATTERN.source}`);
  }
  if (kind !== undefined && !KINDS.includes(kind)) {
    throw usage(`unknown --kind '${kind}'; expected ${KINDS.join(' or ')}`);
  }
  if (source !== undefined && sourceFile !== undefined) {
    throw usage('--source and --source-file cannot be combined');
  }
  for (const [flag, value] of [['--branch', branch], ['--orchestration', orchestration], ['--specs-dir', specsDir]]) {
    if (value !== undefined && value === '') {
      throw usage(`missing value for '${flag}'`);
    }
  }
  return { slug, source, sourceFile, kind, branch, orchestration, specsDir };
}

// Same rules as `new`: one request line, non-empty; a file or stdin value trims trailing newlines.
function resolveSource(flag, value, projectRoot) {
  const stdin = value === '-';
  const name = flag === '--source'
    ? (stdin ? '--source -' : '--source')
    : `--source-file "${value}"`;
  let text;
  if (flag === '--source' && !stdin) {
    text = value;
  } else if (stdin) {
    text = stripBom(readFileSync(0, 'utf8')).replace(/[\r\n]+$/, '');
  } else {
    const absolute = path.resolve(projectRoot, value);
    if (!existsSync(absolute)) {
      throw new CliError('E_NOT_FOUND', `--source-file "${value}" does not exist`);
    }
    text = readText(absolute).replace(/[\r\n]+$/, '');
  }
  if (text.trim() === '' || /[\r\n]/.test(text)) {
    throw usage(`${name} must carry the request on one line, non-empty`);
  }
  return text;
}

function readSpecState(specDirAbs) {
  for (const file of PRIMARY_FILES) {
    const full = path.join(specDirAbs, file);
    if (!existsSync(full)) {
      continue;
    }
    const text = readFileSync(full, 'utf8');
    const parsed = parseFrontmatter(text);
    return { exists: true, file, fields: parsed.ok ? parsed.fields : {} };
  }
  return { exists: false, file: null, fields: {} };
}

function statusOf(state) {
  const raw = typeof state.fields.status === 'string' ? state.fields.status.trim() : '';
  return raw === '' ? 'draft' : raw;
}

function laneOf(state, fallback = 'heavy') {
  if (!state.exists) {
    return fallback;
  }
  return state.fields.kind === 'light' ? 'light' : 'heavy';
}

function toPosix(value) {
  return String(value ?? '').replace(/\\/g, '/');
}

function projectRel(root, target) {
  const rel = toPosix(path.relative(root, target));
  return rel.replace(/^\.\//, '');
}

// The working tree check refuses tracked or untracked paths outside the four ignored paths; an
// untracked directory git collapsed to `dir/` is expanded to the files git actually sees.
function dirtyOutsideIgnored(root, ignored) {
  let paths = dirtyPaths(root);
  if (paths.some((file) => file.endsWith('/'))) {
    const untracked = untrackedPaths(root);
    paths = paths.flatMap((file) => {
      if (!file.endsWith('/')) {
        return [file];
      }
      const under = untracked.filter((entry) => entry.startsWith(file));
      return under.length > 0 ? under : [file];
    });
  }
  const ignoredList = ignored.map(toPosix);
  const isIgnored = (file) => ignoredList.some((entry) => (
    entry.endsWith('/') ? file === entry.slice(0, -1) || file.startsWith(entry) : file === entry
  ));
  return paths.map(toPosix).filter((file) => !isIgnored(file));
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

function failedIds(guard) {
  return (guard?.checks ?? [])
    .filter((entry) => entry === null || entry === undefined || entry.ok !== true)
    .map((entry) => entry?.id ?? 'receipt-missing');
}

export async function run(name, argv, globals = {}) {
  const deps = globals !== null && typeof globals === 'object' ? globals : {};
  const out = typeof deps.out === 'function' ? deps.out : (text) => process.stdout.write(text);
  const json = deps.json === true;
  const projectRoot = path.resolve(typeof deps.dir === 'string' && deps.dir !== '' ? deps.dir : '.');

  const parsed = parseArgs(argv);
  const slug = parsed.slug;
  const source = parsed.sourceFile !== undefined
    ? resolveSource('--source-file', parsed.sourceFile, projectRoot)
    : (parsed.source === undefined ? undefined : resolveSource('--source', parsed.source, projectRoot));

  const projectConfig = readConfig(projectRoot);
  const specsDir = resolveSpecsDir({ flag: parsed.specsDir, config: projectConfig });
  const specDirAbs = path.resolve(projectRoot, specsDir, slug);

  let specState = readSpecState(specDirAbs);
  let specExists = specState.exists;
  let status = specExists ? statusOf(specState) : null;
  let lane = laneOf(specState, parsed.kind ?? 'heavy');

  const orchestration = readOrchestrationConfig(projectRoot, parsed.orchestration);
  const problems = flowConfigErrors(orchestration);
  if (problems.length > 0) {
    throw new CliError('E_CONFIG', problems.join('; '));
  }

  if (!specExists && source === undefined) {
    throw new CliError('E_FLOW_NO_SOURCE', `specification '${slug}' does not exist and no --source was given`);
  }

  const configRel = parsed.orchestration === undefined
    ? DEFAULT_ORCHESTRATION_REL.join('/')
    : projectRel(projectRoot, path.resolve(projectRoot, parsed.orchestration));
  const ignored = [
    `${projectRel(projectRoot, specDirAbs).replace(/\/+$/, '')}/`,
    configRel,
    '.speclevel/runs/',
    '.speclevel/history.jsonl',
  ];
  const dirty = dirtyOutsideIgnored(projectRoot, ignored);
  if (dirty.length > 0) {
    const shown = dirty.slice(0, 5).join(', ');
    const more = dirty.length > 5 ? ` (+${dirty.length - 5} more)` : '';
    throw new CliError('E_DIRTY', `working tree has uncommitted changes outside ignored paths: ${shown}${more}`, EXIT_FINDINGS);
  }

  const runId = createRunId();
  const log = createEventLog({ projectRoot, runId });
  // Text mode prints each guard line the moment it is written; JSON mode stays silent until the result.
  const events = json ? log : {
    runId: log.runId,
    path: log.path,
    events: log.events,
    append(fields) {
      const written = log.append(fields);
      if (fields?.event === 'guard') {
        out(`${formatLiveLine({
          step: fields.step,
          role: fields.role,
          durationMs: fields.durationMs,
          guard: { ok: fields.ok === true, checks: fields.checks },
          session: fields.session,
        })}\n`);
      }
      return written;
    },
    transition(input) {
      return runTransition(events, input);
    },
  };
  events.append({ event: 'flow_started', spec: slug });

  const cli = typeof deps.cli === 'function' ? deps.cli : createCliPort(projectRoot, parsed.specsDir);
  const authoringEngine = typeof deps.runAuthoringEngine === 'function' ? deps.runAuthoringEngine : defaultAuthoringEngine;
  const executionEngine = typeof deps.runExecutionEngine === 'function' ? deps.runExecutionEngine : defaultExecutionEngine;
  const branch = parsed.branch ?? `feature/${slug}`;
  const engineOptions = {
    root: projectRoot,
    slug,
    specsDir,
    specDir: specDirAbs,
    lane,
    config: { ...orchestration, stages: projectConfig.stages },
    runId,
    cli,
    runRole: deps.runRole,
    runCommand: deps.runCommand,
    guards: deps.guards,
    events,
    git: deps.git,
    branch,
    orchestrationPath: parsed.orchestration,
  };

  let outcome = 'done';
  let reason;
  let next;

  const noop = specExists && (NOOP_DONE.includes(status) || status === 'superseded');
  if (noop) {
    if (status === 'superseded') {
      outcome = 'blocked';
      reason = 'superseded';
    }
  } else {
    events.append({
      event: 'guard',
      step: 'config',
      ok: true,
      checks: [{ id: 'config-valid', ok: true }],
      durationMs: 0,
    });

    if (!specExists) {
      const started = Date.now();
      const newArgs = ['new', slug, '--kind', lane, '--source', source];
      if (parsed.specsDir !== undefined) {
        newArgs.push('--specs-dir', parsed.specsDir);
      }
      const created = await cli(newArgs);
      const afterCreate = readSpecState(specDirAbs);
      const createdOk = created !== null && typeof created === 'object' && created.exitCode === 0
        && afterCreate.exists && statusOf(afterCreate) === 'draft';
      const guard = receipt([
        { id: 'config-valid', ok: problems.length === 0 },
        { id: 'source-present', ok: typeof source === 'string' && source.trim() !== '' },
        { id: 'spec-created', ok: createdOk },
      ]);
      const createdTransition = events.transition({
        step: 'create',
        guard,
        event: 'spec_created',
        durationMs: Date.now() - started,
        details: { spec: slug },
      });
      if (!createdTransition.ok) {
        outcome = 'blocked';
        reason = `create:${failedIds(guard).join(',')}`;
      } else {
        specExists = true;
        specState = afterCreate;
        status = 'draft';
        lane = parsed.kind ?? 'heavy';
        engineOptions.lane = lane;
      }
    }

    if (outcome !== 'blocked') {
      if (status === 'draft' || status === 'grilled') {
        const result = await authoringEngine(engineOptions);
        if (result?.outcome === 'paused') {
          outcome = 'paused';
          next = result.next;
        } else if (result?.outcome === 'blocked') {
          outcome = 'blocked';
          reason = result.reason;
        } else if (result?.outcome === 'continue') {
          const after = readSpecState(specDirAbs);
          const afterStatus = statusOf(after);
          if (afterStatus === 'approved' || afterStatus === 'in-progress') {
            engineOptions.lane = laneOf(after, lane);
            const executed = await executionEngine(engineOptions);
            if (executed?.outcome === 'done') {
              outcome = 'done';
            } else {
              outcome = 'blocked';
              reason = executed?.reason;
            }
          } else if (NOOP_DONE.includes(afterStatus)) {
            outcome = 'done';
          } else if (afterStatus === 'superseded') {
            outcome = 'blocked';
            reason = 'superseded';
          } else {
            outcome = 'blocked';
            reason = `unexpected-status:${afterStatus}`;
          }
        } else {
          outcome = 'blocked';
          reason = `authoring:${result?.outcome ?? 'unknown'}`;
        }
      } else if (status === 'approved' || status === 'in-progress') {
        const executed = await executionEngine(engineOptions);
        if (executed?.outcome === 'done') {
          outcome = 'done';
        } else {
          outcome = 'blocked';
          reason = executed?.reason;
        }
      } else {
        outcome = 'blocked';
        reason = `unknown-status:${status}`;
      }
    }
  }

  events.append({
    event: 'flow_finished',
    outcome,
    ...(reason !== undefined ? { reason } : {}),
  });

  const tasks = taskSummary(specDirAbs);
  if (json) {
    out(`${JSON.stringify(resultObject({
      runId, spec: slug, outcome, reason, next, tasks, events: log.events,
    }))}\n`);
  } else {
    out(`${formatOutcomeLine({
      outcome,
      spec: slug,
      tasks,
      events: log.events,
      reason,
      stage: next?.stage,
      command: next?.command,
    })}\n`);
  }

  return outcome === 'blocked' ? EXIT_FINDINGS : EXIT_OK;
}
