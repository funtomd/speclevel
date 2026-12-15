// `new` scaffolds a specification directory from the templates (Requirement 3, 8.3).
//
// The slug is validated before any target path is built, so a traversal attempt never reaches the
// filesystem. A template file comes from the project's `specs/_template/` when that copy exists and
// from the bundled set otherwise, file by file. Substitution is a single pass: only `{{name}}` and
// `{{date}}` are replaced, every other token is left exactly as written, and a `{{name}}` the
// substitution itself produces is not substituted again.
//
// `--kind` chooses the lane's skeleton: the light lane is the brief and its plan, the heavy lane is
// the base five. An absent flag keeps the heavy scaffold and an unknown value is a usage error, so a
// typo can never write the wrong skeleton.
//
// `--source` records the request the specification is written from: the primary artifact's templates
// carry an empty `source:` field, and the flag fills it in the same call, verbatim. `--source-file`
// and `--source -` read the request from a file or stdin for text a shell would split (JSON with
// quotes, commas and parentheses), trimming trailing newlines; the one-line rule still applies.

import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_OK } from '../exit.js';
import { stripBom } from '../frontmatter.js';
import { isNonEmptyDir, readText, writeAtomic } from '../fs-utils.js';
import { substitute, templateText } from '../templates.js';

export { substitute, templateText };

// The slug the CLI accepts, and the compiled form of the same pattern for an error message. It is
// exported because `raise`, `add` and `plan` resolve an existing specification by the same rule.
export const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

// The four author-facing artifacts, in the order the scaffold writes them; every path is relative to
// a specification directory, so the project copy and the bundled copy resolve the same way. `new`
// writes no example contract: the contracts directory is created empty, because a specification whose
// work touches no interface has no contract and an empty directory is not a finding.
export const TEMPLATE_FILES = Object.freeze([
  'intent.md',
  'architecture.md',
  'tasks.md',
  'grill.md',
]);

// The two lane values `--kind` takes. The light lane writes its brief and its plan — the brief is
// the description and `tasks.md` is the work, and a light unit with no plan is a change nobody can
// dispatch; the heavy lane is the five below, and its intent template already carries `kind:
// heavy`, so the lane field reaches the file through the template with no extra rewrite.
export const KINDS = Object.freeze(['light', 'heavy']);
export const LIGHT_TEMPLATE_FILES = Object.freeze(['brief.md', 'tasks.md']);
const DEFAULT_KIND = 'heavy';

// The primary artifact of each lane: the file whose frontmatter carries the lifecycle fields, and
// therefore the one `--source` writes the request into. `raise` reads the same table, so the two
// lanes never hold two copies of the artifact set.
export const PRIMARY_FILE = Object.freeze({ heavy: 'intent.md', light: 'brief.md' });

// A directory holds a specification artifact when one of these files or a non-empty `contracts/`
// or `amendments/` exists — the discovery rule of contracts/spec-format.md. `brief.md` is an
// artifact of the light lane, so a directory holding only a brief is a specification like any other.
const ARTIFACT_FILES = Object.freeze([
  'intent.md',
  'architecture.md',
  'tasks.md',
  'grill.md',
  'brief.md',
  'review.md',
  'deviations.md',
]);
const ARTIFACT_DIRS = Object.freeze(['contracts', 'amendments']);

function usage(description) {
  return new CliError('E_USAGE', description);
}

// `--json` and `--dir` are lifted by the command boundary; what remains here is the positional
// name plus this command's own `--specs-dir`, `--force` and `--kind`.
function parseArgs(argv) {
  const positionals = [];
  let specsDir;
  let force = false;
  let kind;
  let source;
  let sourceFile;
  let walk = false;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--force') {
      force = true;
    } else if (token === '--walk') {
      walk = true;
    } else if (token === '--kind') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--kind'");
      }
      kind = value;
      index += 1;
    } else if (token.startsWith('--kind=')) {
      kind = token.slice('--kind='.length);
    } else if (token === '--source') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--source'");
      }
      source = value;
      index += 1;
    } else if (token.startsWith('--source=')) {
      source = token.slice('--source='.length);
    } else if (token === '--source-file') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--source-file'");
      }
      sourceFile = value;
      index += 1;
    } else if (token.startsWith('--source-file=')) {
      sourceFile = token.slice('--source-file='.length);
    } else if (token === '--specs-dir') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--specs-dir'");
      }
      specsDir = value;
      index += 1;
    } else if (token.startsWith('--specs-dir=')) {
      specsDir = token.slice('--specs-dir='.length);
    } else {
      positionals.push(token);
    }
  }
  return { positionals, specsDir, force, kind, source, sourceFile, walk };
}

// One request line from the flag that carried it: `--source <text>` as typed, `--source-file <path>`
// relative to the project root, or `-` from stdin. A file or stdin value has its trailing newlines
// trimmed; the one-line, non-empty rule applies to what is left, and the refusal names its source.
function resolveSource(flag, value, projectRoot) {
  const stdin = value === '-';
  const name = flag === '--source'
    ? (stdin ? '--source -' : '--source')
    : `--source-file "${value}"`;
  let text;
  if (flag === '--source' && !stdin) {
    text = value;
  } else if (stdin) {
    text = stripBom(readFileSync(0, 'utf8')).replace(/[\r\n]+$/, '');
  } else {
    const absolute = path.resolve(projectRoot, value);
    if (!existsSync(absolute)) {
      throw new CliError('E_NOT_FOUND', `--source-file "${value}" does not exist`);
    }
    text = readText(absolute).replace(/[\r\n]+$/, '');
  }
  if (text.trim() === '' || /[\r\n]/.test(text)) {
    throw usage(`${name} must carry the request on one line, non-empty`);
  }
  return text;
}

// Exactly one positional, and it is the slug. Missing or extra is a usage error, never a guess.
function pickName(positionals) {
  if (positionals.length === 0) {
    throw usage('missing <name>');
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  return positionals[0];
}

function assertName(name) {
  if (!NAME_PATTERN.test(name)) {
    throw new CliError('E_BAD_NAME', `'${name}' must match ${NAME_PATTERN.source}`);
  }
}

// A directory holds a specification artifact when one of the artifact files or a non-empty
// `contracts/` or `amendments/` exists — the discovery rule of contracts/spec-format.md. Exported
// for the same reason as `NAME_PATTERN`: one definition of "this is a specification".
export function holdsArtifact(target) {
  if (ARTIFACT_FILES.some((file) => existsSync(path.join(target, file)))) {
    return true;
  }
  return ARTIFACT_DIRS.some((directory) => isNonEmptyDir(path.join(target, directory)));
}

// `--source` fills the `source:` line the primary artifact's frontmatter carries, and adds the line
// under the opening `---` of a template that predates the field. The value is written after every
// token is substituted, so a request holding `{{name}}` is recorded as it was typed. The frontmatter
// grammar is one `key: value` per line, so a value that could break the line is refused by the
// command rather than silently truncated.
function withSource(text, source) {
  if (source === undefined) {
    return text;
  }
  const value = `source: ${source}`;
  if (/^source:.*$/m.test(text)) {
    return text.replace(/^source:.*$/m, () => value);
  }
  return text.replace(/^---(\r?\n)/, (opening, eol) => `${opening}${value}${eol}`);
}

// `--walk` asks the human for every stage of the walk instead of `requirements` alone: the primary
// artifact's frontmatter carries `stages: walk`, the same field the stage command reads.
function withWalk(text, walk) {
  if (!walk) {
    return text;
  }
  const value = 'stages: walk';
  if (/^stages:.*$/m.test(text)) {
    return text.replace(/^stages:.*$/m, () => value);
  }
  return text.replace(/^---(\r?\n)/, (opening, eol) => `${opening}${value}${eol}`);
}

// The path a reader types: relative to the project root, always with `/` separators.
function display(file, projectRoot) {
  return path.relative(projectRoot, file).split(path.sep).join('/');
}

// The light lane answers only the rules the register marks `(light)`: the shipped register marks
// rules 1, 3 and 4, and the scaffold pre-answers exactly those three. The heavy lane keeps all six
// template lines.
const LIGHT_CONSTITUTION = Object.freeze(['- 1. pass', '- 3. pass', '- 4. pass']);

function withLightConstitution(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.replace(/\r$/, '').trim() === '## Constitution Check');
  if (start === -1) {
    return text;
  }
  let end = start + 1;
  while (end < lines.length && !/^##[ \t]/.test(lines[end].replace(/\r$/, ''))) {
    end += 1;
  }
  const replacement = ['', ...LIGHT_CONSTITUTION];
  if (end < lines.length || text.endsWith('\n')) {
    replacement.push('');
  }
  lines.splice(start + 1, end - start - 1, ...replacement);
  return lines.join('\n');
}

function scaffold(target, projectRoot, slug, kind, source, specsDir, walk) {
  const date = new Date().toISOString().slice(0, 10);
  const files = kind === 'light' ? LIGHT_TEMPLATE_FILES : TEMPLATE_FILES;
  const primary = PRIMARY_FILE[kind];
  const actions = [];
  for (const relative of files) {
    const file = path.join(target, relative);
    const existed = existsSync(file);
    let written = substitute(templateText(projectRoot, relative, specsDir), slug, date);
    if (kind === 'light' && relative === 'tasks.md') {
      written = withLightConstitution(written);
    }
    writeAtomic(
      file,
      relative === primary ? withWalk(withSource(written, source), walk) : written,
    );
    actions.push({ path: display(file, projectRoot), status: existed ? 'replaced' : 'created' });
  }
  if (kind !== 'light') {
    // No example contract is written (it was red on arrival); the empty directory is the heavy
    // lane's, because a specification whose work touches no interface has no contract file.
    mkdirSync(path.join(target, 'contracts'), { recursive: true });
  }
  return actions;
}

function emit(command, actions, json) {
  if (json) {
    process.stdout.write(`${JSON.stringify({ event: 'result', command, actions })}\n`);
    return;
  }
  process.stdout.write(actions.map((action) => `${action.status} ${action.path}\n`).join(''));
}

export async function run(name, argv, globals) {
  const { positionals, specsDir, force, kind, source: sourceText, sourceFile, walk } = parseArgs(argv);
  // An unknown lane value is refused before a path is built, so a typo writes nothing.
  if (kind !== undefined && !KINDS.includes(kind)) {
    throw usage(`unknown --kind '${kind}'; expected ${KINDS.join(' or ')}`);
  }
  if (sourceText !== undefined && sourceFile !== undefined) {
    throw usage('--source and --source-file cannot be combined');
  }
  // The request is recorded on one frontmatter line, and the grammar is one `key: value` per line:
  // a value that would break the line is refused here, while the artifact is still unwritten.
  const directSource = sourceText === undefined || sourceText === '-'
    ? undefined
    : resolveSource('--source', sourceText, globals.dir);
  const slug = pickName(positionals);
  assertName(slug);

  const config = readConfig(globals.dir);
  const projectRoot = path.resolve(globals.dir);
  const resolvedSpecsDir = resolveSpecsDir({ flag: specsDir, config });
  const target = path.resolve(projectRoot, resolvedSpecsDir, slug);
  const source = sourceFile !== undefined
    ? resolveSource('--source-file', sourceFile, projectRoot)
    : (sourceText === undefined ? undefined : resolveSource('--source', sourceText, projectRoot));

  if (holdsArtifact(target) && !force) {
    const where = display(target, projectRoot);
    throw new CliError('E_SPEC_EXISTS', `${where} already holds a specification artifact; pass --force to overwrite`);
  }

  emit(name, scaffold(target, projectRoot, slug, kind ?? DEFAULT_KIND, source, resolvedSpecsDir, walk), globals.json);
  return EXIT_OK;
}
