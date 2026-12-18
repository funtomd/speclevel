// The flow role runner: turn one role turn into a spawn of the configured role command,
// write its prompt and result files through a temp directory, and validate the result JSON.
//
// Turn result shape (every field always present):
//   {
//     ok: boolean,                 // every check passed
//     checks: [{ id, ok, reason }], // ids: 'turn-exit', 'session-continuity'; reason null on pass
//     exit: number | null,         // child exit code; null when not spawned, timed out or spawn error
//     timedOut: boolean,
//     durationMs: number,
//     session: string | null,      // session copied from a valid result when present
//     result: object | null,       // parsed result JSON when its shape validates
//     stdout: string,
//     stderr: string,
//   }
//
// A resume request without a prior session or without a usable `resumeCommand` fails
// `session-continuity` and spawns nothing.

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { expandArgv, TEMPLATE_VARIABLES } from './config.js';
import { builtinOpencodeArgv, roleArgv, roleValues, runCommand } from './runner.js';
import { resolveRef } from '../git.js';

const ROLE_NAMES = ['author', 'reviewer', 'worker'];
const HEX_SHA = /^[0-9a-fA-F]{7,40}$/;
const WHOLE_VARIABLE = /^\{([A-Za-z_][A-Za-z0-9_]*)\}$/;
const ANY_VARIABLE = /\{[A-Za-z_][A-Za-z0-9_]*\}/;
export const REVIEW_VERDICTS = Object.freeze(['APPROVED', 'CHANGES REQUESTED', 'BLOCKED']);

function validSession(value) {
  return typeof value === 'string' && value !== '';
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isBlockerFinding(entry) {
  return isPlainObject(entry) && entry.severity === 'blocker';
}

// The reviewer result has two accepted shapes: the legacy flow shape carrying `blockers`
// explicitly, and the V4 execution contract carrying `findings` and no `blockers` field. When
// `blockers` is absent the count is derived from findings with severity `blocker`; when both are
// present the explicit count wins and each is validated. Returns `{ ok, reason, blockers }`.
function reviewerBlockerInfo(result) {
  const fail = (reason) => ({ ok: false, reason, blockers: null });
  if (!REVIEW_VERDICTS.includes(result.verdict)) {
    return fail(`result.verdict must be one of: ${REVIEW_VERDICTS.join(', ')}`);
  }
  if (typeof result.reviewer !== 'string' || result.reviewer.trim() === '') {
    return fail('result.reviewer must be a non-empty string');
  }
  if (typeof result.summary !== 'string') {
    return fail('result.summary must be a string');
  }
  let explicit = null;
  if (result.blockers !== undefined) {
    if (!Number.isInteger(result.blockers) || result.blockers < 0) {
      return fail('result.blockers must be a non-negative integer');
    }
    explicit = result.blockers;
  }
  let findings = null;
  if (result.findings !== undefined) {
    if (!Array.isArray(result.findings) || !result.findings.every(isPlainObject)) {
      return fail('result.findings must be an array of objects');
    }
    findings = result.findings;
  }
  if (explicit === null && findings === null) {
    return fail('result.blockers or result.findings is required');
  }
  const blockerFindings = findings === null ? null : findings.filter(isBlockerFinding).length;
  const blockers = explicit === null ? blockerFindings : explicit;
  if (result.verdict === 'APPROVED' && ((blockerFindings !== null && blockerFindings > 0) || blockers > 0)) {
    return fail('APPROVED requires zero blocker findings');
  }
  if (result.verdict === 'CHANGES REQUESTED'
    && blockers === 0
    && !(findings !== null && findings.length > 0)) {
    return fail('CHANGES REQUESTED requires at least one finding or blocker');
  }
  return { ok: true, reason: null, blockers };
}

// Validate the shape of a role result object. Returns `{ ok, reason }`.
export function validateRoleResult(roleName, result) {
  const fail = (reason) => ({ ok: false, reason });
  if (!isPlainObject(result)) {
    return fail('result must be a JSON object');
  }
  if (result.session !== undefined && !validSession(result.session)) {
    return fail('result.session must be a non-empty string when present');
  }
  if (roleName === 'author') {
    if (typeof result.summary !== 'string') {
      return fail('result.summary must be a string');
    }
    return { ok: true, reason: null };
  }
  if (roleName === 'worker') {
    if (typeof result.commit !== 'string' || !HEX_SHA.test(result.commit)) {
      return fail('result.commit must be a 7-40 hex commit sha');
    }
    if (!Array.isArray(result.tests)) {
      return fail('result.tests must be an array of { command, exit }');
    }
    for (const entry of result.tests) {
      if (entry === null || typeof entry !== 'object' || typeof entry.command !== 'string' || !Number.isFinite(entry.exit)) {
        return fail('every result.tests entry must carry a string command and a numeric exit');
      }
    }
    if (typeof result.summary !== 'string') {
      return fail('result.summary must be a string');
    }
    const failing = result.tests.find((entry) => entry.exit !== 0);
    if (failing !== undefined) {
      return fail(`tests reported a failing command: ${failing.command} (exit ${failing.exit})`);
    }
    return { ok: true, reason: null };
  }
  if (roleName === 'reviewer') {
    const checked = reviewerBlockerInfo(result);
    return checked.ok ? { ok: true, reason: null } : fail(checked.reason);
  }
  return fail(`unknown role '${roleName}'`);
}

// Expand `resumeCommand` with `{session}` as a whole argv item, plus `{model}`, `{agent}` and
// `{effort}` through the existing whole-item template machinery. Returns `{ argv }` or `{ reason }`.
export function expandResumeArgv(role, session) {
  if (!validSession(session)) {
    return { reason: 'resume requested without a prior session id' };
  }
  if (role?.runner === 'opencode') {
    return { argv: builtinOpencodeArgv(role, { session }) };
  }
  if (role?.runner !== 'command') {
    return { reason: 'role is not a command runner' };
  }
  const raw = role?.resumeCommand;
  if (!Array.isArray(raw) || raw.length === 0) {
    return { reason: 'resume requested without a configured resumeCommand' };
  }
  let sawSession = false;
  const mapped = [];
  for (const item of raw) {
    if (typeof item !== 'string' || item === '') {
      return { reason: 'resumeCommand must contain only non-empty strings' };
    }
    const whole = WHOLE_VARIABLE.exec(item);
    if (whole !== null) {
      if (whole[1] === 'session') {
        sawSession = true;
        mapped.push(session);
      } else if (TEMPLATE_VARIABLES.includes(whole[1])) {
        mapped.push(item);
      } else {
        return { reason: `resumeCommand uses unknown template variable {${whole[1]}}` };
      }
      continue;
    }
    if (ANY_VARIABLE.test(item)) {
      return { reason: `resumeCommand item '${item}' must carry a template variable as the whole argv item` };
    }
    mapped.push(item);
  }
  if (!sawSession) {
    return { reason: 'resumeCommand must carry {session} as a whole argv item' };
  }
  try {
    return { argv: expandArgv(mapped, roleValues(role), 'resumeCommand') };
  } catch (error) {
    return { reason: error instanceof Error ? error.message : String(error) };
  }
}

function failedTurn(checks, extra = {}) {
  return {
    ok: false,
    checks,
    exit: null,
    timedOut: false,
    durationMs: 0,
    session: null,
    result: null,
    stdout: '',
    stderr: '',
    ...extra,
  };
}

export async function runRoleTurn(options) {
  const {
    projectRoot,
    spec,
    role,
    roleName,
    promptText = '',
    attempt,
    task,
    base,
    resume = false,
    session,
  } = options;

  if (!ROLE_NAMES.includes(roleName)) {
    return failedTurn([
      { id: 'session-continuity', ok: true, reason: null },
      { id: 'turn-exit', ok: false, reason: `unknown role '${roleName}'` },
    ]);
  }

  let argv;
  if (resume) {
    const expanded = expandResumeArgv(role, session);
    if (expanded.reason !== undefined) {
      return failedTurn([
        { id: 'session-continuity', ok: false, reason: expanded.reason },
        { id: 'turn-exit', ok: false, reason: 'turn was not spawned' },
      ]);
    }
    argv = expanded.argv;
  } else {
    try {
      if (role?.runner !== 'command' && role?.runner !== 'opencode') {
        throw new Error('role is not a command runner');
      }
      argv = roleArgv(role, 'command');
      if (argv === null) {
        throw new Error('role has no command argv');
      }
    } catch (error) {
      return failedTurn([
        { id: 'session-continuity', ok: true, reason: null },
        { id: 'turn-exit', ok: false, reason: error instanceof Error ? error.message : String(error) },
      ]);
    }
  }

  const baseValue = base !== undefined && base !== null && base !== ''
    ? String(base)
    : (resolveRef('HEAD', projectRoot) ?? 'HEAD');

  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-flow-role-'));
  const promptPath = path.join(dir, 'prompt.md');
  const resultPath = path.join(dir, 'result.json');
  try {
    writeFileSync(promptPath, String(promptText), 'utf8');
    const env = { ...process.env, ...(role?.env ?? {}) };
    delete env.SPECLEVEL_TASK;
    delete env.SPECLEVEL_SESSION;
    env.SPECLEVEL_SPEC = String(spec);
    env.SPECLEVEL_ROLE = roleName;
    if (task !== undefined && task !== null && task !== '') {
      env.SPECLEVEL_TASK = String(task);
    }
    env.SPECLEVEL_ATTEMPT = String(attempt);
    env.SPECLEVEL_BASE = baseValue;
    env.SPECLEVEL_RESULT = resultPath;
    env.SPECLEVEL_PROMPT_FILE = promptPath;
    if (resume) {
      env.SPECLEVEL_SESSION = session;
    }

    const run = await runCommand({
      argv,
      cwd: projectRoot,
      env,
      timeoutSec: role?.timeoutSec ?? 1800,
      windowsShim: true,
    });

    const checks = [{ id: 'session-continuity', ok: true, reason: null }];
    let exitReason = null;
    if (run.spawnError !== null && run.spawnError !== undefined) {
      exitReason = `spawn failed: ${run.spawnError}`;
    } else if (run.timedOut) {
      exitReason = 'role command timed out';
    } else if (run.exitCode !== 0) {
      exitReason = `role command exited ${run.exitCode}`;
    }

    let parsed = null;
    let normalized = null;
    let validation = { ok: false, reason: null };
    if (exitReason === null) {
      if (!existsSync(resultPath)) {
        validation = { ok: false, reason: `result file was not written: ${resultPath}` };
      } else {
        let parsedOk = false;
        try {
          parsed = JSON.parse(readFileSync(resultPath, 'utf8'));
          parsedOk = true;
        } catch (error) {
          validation = { ok: false, reason: `result JSON is invalid: ${error instanceof Error ? error.message : String(error)}` };
        }
        if (parsedOk) {
          validation = validateRoleResult(roleName, parsed);
          if (validation.ok && roleName === 'reviewer') {
            const info = reviewerBlockerInfo(parsed);
            normalized = { ...parsed, blockers: info.blockers };
          }
        }
      }
    }
    const turnOk = exitReason === null && validation.ok;
    checks.push({
      id: 'turn-exit',
      ok: turnOk,
      reason: turnOk ? null : (exitReason ?? validation.reason),
    });

    return {
      ok: checks.every((entry) => entry.ok),
      checks,
      exit: run.exitCode ?? null,
      timedOut: run.timedOut === true,
      durationMs: run.durationMs ?? 0,
      session: validation.ok && validSession(parsed?.session) ? parsed.session : null,
      result: validation.ok ? (normalized ?? parsed) : null,
      stdout: run.stdout ?? '',
      stderr: run.stderr ?? '',
    };
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // best effort: a temp directory the OS will clean is not a turn failure
    }
  }
}
