// spec: todo-cli
// The store: one `tasks.json` file, read whole and replaced whole through a
// temporary file and a rename, so an interrupted write never leaves half a list.

import { closeSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

export const STORE_FILE = 'tasks.json';
export const STORE_UNREADABLE = 'E_STORE_UNREADABLE';
export const NOT_FOUND = 'E_NOT_FOUND';

// The UTF-8 byte-order mark some editors write belongs to the file's encoding,
// not to its data, so the read drops it instead of refusing the list.
const BOM = '\uFEFF';

// A refusal the command surface turns into a message and an exit code.
export class StoreError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
  }
}

// One task as the architecture names it: `id`, `text`, `done` and an ISO 8601
// `created`. A file whose entries do not have this shape is not a task array.
function isTask(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const shaped =
    Number.isInteger(value.id) && value.id > 0 && typeof value.text === 'string' && typeof value.done === 'boolean';
  if (!shaped) {
    return false;
  }
  return value.created === undefined || typeof value.created === 'string';
}

/**
 * The whole store. A missing file is an empty list; a file that exists but does
 * not parse as a JSON array of tasks is refused with `E_STORE_UNREADABLE` and
 * is left untouched, because the reader's data must survive a typo.
 */
export function readStore(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'ENOENT') {
      return [];
    }
    throw new StoreError(STORE_UNREADABLE, `файл ${file} не читается`);
  }
  if (text.startsWith(BOM)) {
    text = text.slice(BOM.length);
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new StoreError(STORE_UNREADABLE, `файл ${file} не разбирается как JSON-массив задач`);
  }
  if (!Array.isArray(data) || !data.every(isTask)) {
    throw new StoreError(STORE_UNREADABLE, `файл ${file} не разбирается как JSON-массив задач`);
  }
  return data;
}

// One write goes to a unique temporary file beside the target and then renames
// over it in a single step, so the target is either the old list or the new one.
let sequence = 0;

export function writeStore(file, tasks) {
  const directory = path.dirname(file);
  sequence += 1;
  const temporary = path.join(
    directory,
    `.${path.basename(file)}.${process.pid}.${sequence}.${randomBytes(4).toString('hex')}.tmp`,
  );
  const body = `${JSON.stringify(tasks, null, 2)}\n`;

  let handle;
  try {
    handle = openSync(temporary, 'wx');
    try {
      writeSync(handle, body);
      fsyncSync(handle);
    } finally {
      closeSync(handle);
      handle = undefined;
    }
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

// The next number is one more than the largest one present, so removing the
// highest number frees it and removing a middle one does not compact the list.
export function nextId(tasks) {
  let largest = 0;
  for (const task of tasks) {
    if (task.id > largest) {
      largest = task.id;
    }
  }
  return largest + 1;
}

export function addTask(file, text) {
  const tasks = readStore(file);
  const task = { id: nextId(tasks), text, done: false, created: new Date().toISOString() };
  tasks.push(task);
  writeStore(file, tasks);
  return task;
}

export function markDone(file, id) {
  const tasks = readStore(file);
  const index = tasks.findIndex((task) => task.id === id);
  if (index === -1) {
    throw new StoreError(NOT_FOUND, `задачи с номером ${id} нет`);
  }
  const updated = { ...tasks[index], done: true };
  tasks[index] = updated;
  writeStore(file, tasks);
  return updated;
}

export function removeTask(file, id) {
  const tasks = readStore(file);
  const index = tasks.findIndex((task) => task.id === id);
  if (index === -1) {
    throw new StoreError(NOT_FOUND, `задачи с номером ${id} нет`);
  }
  const [removed] = tasks.splice(index, 1);
  writeStore(file, tasks);
  return removed;
}
