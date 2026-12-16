// Thin MCP wrapper over the `exec` CLI: a closed versioned tool schema, no destructive verbs,
// every guard and preflight stays in the core CLI.

import { spawnSync } from 'node:child_process';
import http from 'node:http';

import { version } from '../version.js';

export const SCHEMA_VERSION = 1;

const SLUG_PATTERN = '^[A-Za-z0-9][A-Za-z0-9._-]*$';
const SCOPE_PATTERN = '^(spec|wave:[1-9][0-9]*|task:[0-9]+(,[0-9]+)*)$';
const RUN_ID_PATTERN = '^[A-Za-z0-9][A-Za-z0-9._-]*$';
const REOPEN_PATTERN = '^[0-9]+(,[0-9]+)*$';
const TASK_NUMBER_PATTERN = '^[0-9]+$';
const STAGE_PATTERN = '^[A-Za-z0-9][A-Za-z0-9._-]*$';
const FILE_PATTERN = '^[A-Za-z0-9][A-Za-z0-9._/-]*\\.md$';

const SPEC_PROPERTY = Object.freeze({ type: 'string', pattern: SLUG_PATTERN });

export const TOOLS = Object.freeze([
  Object.freeze({
    name: 'start',
    description: 'Start an exec run for a specification, a wave or a list of tasks.',
    inputSchema: Object.freeze({
      type: 'object',
      additionalProperties: false,
      required: Object.freeze(['spec']),
      properties: Object.freeze({
        spec: SPEC_PROPERTY,
        scope: Object.freeze({ type: 'string', pattern: SCOPE_PATTERN }),
        run_id: Object.freeze({ type: 'string', pattern: RUN_ID_PATTERN }),
      }),
    }),
    annotations: Object.freeze({ readOnlyHint: false, destructiveHint: false }),
  }),
  Object.freeze({
    name: 'status',
    description: 'Read the current exec run status for a specification.',
    inputSchema: Object.freeze({
      type: 'object',
      additionalProperties: false,
      required: Object.freeze(['spec']),
      properties: Object.freeze({ spec: SPEC_PROPERTY }),
    }),
    annotations: Object.freeze({ readOnlyHint: true, destructiveHint: false }),
  }),
  Object.freeze({
    name: 'resume',
    description: 'Resume a stopped or awaiting exec run, optionally reopening task numbers.',
    inputSchema: Object.freeze({
      type: 'object',
      additionalProperties: false,
      required: Object.freeze(['spec']),
      properties: Object.freeze({
        spec: SPEC_PROPERTY,
        run_id: Object.freeze({ type: 'string', pattern: RUN_ID_PATTERN }),
        reopen: Object.freeze({ type: 'string', pattern: REOPEN_PATTERN }),
      }),
    }),
    annotations: Object.freeze({ readOnlyHint: false, destructiveHint: false }),
  }),
  Object.freeze({
    name: 'task',
    description: 'Run the named task numbers of a specification.',
    inputSchema: Object.freeze({
      type: 'object',
      additionalProperties: false,
      required: Object.freeze(['spec', 'tasks']),
      properties: Object.freeze({
        spec: SPEC_PROPERTY,
        tasks: Object.freeze({
          type: 'array',
          minItems: 1,
          maxItems: 50,
          items: Object.freeze({ type: 'string', pattern: TASK_NUMBER_PATTERN }),
        }),
        run_id: Object.freeze({ type: 'string', pattern: RUN_ID_PATTERN }),
      }),
    }),
    annotations: Object.freeze({ readOnlyHint: false, destructiveHint: false }),
  }),
  Object.freeze({
    name: 'wave',
    description: 'Run one wave of the task plan of a specification.',
    inputSchema: Object.freeze({
      type: 'object',
      additionalProperties: false,
      required: Object.freeze(['spec', 'wave']),
      properties: Object.freeze({
        spec: SPEC_PROPERTY,
        wave: Object.freeze({ type: 'integer', minimum: 1 }),
        run_id: Object.freeze({ type: 'string', pattern: RUN_ID_PATTERN }),
      }),
    }),
    annotations: Object.freeze({ readOnlyHint: false, destructiveHint: false }),
  }),
  Object.freeze({
    name: 'context',
    description: 'Read-only fetch of the specification context: the artifact index or a task, stage, file or section.',
    inputSchema: Object.freeze({
      type: 'object',
      additionalProperties: false,
      required: Object.freeze(['spec']),
      properties: Object.freeze({
        spec: SPEC_PROPERTY,
        task: Object.freeze({ type: 'string', pattern: TASK_NUMBER_PATTERN }),
        stage: Object.freeze({ type: 'string', pattern: STAGE_PATTERN }),
        file: Object.freeze({ type: 'string', pattern: FILE_PATTERN }),
        section: Object.freeze({ type: 'string', minLength: 1, maxLength: 200 }),
        index: Object.freeze({ type: 'boolean' }),
      }),
    }),
    annotations: Object.freeze({ readOnlyHint: true, destructiveHint: false }),
  }),
]);

export const FORBIDDEN_TOOL_NAMES = Object.freeze([
  'merge', 'push', 'ship', 'close', 'delete', 'release', 'archive', 'amend', 'cancel',
  'reset', 'force-push', 'rm', 'remove',
].filter((name, index, list) => list.indexOf(name) === index));

const TOOL_BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function argumentOf(args, key) {
  return isPlainObject(args) && Object.hasOwn(args, key) ? args[key] : undefined;
}

export function validateToolArguments(name, args) {
  const tool = typeof name === 'string' ? TOOL_BY_NAME.get(name) : undefined;
  if (tool === undefined) {
    return { ok: false, errors: ['tool-not-found'] };
  }
  const errors = [];
  if (!isPlainObject(args)) {
    return { ok: false, errors: ['invalid-arguments:arguments must be an object'] };
  }
  const schema = tool.inputSchema;
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(schema.properties, key)) {
      errors.push(`unknown-argument:${key}`);
    }
  }
  for (const key of schema.required) {
    if (!Object.hasOwn(args, key)) {
      errors.push(`missing-argument:${key}`);
    }
  }
  for (const [key, property] of Object.entries(schema.properties)) {
    if (!Object.hasOwn(args, key)) {
      continue;
    }
    const value = args[key];
    if (property.type === 'string') {
      if (typeof value !== 'string') {
        errors.push(`invalid-type:${key}`);
        continue;
      }
    } else if (property.type === 'integer') {
      if (!Number.isInteger(value)) {
        errors.push(`invalid-type:${key}`);
        continue;
      }
    } else if (property.type === 'boolean') {
      if (typeof value !== 'boolean') {
        errors.push(`invalid-type:${key}`);
        continue;
      }
    } else if (property.type === 'array') {
      if (!Array.isArray(value)) {
        errors.push(`invalid-type:${key}`);
        continue;
      }
    }
    if (typeof value === 'string') {
      if (property.minLength !== undefined && value.length < property.minLength) {
        errors.push(`too-short:${key}`);
      }
      if (property.maxLength !== undefined && value.length > property.maxLength) {
        errors.push(`too-long:${key}`);
      }
      if (typeof property.pattern === 'string' && !new RegExp(property.pattern).test(value)) {
        errors.push(`pattern-mismatch:${key}`);
      }
      if (key === 'file' && value.includes('..')) {
        errors.push('path-not-allowed:file');
      }
    }
    if (typeof value === 'number') {
      if (property.minimum !== undefined && value < property.minimum) {
        errors.push(`below-minimum:${key}`);
      }
      if (property.maximum !== undefined && value > property.maximum) {
        errors.push(`above-maximum:${key}`);
      }
    }
    if (Array.isArray(value)) {
      if (property.minItems !== undefined && value.length < property.minItems) {
        errors.push(`too-few-items:${key}`);
      }
      if (property.maxItems !== undefined && value.length > property.maxItems) {
        errors.push(`too-many-items:${key}`);
      }
      const itemSchema = property.items;
      if (itemSchema !== undefined) {
        value.forEach((entry, index) => {
          if (entrySchemaCheck(entry, itemSchema) !== null) {
            errors.push(`invalid-item:${key}[${index}]`);
          }
        });
      }
    }
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, errors: [] };
}

function entrySchemaCheck(entry, schema) {
  if (schema.type === 'string' && typeof entry !== 'string') {
    return 'invalid-type';
  }
  if (schema.type === 'integer' && !Number.isInteger(entry)) {
    return 'invalid-type';
  }
  if (typeof entry === 'string' && typeof schema.pattern === 'string'
    && !new RegExp(schema.pattern).test(entry)) {
    return 'pattern-mismatch';
  }
  return null;
}

export function coreArgsForTool(name, args) {
  const spec = argumentOf(args, 'spec');
  const scope = argumentOf(args, 'scope');
  const runId = argumentOf(args, 'run_id');
  const runFlag = typeof runId === 'string' ? ['--run-id', runId] : [];
  if (name === 'start') {
    return ['exec', 'start', spec, '--json', ...(typeof scope === 'string' ? ['--scope', scope] : []), ...runFlag];
  }
  if (name === 'status') {
    return ['exec', 'status', spec, '--json'];
  }
  if (name === 'resume') {
    const reopen = argumentOf(args, 'reopen');
    return [
      'exec', 'resume', spec, '--json', ...runFlag,
      ...(typeof reopen === 'string' ? ['--reopen', reopen] : []),
    ];
  }
  if (name === 'task') {
    const tasks = argumentOf(args, 'tasks');
    return [
      'exec', 'start', spec, '--scope', `task:${tasks.join(',')}`, '--json', ...runFlag,
    ];
  }
  if (name === 'wave') {
    const wave = argumentOf(args, 'wave');
    return ['exec', 'start', spec, '--scope', `wave:${wave}`, '--json', ...runFlag];
  }
  if (name === 'context') {
    const task = argumentOf(args, 'task');
    const stage = argumentOf(args, 'stage');
    const file = argumentOf(args, 'file');
    const section = argumentOf(args, 'section');
    const index = argumentOf(args, 'index');
    return [
      'exec', 'context', spec, '--json',
      ...(typeof task === 'string' ? ['--task', task] : []),
      ...(typeof stage === 'string' ? ['--stage', stage] : []),
      ...(typeof file === 'string' ? ['--file', file] : []),
      ...(typeof section === 'string' ? ['--section', section] : []),
      ...(index === true ? ['--index'] : []),
    ];
  }
  return [];
}

function unauthorized() {
  return { ok: false, code: 'unauthorized' };
}

export function checkAuth(context, request) {
  const ctx = isPlainObject(context) ? context : {};
  if (ctx.requireToken !== true) {
    return { ok: true };
  }
  const token = typeof ctx.token === 'string' ? ctx.token : '';
  if (token === '') {
    return unauthorized();
  }
  if (ctx.transport === 'http') {
    return ctx.authorization === `Bearer ${token}` ? { ok: true } : unauthorized();
  }
  const fromMeta = request?.params?._meta?.authToken;
  const direct = request?.authToken;
  return fromMeta === token || direct === token ? { ok: true } : unauthorized();
}

function jsonRpcError(id, code, message) {
  return { jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } };
}

function jsonRpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

export async function handleRequest(request, context) {
  const ctx = isPlainObject(context) ? context : {};
  if (!isPlainObject(request) || request.jsonrpc !== '2.0') {
    return jsonRpcError(isPlainObject(request) ? request.id : null, -32600, 'invalid-request');
  }
  if (request.id === undefined) {
    return null;
  }
  const method = request.method;
  const params = isPlainObject(request.params) ? request.params : {};

  if (method === 'initialize') {
    return jsonRpcResult(request.id, {
      protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'speclevel-mcp', version: version() },
    });
  }
  if (method === 'notifications/initialized') {
    return null;
  }
  if (method === 'ping') {
    return jsonRpcResult(request.id, {});
  }
  if (method === 'tools/list') {
    return jsonRpcResult(request.id, { tools: TOOLS, _meta: { schemaVersion: SCHEMA_VERSION } });
  }
  if (method === 'tools/call') {
    const auth = checkAuth(ctx, request);
    if (!auth.ok) {
      return jsonRpcError(request.id, -32001, 'unauthorized');
    }
    const name = params.name;
    const toolName = typeof name === 'string' ? name : String(name ?? '');
    if (FORBIDDEN_TOOL_NAMES.includes(toolName)) {
      return jsonRpcError(request.id, -32602, `destructive-verb-refused: ${toolName}`);
    }
    if (typeof name !== 'string' || !TOOL_BY_NAME.has(name)) {
      return jsonRpcError(request.id, -32602, `tool-not-found: ${toolName}`);
    }
    const args = params.arguments === undefined ? {} : params.arguments;
    const validation = validateToolArguments(name, args);
    if (!validation.ok) {
      return jsonRpcError(request.id, -32602, `invalid-arguments: ${validation.errors.join('; ')}`);
    }
    const coreArgs = coreArgsForTool(name, args);
    const cliResult = await ctx.runCli(coreArgs);
    const payload = cliResult.json !== undefined && cliResult.json !== null
      ? cliResult.json
      : {
        exitCode: cliResult.exitCode,
        stdout: cliResult.stdout ?? '',
        stderr: cliResult.stderr ?? '',
      };
    return jsonRpcResult(request.id, {
      content: [{ type: 'text', text: JSON.stringify(payload) }],
      isError: cliResult.exitCode !== 0,
    });
  }
  return jsonRpcError(request.id, -32601, `method-not-found: ${String(method)}`);
}

export function createCliRunner({ projectRoot, cliPath } = {}) {
  return async (args) => {
    const argv = [cliPath, '--dir', projectRoot, ...(Array.isArray(args) ? args.map(String) : [])];
    const result = spawnSync(process.execPath, argv, {
      cwd: projectRoot,
      encoding: 'utf8',
      windowsHide: true,
      shell: false,
      timeout: 600000,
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

export function createHttpServer({ token, projectRoot, cliPath, runCli } = {}) {
  if (typeof token !== 'string' || token === '') {
    throw new Error('token-required');
  }
  const runner = typeof runCli === 'function'
    ? runCli
    : createCliRunner({ projectRoot, cliPath });

  const writeJson = (res, status, body) => {
    const text = JSON.stringify(body);
    res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) });
    res.end(text);
  };

  const handler = (req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (pathname !== '/mcp') {
      writeJson(res, 404, { error: 'not-found' });
      return;
    }
    if (req.method !== 'POST') {
      writeJson(res, 405, { error: 'method-not-allowed' });
      return;
    }
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', async () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      let request;
      try {
        request = JSON.parse(raw);
      } catch {
        writeJson(res, 400, jsonRpcError(null, -32700, 'parse-error'));
        return;
      }
      const context = {
        requireToken: true,
        token,
        transport: 'http',
        authorization: typeof req.headers.authorization === 'string' ? req.headers.authorization : null,
        runCli: runner,
      };
      if (!checkAuth(context, request).ok) {
        writeJson(res, 401, jsonRpcError(isPlainObject(request) ? request.id : null, -32001, 'unauthorized'));
        return;
      }
      let response;
      try {
        response = await handleRequest(request, context);
      } catch (error) {
        writeJson(res, 500, jsonRpcError(isPlainObject(request) ? request.id : null, -32603, String(error?.message ?? error)));
        return;
      }
      if (response === null) {
        res.writeHead(202);
        res.end();
        return;
      }
      if (response.error?.code === -32001) {
        writeJson(res, 401, response);
        return;
      }
      writeJson(res, 200, response);
    });
  };

  const server = http.createServer(handler);

  const start = (port = 0) => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => {
      server.removeListener('error', reject);
      resolve({ port: server.address().port });
    });
  });

  const close = () => new Promise((resolve) => {
    server.close(() => resolve());
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
  });

  return { server, start, close };
}
