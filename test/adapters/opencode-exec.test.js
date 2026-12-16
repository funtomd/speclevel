// Built-in OpenCode adapter unit tests: argument and environment sanitization, minimal config
// generation, result parsing and the role result write, all with a mock spawn (no live model).

import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  DEFAULT_MODEL,
  DEFAULT_REVIEWER_AGENT,
  DEFAULT_WORKER_AGENT,
  buildOpencodeArgs,
  extractJsonResult,
  parseOpencodeOutput,
  resolveSettings,
  runAdapter,
  sanitizeChildEnv,
  writeMinimalConfig,
} from '../../assets/adapters/opencode-exec.mjs';

function scriptedSpawn({ stdout = '', stderr = '', code = 0, error = null, onSpawn = null } = {}) {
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
          child.emit('close', code, null);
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
  assert.equal(worker.session, null);

  const reviewer = resolveSettings({
    argv: [],
    env: { SPECLEVEL_ROLE: 'final-reviewer' },
  });
  assert.equal(reviewer.reviewer, true);
  assert.equal(reviewer.agent, DEFAULT_REVIEWER_AGENT);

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

test('writeMinimalConfig defines the no-tool reviewer agent', () => {
  const dir = scratch();
  try {
    writeMinimalConfig(path.join(dir, 'cfg'));
    const config = JSON.parse(readFileSync(path.join(dir, 'cfg', 'opencode.json'), 'utf8'));
    const reviewer = config.agents['speclevel-reviewer'];
    assert.equal(reviewer.mode, 'primary');
    assert.deepEqual(reviewer.permissions, [{ action: '*', resource: '*', effect: 'deny' }]);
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
