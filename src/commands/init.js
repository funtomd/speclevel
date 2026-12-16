// The `init` command: it lays out the workspace and the agent integration, and keeps the project's
// ignore block for run state. The template set stays in the package; `--templates` also writes the
// project copy, which is the opt-in of a project that wants to customise it.
//
// This module is the command that owns the disk. Every target is planned first — its content,
// its current content and therefore its status — and only a `created` or a `replaced` action
// writes. The plan is printed one line per file, so a run is readable before and after the write,
// and `--dry-run` prints the same plan while writing nothing at all.
//
// The layout lives in one function, `installTargets`, because `update` reinstalls exactly the same
// files for the version the binary ships: a second list would be a second installation to keep in
// step.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  byId,
  conventionsOf,
  kitDirectory,
  managedBlock,
  resolveConventions,
  upsertManagedBlock,
} from '../agents/conventions.js';
import { detectAgents, directoriesOf } from '../agents/detect.js';
import { CONFIG_VERSION, readConfig } from '../config.js';
import { CliError, EXIT_FINDINGS, EXIT_OK } from '../exit.js';
import { isNonEmptyDir, readText, writeAtomic } from '../fs-utils.js';
import { runSelection } from '../prompt.js';
import { chatCommandFile, chatCommandRows } from '../verbs.js';
import { version } from '../version.js';

// Bundled assets live beside `src/`, not beside the project `init` edits.
const ASSET_ROOT = fileURLToPath(new URL('../../assets/', import.meta.url));
const TEMPLATE_ROOT = path.join(ASSET_ROOT, 'templates');

// The file in `assets/templates/` that is not a specification template: `init` writes it at the
// project root, once, and `--templates` never copies it into `specs/_template/`.
const PRINCIPLES_ASSET = 'principles.md';

// The record of the install: the version this tool wrote and the hash of every file it owns, so
// `update` can tell a release from a user's edit. It lives in the configuration directory beside
// `config.json` and is rewritten by every `init` and `update`.
const INSTALL_PATH = Object.freeze(['.speclevel', 'install.json']);
export const INSTALL_FILE = INSTALL_PATH.join('/');

const AGENT_VALUES = Object.freeze(['auto', 'opencode', 'claude', 'codex', 'all', 'none']);

// The skills a convention receives: the entry under the product name, and the six internal skills
// at their namespaced directories (`contracts/skills.md`, "The installed layout"). The set is
// declared here rather than discovered, because a skill the library ships and no convention installs
// is a skill nobody gets: a verb that names it would print a line whose skill is absent, and
// `test/skills-internal.test.js` holds the two sets equal.
const INTERNAL_SKILLS = Object.freeze([
  'speclevel-format',
  'speclevel-author',
  'speclevel-light',
  'speclevel-grill',
  'speclevel-execute',
  'speclevel-review',
]);

// The exploration skill: shipped once as a bare asset, installed beside the internal skills of every
// convention. It names no row of the verb table, because no verb dispatches it - the authoring skill
// points at it before the first question of the round (`contracts/exploration.md`).
const EXPLORATION_SKILL = 'explore-spec';

// The project's copy of the two lanes and the two profiles: written once from the bundle, then the
// project's. `check` reads the project copy first, so an edited lane must survive every later run
// (`contracts/data-files.md`).
export const DATA_FILES = Object.freeze([
  ['schema/light.yaml', '.speclevel/schema/light.yaml'],
  ['schema/heavy.yaml', '.speclevel/schema/heavy.yaml'],
  ['profiles/default.json', '.speclevel/profiles/default.json'],
  ['profiles/expanded.json', '.speclevel/profiles/expanded.json'],
]);

// The run-state ignore block. `init` owns exactly these lines and no other entry of the project's
// `.gitignore`: the block is created when the file is absent, appended when the file holds no marker,
// and replaced in place between its markers, so a second run returns the same bytes. An unpaired or
// duplicated marker is refused: the editors of this file must never guess which user lines to delete.
const IGNORE_START = '# speclevel: start';
const IGNORE_END = '# speclevel: end';
const IGNORE_PATTERNS = Object.freeze([
  'specs/*/.run.json',
  'specs/*/.run.jsonl',
  '.speclevel/history.jsonl',
  '.speclevel/runs/',
  '.speclevel/orchestration.json',
]);

// The kinds a target can carry, and what each one means for an existing file that differs from the
// plan. A skill, a command file and an agent are owned: this tool writes them whole, so a different
// one was not written by this tool, and that is a collision. `derived` is a file whose content comes
// from the project's own state (the config, the ignore block), so a difference is the run's to
// repair. `instructions` is the same and is named apart, because `update` reinstalls it while it
// leaves the config and the ignore block alone. `once` is written only when absent and never
// afterwards. `template` is the project's copy of the template set, written by the opt-in and
// skipped when the project edited it.
const SKILL = 'skill';
const COMMAND = 'command';
const AGENT = 'agent';
const OWNED_KINDS = Object.freeze([SKILL, COMMAND, AGENT]);
const DERIVED = 'derived';
const ONCE = 'once';
const TEMPLATE = 'template';
const INSTRUCTIONS = 'instructions';
const DATA_FILE = 'data';

export { DATA_FILE, INSTRUCTIONS, OWNED_KINDS };

function usage(message) {
  return new CliError('E_USAGE', message);
}

// `--agent value` and `--agent=value` are both accepted, because the boundary keeps a token that
// already carried its value verbatim. Anything that is not a flag is an unexpected positional: `init`
// takes no argument.
function parseArgs(argv) {
  const options = { agent: 'auto', given: false, templates: false, force: false, dryRun: false };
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
      // `--agent auto` is a decision too: only a run that named no flag at all opens the session.
      options.given = true;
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
export function readIfPresent(filePath) {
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
// `principles.md` is the one file of that directory a specification template is not, and it is not
// copied into `specs/_template/`.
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
        const relative = path.relative(TEMPLATE_ROOT, full).split(path.sep).join('/');
        if (relative !== PRINCIPLES_ASSET) {
          files.push(relative);
        }
      }
    }
  };
  walk(TEMPLATE_ROOT);
  return files.sort();
}

// `auto` asks whether a convention's agent directory exists. An empty directory is still the user's
// choice, which is why this is an existence probe and not the non-empty-dir helper. It is also the
// probe the detection receives for the project, and the same one is asked of the home directory.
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

// The detection of one run: the project probe asks the project root, the home probe the home
// directory the operating system names, and the path probe the rule `commandOnPath` already carries.
// The two directories are read and never written; the home root is resolved here so a test pins it by
// setting the variables the platform uses, instead of touching the real directory.
function describeMachine(root, home) {
  return detectAgents({
    projectExists: (relative) => directoryExists(path.join(root, ...relative.split('/'))),
    homeExists: (relative) => directoryExists(path.join(home, ...relative.split('/'))),
    onPath: (name) => commandOnPath(name, root),
  });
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

export function assetHash(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

// A frontmatter scalar: plain when YAML reads it back as the same string, double-quoted otherwise
// (a summary carrying a colon would otherwise end the value early).
function yamlValue(text) {
  const plain =
    text !== ''
    && !/^[\s\-?:,\[\]{}#&*!|>'"%@`]/.test(text)
    && !/:(?:\s|$)/.test(text)
    && !/\s#/.test(text);
  return plain ? text : JSON.stringify(text);
}

// One generated slash command for a verb row. The person already chose the verb, so there is no
// resolve branch: the body runs it and loads the skill its row names. The opencode command carries
// `description` only; the Claude command also carries the argument hint with the verb stripped.
function verbCommandText(row, conventionId) {
  const slug = chatCommandFile(row).replace(/^speclevel-/, '').replace(/\.md$/, '');
  const front = [`description: ${yamlValue(row.summary)}`];
  if (conventionId === 'claude') {
    const prefix = `${row.verb} `;
    const hint =
      row.usage === row.verb ? '' : row.usage.startsWith(prefix) ? row.usage.slice(prefix.length) : row.usage;
    if (hint !== '') {
      front.push(`argument-hint: ${yamlValue(hint)}`);
    }
  }
  const lines = [
    '---',
    ...front,
    '---',
    '',
    `# /speclevel-${slug}`,
    '',
    `\`$ARGUMENTS\` is the argument of \`speclevel ${row.verb}\`, exactly as the person typed it.`,
    '',
    `1. Run \`speclevel ${row.verb} $ARGUMENTS\`, print the line the command printed, and ask nothing: the`,
    '   person already chose the verb.',
  ];
  if (typeof row.skill === 'string' && row.skill !== '') {
    lines.push(
      `2. Load the skill the verb's row names (\`${row.skill}\`) and no other; the internal skills are`,
      '   reached only through a verb.',
    );
  } else {
    lines.push('2. The command does the work itself; print what it printed and ask nothing.');
  }
  return `${lines.join('\n')}\n`;
}

// The record an earlier run wrote, as far as it names the files it wrote and the detection it found;
// null when there is none. `detected` is null when that record predates the field, which is not the
// same statement as an empty list: a record that found nothing said so. A record that does not parse
// is treated as absent, because this run replaces it anyway and a plan must not stop on the file it
// is about to rewrite.
function previousRecord(root) {
  const text = readIfPresent(path.join(root, ...INSTALL_PATH));
  if (text === null) {
    return null;
  }
  try {
    const body = JSON.parse(text);
    if (body === null || typeof body !== 'object') {
      return null;
    }
    return {
      files: body.files !== null && typeof body.files === 'object' ? body.files : {},
      data: body.data !== null && typeof body.data === 'object' ? body.data : {},
      detected: Array.isArray(body.detected) ? body.detected : null,
    };
  } catch {
    return null;
  }
}

// Whether the project carries a convention itself: one of its directories holds a file that neither
// this run's plan nor an earlier record wrote, so the directory is the project's and not this tool's.
// A directory that is absent answers no; any other read fault is E_IO, like every probe beside it.
function projectCarried(root, id, written) {
  const row = byId(id);
  if (row === null) {
    return false;
  }
  const walk = (current, prefix) => {
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
        return false;
      }
      throw new CliError('E_IO', `cannot read ${current}: ${error.message}`);
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (walk(path.join(current, entry.name), `${prefix}${entry.name}/`)) {
          return true;
        }
      } else if (!written.has(`${prefix}${entry.name}`)) {
        return true;
      }
    }
    return false;
  };
  for (const relative of directoriesOf(row)) {
    if (walk(path.join(root, ...relative.split('/')), `${relative}/`)) {
      return true;
    }
  }
  return false;
}

// The detection the record carries: the machine's report with this tool's own install taken out of
// it. A kit is written into the directories the project probe reads, so a second run would find it,
// record it as a project source and rewrite the record while every other file stayed unchanged. A
// project source therefore stands only when the project carries the convention itself or when the
// earlier record already named it: the install writes into that directory, so a user's empty
// `.claude` and one this tool created look alike afterwards, and the record is the only witness that
// the project was first. A record from before the field existed says nothing, so its sources stand.
function recordDetection(root, detected, owned) {
  const previous = previousRecord(root);
  const written = new Set([
    ...Object.keys(previous?.files ?? {}),
    ...owned.map(([relative]) => relative),
  ]);
  const witnessed = (id) =>
    previous === null ||
    previous.detected === null ||
    previous.detected.some(
      (entry) => entry?.id === id && Array.isArray(entry?.sources) && entry.sources.includes('project'),
    );
  return detected
    .map(({ id, sources }) => ({
      id,
      sources:
        witnessed(id) || projectCarried(root, id, written)
          ? [...sources]
          : sources.filter((source) => source !== 'project'),
    }))
    .filter((entry) => entry.sources.length > 0);
}

// The install record's text: the version this tool wrote, the hash of every file it owns whole, the
// path of every file the run plans, and the conventions the detection found with the sources that
// named each. The keys are sorted, so a second run writes the same bytes and reports the file
// unchanged. `paths` is what a later `done` reads to tell the scaffolding from the work a task
// delivered: `files` holds only the files written whole, while the plan also holds the instruction
// files, the rule set and the project's data files.
function installRecordText(owned, detected, paths, data) {
  const files = {};
  for (const [relative, content] of [...owned].sort((left, right) => (left[0] < right[0] ? -1 : 1))) {
    files[relative] = assetHash(content);
  }
  const baselines = {};
  for (const relative of Object.keys(data).sort()) {
    baselines[relative] = data[relative];
  }
  return `${JSON.stringify({ version: version(), files, paths: [...paths].sort(), data: baselines, detected }, null, 2)}\n`;
}

/**
 * The install record of a project, or null when it carries none.
 *
 * `{ version, files, paths }`: the version of the binary that wrote the integration, the hash of every
 * file it wrote whole, and the path of every file the run planned. `paths` is `null` for a record
 * written before the field existed: what such a record names is its file hashes, and a reader that
 * needs more than that falls back rather than guessing. A record that does not parse is `E_IO`,
 * because a record no one can read cannot say what the install was.
 */
export function readInstallRecord(root) {
  const file = path.join(root, ...INSTALL_PATH);
  const text = readIfPresent(file);
  if (text === null) {
    return null;
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new CliError('E_IO', `${INSTALL_FILE} is not valid JSON`);
  }
  if (body === null || typeof body !== 'object' || typeof body.version !== 'string') {
    throw new CliError('E_IO', `${INSTALL_FILE} names no version`);
  }
  const files = body.files !== null && typeof body.files === 'object' ? body.files : {};
  const data = body.data !== null && typeof body.data === 'object' ? body.data : {};
  const paths = Array.isArray(body.paths)
    ? body.paths.filter((entry) => typeof entry === 'string')
    : null;
  return { version: body.version, files, data, paths };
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
 * Every file `init` installs, with the content it would write, in the order the plan prints them.
 *
 * The caller owns the status: a target carries `kind`, and `statusFor` decides from it what an
 * existing file means. `update` reads this same list, because a second installation of one layout
 * is a second thing to keep in step.
 *
 * The block is one per project: with several conventions installed the first one in the table owns
 * both instruction files, since the conventions differ only by a path inside the block.
 */
export function installTargets(root, options = {}) {
  const specsDir =
    typeof options.specsDir === 'string' && options.specsDir !== '' ? options.specsDir : 'specs';
  const conventions = Array.isArray(options.conventions) ? options.conventions : [];
  const commandMissing = options.commandMissing === true;
  // `update` reads this same layout and never computes a detection of its own, so the list is filled
  // here from the machine when the caller did not pass one: a project installed before this field
  // existed gains it on its next run and loses nothing.
  const detected = Array.isArray(options.detected) ? options.detected : describeMachine(root, homedir());

  // The files this tool owns whole: its hash is what the install record holds, and a different
  // content is a file this tool did not write.
  const owned = [];
  for (const row of conventions) {
    owned.push([`${row.skillsDir}/speclevel/SKILL.md`, readAsset('skills', 'entry', 'SKILL.md'), SKILL]);
    for (const skill of INTERNAL_SKILLS) {
      owned.push([
        `${row.skillsDir}/${skill}/SKILL.md`,
        readAsset('skills', 'internal', skill, 'SKILL.md'),
        SKILL,
      ]);
    }
    owned.push([
      `${row.skillsDir}/${EXPLORATION_SKILL}/SKILL.md`,
      readAsset('skills', `${EXPLORATION_SKILL}.md`),
      SKILL,
    ]);
    owned.push([`${row.agentsDir}/speclevel-review.md`, readAsset('agents', 'review.md'), AGENT]);
    // The command directory is the convention's own shape: codex has none, so it receives neither
    // command. The entry starts a verb, the gate starts the reviewing agent in a child session, and
    // both are commands because that is the surface of a convention that lists the directory.
    if (row.commandsDir !== null) {
      for (const command of ['speclevel.md', 'speclevel-review.md']) {
        owned.push([`${row.commandsDir}/${command}`, readAsset('commands', row.id, command), COMMAND]);
      }
      // One command per verb, generated from the table, so the palette lists every verb with its
      // own summary. `review` is skipped: its dedicated gate asset is the command.
      for (const verb of chatCommandRows()) {
        owned.push([
          `${row.commandsDir}/${chatCommandFile(verb)}`,
          verbCommandText(verb, row.id),
          COMMAND,
        ]);
      }
    }
  }

  const entries = [];
  const seen = new Set();
  const add = (relative, content, kind) => {
    if (seen.has(relative)) {
      return;
    }
    seen.add(relative);
    entries.push({
      path: relative,
      absolute: path.join(root, ...relative.split('/')),
      content,
      kind,
    });
  };

  add('.speclevel/config.json', configText(specsDir, conventions.map((row) => row.id)), DERIVED);
  // The record names every path this plan writes, itself included, so its bytes are filled once the
  // whole plan is known — its content depends on that path list and never on its own bytes.
  add(INSTALL_FILE, '', DERIVED);

  const ignoreCurrent = readIfPresent(path.join(root, '.gitignore'));
  add('.gitignore', gitignoreText(ignoreCurrent), DERIVED);

  // A rule set is the project's: `init` gives it a first copy and leaves every later one alone, so
  // an existing file is planned as its own current content and reports `unchanged`.
  const principlesCurrent = readIfPresent(path.join(root, PRINCIPLES_ASSET));
  add(
    PRINCIPLES_ASSET,
    principlesCurrent === null ? readAsset('templates', PRINCIPLES_ASSET) : principlesCurrent,
    ONCE,
  );

  // The lane and profile files are the project's from the first copy onward: an existing one is
  // never overwritten by init, even with --force. The record keeps the hash of the bundled copy
  // only when this tool wrote it, so `update` can tell an unmodified copy from a user edit.
  const previous = previousRecord(root);
  const data = {};
  for (const [asset, relative] of DATA_FILES) {
    const assetContent = readAsset(...asset.split('/'));
    const current = readIfPresent(path.join(root, ...relative.split('/')));
    add(relative, assetContent, DATA_FILE);
    const recorded = previous?.data?.[relative];
    if (options.dataBaselines === 'bundled') {
      data[relative] = assetHash(assetContent);
    } else if (typeof recorded === 'string') {
      data[relative] = recorded;
    } else if (current === null) {
      data[relative] = assetHash(assetContent);
    }
  }

  // The project copy of the template set: opt-in, and the project's once it exists.
  if (options.templates === true) {
    for (const relative of templateFiles()) {
      add(
        `${specsDir}/_template/${relative}`,
        readAsset('templates', ...relative.split('/')),
        TEMPLATE,
      );
    }
  }

  const blockOwner = conventions[0];
  if (blockOwner !== undefined) {
    for (const file of blockOwner.instructionsFiles) {
      const current = readIfPresent(path.join(root, ...file.split('/')));
      add(
        file,
        upsertManagedBlock(current ?? '', managedBlock(blockOwner.id, { commandMissing })),
        INSTRUCTIONS,
      );
    }
  }

  for (const [relative, content, kind] of owned) {
    add(relative, content, kind);
  }

  // The plan is complete, so the record can name it. A later `done` reads that list to tell the
  // scaffolding `init` wrote from the files a task delivered.
  const record = entries.find((entry) => entry.path === INSTALL_FILE);
  record.content = installRecordText(
    owned,
    recordDetection(root, detected, owned),
    entries.map((entry) => entry.path),
    data,
  );

  return entries;
}

// What an existing file's difference from the plan means, and therefore whether this run writes it.
function statusFor(entry, current, force) {
  if (current === null) {
    // A skill directory holding other files, with no `SKILL.md` of ours in it, is a directory this
    // tool did not write: the skill's own name would be shared with another library's files.
    if (entry.kind === SKILL && isNonEmptyDir(path.dirname(entry.absolute))) {
      return force ? 'replaced' : 'collision';
    }
    return 'created';
  }
  if (current === entry.content) {
    return 'unchanged';
  }
  if (entry.kind === DATA_FILE) {
    // A project data file is the project's from the first copy onward: init never overwrites it,
    // even with --force.
    return 'unchanged';
  }
  if (sameTextIgnoringLineEndings(current, entry.content)) {
    // A difference in line endings alone is the defect this command repairs, not the user's edit:
    // a project installed by the release that shipped carriage returns is repaired by a plain run.
    return 'replaced';
  }
  if (entry.kind === TEMPLATE) {
    // A differing template is the user's until --force says otherwise; `skipped` is a warning, not
    // a fault, so it never changes the exit code.
    return force ? 'replaced' : 'skipped';
  }
  if (OWNED_KINDS.includes(entry.kind)) {
    // A file this tool writes whole, holding other content, was not written by this tool.
    return force ? 'replaced' : 'collision';
  }
  // The config, the ignore block, the install record and an instruction file's block region are
  // derived from the project's own state, so the run repairs them instead of asking.
  return 'replaced';
}

// The `speclevel` command the block's last line is about: a directory on `PATH` that holds an
// executable of that name. A hit inside npm's temporary `npx` tree or the project's own
// `node_modules/.bin` does not count, because neither survives into the shell of a later session.
export function commandOnPath(name, root) {
  const ownBin = path.resolve(root, 'node_modules', '.bin');
  const value = typeof process.env.PATH === 'string' ? process.env.PATH : '';
  for (const dir of value.split(path.delimiter)) {
    if (dir === '') {
      continue;
    }
    const absolute = path.resolve(dir);
    if (absolute === ownBin || /(^|[\\/])_npx([\\/]|$)/.test(absolute)) {
      continue;
    }
    for (const candidate of [name, `${name}.cmd`, `${name}.exe`, `${name}.ps1`]) {
      if (existsSync(path.join(absolute, candidate))) {
        return true;
      }
    }
  }
  return false;
}

// A `speclevel` binary another package declares belongs to that package: it is a collision, and
// `--force` never replaces it (`contracts/skills.md`, "Collisions").
function declaredBinary(manifestText) {
  let body;
  try {
    body = JSON.parse(manifestText);
  } catch {
    return null;
  }
  if (body === null || typeof body !== 'object') {
    return null;
  }
  if (typeof body.bin === 'string') {
    return body.name === 'speclevel' ? body.bin : null;
  }
  if (body.bin !== null && typeof body.bin === 'object' && typeof body.bin.speclevel === 'string') {
    return body.bin.speclevel;
  }
  return null;
}

function binaryCollision(root) {
  const manifest = readIfPresent(path.join(root, 'package.json'));
  if (manifest === null) {
    return null;
  }
  const target = declaredBinary(manifest);
  if (target === null || target === 'bin/speclevel.js') {
    return null;
  }
  return new CliError(
    'E_SKILL_COLLISION',
    `package.json declares a 'speclevel' binary at '${target}', which belongs to another package`,
    EXIT_FINDINGS,
  );
}

/** The plan `init` would write, with each entry's status; exported so a test reads the plan itself. */
export function installationPlan(
  root,
  { specsDir, conventions, templates = false, commandMissing = false, force = false, detected },
) {
  return installTargets(root, { specsDir, conventions, templates, commandMissing, detected }).map((entry) => ({
    ...entry,
    status: statusFor(entry, readIfPresent(entry.absolute), force),
  }));
}

// The report of one run, one line per agent: the conventions the detection found with the sources
// that named each, and — when the flag decided instead — the kits it forced. A discovered convention
// carries its kit directory only when this run installs that kit, because a line that claimed one
// would name a directory nothing was written to.
function reportLines({ agent, detection, conventions }) {
  const installed = new Set(conventions.map((row) => row.id));
  const lines = detection.map((entry) => {
    const kit = installed.has(entry.id) ? ` · kit ${kitDirectory(byId(entry.id))}` : '';
    return `found ${entry.id} · ${entry.sources.join(', ')}${kit}`;
  });
  if (agent === 'auto') {
    if (detection.length === 0) {
      lines.push('nothing found · the opencode kit is installed');
    }
    return lines;
  }
  for (const row of conventions) {
    lines.push(`forced ${row.id} · kit ${kitDirectory(row)}`);
  }
  return lines;
}

/**
 * Run `speclevel init`.
 *
 * `deps` carries the streams the run reads and writes, so the session is testable through a pipe:
 * the installed binary passes nothing and uses the process's own three streams.
 *
 * Returns the exit code; a usage, configuration or I/O fault is thrown as a `CliError` and reported
 * by the boundary. Nothing is written until every plan entry is computed.
 */
export async function run(name, argv, globals, deps = {}) {
  const out = typeof deps.out === 'function' ? deps.out : (text) => process.stdout.write(text);
  const err = typeof deps.err === 'function' ? deps.err : (text) => process.stderr.write(text);
  const input = deps.input === undefined ? process.stdin : deps.input;
  const output = deps.output === undefined ? process.stdout : deps.output;

  const options = parseArgs(argv);
  const root = typeof globals?.dir === 'string' && globals.dir !== '' ? globals.dir : '.';

  // An existing config is validated before it is rewritten: a malformed one is E_CONFIG, never a
  // silent replacement. A missing one falls back to the defaults.
  const existing = readConfig(root);
  const specsDir = existing.specsDir;

  // A binary another package declares is a refusal of the run, so it is measured before the session:
  // a person is never asked to choose for a run that cannot write.
  const binary = binaryCollision(root);
  if (binary !== null) {
    throw binary;
  }

  // The detection runs on every path and only the automatic choice obeys it: a forced run still
  // prints and records what the machine carries, so a wrong guess can cost a kit but never override
  // a person's instruction.
  const detection = describeMachine(root, homedir());

  // The one interactive path: no agent flag, a terminal as input, and something to choose. Every
  // other run asks nothing, so a wrapper cannot hang and a machine run stays deterministic.
  const interactive = !options.given && input.isTTY === true && detection.length > 0;

  let conventions;
  let report;
  if (interactive) {
    const found = detection.map((entry) => entry.id);
    const chosen = await runSelection({ input, output, conventions: found, marked: found });
    if (!chosen.confirmed) {
      err('abandoned: nothing was written\n');
      return EXIT_FINDINGS;
    }
    conventions = conventionsOf(chosen.marked);
    report = reportLines({ agent: 'auto', detection, conventions });
    if (conventions.length === 0) {
      // An empty plan is a decision: the data files are still written and the run succeeds.
      report.push('nothing chosen · no kit was installed');
    } else {
      // The per-agent lines say what was found; these say what the marks made of it.
      for (const row of conventions) {
        report.push(`kit ${kitDirectory(row)}`);
      }
    }
  } else {
    conventions = resolveConventions({ requested: options.agent, detected: detection });
    report = reportLines({ agent: options.agent, detection, conventions });
  }

  const commandMissing = !commandOnPath('speclevel', root);
  const actions = installationPlan(root, {
    specsDir,
    conventions,
    templates: options.templates,
    commandMissing,
    force: options.force,
    detected: detection,
  });

  // A collision is a refusal of the run, before a single byte is written: the file holds content
  // this tool did not write, and `--force` is the only thing that replaces it. A dry run is a plan
  // and not a run, so it lists the collision as one of its planned actions and writes nothing.
  const collision = actions.find((action) => action.status === 'collision');
  if (collision !== undefined && !options.dryRun) {
    throw new CliError(
      'E_SKILL_COLLISION',
      `${collision.path} was not written by speclevel; rerun with --force to replace it`,
      EXIT_FINDINGS,
    );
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
      err(`warn: ${action.path} differs; rerun with --force to replace it\n`);
    }
  }

  if (globals?.json === true) {
    const payload = {
      event: 'result',
      command: 'init',
      detected: detection,
      actions: actions.map((action) => ({ path: action.path, status: action.status })),
    };
    out(`${JSON.stringify(payload)}\n`);
  } else {
    for (const line of report) {
      out(`${line}\n`);
    }
    const prefix = options.dryRun ? 'plan: ' : '';
    for (const action of actions) {
      out(`${prefix}${action.status} ${action.path}\n`);
    }
  }

  // A note about the machine is part of the result, so it travels on stdout: a shell turns any stderr
  // write of a native command into a failure even when the exit code is 0 (PowerShell 5.1), and a run
  // that created everything it promised must not read as a failed one. Under `--json` stdout carries
  // the payload and nothing else, so the note is left out there — `detected` in the payload already
  // names every host the run found.
  const note = globals?.json === true ? () => {} : out;

  // The block's last line is a fact about the machine, so the report says it too: a skill is
  // written once and read in the person's own shell, where a missing command is a missing verb.
  if (commandMissing) {
    note('note: the speclevel command is not installed; run `npm i -g speclevel` before the first verb\n');
  }

  // A convention without a command directory cannot receive the pointer, so its invocation form is
  // printed instead — the one place the difference between a slash command and a skill request is
  // visible to the user.
  for (const row of conventions) {
    if (row.commandsDir === null) {
      note(
        `note: ${row.id} has no slash commands; invoke the entry skill as \`$speclevel\` (or ask the agent to use the \`speclevel\` skill).\n`,
      );
    }
  }

  return EXIT_OK;
}
