#!/usr/bin/env node
// speclevel-mcp: MCP wrapper over the `exec` CLI. Default transport is local stdio;
// `--http <port>` starts the remote HTTP transport and requires an explicit token.

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createCliRunner, createHttpServer, handleRequest } from '../src/mcp/server.js';

const CLI_PATH = fileURLToPath(new URL('./speclevel.js', import.meta.url));

export function parseMcpArgs(argv, env = process.env) {
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  const out = { dir: '.', http: null, token: null, help: false };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--dir') {
      const value = tokens[index + 1];
      if (value === undefined) {
        return { error: 'missing value for --dir' };
      }
      out.dir = value;
      index += 1;
    } else if (token === '--http') {
      const value = tokens[index + 1];
      if (value !== undefined && /^\d+$/.test(value)) {
        out.http = Number(value);
        index += 1;
      } else {
        out.http = 0;
      }
    } else if (token === '--token') {
      const value = tokens[index + 1];
      if (value === undefined) {
        return { error: 'missing value for --token' };
      }
      out.token = value;
      index += 1;
    } else if (token === '--help' || token === '-h') {
      out.help = true;
    } else {
      return { error: `unknown argument '${token}'` };
    }
  }
  if (out.token === null && typeof env?.SPECLEVEL_MCP_TOKEN === 'string' && env.SPECLEVEL_MCP_TOKEN !== '') {
    out.token = env.SPECLEVEL_MCP_TOKEN;
  }
  return out;
}

export function createStdioTransport({ projectRoot, token, runCli, write, diagnostic }) {
  const emit = typeof write === 'function' ? write : (text) => process.stdout.write(text);
  const note = typeof diagnostic === 'function' ? diagnostic : (text) => process.stderr.write(text);
  const runner = typeof runCli === 'function'
    ? runCli
    : createCliRunner({ projectRoot, cliPath: CLI_PATH });
  const hasToken = typeof token === 'string' && token !== '';
  const context = {
    requireToken: hasToken,
    token: hasToken ? token : null,
    transport: 'stdio',
    authorization: null,
    runCli: runner,
  };
  let buffer = Buffer.alloc(0);
  let queue = Promise.resolve();

  const handleRecord = (text) => {
    const trimmed = text.trim();
    if (trimmed === '') {
      return;
    }
    let request;
    try {
      request = JSON.parse(trimmed);
    } catch {
      queue = queue.then(() => {
        emit(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse-error' } })}\n`);
      });
      return;
    }
    queue = queue.then(async () => {
      try {
        const response = await handleRequest(request, context);
        if (response !== null) {
          emit(`${JSON.stringify(response)}\n`);
        }
      } catch (error) {
        note(`speclevel-mcp: request failed: ${String(error?.message ?? error)}\n`);
      }
    });
  };

  const pump = () => {
    for (;;) {
      let lead = 0;
      while (lead < buffer.length && [0x20, 0x09, 0x0a, 0x0d].includes(buffer[lead])) {
        lead += 1;
      }
      if (lead > 0) {
        buffer = buffer.subarray(lead);
      }
      if (buffer.length === 0) {
        return;
      }
      const head = buffer.subarray(0, Math.min(buffer.length, 15)).toString('latin1');
      if (/^content-length:/i.test(head)) {
        const crlf = buffer.indexOf('\r\n\r\n');
        const lf = buffer.indexOf('\n\n');
        let headerEnd = -1;
        let sepLength = 0;
        if (crlf !== -1 && (lf === -1 || crlf < lf)) {
          headerEnd = crlf;
          sepLength = 4;
        } else if (lf !== -1) {
          headerEnd = lf;
          sepLength = 2;
        }
        if (headerEnd === -1) {
          return;
        }
        const headerText = buffer.subarray(0, headerEnd).toString('utf8');
        const match = /content-length:\s*(\d+)/i.exec(headerText);
        if (match === null) {
          buffer = buffer.subarray(headerEnd + sepLength);
          continue;
        }
        const length = Number(match[1]);
        const bodyStart = headerEnd + sepLength;
        if (buffer.length < bodyStart + length) {
          return;
        }
        const record = buffer.subarray(bodyStart, bodyStart + length).toString('utf8');
        buffer = buffer.subarray(bodyStart + length);
        handleRecord(record);
        continue;
      }
      const newline = buffer.indexOf(0x0a);
      if (newline === -1) {
        return;
      }
      const line = buffer.subarray(0, newline).toString('utf8');
      buffer = buffer.subarray(newline + 1);
      handleRecord(line);
    }
  };

  return {
    push(chunk) {
      buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8')]);
      pump();
    },
    async end() {
      pump();
      if (buffer.length > 0) {
        const rest = buffer.toString('utf8');
        buffer = Buffer.alloc(0);
        if (rest.trim() !== '') {
          handleRecord(rest);
        }
      }
      await queue;
    },
  };
}

async function startStdio({ projectRoot, token }) {
  const transport = createStdioTransport({ projectRoot, token });
  process.stdin.on('data', (chunk) => transport.push(chunk));
  await new Promise((resolve) => {
    process.stdin.on('end', resolve);
    process.stdin.on('close', resolve);
  });
  await transport.end();
  return 0;
}

async function startHttp({ projectRoot, token, port }) {
  if (typeof token !== 'string' || token === '') {
    process.stderr.write('E_TOKEN_REQUIRED: remote http transport requires --token or SPECLEVEL_MCP_TOKEN\n');
    return 2;
  }
  const httpServer = createHttpServer({ token, projectRoot, cliPath: CLI_PATH });
  const { port: actual } = await httpServer.start(port);
  process.stderr.write(`speclevel-mcp listening on http://127.0.0.1:${actual}/mcp\n`);
  const shutdown = async () => {
    await httpServer.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  await new Promise(() => {});
  return 0;
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const parsed = parseMcpArgs(argv, env);
  if (parsed.error !== undefined) {
    process.stderr.write(`E_USAGE: ${parsed.error}\n`);
    return 2;
  }
  if (parsed.help) {
    process.stdout.write('speclevel-mcp [--dir <path>] [--http <port>] [--token <token>]\n');
    return 0;
  }
  const projectRoot = path.resolve(parsed.dir);
  if (parsed.http !== null) {
    return startHttp({ projectRoot, token: parsed.token, port: parsed.http });
  }
  return startStdio({ projectRoot, token: parsed.token });
}

const isMain = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  main().then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    process.stderr.write(`E_INTERNAL: ${String(error?.message ?? error)}\n`);
    process.exitCode = 2;
  });
}
