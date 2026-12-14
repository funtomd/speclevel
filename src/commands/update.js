// The `update` verb: it reinstalls the integration for the version the binary ships.
//
// `init` lays the integration out and records what it wrote; `update` reads that record, plans the
// same layout with this release's assets and compares the two. A file whose content is what this
// tool wrote — the record's hash — is replaced; a file whose content is not is the user's, and it is
// refused with `E_FILE_MODIFIED` until `--force` names it. That is why the verb exists instead of
// the flag `init --force`: a release that changed an asset must not be an instruction to overwrite
// what a person wrote.
//
// An instruction file is the one exception, and it is not one in fact: its plan is derived from its
// own bytes, so the run rewrites the block region and can touch nothing the user added.

import { rmSync } from 'node:fs';
import path from 'node:path';

import { conventionsOf } from '../agents/conventions.js';
import { readConfig } from '../config.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { writeAtomic } from '../fs-utils.js';
import { version } from '../version.js';
import {
  assetHash,
  commandOnPath,
  installTargets,
  INSTALL_FILE,
  INSTRUCTIONS,
  OWNED_KINDS,
  readIfPresent,
  readInstallRecord,
} from './init.js';

function usage(message) {
  return new CliError('E_USAGE', message);
}

// `update` takes one flag and no argument: an optional `--force`.
function parseArgs(argv) {
  const options = { force: false };
  for (const token of argv) {
    if (token === '--force') {
      options.force = true;
      continue;
    }
    if (token.startsWith('-')) {
      throw usage(`unknown flag '${token}'`);
    }
    throw usage(`unexpected argument '${token}'`);
  }
  return options;
}

// What the run does with one planned file: `unchanged` and `replaced` are the two outcomes of a file
// this tool wrote, `created` fills a gap a partial install left, and `modified` is the refusal.
function statusOf(target, record, force) {
  const current = readIfPresent(target.absolute);
  if (current === null) {
    return 'created';
  }
  if (current === target.content) {
    return 'unchanged';
  }
  // The block region of an instruction file is always this tool's to rewrite; every byte outside it
  // is copied through, so the file's own text cannot be lost.
  if (target.kind === INSTRUCTIONS) {
    return 'replaced';
  }
  if (record.files[target.path] === assetHash(current)) {
    return 'replaced';
  }
  return force ? 'replaced' : 'modified';
}

// A generated verb command a previous release wrote and this one no longer plans: a `speclevel-*.md`
// directly under a convention's command directory, absent from the current targets, and still holding
// the bytes the record hashed. A file the user edited is theirs and is never removed; a missing file
// is already gone, and the two fixed assets are always targets.
function staleCommands(root, record, targets, conventions) {
  const current = new Set(targets.map((target) => target.path));
  const directories = conventions
    .map((row) => row.commandsDir)
    .filter((directory) => directory !== null);
  const stale = [];
  for (const [relativePath, recordedHash] of Object.entries(record.files)) {
    if (current.has(relativePath)) {
      continue;
    }
    const directory = directories.find((candidate) => relativePath.startsWith(`${candidate}/`));
    if (directory === undefined) {
      continue;
    }
    const rest = relativePath.slice(directory.length + 1);
    if (rest.includes('/') || !/^speclevel-.+\.md$/.test(rest) || rest === 'speclevel-review.md') {
      continue;
    }
    const absolute = path.join(root, ...relativePath.split('/'));
    const text = readIfPresent(absolute);
    if (text === null || assetHash(text) !== recordedHash) {
      continue;
    }
    stale.push({ path: relativePath, absolute });
  }
  return stale.sort((left, right) => (left.path < right.path ? -1 : 1));
}

/**
 * Run `speclevel update`.
 *
 * Returns the exit code; a refusal is a `CliError` the boundary reports as `<CODE>: <description>`,
 * and nothing is written before every planned file has a status.
 */
export async function run(name, argv, globals) {
  const options = parseArgs(argv);
  const root = typeof globals?.dir === 'string' && globals.dir !== '' ? globals.dir : '.';

  const record = readInstallRecord(root);
  if (record === null) {
    // A silent second door is how a workspace ends with two configurations: `update` never creates
    // the first install, because that is `init`'s job.
    throw new CliError(
      'E_NOT_INSTALLED',
      `no install this tool wrote is recorded in ${INSTALL_FILE}; run speclevel init`,
      EXIT_FINDINGS,
    );
  }

  const config = readConfig(root);
  const conventions = conventionsOf(config.agents);
  const installation = installTargets(root, {
    specsDir: config.specsDir,
    conventions,
    commandMissing: !commandOnPath('speclevel', root),
  });
  const targets = installation.filter(
    (target) => OWNED_KINDS.includes(target.kind) || target.kind === INSTRUCTIONS,
  );
  const recordTarget = installation.find((target) => target.path === INSTALL_FILE);

  const actions = targets.map((target) => ({ ...target, status: statusOf(target, record, options.force) }));
  const modified = actions.filter((action) => action.status === 'modified');
  if (modified.length > 0) {
    throw new CliError(
      'E_FILE_MODIFIED',
      `${modified[0].path} holds content this tool did not write; rerun with --force to replace it`,
      EXIT_FINDINGS,
    );
  }
  const stale = staleCommands(root, record, targets, conventions);

  for (const action of actions) {
    if (action.status === 'created' || action.status === 'replaced') {
      writeAtomic(action.absolute, action.content);
    }
  }
  // The record moves with the run, so the next update compares against what this binary wrote.
  if (recordTarget !== undefined) {
    writeAtomic(recordTarget.absolute, recordTarget.content);
  }
  for (const file of stale) {
    try {
      rmSync(file.absolute, { force: true });
    } catch (error) {
      throw new CliError('E_IO', `cannot remove ${file.path}: ${error.message}`);
    }
  }

  if (globals?.json === true) {
    const payload = {
      event: 'result',
      command: 'update',
      from: record.version,
      to: version(),
      actions: [
        ...actions.map((action) => ({ path: action.path, status: action.status })),
        ...stale.map((file) => ({ path: file.path, status: 'removed' })),
      ],
    };
    process.stdout.write(`${JSON.stringify(payload)}\n`);
  } else {
    process.stdout.write(`update ${record.version} -> ${version()}\n`);
    for (const action of actions) {
      process.stdout.write(`${action.status} ${action.path}\n`);
    }
    for (const file of stale) {
      process.stdout.write(`removed ${file.path}\n`);
    }
  }

  return EXIT_OK;
}
