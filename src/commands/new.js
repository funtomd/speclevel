// `new` scaffolds a specification directory from the templates (Requirement 3).
//
// The slug is validated before any target path is built, so a traversal attempt never reaches the
// filesystem. A template file comes from the project's `specs/_template/` when that copy exists and
// from the bundled set otherwise, file by file. Substitution is a single pass: only `{{name}}` and
// `{{date}}` are replaced, every other token is left exactly as written, and a `{{name}}` the
// substitution itself produces is not substituted again.

import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_OK } from '../exit.js';
import { isNonEmptyDir, readText, writeAtomic } from '../fs-utils.js';

const BUNDLED_TEMPLATES = fileURLToPath(new URL('../../assets/templates/', import.meta.url));

// The slug the CLI accepts, and the compiled form of the same pattern for an error message. It is
// exported because `raise`, `add` and `plan` resolve an existing specification by the same rule.
export const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

// The five artifacts, in the order the scaffold writes them; every path is relative to a
// specification directory, so the project copy and the bundled copy resolve the same way.
export const TEMPLATE_FILES = Object.freeze([
  'intent.md',
  'architecture.md',
  'tasks.md',
  'grill.md',
  'contracts/example.md',
]);

// A directory holds a specification artifact when one of these files or a non-empty `contracts/`
// or `amendments/` exists — the discovery rule of contracts/spec-format.md. `brief.md` is the light
// lane's one artifact, so a directory holding only a brief is a specification like any other.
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

// One pass over the original text. A token the replacer writes back is never rescanned, which is
// what keeps the substitution single-pass.
const TOKEN = /\{\{(name|date)\}\}/g;

function usage(description) {
  return new CliError('E_USAGE', description);
}

// `--json` and `--dir` are lifted by the command boundary; what remains here is the positional
// name plus this command's own `--specs-dir` and `--force`.
function parseArgs(argv) {
  const positionals = [];
  let specsDir;
  let force = false;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--force') {
      force = true;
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
  return { positionals, specsDir, force };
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

// The project copy wins file by file; the bundled set is the fallback, never a merge.
export function templateText(projectRoot, relative) {
  const projectFile = path.join(projectRoot, 'specs', '_template', relative);
  const source = existsSync(projectFile) ? projectFile : path.join(BUNDLED_TEMPLATES, relative);
  return readText(source);
}

export function substitute(text, slug, date) {
  return text.replace(TOKEN, (token, name) => (name === 'name' ? slug : date));
}

// The path a reader types: relative to the project root, always with `/` separators.
function display(file, projectRoot) {
  return path.relative(projectRoot, file).split(path.sep).join('/');
}

function scaffold(target, projectRoot, slug) {
  const date = new Date().toISOString().slice(0, 10);
  const actions = [];
  for (const relative of TEMPLATE_FILES) {
    const file = path.join(target, relative);
    const existed = existsSync(file);
    writeAtomic(file, substitute(templateText(projectRoot, relative), slug, date));
    actions.push({ path: display(file, projectRoot), status: existed ? 'replaced' : 'created' });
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
  const { positionals, specsDir, force } = parseArgs(argv);
  const slug = pickName(positionals);
  assertName(slug);

  const config = readConfig(globals.dir);
  const projectRoot = path.resolve(globals.dir);
  const target = path.resolve(projectRoot, resolveSpecsDir({ flag: specsDir, config }), slug);

  if (holdsArtifact(target) && !force) {
    const where = display(target, projectRoot);
    throw new CliError('E_SPEC_EXISTS', `${where} already holds a specification artifact; pass --force to overwrite`);
  }

  emit(name, scaffold(target, projectRoot, slug), globals.json);
  return EXIT_OK;
}
