// spec: todo-cli
// The owning test of the store and of every contracted command: one test per
// behaviour, each in its own temporary directory, no network, no dependency
// outside node: builtins. It also owns Requirement 2.1 and 2.2 of the example
// specification, so it asserts the exact line `add` prints and the exact line
// `list` prints.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { addTask, markDone, readStore, removeTask } from '../src/store.js';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const STORE = 'tasks.json';

function tempDir(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'todo-cli-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function storePath(directory) {
  return path.join(directory, STORE);
}

function runCli(directory, ...args) {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: directory, encoding: 'utf8', timeout: 10000 });
  assert.equal(result.error, undefined, `the command failed to start: ${String(result.error)}`);
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

test('a missing store file reads as an empty list', (t) => {
  const directory = tempDir(t);
  assert.deepEqual(readStore(storePath(directory)), []);
});

test('add writes task 1 into a missing file, prints its number and leaves no temporary file', (t) => {
  const directory = tempDir(t);
  const result = runCli(directory, 'add', 'первая задача');

  assert.equal(result.code, 0);
  assert.equal(result.stdout, '1\n');
  assert.equal(result.stderr, '');

  const tasks = readJson(storePath(directory));
  assert.equal(tasks.length, 1);
  assert.deepEqual({ id: tasks[0].id, text: tasks[0].text, done: tasks[0].done }, {
    id: 1,
    text: 'первая задача',
    done: false,
  });
  assert.match(tasks[0].created, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.deepEqual(readdirSync(directory), [STORE]);
});

test('list prints every task in number order with its mark', (t) => {
  const directory = tempDir(t);
  runCli(directory, 'add', 'первая');
  runCli(directory, 'add', 'вторая');
  runCli(directory, 'done', '1');

  const result = runCli(directory, 'list');
  assert.equal(result.code, 0);
  assert.equal(result.stdout, '1. [x] первая\n2. [ ] вторая\n');
});

test('a store file saved with a byte-order mark reads as the same list', (t) => {
  const directory = tempDir(t);
  const task = { id: 1, text: 'первая', done: false, created: '2026-12-11T00:00:00.000Z' };
  writeFileSync(storePath(directory), `\uFEFF${JSON.stringify([task])}`);

  assert.deepEqual(readStore(storePath(directory)), [task]);
  const result = runCli(directory, 'list');
  assert.equal(result.code, 0);
  assert.equal(result.stdout, '1. [ ] первая\n');
});

test('list on an empty store prints one line, exits 0 and creates no file', (t) => {
  const directory = tempDir(t);
  const result = runCli(directory, 'list');

  assert.equal(result.code, 0);
  assert.equal(result.stdout, 'Задач нет.\n');
  assert.equal(existsSync(storePath(directory)), false);
});

test('the next number is one more than the largest existing one', (t) => {
  const directory = tempDir(t);
  const file = storePath(directory);
  addTask(file, 'a');
  addTask(file, 'b');
  addTask(file, 'c');

  removeTask(file, 3);
  assert.equal(addTask(file, 'd').id, 3);
  assert.equal(addTask(file, 'e').id, 4);
});

test('done marks one task and leaves the others unchanged', (t) => {
  const directory = tempDir(t);
  const file = storePath(directory);
  addTask(file, 'a');
  addTask(file, 'b');

  const updated = markDone(file, 2);
  assert.equal(updated.done, true);
  assert.deepEqual(
    readStore(file).map((task) => [task.id, task.done]),
    [
      [1, false],
      [2, true],
    ],
  );
});

test('done on an already done task keeps it done and exits 0', (t) => {
  const directory = tempDir(t);
  runCli(directory, 'add', 'a');
  runCli(directory, 'done', '1');

  const result = runCli(directory, 'done', '1');
  assert.equal(result.code, 0);
  assert.equal(readStore(storePath(directory))[0].done, true);
});

test('remove deletes exactly the named task and keeps the order of the rest', (t) => {
  const directory = tempDir(t);
  const file = storePath(directory);
  for (const text of ['a', 'b', 'c']) {
    addTask(file, text);
  }

  removeTask(file, 2);
  assert.deepEqual(
    readStore(file).map((task) => task.text),
    ['a', 'c'],
  );
  assert.deepEqual(
    readStore(file).map((task) => task.id),
    [1, 3],
  );
});

test('removing the last task leaves an empty array in the file', (t) => {
  const directory = tempDir(t);
  const file = storePath(directory);
  addTask(file, 'a');

  removeTask(file, 1);
  assert.deepEqual(readJson(file), []);
  assert.equal(runCli(directory, 'list').stdout, 'Задач нет.\n');
});

test('an unparseable store is refused and never overwritten', (t) => {
  const directory = tempDir(t);
  const broken = '{ не json';
  writeFileSync(storePath(directory), broken);

  const result = runCli(directory, 'add', 'задача');
  assert.equal(result.code, 1);
  assert.match(result.stderr, /^E_STORE_UNREADABLE: /);
  assert.equal(readFileSync(storePath(directory), 'utf8'), broken);
});

test('a store that is not an array of tasks is refused as unreadable', (t) => {
  const directory = tempDir(t);
  writeFileSync(storePath(directory), '{"id":1}');

  const result = runCli(directory, 'list');
  assert.equal(result.code, 1);
  assert.match(result.stderr, /^E_STORE_UNREADABLE: /);
});

test('--help lists the four subcommands, exits 0 and creates no store', (t) => {
  const directory = tempDir(t);
  const result = runCli(directory, '--help');

  assert.equal(result.code, 0);
  for (const name of ['add', 'list', 'done', 'remove']) {
    assert.match(result.stdout, new RegExp(`\\b${name}\\b`));
  }
  assert.equal(existsSync(storePath(directory)), false);
});

test('an unknown subcommand is E_USAGE, exits 2 and creates no store', (t) => {
  const directory = tempDir(t);
  const result = runCli(directory, 'unknown');

  assert.equal(result.code, 2);
  assert.match(result.stderr, /^E_USAGE: /);
  assert.equal(existsSync(storePath(directory)), false);
});

test('the wrong number of arguments is E_USAGE and exits 2', (t) => {
  const directory = tempDir(t);
  const result = runCli(directory, 'add');

  assert.equal(result.code, 2);
  assert.match(result.stderr, /^E_USAGE: /);
  assert.equal(existsSync(storePath(directory)), false);
});

test('blank text is E_EMPTY_TEXT, exits 2 and adds nothing', (t) => {
  const directory = tempDir(t);
  const result = runCli(directory, 'add', '   ');

  assert.equal(result.code, 2);
  assert.match(result.stderr, /^E_EMPTY_TEXT: /);
  assert.equal(existsSync(storePath(directory)), false);
});

test('a number that is not a positive integer is E_BAD_ID, exits 2 and changes nothing', (t) => {
  const directory = tempDir(t);
  addTask(storePath(directory), 'a');
  const before = readFileSync(storePath(directory), 'utf8');

  for (const argument of ['abc', '0', '-1', '1.5']) {
    const result = runCli(directory, 'done', argument);
    assert.equal(result.code, 2, argument);
    assert.match(result.stderr, /^E_BAD_ID: /, argument);
  }
  assert.equal(readFileSync(storePath(directory), 'utf8'), before);
});

test('a number that names no task is E_NOT_FOUND, exits 1 and changes nothing', (t) => {
  const directory = tempDir(t);
  addTask(storePath(directory), 'a');
  const before = readFileSync(storePath(directory), 'utf8');

  const result = runCli(directory, 'remove', '99');
  assert.equal(result.code, 1);
  assert.match(result.stderr, /^E_NOT_FOUND: /);
  assert.equal(readFileSync(storePath(directory), 'utf8'), before);
});
