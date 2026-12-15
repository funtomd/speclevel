// Disk primitives for the commands. No policy, no findings: a failure is always
// a CliError with code E_IO, and the caller decides what it means.

import {
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

import { CliError, EXIT_ERROR } from './exit.js';

function ioError(description, cause) {
  const error = new CliError('E_IO', description, EXIT_ERROR);
  if (cause !== undefined) {
    error.cause = cause;
  }
  return error;
}

function reason(error) {
  return String(error?.message ?? error);
}

// Read a file as utf8, dropping a leading byte-order mark so a BOM-led artifact reads like a clean
// one. Any failure is E_IO.
export function readText(filePath) {
  try {
    const text = readFileSync(filePath, 'utf8');
    return text.startsWith('\uFEFF') ? text.slice(1) : text;
  } catch (error) {
    throw ioError(`cannot read ${filePath}: ${reason(error)}`, error);
  }
}

// Create the directory that holds `path`, recursively; a no-op when present.
export function mkParent(filePath) {
  const parent = path.dirname(filePath);
  try {
    mkdirSync(parent, { recursive: true });
  } catch (error) {
    throw ioError(`cannot create ${parent}: ${reason(error)}`, error);
  }
}

// Write a sibling temp file and rename it over the target, so a reader never
// observes a half-written file.
export function writeAtomic(filePath, text) {
  mkParent(filePath);
  const parent = path.dirname(filePath);
  const base = path.basename(filePath);
  const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const temp = path.join(parent, `.${base}.${suffix}.tmp`);
  // Refuse to write a byte-order mark: it is an encoding artefact a reader must strip, so this tool
  // never adds one to an artifact it writes.
  const clean = typeof text === 'string' && text.startsWith('\uFEFF') ? text.slice(1) : text;
  try {
    writeFileSync(temp, clean, 'utf8');
    renameSync(temp, filePath);
  } catch (error) {
    try {
      rmSync(temp, { force: true });
    } catch {
      // the temp file is already gone or never existed
    }
    throw ioError(`cannot write ${filePath}: ${reason(error)}`, error);
  }
}

// True when `dirPath` is a directory with at least one entry.
export function isNonEmptyDir(dirPath) {
  try {
    if (!statSync(dirPath).isDirectory()) {
      return false;
    }
    return readdirSync(dirPath).length > 0;
  } catch {
    return false;
  }
}
