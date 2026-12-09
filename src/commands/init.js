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

// The skills a convention receives: the entry under the product name, and the five internal skills
// at their namespaced directories (`contracts/skills.md`, "The installed layout"). The set is
// declared here rather than discovered, because a skill the library ships and no convention installs
// is a skill nobody gets: a verb that names it would print a line whose skill is absent, and
// `test/skills-internal.test.js` holds the two sets equal.
const INTERNAL_SKILLS = Object.freeze([
  'speclevel-format',
  'speclevel-author',
  'speclevel-grill',
  'speclevel-execute',
  'speclevel-review',
]);

// The slash command `init` writes where the convention lists one. It is a pointer, never a verb
// surface: the verb table belongs to the skill, and the data-driven command of a later unit replaces
// this file, so a copy of the verbs here would be a second source of truth from the day it lands.
const COMMAND_POINTER = Object.freeze({
  name: 'speclevel.md',
  text: [
    '---',
    'description: Use a speclevel verb (author, execute, review)',
    '---',
    '',
    'Load the skill named `speclevel` with the skill tool, then run the verb and argument in `$ARGUMENTS` exactly as that skill defines them. If `$ARGUMENTS` is empty, list the verbs from the skill and ask which one.',
    '',
  ].join('\n'),
});

// The run-state ignore block. `init` owns exactly these lines and no other entry of the project's
// `.gitignore`: the block is created when the file is absent, appended when the file holds no marker,
// and replaced in place between its markers, so a second run returns the same bytes. An unpaired or
// duplicated marker is refused: the editors of this file must never guess which user lines to delete.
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
  } else if (sameTextIgnoringLineEndings(current, content)) {
    // A difference in line endings alone is the defect this command repairs, not the user's edit:
    // a project installed by the release that shipped carriage returns is repaired by a plain run.
    status = 'replaced';
  } else {
    // A differing file is the user's until --force says otherwise; `skipped` is a warning, not a
    // fault, so it never changes the exit code.
    status = force ? 'replaced' : 'skipped';
  }
  return { path: relative, absolute, content, status };
}

// Bundled text is normalised to LF as it is read. A Windows checkout can serve carriage returns to a
// tree whose index is LF, and a skill whose frontmatter carries one is a skill the runtime ignores;
// normalising at the asset boundary, once, is what makes a future asset impossible to miss. A file
// the project owns — an instruction file, a `.gitignore` — never passes through here: its bytes
// outside the managed block belong to the user, carriage returns included.
export function withLf(text) {
  return text.replace(/\r\n/g, '\n');
}

// One file's text read through the asset boundary: the normalisation lives here, so every plan —
// and every caller that names a path — receives LF whatever the bytes on disk are. Exported so the
// guarantee is testable against a CRLF file rather than trusting the bytes of the working tree.
export function readAssetText(absolutePath) {
  return withLf(readText(absolutePath));
}

// One bundled asset's text, with its line endings normalised before any plan sees it.
function readAsset(...segments) {
  return readAssetText(path.join(ASSET_ROOT, ...segments));
}

// Two texts that differ only by their line endings: the shape a defective install holds, and the
// one difference the command repairs without `--force`.
function sameTextIgnoringLineEndings(left, right) {
  return withLf(left) === withLf(right);
}

function configText(specsDir, agents) {
  return `${JSON.stringify({ version: CONFIG_VERSION, specsDir, agents }, null, 2)}\n`;
}

// The managed block as it stands in a `.gitignore`, rendered with the file's own line ending.
function ignoreBlock(eol) {
  return [IGNORE_START, ...IGNORE_PATTERNS, IGNORE_END].join(eol);
}

// Every line of a text with its own terminator and its own offsets, so a rewrite between two markers
// can keep every byte outside them — including a `\r\n` line ending and a missing final newline. The
// line body drops the `\r` of a CRLF pair, which is what makes a marker comparison a whole-line one.
function textLines(text) {
  const lines = [];
  let offset = 0;
  for (;;) {
    const newline = text.indexOf('\n', offset);
    const stop = newline === -1 ? text.length : newline;
    const raw = text.slice(offset, stop);
    const crlf = raw.endsWith('\r');
    lines.push({
      begin: offset,
      content: crlf ? raw.slice(0, -1) : raw,
      next: newline === -1 ? text.length : newline + 1,
      terminator: newline === -1 ? '' : crlf ? '\r\n' : '\n',
    });
    if (newline === -1) {
      return lines;
    }
    offset = newline + 1;
  }
}

// The marker lines of an ignore file, found as whole lines: a line that merely mentions the marker
// text is not a marker, and the offsets let the block be rewritten without touching another byte.
function ignoreMarkers(current) {
  const starts = [];
  const ends = [];
  for (const line of textLines(current)) {
    if (line.content === IGNORE_START) {
      starts.push(line);
    } else if (line.content === IGNORE_END) {
      ends.push(line);
    }
  }
  return { starts, ends };
}

// Why an ignore file's markers cannot be edited, in words the reader can act on. Every shape except
// exactly one start before exactly one end is ambiguous: guessing would rewrite or delete user lines.
function markerFault({ starts, ends }) {
  if (starts.length > 1 || ends.length > 1) {
    return 'more than one `# speclevel: start` / `# speclevel: end` block; keep exactly one pair and remove the rest';
  }
  if (starts.length === 0) {
    return 'a `# speclevel: end` line without its `# speclevel: start`; add the start line or remove the end line';
  }
  if (ends.length === 0) {
    return 'a `# speclevel: start` line without its `# speclevel: end`; add the end line or remove the start line';
  }
  return 'a `# speclevel: end` line before its `# speclevel: start`; swap them or remove the block';
}

// The text of the project's `.gitignore` after `init`. An absent file receives the block alone; a
// file without a marker keeps every byte and receives the block after a blank line; a file that
// holds exactly one start marker followed by exactly one end marker has exactly the bytes between
// them rewritten, so the block is idempotent and nothing outside the markers is ever touched. Any
// other marker shape is refused rather than guessed at, because a guess could delete a user line.
function gitignoreText(current) {
  const eol = current !== null && current.includes('\r\n') ? '\r\n' : '\n';
  const block = ignoreBlock(eol);
  if (current === null || current === '') {
    return `${block}${eol}`;
  }
  const { starts, ends } = ignoreMarkers(current);
  if (starts.length === 0 && ends.length === 0) {
    const separator = current.endsWith('\n') ? eol : `${eol}${eol}`;
    return `${current}${separator}${block}${eol}`;
  }
  const paired = starts.length === 1 && ends.length === 1 && starts[0].begin < ends[0].begin;
  if (!paired) {
    throw new CliError('E_GITIGNORE', `cannot update .gitignore: ${markerFault({ starts, ends })}`);
  }
  const [start] = starts;
  const [end] = ends;
  return `${current.slice(0, start.begin)}${block}${end.terminator}${current.slice(end.next)}`;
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
        readAsset('templates', ...relative.split('/')),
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
    add([...skills, 'speclevel', 'SKILL.md'], readAsset('skills', row.id, 'speclevel', 'SKILL.md'));
    for (const skill of INTERNAL_SKILLS) {
      add([...skills, skill, 'SKILL.md'], readAsset('skills', 'internal', skill, 'SKILL.md'));
    }
    add([...agents, 'speclevel-review.md'], readAsset('agents', 'review.md'));

    // The TUI lists only the files under the convention's command directory, so a pointer there is
    // what makes `/speclevel` appear at all. It goes through the same LF normalisation as a skill.
    if (row.commandsDir !== null) {
      add([...row.commandsDir.split('/'), COMMAND_POINTER.name], withLf(COMMAND_POINTER.text));
    }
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

  // A convention without a command directory cannot receive the pointer, so its invocation form is
  // printed instead — the one place the difference between a slash command and a skill request is
  // visible to the user. stderr keeps stdout the result stream and the exit code untouched.
  for (const row of conventions) {
    if (row.commandsDir === null) {
      process.stderr.write(
        `note: ${row.id} has no slash commands; ask the agent to use the \`speclevel\` skill, e.g. "use the speclevel skill to author a specification".\n`,
      );
    }
  }

  return EXIT_OK;
}
