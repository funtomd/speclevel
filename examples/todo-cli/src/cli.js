#!/usr/bin/env node
// spec: todo-cli
// The command surface: argument parsing, the four commands and `--help`.
// Every printed form and every exit code follows `specs/todo-cli/contracts/cli.md`.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { STORE_FILE, StoreError, addTask, markDone, readStore, removeTask } from './store.js';

const EXIT_OK = 0;
const EXIT_DATA = 1;
const EXIT_USAGE = 2;

const EXIT_BY_CODE = Object.freeze({
  E_USAGE: EXIT_USAGE,
  E_EMPTY_TEXT: EXIT_USAGE,
  E_BAD_ID: EXIT_USAGE,
  E_NOT_FOUND: EXIT_DATA,
  E_STORE_UNREADABLE: EXIT_DATA,
});

const HELP = [
  'todo-cli — список задач в файле tasks.json в текущем каталоге.',
  '',
  'Использование:',
  '  todo-cli add "<текст>"   добавить задачу и напечатать её номер',
  '  todo-cli list            напечатать задачи в порядке номера',
  '  todo-cli done <номер>    отметить задачу выполненной',
  '  todo-cli remove <номер>  удалить задачу',
  '  todo-cli --help          показать эту справку',
].join('\n');

// A refusal of the command surface itself, never of the stored data.
class CliError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CliError';
    this.code = code;
  }
}

function usage(message) {
  return new CliError('E_USAGE', message);
}

// A number is a positive integer written in digits; `0`, `1.5`, `-1` and any
// word are refused before the store is opened.
function parseId(token) {
  if (!/^\d+$/.test(token) || Number(token) < 1) {
    throw new CliError('E_BAD_ID', `"${token}" не является целым положительным числом`);
  }
  return Number(token);
}

function dispatch(args, { out, storeFile }) {
  if (args.length === 0) {
    throw usage('подкоманда не указана');
  }

  const [command, ...rest] = args;
  switch (command) {
    case '--help':
      if (rest.length > 0) {
        throw usage('--help не принимает аргументов');
      }
      out(`${HELP}\n`);
      return EXIT_OK;

    case 'add': {
      if (rest.length !== 1) {
        throw usage('add принимает ровно один аргумент — текст задачи');
      }
      if (rest[0].trim() === '') {
        throw new CliError('E_EMPTY_TEXT', 'текст задачи пуст или состоит только из пробелов');
      }
      const task = addTask(storeFile, rest[0]);
      out(`${task.id}\n`);
      return EXIT_OK;
    }

    case 'list': {
      if (rest.length !== 0) {
        throw usage('list не принимает аргументов');
      }
      const tasks = readStore(storeFile);
      if (tasks.length === 0) {
        out('Задач нет.\n');
        return EXIT_OK;
      }
      let text = '';
      for (const task of tasks) {
        text += `${task.id}. [${task.done ? 'x' : ' '}] ${task.text}\n`;
      }
      out(text);
      return EXIT_OK;
    }

    case 'done': {
      if (rest.length !== 1) {
        throw usage('done принимает ровно один аргумент — номер задачи');
      }
      markDone(storeFile, parseId(rest[0]));
      return EXIT_OK;
    }

    case 'remove': {
      if (rest.length !== 1) {
        throw usage('remove принимает ровно один аргумент — номер задачи');
      }
      removeTask(storeFile, parseId(rest[0]));
      return EXIT_OK;
    }

    default:
      throw usage(`неизвестная подкоманда "${command}"`);
  }
}

/**
 * The command body: `argv` without the interpreter and the script, printing to
 * the sinks the caller passes and returning the exit code. The default store is
 * `<cwd>/tasks.json`, which is the file the contract names.
 */
export function run(argv, options = {}) {
  const args = Array.isArray(argv) ? argv.map(String) : [];
  const settings = options !== null && typeof options === 'object' ? options : {};
  const out = typeof settings.out === 'function' ? settings.out : (text) => process.stdout.write(text);
  const errorOut = typeof settings.err === 'function' ? settings.err : (text) => process.stderr.write(text);
  const storeFile =
    typeof settings.storeFile === 'string' && settings.storeFile !== ''
      ? settings.storeFile
      : path.join(process.cwd(), STORE_FILE);

  try {
    return dispatch(args, { out, storeFile });
  } catch (error) {
    const code = error instanceof CliError || error instanceof StoreError ? error.code : null;
    if (code === null) {
      errorOut(`${error.message}\n`);
      return EXIT_DATA;
    }
    errorOut(`${code}: ${error.message}\n`);
    return EXIT_BY_CODE[code] ?? EXIT_DATA;
  }
}

const invoked = process.argv[1] === undefined ? '' : path.resolve(process.argv[1]);
if (invoked !== '' && invoked === fileURLToPath(import.meta.url)) {
  process.exitCode = run(process.argv.slice(2));
}
