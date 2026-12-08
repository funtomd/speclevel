// The `init` command: it lays out the workspace and the agent integration, and keeps the project's
// ignore block for run state. The template set stays in the package; `--templates` also writes the
// project copy, which is the opt-in of a project that wants to customise it.
//
// This module is the command that owns the disk. Every target is planned first — its content,
// its current content and therefore its status — and only a `created` or a `replaced` action
// writes. The plan is printed one line per file, so a run is readable before and after the write,
// and `--dry-run` prints the same plan while writing nothing at all.

import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { managedBlock, resolveConventions, upsertManagedBlock } from '../agents/conventions.js';
import { CONFIG_VERSION, readConfig } from '../config.js';
import { CliError, EXIT_OK } from '../exit.js';
import { readText, writeAtomic } from '../fs-utils.js';

// Bundled assets live beside `src/`, not beside the project `init` edits.
const ASSET_ROOT = fileURLToPath(new URL('../../assets/', import.meta.url));
const TEMPLATE_ROOT = path.join(ASSET_ROOT, 'templates');

const AGENT_VALUES = Object.freeze(['auto', 'opencode', 'claude', 'codex', 'all', 'none']);

// The run-state ignore block. `init` owns exactly these lines and no other entry of the project's
// `.gitignore`: the block is created when the file is absent, appended when the file holds no block,
// and replaced in place between its markers, so a second run returns the same bytes.
const IGNORE_START = '# speclevel: start';
const IGNORE_END = '# speclevel: end';
const IGNORE_PATTERNS = Object.freeze(['specs/*/.run.json', 'specs/*/.run.jsonl']);

function usage(message) {
  return new CliError('E_USAGE', message);
}

// `--agent value` and `--agent=value` are both accepted, because the boundary keeps a token that
// already carried its value verbatim. Anything that is not a flag is an unexpected positional: `init`
// takes no argument.
function parseArgs(argv) {
  const options = { agent: 'auto', templates: false, force: false, dryRun: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--force') {
      options.force = true;
      continue;
    }
    if (token === '--templates') {
      options.templates = true;
      continue;
    }
    if (token === '--dry-run') {
      options.dryRun = true;
      continue;
    }
    if (token === '--agent' || token.startsWith('--agent=')) {
      const value = token === '--agent' ? argv[index + 1] : token.slice('--agent='.length);
      if (value === undefined) {
        throw usage("missing value for '--agent'");
      }
      if (token === '--agent') {
        index += 1;
      }
      options.agent = value;
      continue;
    }
    if (token.startsWith('-')) {
      throw usage(`unknown flag '${token}'`);
    }
    throw usage(`unexpected argument '${token}'`);
  }
  // A value outside the six accepted ones is a usage fault, never a silent `auto`: a typo must not
  // install a convention the caller did not name.
  if (!AGENT_VALUES.includes(options.agent)) {
    throw usage(`unknown --agent value '${options.agent}'; expected ${AGENT_VALUES.join(', ')}`);
  }
  return options;
}

// The text of a target, or null when it does not exist. A failure other than absence is E_IO and
// stops the run before anything is written.
function readIfPresent(filePath) {
  try {
    return readText(filePath);
  } catch (error) {
    if (error instanceof CliError && error.code === 'E_IO' && error.cause?.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

// Every file under `assets/templates/`, as a forward-slash path relative to that directory. The set
// is discovered rather than listed: requirement 2.2 names the artifacts the directory must hold, and
// adding an eighth template must not need a code edit. Sorted so a plan prints in a stable order.
function templateFiles() {
  const files = [];
  const walk = (current) => {
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch (error) {
      throw new CliError('E_IO', `cannot read ${current}: ${error.message}`);
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        files.push(path.relative(TEMPLATE_ROOT, full).split(path.sep).join('/'));
      }
    }
  };
  walk(TEMPLATE_ROOT);
  return files.sort();
}

// `auto` asks whether a convention's agent directory exists. An empty directory is still the user's
// choice, which is why this is an existence probe and not the non-empty-dir helper.
function directoryExists(dirPath) {
  try {
    return statSync(dirPath).isDirectory();
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
      return false;
    }
    throw new CliError('E_IO', `cannot inspect ${dirPath}: ${error.message}`);
  }
}

// A plan entry: the path as printed (always forward slashes), the absolute target, the bytes init
// would write and the status those bytes imply.
function planEntry(root, segments, content, force) {
  const relative = segments.join('/');
  const absolute = path.join(root, ...segments);
  const current = readIfPresent(absolute);
  let status;
  if (current === null) {
    status = 'created';
  } else if (current === content) {
    status = 'unchanged';
  } else {
    // A differing file is the user's until --force says otherwise; `skipped` is a warning, not a
    // fault, so it never changes the exit code.
    status = force ? 'replaced' : 'skipped';
  }
  return { path: relative, absolute, content, status };
}

function configText(specsDir, agents) {
  return `${JSON.stringify({ version: CONFIG_VERSION, specsDir, agents }, null, 2)}\n`;
}

// The managed block as it stands in a `.gitignore`, rendered with the file's own line ending.
function ignoreBlock(eol) {
  return [IGNORE_START, ...IGNORE_PATTERNS, IGNORE_END].join(eol);
}

// The text of the project's `.gitignore` after `init`. An absent file receives the block alone; a
// file without a block keeps every byte and receives the block after a blank line; a file that
// already holds a block has exactly the bytes between its markers rewritten, so the block is
// idempotent and nothing outside the markers is ever touched.
function gitignoreText(current) {
  const eol = current !== null && current.includes('\r\n') ? '\r\n' : '\n';
  const block = ignoreBlock(eol);
  if (current === null || current === '') {
    return `${block}${eol}`;
  }
  const start = current.indexOf(IGNORE_START);
  const end = start === -1 ? -1 : current.indexOf(IGNORE_END, start + IGNORE_START.length);
  if (start !== -1 && end !== -1) {
    return `${current.slice(0, start)}${block}${current.slice(end + IGNORE_END.length)}`;
  }
  const separator = current.endsWith('\n') ? eol : `${eol}${eol}`;
  return `${current}${separator}${block}${eol}`;
}

/**
 * Run `speclevel init`.
 *
 * Returns the exit code; a usage, configuration or I/O fault is thrown as a `CliError` and reported
 * by the boundary. Nothing is written until every plan entry is computed.
 */
export async function run(name, argv, globals) {
  const options = parseArgs(argv);
  const root = typeof globals?.dir === 'string' && globals.dir !== '' ? globals.dir : '.';

  // An existing config is validated before it is rewritten: a malformed one is E_CONFIG, never a
  // silent replacement. A missing one falls back to the defaults.
  const existing = readConfig(root);
  const specsDir = existing.specsDir;

  const conventions = resolveConventions({
    requested: options.agent,
    rootExists: (relativePath) => directoryExists(path.join(root, ...relativePath.split('/'))),
  });

  const actions = [];
  const planned = new Set();

  function add(segments, content) {
    const relative = segments.join('/');
    if (planned.has(relative)) {
      return;
    }
    planned.add(relative);
    actions.push(planEntry(root, segments, content, options.force));
  }

  add(['.speclevel', 'config.json'], configText(specsDir, conventions.map((row) => row.id)));

  // The ignore block belongs to `init` itself, not to `--force`: an appended block is the whole
  // point of the entry, so a differing file is replaced rather than skipped like a target init owns
  // outright. Only the lines between the markers change.
  {
    const absolute = path.join(root, '.gitignore');
    const current = readIfPresent(absolute);
    const content = gitignoreText(current);
    const status = current === null ? 'created' : current === content ? 'unchanged' : 'replaced';
    planned.add('.gitignore');
    actions.push({ path: '.gitignore', absolute, content, status });
  }

  // The package keeps the template set and `new` scaffolds from it; the project copy is the opt-in.
  if (options.templates) {
    for (const relative of templateFiles()) {
      add(
        [specsDir, '_template', ...relative.split('/')],
        readText(path.join(TEMPLATE_ROOT, relative)),
      );
    }
  }

  for (const row of conventions) {
    // `opencode` and `codex` share `AGENTS.md`. The first convention in AGENTS order owns a shared
    // instruction file and the later one keeps its skill tree only, so a plan never names one path
    // twice and the block cannot flip between runs.
    const instructions = row.instructionsFile;
    if (!planned.has(instructions)) {
      const current = readIfPresent(path.join(root, instructions));
      add([instructions], upsertManagedBlock(current === null ? '' : current, managedBlock(row.id)));
    }

    const skills = row.skillsDir.split('/');
    const agents = row.agentsDir.split('/');
    for (const [target, source] of [
      [['speclevel', 'SKILL.md'], ['skills', row.id, 'speclevel', 'SKILL.md']],
      [['execute-spec', 'SKILL.md'], ['skills', 'execute-spec.md']],
      [['speclevel-review', 'SKILL.md'], ['skills', 'review-spec.md']],
    ]) {
      add([...skills, ...target], readText(path.join(ASSET_ROOT, ...source)));
    }
    add([...agents, 'speclevel-review.md'], readText(path.join(ASSET_ROOT, 'agents', 'review.md')));
  }

  if (!options.dryRun) {
    for (const action of actions) {
      if (action.status === 'created' || action.status === 'replaced') {
        writeAtomic(action.absolute, action.content);
      }
    }
  }

  // A skipped file is a warning on stderr in both output modes: stdout stays the result and nothing
  // else, and the exit code stays 0 because the tree is valid, only user-owned.
  for (const action of actions) {
    if (action.status === 'skipped') {
      process.stderr.write(`warn: ${action.path} differs; rerun with --force to replace it\n`);
    }
  }

  if (globals?.json === true) {
    const payload = {
      event: 'result',
      command: 'init',
      actions: actions.map((action) => ({ path: action.path, status: action.status })),
    };
    process.stdout.write(`${JSON.stringify(payload)}\n`);
  } else {
    const prefix = options.dryRun ? 'plan: ' : '';
    for (const action of actions) {
      process.stdout.write(`${prefix}${action.status} ${action.path}\n`);
    }
  }

  return EXIT_OK;
}
