// MCP wrapper: closed versioned tool schema, argument validation, CLI argv mapping, auth,
// HTTP and stdio transports, destructive refusals and the prompt-injection boundary.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  SCHEMA_VERSION,
  TOOLS,
  FORBIDDEN_TOOL_NAMES,
  coreArgsForTool,
  validateToolArguments,
  handleRequest,
  checkAuth,
  createHttpServer,
} from '../../src/mcp/server.js';

const BIN = fileURLToPath(new URL('../../bin/speclevel-mcp.js', import.meta.url));

function tool(name) {
  const found = TOOLS.find((entry) => entry.name === name);
  assert.ok(found, `tool ${name} is missing`);
  return found;
}

function fakeRunner(calls, result = { exitCode: 0, json: { ok: true } }) {
  return async (args) => {
    calls.push(args);
    return typeof result === 'function' ? result(args) : result;
  };
}

function call(name, args, extra = {}) {
  return {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args, ...extra },
  };
}

function baseContext(runCli, overrides = {}) {
  return {
    requireToken: false,
    token: null,
    transport: 'stdio',
    authorization: null,
    runCli,
    ...overrides,
  };
}

test('tools/list returns exactly six closed tools with schemaVersion 1', async () => {
  assert.equal(SCHEMA_VERSION, 1);
  assert.deepEqual(TOOLS.map((entry) => entry.name), ['start', 'status', 'resume', 'task', 'wave', 'context']);
  for (const entry of TOOLS) {
    assert.equal(entry.inputSchema.type, 'object', `${entry.name}: type`);
    assert.equal(entry.inputSchema.additionalProperties, false, `${entry.name}: closed`);
    assert.ok(Array.isArray(entry.inputSchema.required), `${entry.name}: required`);
    assert.equal(typeof entry.inputSchema.properties, 'object', `${entry.name}: properties`);
    assert.equal(entry.annotations.destructiveHint, false, `${entry.name}: destructiveHint`);
    assert.equal(typeof entry.annotations.readOnlyHint, 'boolean', `${entry.name}: readOnlyHint`);
    assert.equal(FORBIDDEN_TOOL_NAMES.includes(entry.name), false, `${entry.name} must not be forbidden`);
  }
  assert.equal(tool('status').annotations.readOnlyHint, true);
  assert.equal(tool('context').annotations.readOnlyHint, true);
  for (const name of ['start', 'resume', 'task', 'wave']) {
    assert.equal(tool(name).annotations.readOnlyHint, false, `${name} is not read-only`);
  }
  for (const forbidden of ['merge', 'push', 'ship', 'close', 'delete', 'release', 'archive', 'amend', 'reset', 'rm', 'remove', 'force-push']) {
    assert.ok(FORBIDDEN_TOOL_NAMES.includes(forbidden), `forbidden list misses ${forbidden}`);
  }
  assert.equal(new Set(FORBIDDEN_TOOL_NAMES).size, FORBIDDEN_TOOL_NAMES.length, 'forbidden list is deduped');

  const response = await handleRequest({ jsonrpc: '2.0', id: 7, method: 'tools/list' }, baseContext(async () => ({ exitCode: 0 })));
  assert.equal(response.id, 7);
  assert.equal(response.result._meta.schemaVersion, 1);
  assert.equal(response.result.tools.length, 6);
  assert.deepEqual(response.result.tools.map((entry) => entry.name), TOOLS.map((entry) => entry.name));
});

test('validateToolArguments accepts valid arguments and rejects structured violations', () => {
  for (const [name, args] of [
    ['start', { spec: 'demo', scope: 'wave:2', run_id: 'run-1' }],
    ['status', { spec: 'demo' }],
    ['resume', { spec: 'demo', run_id: 'run-1', reopen: '1,2' }],
    ['task', { spec: 'demo', tasks: ['1', '2'] }],
    ['wave', { spec: 'demo', wave: 1 }],
    ['context', { spec: 'demo', task: '3', stage: 'design', file: 'intent.md', section: 'Goal', index: true }],
    ['context', { spec: 'demo', index: false }],
  ]) {
    const result = validateToolArguments(name, args);
    assert.deepEqual(result, { ok: true, errors: [] }, `${name} valid: ${JSON.stringify(args)}`);
  }

  assert.deepEqual(validateToolArguments('nope', {}), { ok: false, errors: ['tool-not-found'] });
  assert.equal(validateToolArguments('status', null).ok, false);
  assert.equal(validateToolArguments('status', []).ok, false);

  const unknownArg = validateToolArguments('status', { spec: 'demo', extra: true });
  assert.equal(unknownArg.ok, false);
  assert.ok(unknownArg.errors.includes('unknown-argument:extra'));

  const wrongType = validateToolArguments('start', { spec: 5 });
  assert.equal(wrongType.ok, false);
  assert.ok(wrongType.errors.includes('invalid-type:spec'));

  const badPattern = validateToolArguments('start', { spec: '../x' });
  assert.equal(badPattern.ok, false);
  assert.ok(badPattern.errors.includes('pattern-mismatch:spec'));

  const badScope = validateToolArguments('start', { spec: 'demo', scope: 'wave:0' });
  assert.equal(badScope.ok, false);
  assert.ok(badScope.errors.includes('pattern-mismatch:scope'));

  const emptyTasks = validateToolArguments('task', { spec: 'demo', tasks: [] });
  assert.equal(emptyTasks.ok, false);
  assert.ok(emptyTasks.errors.includes('too-few-items:tasks'));

  const badTaskItem = validateToolArguments('task', { spec: 'demo', tasks: ['1', 'x'] });
  assert.equal(badTaskItem.ok, false);
  assert.ok(badTaskItem.errors.includes('invalid-item:tasks[1]'));

  const missing = validateToolArguments('task', { spec: 'demo' });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.includes('missing-argument:tasks'));

  const waveZero = validateToolArguments('wave', { spec: 'demo', wave: 0 });
  assert.equal(waveZero.ok, false);
  assert.ok(waveZero.errors.includes('below-minimum:wave'));

  const traversal = validateToolArguments('context', { spec: 'demo', file: '../secret.md' });
  assert.equal(traversal.ok, false);
  assert.ok(traversal.errors.includes('pattern-mismatch:file'));
  const innerTraversal = validateToolArguments('context', { spec: 'demo', file: 'a/../b.md' });
  assert.equal(innerTraversal.ok, false);
  assert.ok(innerTraversal.errors.includes('path-not-allowed:file'));
  const nonMarkdown = validateToolArguments('context', { spec: 'demo', file: 'secrets.txt' });
  assert.equal(nonMarkdown.ok, false);
  const badIndex = validateToolArguments('context', { spec: 'demo', index: 'yes' });
  assert.equal(badIndex.ok, false);
  assert.ok(badIndex.errors.includes('invalid-type:index'));

  assert.equal(validateToolArguments('resume', { spec: 'demo', reopen: '1,x' }).ok, false);
});

test('coreArgsForTool maps each tool to the exact exec argv', () => {
  assert.deepEqual(coreArgsForTool('start', { spec: 'demo' }), ['exec', 'start', 'demo', '--json']);
  assert.deepEqual(
    coreArgsForTool('start', { spec: 'demo', scope: 'spec', run_id: 'run-1' }),
    ['exec', 'start', 'demo', '--json', '--scope', 'spec', '--run-id', 'run-1'],
  );
  assert.deepEqual(coreArgsForTool('status', { spec: 'demo' }), ['exec', 'status', 'demo', '--json']);
  assert.deepEqual(
    coreArgsForTool('resume', { spec: 'demo', run_id: 'run-1', reopen: '2,3' }),
    ['exec', 'resume', 'demo', '--json', '--run-id', 'run-1', '--reopen', '2,3'],
  );
  assert.deepEqual(
    coreArgsForTool('task', { spec: 'demo', tasks: ['1', '2'], run_id: 'run-2' }),
    ['exec', 'start', 'demo', '--scope', 'task:1,2', '--json', '--run-id', 'run-2'],
  );
  assert.deepEqual(
    coreArgsForTool('wave', { spec: 'demo', wave: 2 }),
    ['exec', 'start', 'demo', '--scope', 'wave:2', '--json'],
  );
  assert.deepEqual(
    coreArgsForTool('context', {
      spec: 'demo', task: '3', stage: 'design', file: 'intent.md', section: 'Goal', index: true,
    }),
    ['exec', 'context', 'demo', '--json', '--task', '3', '--stage', 'design', '--file', 'intent.md', '--section', 'Goal', '--index'],
  );
  assert.deepEqual(coreArgsForTool('context', { spec: 'demo' }), ['exec', 'context', 'demo', '--json']);
});

test('tools/call refuses destructive and unknown names, validates arguments and maps results', async () => {
  const calls = [];
  const context = baseContext(fakeRunner(calls));

  for (const verb of ['merge', 'push', 'ship', 'close', 'delete']) {
    const response = await handleRequest(call(verb, { spec: 'demo' }), context);
    assert.equal(response.error.code, -32602, `${verb} refused with invalid params`);
    assert.equal(response.error.message, `destructive-verb-refused: ${verb}`);
  }
  assert.equal(calls.length, 0, 'a refused verb never reaches the CLI');

  const unknown = await handleRequest(call('explode', { spec: 'demo' }), context);
  assert.equal(unknown.error.code, -32602);
  assert.equal(unknown.error.message, 'tool-not-found: explode');

  const invalid = await handleRequest(call('status', { spec: 'demo', extra: 1 }), context);
  assert.equal(invalid.error.code, -32602);
  assert.match(invalid.error.message, /^invalid-arguments: .*unknown-argument:extra/);

  const ok = await handleRequest(call('status', { spec: 'demo' }), context);
  assert.equal(ok.error, undefined);
  assert.equal(ok.result.isError, false);
  assert.deepEqual(JSON.parse(ok.result.content[0].text), { ok: true });
  assert.deepEqual(calls[0], ['exec', 'status', 'demo', '--json']);

  const failing = baseContext(async (args) => {
    calls.push(args);
    return { exitCode: 1, stdout: 'partial', stderr: 'boom' };
  });
  const failed = await handleRequest(call('status', { spec: 'demo' }), failing);
  assert.equal(failed.result.isError, true);
  assert.deepEqual(JSON.parse(failed.result.content[0].text), { exitCode: 1, stdout: 'partial', stderr: 'boom' });

  const readonly = await handleRequest(call('context', { spec: 'demo', file: 'intent.md' }), context);
  assert.equal(readonly.result.isError, false);
  assert.deepEqual(calls[calls.length - 1], ['exec', 'context', 'demo', '--json', '--file', 'intent.md']);
});

test('protocol basics: initialize, ping, notifications, invalid and unknown requests', async () => {
  const context = baseContext(async () => ({ exitCode: 0 }));
  const init = await handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, context);
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal(init.result.serverInfo.name, 'speclevel-mcp');
  assert.equal(typeof init.result.serverInfo.version, 'string');
  assert.deepEqual(init.result.capabilities, { tools: {} });

  const defaultInit = await handleRequest({ jsonrpc: '2.0', id: 2, method: 'initialize' }, context);
  assert.equal(defaultInit.result.protocolVersion, '2024-11-05');

  assert.deepEqual((await handleRequest({ jsonrpc: '2.0', id: 3, method: 'ping' }, context)).result, {});
  assert.equal(await handleRequest({ jsonrpc: '2.0', method: 'notifications/initialized' }, context), null);
  assert.equal((await handleRequest({ jsonrpc: '2.0', id: 4, method: 'wat' }, context)).error.code, -32601);
  assert.equal((await handleRequest({ jsonrpc: '1.0', id: 5, method: 'ping' }, context)).error.code, -32600);
  assert.equal((await handleRequest(null, context)).error.code, -32600);
});

test('auth: stdio default open, token enforced when required, http requires Bearer header', async () => {
  const calls = [];
  assert.deepEqual(checkAuth({ requireToken: false }, call('status', { spec: 'demo' })), { ok: true });
  assert.equal(checkAuth({ requireToken: true, token: null, transport: 'stdio' }, call('status', { spec: 'demo' })).ok, false);

  const open = baseContext(fakeRunner(calls));
  const accepted = await handleRequest(call('status', { spec: 'demo' }), open);
  assert.equal(accepted.result.isError, false);

  const guarded = { requireToken: true, token: 'secret', transport: 'stdio', runCli: fakeRunner(calls) };
  const refused = await handleRequest(call('status', { spec: 'demo' }), guarded);
  assert.equal(refused.error.code, -32001);
  assert.equal(refused.error.message, 'unauthorized');

  const withMeta = await handleRequest(call('status', { spec: 'demo' }, { _meta: { authToken: 'secret' } }), guarded);
  assert.equal(withMeta.result.isError, false);
  const withDirect = await handleRequest({ ...call('status', { spec: 'demo' }), authToken: 'secret' }, guarded);
  assert.equal(withDirect.result.isError, false);
  const wrongToken = await handleRequest(call('status', { spec: 'demo' }, { _meta: { authToken: 'nope' } }), guarded);
  assert.equal(wrongToken.error.code, -32001);

  assert.equal(checkAuth({ requireToken: true, token: 'secret', transport: 'http', authorization: 'Bearer secret' }, {}).ok, true);
  assert.equal(checkAuth({ requireToken: true, token: 'secret', transport: 'http', authorization: 'Bearer wrong' }, {}).ok, false);
  assert.equal(checkAuth({ requireToken: true, token: 'secret', transport: 'http', authorization: null }, {}).ok, false);
});

test('prompt-injection boundary: validated slugs only, one argv item, no proto tool names', async () => {
  for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
    const calls = [];
    const response = await handleRequest(call(name, { spec: 'demo' }), baseContext(fakeRunner(calls)));
    assert.equal(response.error.code, -32602, `${name} is refused`);
    assert.match(response.error.message, /^tool-not-found: /);
    assert.equal(calls.length, 0);
  }

  const calls = [];
  const context = baseContext(fakeRunner(calls));
  for (const spec of ['demo; rm -rf /', 'demo --scope spec', 'a/b', '-x', 'demo && whoami', '']) {
    const response = await handleRequest(call('status', { spec }), context);
    assert.equal(response.error.code, -32602, `${JSON.stringify(spec)} must fail the slug pattern`);
    assert.match(response.error.message, /^invalid-arguments: /);
  }
  assert.equal(calls.length, 0, 'no unvalidated slug reaches the CLI');

  const start = await handleRequest(call('start', { spec: 'demo', scope: 'spec --dir C:\\' }), context);
  assert.equal(start.error.code, -32602, 'flags cannot be smuggled through scope');
  assert.equal(calls.length, 0);

  const mapped = coreArgsForTool('status', { spec: 'demo-hard_1.2' });
  assert.equal(mapped[2], 'demo-hard_1.2');
  assert.equal(mapped.length, 4);
});

test('createHttpServer: token required, POST /mcp Bearer auth, 401, 405 and 404', async (t) => {
  assert.throws(() => createHttpServer({ projectRoot: '.' }), /token-required/);
  assert.throws(() => createHttpServer({ token: '', projectRoot: '.' }), /token-required/);

  const calls = [];
  const httpServer = createHttpServer({
    token: 'secret',
    projectRoot: '.',
    runCli: fakeRunner(calls),
  });
  t.after(() => httpServer.close());
  const { port } = await httpServer.start(0);
  const url = `http://127.0.0.1:${port}/mcp`;

  const post = (body, headers = {}) => fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

  const initResponse = await post({ jsonrpc: '2.0', id: 1, method: 'initialize' }, { authorization: 'Bearer secret' });
  assert.equal(initResponse.status, 200);
  const initBody = await initResponse.json();
  assert.equal(initBody.result.serverInfo.name, 'speclevel-mcp');

  const listResponse = await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { authorization: 'Bearer secret' });
  assert.equal(listResponse.status, 200);
  const listBody = await listResponse.json();
  assert.equal(listBody.result.tools.length, 6);
  assert.equal(listBody.result._meta.schemaVersion, 1);

  const callResponse = await post(call('status', { spec: 'demo' }), { authorization: 'Bearer secret' });
  assert.equal(callResponse.status, 200);
  const callBody = await callResponse.json();
  assert.equal(callBody.result.isError, false);
  assert.deepEqual(calls[0], ['exec', 'status', 'demo', '--json']);

  const missing = await post({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
  assert.equal(missing.status, 401);
  const missingBody = await missing.json();
  assert.equal(missingBody.error.code, -32001);

  const wrong = await post({ jsonrpc: '2.0', id: 4, method: 'tools/list' }, { authorization: 'Bearer nope' });
  assert.equal(wrong.status, 401);

  const getResponse = await fetch(url, { method: 'GET', headers: { authorization: 'Bearer secret' } });
  assert.equal(getResponse.status, 405);

  const wrongPath = await fetch(`http://127.0.0.1:${port}/other`, { method: 'POST', body: '{}' });
  assert.equal(wrongPath.status, 404);
});

function spawnStdio(dir, args = [], env = {}) {
  const child = spawn(process.execPath, [BIN, '--dir', dir, ...args], {
    cwd: dir,
    env: { ...process.env, SPECLEVEL_MCP_TOKEN: '', ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
  child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
  const done = new Promise((resolve) => {
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
  return { child, done };
}

test('stdio transport: newline JSON and Content-Length framing, stdout only JSON lines, exit 0', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-mcp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'specs', 'demo'), { recursive: true });

  const { child, done } = spawnStdio(dir);
  const lines = [
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
  ];
  child.stdin.write(`${lines.join('\n')}\n`);

  const framed = JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'ping' });
  child.stdin.write(`Content-Length: ${Buffer.byteLength(framed, 'utf8')}\r\n\r\n${framed}`);
  child.stdin.end();

  const result = await done;
  assert.equal(result.code, 0, result.stderr);
  const outLines = result.stdout.split(/\r?\n/).filter((line) => line.trim() !== '');
  assert.equal(outLines.length, 3, `expected three responses, got: ${result.stdout}`);
  const parsed = outLines.map((line) => JSON.parse(line));
  assert.equal(parsed[0].id, 1);
  assert.equal(parsed[0].result.serverInfo.name, 'speclevel-mcp');
  assert.equal(parsed[1].id, 2);
  assert.equal(parsed[1].result.tools.length, 6);
  assert.equal(parsed[1].result._meta.schemaVersion, 1);
  assert.equal(parsed[2].id, 3);
  assert.deepEqual(parsed[2].result, {});
});

test('stdio transport: SPECLEVEL_MCP_TOKEN requires _meta.authToken; http without token exits 2', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-mcp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const { child, done } = spawnStdio(dir, [], { SPECLEVEL_MCP_TOKEN: 'token-1' });
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`);
  child.stdin.end();
  const result = await done;
  assert.equal(result.code, 0, result.stderr);
  const lines = result.stdout.split(/\r?\n/).filter((line) => line.trim() !== '');
  assert.equal(JSON.parse(lines[0]).result.tools.length, 6, 'tools/list needs no token');

  const refused = spawn(process.execPath, [BIN, '--http', '0'], {
    cwd: dir,
    env: { ...process.env, SPECLEVEL_MCP_TOKEN: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  refused.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
  const code = await new Promise((resolve) => refused.on('close', resolve));
  assert.equal(code, 2);
  assert.match(stderr, /E_TOKEN_REQUIRED: remote http transport requires --token or SPECLEVEL_MCP_TOKEN/);
});
