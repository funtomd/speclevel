// Synchronous bridge that runs the real CLI in-process for one test file.
// `runCli(args, { cwd, env })` returns the same `{ status, stdout, stderr }` shape
// the tests used to read from spawnSync, without paying Node startup per call.

import { Worker, MessageChannel, receiveMessageOnPort } from 'node:worker_threads';

const workerUrl = new URL('./cli-worker.js', import.meta.url);
let port = null;
let signal = null;
let worker = null;
let nextId = 1;
let pending = null;

function ensureWorker() {
  if (worker !== null) return;
  const channel = new MessageChannel();
  const shared = new SharedArrayBuffer(4);
  port = channel.port1;
  signal = new Int32Array(shared);
  worker = new Worker(workerUrl, {
    workerData: { port: channel.port2, signal },
    transferList: [channel.port2],
  });
  worker.unref();
  worker.on('error', (error) => {
    throw error;
  });
}

export function runCli(args, options = {}) {
  ensureWorker();
  const cwd = options.cwd ?? process.cwd();
  const argv = args.includes('--dir') ? [...args] : ['--dir', cwd, ...args];
  const env = options.env ?? process.env;
  const id = nextId++;
  Atomics.store(signal, 0, 0);
  pending = { id };
  port.postMessage({ id, argv, env });
  const waited = Atomics.wait(signal, 0, 0, 120000);
  if (waited === 'timed-out') {
    throw new Error(`runCli timed out: ${argv.join(' ')}`);
  }
  const message = receiveMessageOnPort(port);
  pending = null;
  if (message === undefined) {
    throw new Error('runCli lost the worker response');
  }
  const { status, stdout, stderr, failure } = message.message;
  if (failure !== null) {
    throw new Error(`runCli worker failed: ${failure}`);
  }
  return { status, stdout, stderr, error: undefined };
}
