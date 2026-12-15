// `.speclevel/orchestration.json`: the optional, self-versioned configuration for `run`.
//
// It is separate from `.speclevel/config.json` on purpose: the orchestration is an execution
// adapter around the deterministic core, not a property of the project's specification layout.
// When the file is absent the default is the safe manual handoff (worker runner `manual`), so
// `run` still works as a next-step printer. The file is validated strictly and never passed to a
// shell: a command is an argv array, and a template variable is allowed only as a whole argv item.

import path from 'node:path';

import { CliError, EXIT_ERROR } from '../exit.js';
import { readText } from '../fs-utils.js';

export const ORCHESTRATION_VERSION = 1;

export const DEFAULT_ORCHESTRATION_REL = ['.speclevel', 'orchestration.json'];

// The configuration an absent file means. It is returned as written, without filler fields.
export const DEFAULT_ORCHESTRATION_CONFIG = Object.freeze({
  version: ORCHESTRATION_VERSION,
  isolation: 'workspace',
  concurrency: 1,
  roles: Object.freeze({
    worker: Object.freeze({ runner: 'manual' }),
  }),
});

export const ISOLATIONS = Object.freeze(['workspace', 'task', 'worktree']);
export const RUNNERS = Object.freeze(['manual', 'command']);
export const TEMPLATE_VARIABLES = Object.freeze(['model', 'agent', 'effort']);

const TOP_KEYS = new Set(['version', 'isolation', 'concurrency', 'shared', 'roles', 'verify', 'humanGate']);
const SHARED_KEYS = new Set(['parallelWrite']);
const ROLE_NAMES = new Set(['worker', 'reviewer']);
const ROLE_KEYS = new Set([
  'runner', 'command', 'model', 'agent', 'effort', 'env', 'timeoutSec', 'attempts', 'preflight', 'readOnly',
]);
const HUMAN_GATE_KEYS = new Set(['required', 'mode', 'reason']);

function configError(description) {
  return new CliError('E_CONFIG', description, EXIT_ERROR);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function unknownKeys(body, allowed, where) {
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) {
      throw configError(`${where} declares unknown key '${key}'`);
    }
  }
}

// A template variable is `{name}`. It may stand only as a whole argv item, and only for one of the
// three declared names whose value the role sets. A `${...}` or `$(...)` shell fragment is never
// interpreted here: argv is spawned directly and the shell is never involved.
const WHOLE_VARIABLE = /^\{([A-Za-z_][A-Za-z0-9_]*)\}$/;
const ANY_VARIABLE = /\{([A-Za-z_][A-Za-z0-9_]*)\}/;

export function validateTemplateArgv(argv, where, values) {
  if (!Array.isArray(argv) || argv.length === 0) {
    throw configError(`${where} must be a non-empty array of strings`);
  }
  const resolved = [];
  for (const item of argv) {
    if (typeof item !== 'string' || item === '') {
      throw configError(`${where} must contain only non-empty strings`);
    }
    const whole = WHOLE_VARIABLE.exec(item);
    if (whole !== null) {
      const name = whole[1];
      if (!TEMPLATE_VARIABLES.includes(name)) {
        throw configError(`${where} uses unknown template variable {${name}}; allowed: ${TEMPLATE_VARIABLES.map((v) => `{${v}}`).join(', ')}`);
      }
      const value = values === null || values === undefined ? undefined : values[name];
      if (typeof value !== 'string' || value === '') {
        throw configError(`${where} uses {${name}}, but that role sets no ${name}`);
      }
      resolved.push(item);
      continue;
    }
    const embedded = ANY_VARIABLE.exec(item);
    if (embedded !== null) {
      throw configError(
        `${where} item '${item}' embeds template variable {${embedded[1]}}; a template variable must be the whole argv item`,
      );
    }
    resolved.push(item);
  }
  return resolved;
}

// Resolve a validated argv array against a role's values. Whole-item variables only; the function
// refuses anything it did not validate first.
export function expandArgv(argv, values, where = 'command') {
  validateTemplateArgv(argv, where, values);
  return argv.map((item) => {
    const whole = WHOLE_VARIABLE.exec(item);
    if (whole === null) {
      return item;
    }
    return values[whole[1]];
  });
}

// A command written as one string is split without a shell: whitespace separates argv items and
// single or double quotes group them. No operator, glob or variable is interpreted.
export function splitCommandString(text, where = 'command') {
  const source = String(text ?? '');
  const tokens = [];
  let current = '';
  let started = false;
  let quote = null;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quote !== null) {
      if (char === quote) {
        quote = null;
      } else if (char === '\\' && quote === '"' && index + 1 < source.length) {
        index += 1;
        current += source[index];
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      started = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (started || current !== '') {
        tokens.push(current);
        current = '';
        started = false;
      }
      continue;
    }
    current += char;
    started = true;
  }
  if (quote !== null) {
    throw configError(`${where} has an unterminated quote`);
  }
  if (started || current !== '') {
    tokens.push(current);
  }
  if (tokens.length === 0) {
    throw configError(`${where} is empty`);
  }
  return tokens;
}

function roleError(where, description) {
  return configError(`${where} ${description}`);
}

function validateRole(name, raw, file) {
  const where = `${file}: roles.${name}`;
  if (!isPlainObject(raw)) {
    throw roleError(where, 'must be an object');
  }
  unknownKeys(raw, ROLE_KEYS, where);
  if (raw.runner === undefined) {
    throw roleError(where, 'must declare runner "manual" or "command"');
  }
  if (!RUNNERS.includes(raw.runner)) {
    throw roleError(where, `declares unknown runner '${raw.runner}'; expected manual or command`);
  }
  for (const field of ['model', 'agent', 'effort']) {
    if (raw[field] !== undefined && (typeof raw[field] !== 'string' || raw[field].trim() === '')) {
      throw roleError(where, `declares a ${field} that is not a non-empty string`);
    }
  }
  const values = { model: raw.model, agent: raw.agent, effort: raw.effort };
  let command;
  if (raw.runner === 'command' && raw.command === undefined) {
    throw roleError(where, 'runner "command" needs a command argv array');
  }
  if (raw.command !== undefined) {
    if (!Array.isArray(raw.command)) {
      throw roleError(where, 'declares a command that is not an argv array; a shell string is refused');
    }
    command = validateTemplateArgv(raw.command, `${where}.command`, values);
  }
  let env = {};
  if (raw.env !== undefined) {
    if (!isPlainObject(raw.env)) {
      throw roleError(where, 'declares an env that is not an object of string values');
    }
    for (const [key, value] of Object.entries(raw.env)) {
      if (typeof value !== 'string') {
        throw roleError(where, `declares env ${key} that is not a string`);
      }
      env[key] = value;
    }
  }
  let timeoutSec = 1800;
  if (raw.timeoutSec !== undefined) {
    if (typeof raw.timeoutSec !== 'number' || !Number.isFinite(raw.timeoutSec) || raw.timeoutSec <= 0) {
      throw roleError(where, 'declares a timeoutSec that is not a positive number');
    }
    timeoutSec = raw.timeoutSec;
  }
  let attempts = 1;
  if (raw.attempts !== undefined) {
    if (!Number.isInteger(raw.attempts) || raw.attempts < 1) {
      throw roleError(where, 'declares an attempts value that is not an integer >= 1');
    }
    attempts = raw.attempts;
  }
  let preflight;
  if (raw.preflight !== undefined) {
    if (!Array.isArray(raw.preflight)) {
      throw roleError(where, 'declares a preflight that is not an argv array');
    }
    preflight = raw.preflight.length === 0
      ? []
      : validateTemplateArgv(raw.preflight, `${where}.preflight`, values);
  }
  if (raw.readOnly !== undefined && typeof raw.readOnly !== 'boolean') {
    throw roleError(where, 'declares a readOnly that is not a boolean');
  }
  const readOnly = raw.readOnly === undefined ? name === 'reviewer' : raw.readOnly;
  if (name === 'worker' && readOnly === true) {
    throw roleError(where, 'may not be readOnly; only a reviewer role may be read-only');
  }
  const role = { runner: raw.runner, env, timeoutSec, attempts, readOnly };
  if (command !== undefined) role.command = command;
  for (const field of ['model', 'agent', 'effort']) {
    if (raw[field] !== undefined) role[field] = raw[field];
  }
  if (preflight !== undefined) role.preflight = preflight;
  return role;
}

function validateHumanGate(raw, file) {
  const fallback = { required: 'required' };
  if (raw === undefined) {
    return fallback;
  }
  if (typeof raw === 'string') {
    if (raw === 'required') {
      return fallback;
    }
    if (raw === 'auto') {
      throw configError(`${file}: humanGate auto needs a non-empty reason`);
    }
    throw configError(`${file}: humanGate must be "required", "auto" or an object`);
  }
  if (!isPlainObject(raw)) {
    throw configError(`${file}: humanGate must be an object`);
  }
  unknownKeys(raw, HUMAN_GATE_KEYS, `${file}: humanGate`);
  const mode = raw.required ?? raw.mode ?? 'required';
  if (raw.required !== undefined && raw.mode !== undefined && raw.required !== raw.mode) {
    throw configError(`${file}: humanGate declares two different modes`);
  }
  if (mode !== 'required' && mode !== 'auto') {
    throw configError(`${file}: humanGate mode must be "required" or "auto"`);
  }
  if (raw.reason !== undefined && typeof raw.reason !== 'string') {
    throw configError(`${file}: humanGate reason must be a string`);
  }
  if (mode === 'auto' && (typeof raw.reason !== 'string' || raw.reason.trim() === '')) {
    throw configError(`${file}: humanGate auto requires a non-empty reason`);
  }
  return mode === 'auto'
    ? { required: 'auto', reason: raw.reason.trim() }
    : { required: 'required' };
}

export function validateOrchestrationConfig(body, file = 'orchestration.json') {
  if (!isPlainObject(body)) {
    throw configError(`${file} must contain a JSON object`);
  }
  unknownKeys(body, TOP_KEYS, file);
  if (body.version !== ORCHESTRATION_VERSION) {
    throw configError(`${file} must declare version ${ORCHESTRATION_VERSION}`);
  }
  const isolation = body.isolation === undefined ? 'workspace' : body.isolation;
  if (!ISOLATIONS.includes(isolation)) {
    throw configError(`${file} declares isolation "${isolation}"; expected ${ISOLATIONS.join(', ')}`);
  }
  const concurrency = body.concurrency === undefined ? 1 : body.concurrency;
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw configError(`${file} declares a concurrency that is not a positive integer`);
  }
  if (concurrency > 1) {
    throw configError(
      `${file} declares concurrency ${concurrency}; the built-in sequential runner supports only 1. `
        + 'Use an external orchestrator for parallel dispatch (no own parallel scheduler in this runner)',
    );
  }
  let shared = { parallelWrite: false };
  if (body.shared !== undefined) {
    if (!isPlainObject(body.shared)) {
      throw configError(`${file}: shared must be an object`);
    }
    unknownKeys(body.shared, SHARED_KEYS, `${file}: shared`);
    if (body.shared.parallelWrite !== undefined && typeof body.shared.parallelWrite !== 'boolean') {
      throw configError(`${file}: shared.parallelWrite must be a boolean`);
    }
    shared = { parallelWrite: body.shared.parallelWrite === true };
  }
  if (!isPlainObject(body.roles)) {
    throw configError(`${file}: roles must be an object`);
  }
  for (const name of Object.keys(body.roles)) {
    if (!ROLE_NAMES.has(name)) {
      throw configError(`${file}: roles declares unknown role '${name}'; expected worker or reviewer`);
    }
  }
  if (body.roles.worker === undefined) {
    throw configError(`${file}: roles.worker is required`);
  }
  const roles = { worker: validateRole('worker', body.roles.worker, file) };
  if (body.roles.reviewer !== undefined) {
    roles.reviewer = validateRole('reviewer', body.roles.reviewer, file);
  }
  let verify;
  if (body.verify !== undefined) {
    const worker = roles.worker;
    const values = { model: worker.model, agent: worker.agent, effort: worker.effort };
    if (typeof body.verify === 'string') {
      verify = validateTemplateArgv(splitCommandString(body.verify, `${file}: verify`), `${file}: verify`, values);
    } else if (Array.isArray(body.verify)) {
      verify = validateTemplateArgv(body.verify, `${file}: verify`, values);
    } else {
      throw configError(`${file}: verify must be a command string or an argv array of strings`);
    }
  }
  const humanGate = validateHumanGate(body.humanGate, file);
  const config = { version: ORCHESTRATION_VERSION, isolation, concurrency, shared, roles, humanGate };
  if (verify !== undefined) config.verify = verify;
  return config;
}

// Read the orchestration configuration. An absent default file means the defaults; an explicit
// `--orchestration` path that does not exist is a fault because the caller named it.
export function readOrchestrationConfig(rootDir, overridePath) {
  const root = rootDir === undefined || rootDir === null || rootDir === '' ? '.' : String(rootDir);
  const explicit = typeof overridePath === 'string' && overridePath !== '';
  const file = explicit
    ? (path.isAbsolute(overridePath) ? overridePath : path.resolve(root, overridePath))
    : path.join(root, ...DEFAULT_ORCHESTRATION_REL);
  let text;
  try {
    text = readText(file);
  } catch (error) {
    if (error instanceof CliError && error.code === 'E_IO' && error.cause?.code === 'ENOENT') {
      if (explicit) {
        throw configError(`orchestration config ${file} does not exist`);
      }
      return {
        version: DEFAULT_ORCHESTRATION_CONFIG.version,
        isolation: DEFAULT_ORCHESTRATION_CONFIG.isolation,
        concurrency: DEFAULT_ORCHESTRATION_CONFIG.concurrency,
        roles: { worker: { runner: DEFAULT_ORCHESTRATION_CONFIG.roles.worker.runner } },
      };
    }
    throw error;
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw configError(`${file} is not valid JSON`);
  }
  return validateOrchestrationConfig(body, file);
}
