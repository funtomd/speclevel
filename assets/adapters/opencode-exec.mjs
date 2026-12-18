#!/usr/bin/env node
// Built-in minimal OpenCode adapter for `speclevel exec` and `speclevel flow` role commands.
//
// Role contract (same environment a flow-adapter reads):
//   SPECLEVEL_PROMPT_FILE  input prompt written by the orchestrator
//   SPECLEVEL_RESULT       output path for the parsed result JSON
//   SPECLEVEL_ROLE         role name: worker | reviewer | focused-reviewer | final-reviewer | author
//   SPECLEVEL_SESSION      session id to resume (absent on a fresh turn)
//
// It spawns `opencode run --standalone --format json --auto --model <model> --agent <agent>
// [--session <id>]` with a sanitized environment: every Orca-injected OPENCODE* variable is removed
// and OPENCODE_CONFIG_DIR points at a minimal config directory that defines the restricted worker
// agent (`speclevel-worker`) and the no-tool reviewer agent (`speclevel-reviewer`).
// HOME/USERPROFILE and the OpenCode data directory stay untouched, so provider auth and session
// storage keep working. The prompt is passed over stdin; the last JSON object in the final assistant
// text is written to SPECLEVEL_RESULT with the OpenCode session id.
//
// Usage:
//   node assets/adapters/opencode-exec.mjs [model] [agent]
//     [--model <id>] [--agent <name>] [--reviewer-agent <name>] [--session <id>]
//     [--opencode <path>] [--config-dir <dir>]
//
// Model/agent precedence: CLI value, positional value, SPECLEVEL_<ROLE>_MODEL/AGENT,
// SPECLEVEL_ROLE_MODEL/AGENT, default. Reviewer roles default to the no-tool `speclevel-reviewer`
// agent; other roles default to the restricted `speclevel-worker` agent.

import { spawn as nodeSpawn } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_MODEL = 'opencode-go/deepseek-v4.1-flash';
export const DEFAULT_WORKER_AGENT = 'speclevel-worker';
export const DEFAULT_REVIEWER_AGENT = 'speclevel-reviewer';

export const MINIMAL_CONFIG = Object.freeze({
  $schema: 'https://opencode.ai/config.json',
  agents: {
    'speclevel-worker': {
      mode: 'primary',
      description: 'Worker with only file reading, search, edit and shell tools enabled; no skills, web or subagents.',
      permissions: [
        { action: 'read', resource: '*', effect: 'allow' },
        { action: 'glob', resource: '*', effect: 'allow' },
        { action: 'grep', resource: '*', effect: 'allow' },
        { action: 'edit', resource: '*', effect: 'allow' },
        { action: 'shell', resource: '*', effect: 'allow' },
        { action: 'skill', resource: '*', effect: 'deny' },
        { action: 'webfetch', resource: '*', effect: 'deny' },
        { action: 'websearch', resource: '*', effect: 'deny' },
        { action: 'subagent', resource: '*', effect: 'deny' },
      ],
    },
    'speclevel-reviewer': {
      mode: 'primary',
      description: 'Read-only reviewer with every tool denied so the final review packet is one no-tool call.',
      permissions: [{ action: '*', resource: '*', effect: 'deny' }],
    },
  },
});

function nonEmpty(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function firstValue(...values) {
  for (const value of values) {
    const picked = nonEmpty(value);
    if (picked !== null) {
      return picked;
    }
  }
  return null;
}

function parseArgv(argv) {
  const options = {
    model: null, agent: null, reviewerAgent: null, session: null, opencode: null, configDir: null,
    help: false, positionals: [],
  };
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  const takeValue = (index, token) => {
    if (token.includes('=')) {
      return { value: token.slice(token.indexOf('=') + 1), next: index };
    }
    const value = tokens[index + 1];
    if (value === undefined) {
      throw new Error(`missing value for '${token}'`);
    }
    return { value, next: index + 1 };
  };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (token === '--model' || token === '-m' || token.startsWith('--model=') || token.startsWith('-m=')) {
      const { value, next } = takeValue(index, token);
      options.model = value;
      index = next;
      continue;
    }
    if (token === '--agent' || token === '-a' || token.startsWith('--agent=') || token.startsWith('-a=')) {
      const { value, next } = takeValue(index, token);
      options.agent = value;
      index = next;
      continue;
    }
    if (token === '--reviewer-agent' || token.startsWith('--reviewer-agent=')) {
      const { value, next } = takeValue(index, token);
      options.reviewerAgent = value;
      index = next;
      continue;
    }
    if (token === '--session' || token === '-s' || token.startsWith('--session=') || token.startsWith('-s=')) {
      const { value, next } = takeValue(index, token);
      options.session = value;
      index = next;
      continue;
    }
    if (token === '--opencode' || token.startsWith('--opencode=')) {
      const { value, next } = takeValue(index, token);
      options.opencode = value;
      index = next;
      continue;
    }
    if (token === '--config-dir' || token.startsWith('--config-dir=')) {
      const { value, next } = takeValue(index, token);
      options.configDir = value;
      index = next;
      continue;
    }
    if (token.startsWith('-') && token !== '-') {
      throw new Error(`unknown flag '${token}'`);
    }
    options.positionals.push(token);
  }
  if (options.positionals.length > 2) {
    throw new Error(`unexpected argument '${options.positionals[2]}'`);
  }
  if (options.model === null && options.positionals[0] !== undefined) {
    options.model = options.positionals[0];
  }
  if (options.agent === null && options.positionals[1] !== undefined) {
    options.agent = options.positionals[1];
  }
  return options;
}

export function isReviewerRole(role) {
  const value = String(role ?? '').trim().toLowerCase();
  return value === 'reviewer' || value === 'review' || value.endsWith('-reviewer');
}

function roleEnvKey(role, suffix) {
  const key = String(role ?? '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  return key === '' ? null : `SPECLEVEL_${key}_${suffix}`;
}

export function resolveSettings({ argv = [], env = process.env } = {}) {
  const options = parseArgv(argv);
  const role = firstValue(env.SPECLEVEL_ROLE) ?? 'worker';
  const reviewer = isReviewerRole(role);
  const roleModelKey = roleEnvKey(role, 'MODEL');
  const roleAgentKey = roleEnvKey(role, 'AGENT');
  const model = firstValue(
    options.model,
    roleModelKey === null ? null : env[roleModelKey],
    env.SPECLEVEL_ROLE_MODEL,
    env.SPECLEVEL_MODEL,
    DEFAULT_MODEL,
  );
  const reviewerDefault = reviewer
    ? (firstValue(options.reviewerAgent, env.SPECLEVEL_REVIEWER_AGENT, DEFAULT_REVIEWER_AGENT))
    : null;
  const agent = firstValue(
    options.agent,
    roleAgentKey === null ? null : env[roleAgentKey],
    env.SPECLEVEL_ROLE_AGENT,
    env.SPECLEVEL_AGENT,
    reviewerDefault,
    DEFAULT_WORKER_AGENT,
  );
  const session = firstValue(options.session, env.SPECLEVEL_SESSION);
  return {
    role,
    reviewer,
    model,
    agent,
    session,
    opencode: firstValue(options.opencode, env.OPENCODE_BIN, env.SPECLEVEL_OPENCODE_BIN),
    configDir: firstValue(options.configDir, env.SPECLEVEL_OPENCODE_CONFIG_DIR),
    promptFile: firstValue(env.SPECLEVEL_PROMPT_FILE),
    resultFile: firstValue(env.SPECLEVEL_RESULT),
    help: options.help,
  };
}

// Every Orca-injected OPENCODE* variable is removed, then only the minimal config location is set.
// HOME/USERPROFILE, APPDATA/LOCALAPPDATA and PATH stay as they are so auth.json and session storage
// under the OpenCode data directory remain reachable.
export function sanitizeChildEnv(env, configDir) {
  const clean = {};
  for (const [key, value] of Object.entries(env ?? {})) {
    if (value === undefined) {
      continue;
    }
    const upper = key.toUpperCase();
    if (upper === 'OPENCODE' || upper.startsWith('OPENCODE_')) {
      continue;
    }
    clean[key] = value;
  }
  clean.OPENCODE_CONFIG_DIR = configDir;
  clean.OPENCODE_CONFIG_CONTENT = '{}';
  return clean;
}

export function writeMinimalConfig(dir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'opencode.json'), `${JSON.stringify(MINIMAL_CONFIG, null, 2)}\n`, 'utf8');
  return dir;
}

export function buildOpencodeArgs({ model, agent, session } = {}) {
  const args = ['run', '--standalone', '--format', 'json', '--auto'];
  if (nonEmpty(model) !== null) {
    args.push('--model', nonEmpty(model));
  }
  if (nonEmpty(agent) !== null) {
    args.push('--agent', nonEmpty(agent));
  }
  if (nonEmpty(session) !== null) {
    args.push('--session', nonEmpty(session));
  }
  return args;
}

function isFile(file) {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function executableCandidates(bin, env, cwd) {
  let names = [bin];
  if (process.platform === 'win32' && !path.extname(bin)) {
    names = [`${bin}.exe`, `${bin}.cmd`, `${bin}.bat`, `${bin}.com`, bin];
  }
  const explicitPath = bin.includes('/') || bin.includes('\\') || path.isAbsolute(bin);
  if (explicitPath) {
    return names.map((name) => (path.isAbsolute(name) ? name : path.resolve(cwd, name)));
  }
  const dirs = String(env.PATH ?? env.Path ?? env.path ?? '')
    .split(process.platform === 'win32' ? ';' : ':')
    .map((entry) => entry.trim().replace(/^"+|"+$/g, ''))
    .filter((entry) => entry !== '');
  const results = [];
  for (const dir of dirs) {
    for (const name of names) {
      const full = path.join(dir, name);
      if (isFile(full)) {
        results.push(full);
        break;
      }
    }
    if (results.length > 0) {
      break;
    }
  }
  return results;
}

export function resolveOpencodeCommand(bin, env, cwd = process.cwd()) {
  const wanted = nonEmpty(bin) ?? 'opencode';
  const found = executableCandidates(wanted, env ?? {}, cwd).find((candidate) => isFile(candidate));
  if (found !== undefined) {
    return found;
  }
  return wanted;
}

// Copy of the runner's Windows cmd.exe quoting: a .cmd/.bat shim is spawned through
// `cmd.exe /d /s /c` with every token quoted, quotes doubled, `%` escaped and backslashes before a
// quote or the end of the token doubled so cmd.exe never expands a variable or eats a closing quote.
function quoteWindowsToken(token) {
  let out = '"';
  for (let index = 0; index < token.length; index += 1) {
    const char = token[index];
    if (char === '\\') {
      let run = 1;
      while (token[index + run] === '\\') {
        run += 1;
      }
      const next = token[index + run];
      out += '\\'.repeat(next === '"' || next === undefined ? run * 2 : run);
      index += run - 1;
    } else if (char === '"') {
      out += '""';
    } else if (char === '%') {
      out += '"^%"';
    } else {
      out += char;
    }
  }
  return `${out}"`;
}

function windowsCommandLine(argv) {
  return `"${argv.map(quoteWindowsToken).join(' ')}"`;
}

export function spawnPlan({ args, env, cwd = process.cwd(), opencode = null } = {}) {
  const command = resolveOpencodeCommand(opencode, env, cwd);
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(command)) {
    const comspec = env.ComSpec ?? env.COMSPEC ?? 'cmd.exe';
    return {
      command: comspec,
      args: ['/d', '/s', '/c', windowsCommandLine([command, ...args])],
      windowsVerbatimArguments: true,
    };
  }
  return { command, args, windowsVerbatimArguments: false };
}

function parseBalancedObject(source, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        const slice = source.slice(start, index + 1);
        try {
          const value = JSON.parse(slice);
          if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
            return { value, end: index + 1 };
          }
        } catch {
          // invalid braces in prose: keep scanning inner objects
        }
        return null;
      }
    }
  }
  return null;
}

// The last JSON object in the assistant text. Fenced code blocks and surrounding prose are
// tolerated; nested objects are skipped once the outer object parses.
export function extractJsonResult(text) {
  const source = String(text ?? '');
  let found = null;
  for (let index = source.indexOf('{'); index !== -1; index = source.indexOf('{', index + 1)) {
    const parsed = parseBalancedObject(source, index);
    if (parsed !== null) {
      found = parsed.value;
      index = parsed.end - 1;
    }
  }
  return found;
}

export function parseOpencodeOutput(stdout) {
  const events = [];
  for (const line of String(stdout ?? '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) {
      continue;
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed !== null && typeof parsed === 'object') {
        events.push(parsed);
      }
    } catch {
      // non-JSON progress line is ignored
    }
  }
  let session = null;
  for (const event of events) {
    const candidate = nonEmpty(event.sessionID) ?? nonEmpty(event.part?.sessionID);
    if (candidate !== null) {
      session = candidate;
      break;
    }
  }
  const text = events
    .filter((event) => event.type === 'text')
    .map((event) => (typeof event.part?.text === 'string' ? event.part.text : ''))
    .join('');
  const result = extractJsonResult(text) ?? (events.length === 0 ? extractJsonResult(stdout) : null);
  return { events, session, text, result };
}

function runChild({ spawnImpl, command, args, options, prompt, stdout, stderr }) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnImpl(command, args, options);
    } catch (error) {
      resolve({
        exitCode: null, signal: null, stdout: '', stderr: error instanceof Error ? error.message : String(error), error,
      });
      return;
    }
    let out = '';
    let err = '';
    let settled = false;
    const finish = (value) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve({ signal: null, ...value });
    };
    if (child.stdout !== null && child.stdout !== undefined && typeof child.stdout.on === 'function') {
      child.stdout.on('data', (chunk) => {
        out += String(chunk);
      });
    }
    if (child.stderr !== null && child.stderr !== undefined && typeof child.stderr.on === 'function') {
      child.stderr.on('data', (chunk) => {
        err += String(chunk);
      });
    }
    child.on('error', (error) => {
      finish({ exitCode: null, stdout: out, stderr: `${err}${error instanceof Error ? error.message : String(error)}`, error });
    });
    child.on('close', (code, signal) => {
      finish({
        exitCode: typeof code === 'number' ? code : 1,
        signal: typeof signal === 'string' ? signal : null,
        stdout: out,
        stderr: err,
        error: null,
      });
    });
    if (child.stdin !== null && child.stdin !== undefined && typeof child.stdin.end === 'function') {
      child.stdin.on?.('error', () => {});
      child.stdin.end(typeof prompt === 'string' ? prompt : '');
    }
  });
}

// Optional benchmark/diagnostic logging: one stdout JSONL stream and one meta JSON beside it,
// named with the same `<stamp>-exec-<role>-<spec>-<task>-a<attempt>` convention as the flow
// adapter. Nothing is created or read unless SPECLEVEL_OPENCODE_LOG_DIR is non-empty.
export function turnLogOf({ env, settings, cwd, args, startedAt, durationMs, run }) {
  const logDirValue = nonEmpty(env?.SPECLEVEL_OPENCODE_LOG_DIR);
  if (logDirValue === null) {
    return null;
  }
  const logDir = path.isAbsolute(logDirValue)
    ? logDirValue
    : path.resolve(nonEmpty(cwd) ?? process.cwd(), logDirValue);
  const role = nonEmpty(env?.SPECLEVEL_ROLE) ?? 'unknown';
  const spec = nonEmpty(env?.SPECLEVEL_SPEC) ?? 'spec';
  const task = nonEmpty(env?.SPECLEVEL_TASK) ?? 'stage';
  const attempt = nonEmpty(env?.SPECLEVEL_ATTEMPT) ?? '1';
  const protocol = `exec-${role}`;
  const timestamp = new Date(startedAt).toISOString().replace(/[:.]/g, '-');
  const stamp = `${timestamp}-${protocol}-${spec}-${task}-a${attempt}`;
  return {
    dir: logDir,
    stamp,
    logFile: path.join(logDir, `${stamp}.jsonl`),
    metaFile: path.join(logDir, `${stamp}.meta.json`),
    meta: {
      protocol,
      role,
      spec,
      task,
      attempt,
      resumeSession: settings?.session ?? '',
      cwd,
      args,
      startedAt: new Date(startedAt).toISOString(),
      durationMs,
      exit: run.exitCode ?? null,
      signal: run.signal ?? null,
      error: run.error ? String(run.error) : null,
    },
  };
}

function writeTurnLog(turnLog, run) {
  if (turnLog === null) {
    return;
  }
  mkdirSync(turnLog.dir, { recursive: true });
  writeFileSync(turnLog.logFile, typeof run.stdout === 'string' ? run.stdout : '', 'utf8');
  writeFileSync(turnLog.metaFile, `${JSON.stringify(turnLog.meta, null, 2)}\n`, 'utf8');
}

function usageText() {
  return [
    'Usage: node assets/adapters/opencode-exec.mjs [model] [agent]',
    '  [--model <id>] [--agent <name>] [--reviewer-agent <name>] [--session <id>]',
    '  [--opencode <path>] [--config-dir <dir>]',
    '',
    'Reads SPECLEVEL_PROMPT_FILE, SPECLEVEL_RESULT, SPECLEVEL_ROLE and SPECLEVEL_SESSION from the environment.',
  ].join('\n');
}

export async function runAdapter(options = {}) {
  const argv = options.argv ?? process.argv.slice(2);
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const spawnImpl = options.spawnImpl ?? nodeSpawn;
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;

  let settings;
  try {
    settings = resolveSettings({ argv, env });
  } catch (error) {
    stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
  if (settings.help) {
    stdout.write(`${usageText()}\n`);
    return 0;
  }
  if (settings.promptFile === null || settings.resultFile === null) {
    stderr.write('SPECLEVEL_PROMPT_FILE and SPECLEVEL_RESULT are required\n');
    return 2;
  }
  let prompt;
  try {
    prompt = readFileSync(settings.promptFile, 'utf8');
  } catch (error) {
    stderr.write(`cannot read prompt file ${settings.promptFile}: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }

  let temporaryConfigDir = null;
  let configDir = settings.configDir;
  try {
    if (configDir === null) {
      temporaryConfigDir = mkdtempSync(path.join(tmpdir(), 'speclevel-opencode-'));
      configDir = writeMinimalConfig(temporaryConfigDir);
    } else if (!existsSync(path.join(configDir, 'opencode.json'))
      && !existsSync(path.join(configDir, 'opencode.jsonc'))) {
      writeMinimalConfig(configDir);
    }

    const childEnv = sanitizeChildEnv(env, configDir);
    const args = buildOpencodeArgs(settings);
    const plan = spawnPlan({ args, env: childEnv, cwd, opencode: settings.opencode });
    const startedAtMs = Date.now();
    const run = await runChild({
      spawnImpl,
      command: plan.command,
      args: plan.args,
      options: {
        cwd,
        env: childEnv,
        windowsHide: true,
        windowsVerbatimArguments: plan.windowsVerbatimArguments,
        stdio: ['pipe', 'pipe', 'pipe'],
      },
      prompt,
      stdout,
      stderr,
    });
    const durationMs = Math.max(0, Date.now() - startedAtMs);
    const turnLog = turnLogOf({
      env, settings, cwd, args, startedAt: startedAtMs, durationMs, run,
    });
    writeTurnLog(turnLog, run);
    if (run.stderr !== '') {
      stderr.write(run.stderr.endsWith('\n') ? run.stderr : `${run.stderr}\n`);
    }
    const parsed = parseOpencodeOutput(run.stdout);
    if (parsed.result === null) {
      stderr.write(`no JSON result object found in opencode output (exit ${String(run.exitCode)})\n`);
      return run.exitCode !== null && run.exitCode !== 0 ? run.exitCode : 1;
    }
    const result = { ...parsed.result };
    if (parsed.session !== null) {
      result.session = parsed.session;
    }
    writeFileSync(settings.resultFile, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
    return run.exitCode !== null && run.exitCode !== 0 ? run.exitCode : 0;
  } finally {
    if (temporaryConfigDir !== null) {
      try {
        rmSync(temporaryConfigDir, { recursive: true, force: true });
      } catch {
        // best effort: a temp config dir the OS will clean is not a turn failure
      }
    }
  }
}

// A global nvm-windows install reaches node_modules through a junction: argv[1] keeps the junction
// path while import.meta.url is already the real path, so compare canonical paths, not strings.
function canonicalPath(file) {
  try {
    return realpathSync(file);
  } catch {
    return path.resolve(file);
  }
}

export function isMainModule(invokedPath, selfPath, platform = process.platform) {
  const invoked = canonicalPath(invokedPath);
  const self = canonicalPath(selfPath);
  return platform === 'win32' ? invoked.toLowerCase() === self.toLowerCase() : invoked === self;
}

const isMain = process.argv[1] !== undefined
  && isMainModule(process.argv[1], fileURLToPath(import.meta.url));

if (isMain) {
  runAdapter().then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
