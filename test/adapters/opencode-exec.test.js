// Built-in OpenCode adapter unit tests: argument and environment sanitization, minimal config
// generation, result parsing and the role result write, all with a mock spawn (no live model).

import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  DEFAULT_MODEL,
  DEFAULT_REVIEWER_AGENT,
  DEFAULT_WORKER_AGENT,
  buildOpencodeArgs,
  extractJsonResult,
  isMainModule,
  parseOpencodeOutput,
  resolveSettings,
  runAdapter,
  sanitizeChildEnv,
  turnLogOf,
  writeMinimalConfig,
} from '../../assets/adapters/opencode-exec.mjs';
import { validateRoleResult } from '../../src/orchestration/flow-roles.js';

function scriptedSpawn({ stdout = '', stderr = '', code = 0, signal = null, error = null, onSpawn = null } = {}) {
  const calls = [];
  const spawnImpl = (command, args, options) => {
    calls.push({ command, args, options });
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.prompt = null;
    child.stdin = {
      on() {},
      end(prompt) {
        child.prompt = prompt;
        process.nextTick(() => {
          if (error !== null) {
            child.emit('error', error);
            return;
          }
          if (stdout !== '') {
            child.stdout.emit('data', Buffer.from(stdout));
          }
          if (stderr !== '') {
            child.stderr.emit('data', Buffer.from(stderr));
          }
          child.emit('close', code, signal);
        });
      },
    };
    child.kill = () => {};
    spawnImpl.lastChild = child;
    if (onSpawn !== null) {
      onSpawn({ command, args, options, child });
    }
    return child;
  };
  spawnImpl.calls = calls;
  return spawnImpl;
}

function eventStream(session, text) {
  return [
    { type: 'step_start', sessionID: session, part: { sessionID: session } },
    { type: 'text', sessionID: session, part: { sessionID: session, text } },
    { type: 'step_finish', sessionID: session, part: { tokens: { input: 10, output: 2 } } },
  ].map((event) => JSON.stringify(event)).join('\n') + '\n';
}

function scratch(files = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-adapter-test-'));
  for (const [name, text] of Object.entries(files)) {
    const full = path.join(dir, ...name.split('/'));
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text, 'utf8');
  }
  return dir;
}

test('sanitizeChildEnv removes every injected OPENCODE variable and keeps auth/session env', () => {
  const env = {
    HOME: '/home/test',
    USERPROFILE: 'C:\\Users\\test',
    APPDATA: 'C:\\Users\\test\\AppData\\Roaming',
    LOCALAPPDATA: 'C:\\Users\\test\\AppData\\Local',
    PATH: 'C:\\bin',
    OPENCODE: '1',
    OPENCODE_CONFIG_DIR: 'C:\\orca\\config',
    OPENCODE_CONFIG_CONTENT: '{"skills":{"paths":["heavy"]}}',
    OPENCODE_CLIENT: 'acp',
    OPENCODE_ENABLE_QUESTION_TOOL: 'false',
    OPENCODE_TERMINAL: '1',
    OPENCODE_SESSION_ID: 'ses_orca',
    SPECLEVEL_ROLE: 'worker',
    OPENCODE_EXTRA_FLAG: 'drop-me',
  };
  const clean = sanitizeChildEnv(env, 'C:\\min\\cfg');
  assert.equal(clean.OPENCODE_CONFIG_DIR, 'C:\\min\\cfg');
  assert.equal(clean.OPENCODE_CONFIG_CONTENT, '{}');
  for (const key of [
    'OPENCODE', 'OPENCODE_CLIENT', 'OPENCODE_ENABLE_QUESTION_TOOL', 'OPENCODE_TERMINAL',
    'OPENCODE_SESSION_ID', 'OPENCODE_EXTRA_FLAG',
  ]) {
    assert.equal(Object.hasOwn(clean, key), false, `${key} is removed`);
  }
  assert.equal(clean.HOME, '/home/test');
  assert.equal(clean.USERPROFILE, 'C:\\Users\\test');
  assert.equal(clean.APPDATA, 'C:\\Users\\test\\AppData\\Roaming');
  assert.equal(clean.LOCALAPPDATA, 'C:\\Users\\test\\AppData\\Local');
  assert.equal(clean.PATH, 'C:\\bin');
  assert.equal(clean.SPECLEVEL_ROLE, 'worker');
});

test('resolveSettings picks model and agent from argv, role env and defaults', () => {
  const worker = resolveSettings({
    argv: [],
    env: { SPECLEVEL_ROLE: 'worker', SPECLEVEL_PROMPT_FILE: 'p', SPECLEVEL_RESULT: 'r' },
  });
  assert.equal(worker.model, DEFAULT_MODEL);
  assert.equal(worker.agent, DEFAULT_WORKER_AGENT);
  assert.equal(worker.agent, 'speclevel-worker');
  assert.equal(worker.session, null);

  const reviewer = resolveSettings({
    argv: [],
    env: { SPECLEVEL_ROLE: 'final-reviewer' },
  });
  assert.equal(reviewer.reviewer, true);
  assert.equal(reviewer.agent, DEFAULT_REVIEWER_AGENT);
  assert.equal(reviewer.agent, 'speclevel-reviewer');

  const positional = resolveSettings({
    argv: ['model-x', 'agent-y'],
    env: { SPECLEVEL_ROLE: 'worker' },
  });
  assert.equal(positional.model, 'model-x');
  assert.equal(positional.agent, 'agent-y');

  const flags = resolveSettings({
    argv: ['--model', 'model-z', '--agent=agent-z', '--session', 'ses_prev'],
    env: { SPECLEVEL_ROLE: 'worker' },
  });
  assert.equal(flags.model, 'model-z');
  assert.equal(flags.agent, 'agent-z');
  assert.equal(flags.session, 'ses_prev');

  const roleEnv = resolveSettings({
    argv: [],
    env: {
      SPECLEVEL_ROLE: 'worker',
      SPECLEVEL_WORKER_MODEL: 'worker-model',
      SPECLEVEL_WORKER_AGENT: 'worker-agent',
      SPECLEVEL_SESSION: 'ses_env',
    },
  });
  assert.equal(roleEnv.model, 'worker-model');
  assert.equal(roleEnv.agent, 'worker-agent');
  assert.equal(roleEnv.session, 'ses_env');

  const genericRoleEnv = resolveSettings({
    argv: [],
    env: {
      SPECLEVEL_ROLE: 'reviewer',
      SPECLEVEL_ROLE_MODEL: 'role-model',
      SPECLEVEL_ROLE_AGENT: 'role-agent',
      SPECLEVEL_REVIEWER_AGENT: 'reviewer-override',
    },
  });
  assert.equal(genericRoleEnv.model, 'role-model');
  assert.equal(genericRoleEnv.agent, 'reviewer-override');
  const reviewerOverride = resolveSettings({
    argv: ['--reviewer-agent', 'custom-reviewer'],
    env: { SPECLEVEL_ROLE: 'reviewer' },
  });
  assert.equal(reviewerOverride.agent, 'custom-reviewer');
});

test('buildOpencodeArgs uses standalone json run and only adds --session on resume', () => {
  assert.deepEqual(
    buildOpencodeArgs({ model: 'opencode-go/deepseek-v4.1-flash', agent: 'build' }),
    ['run', '--standalone', '--format', 'json', '--auto', '--model', 'opencode-go/deepseek-v4.1-flash', '--agent', 'build'],
  );
  assert.deepEqual(
    buildOpencodeArgs({ model: 'm', agent: 'a', session: 'ses_1' }),
    ['run', '--standalone', '--format', 'json', '--auto', '--model', 'm', '--agent', 'a', '--session', 'ses_1'],
  );
});

test('writeMinimalConfig defines the restricted worker and the no-tool reviewer agents', () => {
  const dir = scratch();
  try {
    writeMinimalConfig(path.join(dir, 'cfg'));
    const config = JSON.parse(readFileSync(path.join(dir, 'cfg', 'opencode.json'), 'utf8'));
    const worker = config.agents['speclevel-worker'];
    assert.equal(worker.mode, 'primary');
    assert.deepEqual(worker.permissions, [
      { action: 'read', resource: '*', effect: 'allow' },
      { action: 'glob', resource: '*', effect: 'allow' },
      { action: 'grep', resource: '*', effect: 'allow' },
      { action: 'edit', resource: '*', effect: 'allow' },
      { action: 'shell', resource: '*', effect: 'allow' },
      { action: 'skill', resource: '*', effect: 'deny' },
      { action: 'webfetch', resource: '*', effect: 'deny' },
      { action: 'websearch', resource: '*', effect: 'deny' },
      { action: 'subagent', resource: '*', effect: 'deny' },
    ]);
    const reviewer = config.agents['speclevel-reviewer'];
    assert.equal(reviewer.mode, 'primary');
    assert.deepEqual(reviewer.permissions, [{ action: '*', resource: '*', effect: 'deny' }]);
    assert.equal(DEFAULT_WORKER_AGENT, 'speclevel-worker');
    assert.equal(DEFAULT_REVIEWER_AGENT, 'speclevel-reviewer');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('result parsing: fenced and prose JSON, last object wins, session is read from events', () => {
  assert.deepEqual(extractJsonResult('prose before\n```json\n{"a":1}\n```\nafter'), { a: 1 });
  assert.deepEqual(
    extractJsonResult('first {"a":1} then {"b":{"c":2}} end'),
    { b: { c: 2 } },
  );
  assert.equal(extractJsonResult('no json here {not valid}'), null);
  const parsed = parseOpencodeOutput(eventStream('ses_parsed', '```json\n{"ok":true}\n```'));
  assert.equal(parsed.session, 'ses_parsed');
  assert.deepEqual(parsed.result, { ok: true });
  assert.equal(parseOpencodeOutput('plain output only').result, null);
});

test('runAdapter writes the result with session and passes a sanitized env and args to spawn', async () => {
  const dir = scratch({ 'prompt.md': 'the role prompt' });
  try {
    const resultFile = path.join(dir, 'result.json');
    let seenConfigDir = null;
    let seenConfigText = null;
    const spawnImpl = scriptedSpawn({
      stdout: eventStream('ses_spawn_1', 'Here is the result:\n```json\n{"task":"1","summary":"done"}\n```'),
      onSpawn: ({ options }) => {
        seenConfigDir = options.env.OPENCODE_CONFIG_DIR;
        seenConfigText = readFileSync(path.join(seenConfigDir, 'opencode.json'), 'utf8');
      },
    });
    const env = {
      HOME: 'C:\\Users\\test',
      USERPROFILE: 'C:\\Users\\test',
      OPENCODE: '1',
      OPENCODE_CLIENT: 'acp',
      OPENCODE_SESSION_ID: 'ses_orca',
      OPENCODE_CONFIG_CONTENT: '{"heavy":true}',
      SPECLEVEL_ROLE: 'worker',
      SPECLEVEL_PROMPT_FILE: path.join(dir, 'prompt.md'),
      SPECLEVEL_RESULT: resultFile,
    };
    const out = [];
    const err = [];
    const code = await runAdapter({
      argv: ['model-a', 'agent-b'],
      env,
      cwd: dir,
      spawnImpl,
      stdout: { write: (text) => out.push(text) },
      stderr: { write: (text) => err.push(text) },
    });
    assert.equal(code, 0);
    assert.equal(err.join(''), '');
    assert.equal(spawnImpl.calls.length, 1);
    const call = spawnImpl.calls[0];
    assert.ok(call.args.includes('--model') && call.args.includes('model-a'));
    assert.ok(call.args.includes('--agent') && call.args.includes('agent-b'));
    assert.equal(call.args.includes('--session'), false, 'a fresh turn carries no --session');
    assert.equal(call.options.env.OPENCODE_CLIENT, undefined);
    assert.equal(call.options.env.OPENCODE_SESSION_ID, undefined);
    assert.equal(call.options.env.OPENCODE_CONFIG_CONTENT, '{}');
    assert.equal(call.options.env.USERPROFILE, 'C:\\Users\\test');
    assert.match(seenConfigText, /"speclevel-reviewer"/);
    assert.equal(JSON.parse(readFileSync(resultFile, 'utf8')).session, 'ses_spawn_1');
    assert.equal(JSON.parse(readFileSync(resultFile, 'utf8')).task, '1');
    assert.equal(spawnImpl.lastChild.prompt, 'the role prompt');
    assert.equal(existsSync(seenConfigDir), false, 'the temporary config dir is removed after the turn');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runAdapter resumes via SPECLEVEL_SESSION and routes reviewer roles to the no-tool agent', async () => {
  const dir = scratch({ 'prompt.md': 'review prompt' });
  try {
    const resultFile = path.join(dir, 'result.json');
    const spawnImpl = scriptedSpawn({
      stdout: eventStream('ses_resumed_1', '{"verdict":"APPROVED","reviewer":"r","summary":"ok","findings":[],"testsReviewed":[]}'),
    });
    const code = await runAdapter({
      argv: [],
      env: {
        SPECLEVEL_ROLE: 'reviewer',
        SPECLEVEL_PROMPT_FILE: path.join(dir, 'prompt.md'),
        SPECLEVEL_RESULT: resultFile,
        SPECLEVEL_SESSION: 'ses_prev',
      },
      cwd: dir,
      spawnImpl,
      stdout: { write() {} },
      stderr: { write() {} },
    });
    assert.equal(code, 0);
    const call = spawnImpl.calls[0];
    assert.ok(call.args.includes('--session'));
    assert.equal(call.args[call.args.indexOf('--session') + 1], 'ses_prev');
    assert.equal(call.args[call.args.indexOf('--agent') + 1], DEFAULT_REVIEWER_AGENT);
    const written = JSON.parse(readFileSync(resultFile, 'utf8'));
    assert.equal(written.verdict, 'APPROVED');
    assert.equal(written.session, 'ses_resumed_1');
    assert.deepEqual(written.findings, []);
    assert.deepEqual(written.testsReviewed, []);
    assert.equal(Object.hasOwn(written, 'blockers'), false, 'the adapter writes the V4 reviewer shape unchanged');
    assert.equal(validateRoleResult('reviewer', written).ok, true, 'the written reviewer result validates without blockers');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('diagnostic logging stays silent when SPECLEVEL_OPENCODE_LOG_DIR is absent', async () => {
  const dir = scratch({ 'prompt.md': 'prompt' });
  try {
    const resultFile = path.join(dir, 'result.json');
    const spawnImpl = scriptedSpawn({
      stdout: eventStream('ses_silent', '{"ok":true}'),
    });
    const code = await runAdapter({
      argv: [],
      env: {
        SPECLEVEL_ROLE: 'worker',
        SPECLEVEL_PROMPT_FILE: path.join(dir, 'prompt.md'),
        SPECLEVEL_RESULT: resultFile,
      },
      cwd: dir,
      spawnImpl,
      stdout: { write() {} },
      stderr: { write() {} },
    });
    assert.equal(code, 0);
    assert.deepEqual(readdirSync(dir).sort(), ['prompt.md', 'result.json']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('diagnostic logging writes raw stdout JSONL and meta with the exec stamp convention', async () => {
  const dir = scratch({ 'prompt.md': 'prompt' });
  const logDir = path.join(dir, 'logs', 'cell');
  try {
    const resultFile = path.join(dir, 'result.json');
    const rawStdout = eventStream('ses_log_1', '{"ok":true}');
    const spawnImpl = scriptedSpawn({ stdout: rawStdout });
    const code = await runAdapter({
      argv: [],
      env: {
        SPECLEVEL_ROLE: 'worker',
        SPECLEVEL_SPEC: 'task-feature',
        SPECLEVEL_TASK: '1',
        SPECLEVEL_ATTEMPT: '1',
        SPECLEVEL_SESSION: 'ses_prev',
        SPECLEVEL_OPENCODE_LOG_DIR: logDir,
        SPECLEVEL_PROMPT_FILE: path.join(dir, 'prompt.md'),
        SPECLEVEL_RESULT: resultFile,
      },
      cwd: dir,
      spawnImpl,
      stdout: { write() {} },
      stderr: { write() {} },
    });
    assert.equal(code, 0);
    const files = readdirSync(logDir).sort();
    assert.equal(files.length, 2);
    const jsonl = files.find((name) => name.endsWith('.jsonl'));
    const metaFile = files.find((name) => name.endsWith('.meta.json'));
    assert.ok(jsonl !== undefined && metaFile !== undefined);
    assert.equal(metaFile, jsonl.replace(/\.jsonl$/, '.meta.json'));
    assert.match(
      jsonl,
      /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-exec-worker-task-feature-1-a1\.jsonl$/,
    );
    assert.equal(readFileSync(path.join(logDir, jsonl), 'utf8'), rawStdout);
    const meta = JSON.parse(readFileSync(path.join(logDir, metaFile), 'utf8'));
    assert.equal(meta.protocol, 'exec-worker');
    assert.equal(meta.role, 'worker');
    assert.equal(meta.spec, 'task-feature');
    assert.equal(meta.task, '1');
    assert.equal(meta.attempt, '1');
    assert.equal(meta.resumeSession, 'ses_prev');
    assert.equal(meta.cwd, dir);
    assert.ok(Array.isArray(meta.args));
    for (const flag of ['--standalone', '--model', '--agent', '--session']) {
      assert.ok(meta.args.includes(flag), `meta.args names ${flag}`);
    }
    assert.match(meta.startedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(Number.isFinite(meta.durationMs), true);
    assert.equal(meta.exit, 0);
    assert.equal(meta.signal, null);
    assert.equal(meta.error, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('diagnostic logging defaults spec/task/attempt and records a failed spawn', async () => {
  const dir = scratch({ 'prompt.md': 'prompt' });
  const logDir = path.join(dir, 'logs');
  try {
    const resultFile = path.join(dir, 'result.json');
    const env = {
      SPECLEVEL_ROLE: 'reviewer',
      SPECLEVEL_OPENCODE_LOG_DIR: logDir,
      SPECLEVEL_PROMPT_FILE: path.join(dir, 'prompt.md'),
      SPECLEVEL_RESULT: resultFile,
    };
    const code = await runAdapter({
      argv: [],
      env,
      cwd: dir,
      spawnImpl: scriptedSpawn({ stdout: eventStream('ses_def', '{"verdict":"APPROVED"}') }),
      stdout: { write() {} },
      stderr: { write() {} },
    });
    assert.equal(code, 0);
    const [jsonl] = readdirSync(logDir).filter((name) => name.endsWith('.jsonl'));
    assert.match(jsonl, /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-exec-reviewer-spec-stage-a1\.jsonl$/);
    const meta = JSON.parse(readFileSync(path.join(logDir, jsonl.replace(/\.jsonl$/, '.meta.json')), 'utf8'));
    assert.equal(meta.protocol, 'exec-reviewer');
    assert.equal(meta.spec, 'spec');
    assert.equal(meta.task, 'stage');
    assert.equal(meta.attempt, '1');
    assert.equal(meta.resumeSession, '');
    assert.equal(meta.exit, 0);

    const failedLogDir = path.join(dir, 'logs-failed');
    const failed = await runAdapter({
      argv: [],
      env: { ...env, SPECLEVEL_SPEC: 'demo', SPECLEVEL_TASK: '2', SPECLEVEL_ATTEMPT: '3', SPECLEVEL_OPENCODE_LOG_DIR: failedLogDir },
      cwd: dir,
      spawnImpl: scriptedSpawn({ error: new Error('spawn failed') }),
      stdout: { write() {} },
      stderr: { write() {} },
    });
    assert.notEqual(failed, 0);
    const failedMetaFile = readdirSync(failedLogDir).find((name) => name.endsWith('.meta.json'));
    assert.match(failedMetaFile, /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-exec-reviewer-demo-2-a3\.meta\.json$/);
    const failedMeta = JSON.parse(readFileSync(path.join(failedLogDir, failedMetaFile), 'utf8'));
    assert.equal(failedMeta.exit, null);
    assert.equal(failedMeta.signal, null);
    assert.match(failedMeta.error, /spawn failed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runAdapter fails cleanly on spawn error or missing JSON result', async () => {
  const dir = scratch({ 'prompt.md': 'prompt' });
  try {
    const resultFile = path.join(dir, 'result.json');
    const env = {
      SPECLEVEL_ROLE: 'worker',
      SPECLEVEL_PROMPT_FILE: path.join(dir, 'prompt.md'),
      SPECLEVEL_RESULT: resultFile,
    };
    const err = [];
    const failed = await runAdapter({
      argv: [],
      env,
      cwd: dir,
      spawnImpl: scriptedSpawn({ error: new Error('spawn opencode ENOENT') }),
      stdout: { write() {} },
      stderr: { write: (text) => err.push(text) },
    });
    assert.notEqual(failed, 0);
    assert.equal(existsSync(resultFile), false);
    assert.match(err.join(''), /ENOENT|no JSON result/);

    const noJson = await runAdapter({
      argv: [],
      env,
      cwd: dir,
      spawnImpl: scriptedSpawn({ stdout: 'plain text without a result\n' }),
      stdout: { write() {} },
      stderr: { write: (text) => err.push(text) },
    });
    assert.equal(noJson, 1);
    assert.equal(existsSync(resultFile), false);
    assert.match(err.join(''), /no JSON result object/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('isMainModule recognizes the adapter launched through a junctioned global install', () => {
  const dir = scratch({ 'pkg/assets/adapters/opencode-exec.mjs': '// adapter\n' });
  try {
    const link = path.join(dir, 'global-node-modules');
    symlinkSync(path.join(dir, 'pkg'), link, process.platform === 'win32' ? 'junction' : 'dir');
    const viaLink = path.join(link, 'assets', 'adapters', 'opencode-exec.mjs');
    const real = path.join(dir, 'pkg', 'assets', 'adapters', 'opencode-exec.mjs');
    assert.equal(isMainModule(viaLink, real, process.platform), true);
    assert.equal(isMainModule(real, real, process.platform), true);
    assert.equal(isMainModule(path.join(dir, 'other.mjs'), real, process.platform), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
