// Worker side of the in-process CLI bridge: one thread per test file runs the real
// `main()` with the real streams intercepted, so a command test keeps its assertions
// on exit code, stdout and stderr without paying Node's startup cost per call.

import { workerData, parentPort } from 'node:worker_threads';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';

// A worker's `process.env` is a per-thread copy, so `os.homedir()` keeps reading the
// real profile directory. The tests pin the machine by setting HOME/USERPROFILE; honour it.
const originalHomedir = os.homedir;
os.homedir = () => process.env.USERPROFILE || process.env.HOME || originalHomedir();
syncBuiltinESMExports();

const { port, signal } = workerData;
const { main } = await import(new URL('../src/cli.js', import.meta.url));

function applyEnv(target) {
  const previous = new Map();
  for (const key of new Set([...Object.keys(process.env), ...Object.keys(target)])) {
    previous.set(key, process.env[key]);
    const next = target[key];
    if (next === undefined) {
      delete process.env[key];
    } else if (process.env[key] !== next) {
      process.env[key] = next;
    }
  }
  return previous;
}

function restoreEnv(previous) {
  for (const [key, value] of previous) {
    if (value === undefined) {
      delete process.env[key];
    } else if (process.env[key] !== value) {
      process.env[key] = value;
    }
  }
}

function patch(stream, target) {
  const original = stream.write;
  stream.write = (chunk, encoding, callback) => {
    const cb = typeof encoding === 'function' ? encoding : callback;
    target.push(typeof chunk === 'string' ? chunk : String(chunk));
    if (typeof cb === 'function') cb();
    return true;
  };
  return () => {
    stream.write = original;
  };
}

port.on('message', async (message) => {
  const out = [];
  const err = [];
  const previousEnv = applyEnv(message.env);
  const restoreOut = patch(process.stdout, out);
  const restoreErr = patch(process.stderr, err);
  const io = { out: (text) => out.push(String(text)), err: (text) => err.push(String(text)) };
  let status;
  let failure = null;
  try {
    status = await main(message.argv, { io });
  } catch (error) {
    failure = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  } finally {
    restoreOut();
    restoreErr();
    restoreEnv(previousEnv);
  }
  port.postMessage({ status, stdout: out.join(''), stderr: err.join(''), failure });
  Atomics.store(signal, 0, 1);
  Atomics.notify(signal, 0);
});

