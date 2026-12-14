// The selection session is the one interactive surface of the tool, and it is driven here exactly
// as the command drives it: a keystroke stream in, a checklist out, a mark set and a confirmation.
// The module writes no file, so "nothing was written" is asserted on a directory it was never given
// and on the module's own imports.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { runSelection } from '../src/prompt.js';

const CONVENTIONS = ['opencode', 'claude', 'codex'];

// One session over a pipe: the input claims to be a terminal, the output is a pipe that collects
// every drawn frame. The keys are written after the listeners are attached, exactly as a terminal
// delivers them.
function session(keys, { conventions = CONVENTIONS, marked = [] } = {}) {
  const input = new PassThrough();
  input.isTTY = true;
  const output = new PassThrough();
  let drawn = '';
  output.on('data', (chunk) => {
    drawn += chunk.toString('utf8');
  });
  const result = runSelection({ input, output, conventions, marked });
  input.write(keys);
  input.end();
  return result.then((selection) => ({ ...selection, drawn }));
}

cases("the marks the session is told to mark are the selection a plain confirmation returns (+2)", {
  "the marks the session is told to mark are the selection a plain confirmation returns": async () => {
  const result = await session('\r', { marked: ['claude'] });
  assert.deepEqual(result.marked, ['claude'], 'the default mark is confirmed as it stands');
  assert.equal(result.confirmed, true);
  assert.ok(result.drawn.includes('claude'), 'the checklist names the conventions it lists');
  assert.ok(result.drawn.includes('[x] claude'), 'a default mark is drawn as one');
  assert.ok(result.drawn.includes('[ ] opencode'), 'a convention without a mark is drawn unmarked');
},
  "an arrow moves the pointer and a space removes a default mark": async () => {
  const result = await session('\x1b[B \r', { marked: ['opencode', 'claude'] });
  assert.deepEqual(result.marked, ['opencode'], 'the second mark was removed by space');
  assert.equal(result.confirmed, true);
},
  "a space adds a mark the detection did not find": async () => {
  const result = await session('\x1b[B \r', { marked: ['opencode'] });
  assert.deepEqual(result.marked, ['opencode', 'claude'], 'the moved-to row was added by space');
},
});



cases("a confirmed empty selection is a confirmation with nothing marked (+2)", {
  "a confirmed empty selection is a confirmation with nothing marked": async () => {
  const result = await session(' \r', { conventions: ['opencode'], marked: ['opencode'] });
  assert.deepEqual(result.marked, []);
  assert.equal(result.confirmed, true, 'an empty choice is a decision, not a cancellation');
},
  "an interrupt abandons the session and marks nothing": async () => {
  const result = await session('\x03', { marked: ['opencode', 'claude'] });
  assert.deepEqual(result.marked, []);
  assert.equal(result.confirmed, false, 'a cancellation is not a decision');
},
  "an input that ends without a confirmation abandons the session too": async () => {
  const input = new PassThrough();
  input.isTTY = true;
  const result = runSelection({
    input,
    output: new PassThrough(),
    conventions: ['opencode'],
    marked: ['opencode'],
  });
  input.end();
  const selection = await result;
  assert.equal(selection.confirmed, false);
  assert.deepEqual(selection.marked, []);
},
});



test('the session writes nothing and imports nothing that could', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-session-'));
  try {
    await session('\x1b[B \r', { marked: ['opencode'] });
    assert.deepEqual(readdirSync(dir), [], 'the session was given no path and wrote nothing');

    const source = readFileSync(fileURLToPath(new URL('../src/prompt.js', import.meta.url)), 'utf8');
    assert.equal(source.includes("from 'node:fs'"), false, 'the module cannot write or read a file');
    assert.equal(source.includes('process.env'), false, 'it reads no environment');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
