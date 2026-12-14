// `baseline` scaffolds a specification from the code that already exists (Requirement 28).
//
// It is `new` with a measurement behind it: the same slug rule, the same template loader, the same
// single-pass substitution and the same refusal when the target already holds an artifact. The one
// difference is the components inventory — the scan of `src/scan.js` replaces the example table and
// the example tree inside `## Components`, so the generated architecture describes the real tree,
// and appends the two other inventories (exported symbols, schema files) as `###` subsections of
// the same section. All three are written into the artifact, not only into the `--json` payload
// (Requirement 28.2; contracts/cli.md, `speclevel baseline`).
//
// The generated specification is deliberately red: the templates keep their placeholder markers and
// `intent.md` stays `draft`, because a baseline is the first draft an author fills, not a decision
// the command may make for them.

import { existsSync } from 'node:fs';
import path from 'node:path';

import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_OK } from '../exit.js';
import { writeAtomic } from '../fs-utils.js';
import { scanProject } from '../scan.js';
import { NAME_PATTERN, TEMPLATE_FILES, holdsArtifact, substitute, templateText } from './new.js';

// The artifacts a baseline writes, in the order the command writes them: the four author-facing
// files and one contract file (Requirement 28.1, Q17). The scanner measures modules and schemas and
// does not invent an interface, so the contract is the template's example operation — but it must
// exist, because the generated `architecture.md` names it and a missing file is `ARCH_UNKNOWN_CONTRACT`
// plus `CONTRACTS_EMPTY` against the baseline's own output.
const ARTIFACTS = TEMPLATE_FILES;

const COMPONENTS_HEADING = /^##[ \t]+Components[ \t]*$/;
const SECTION_HEADING = /^##[ \t]/;
const TABLE_HEADER = /^\|[ \t]*Component[ \t]*\|/i;
const TABLE_DIVIDER = /^\|[\s:|-]+\|$/;
const FENCE_OPEN = /^```text[ \t]*$/;
const FENCE_CLOSE = /^```[ \t]*$/;

function usage(description) {
  return new CliError('E_USAGE', description);
}

// `--json` and `--dir` are lifted by the command boundary; what remains here is the positional
// name plus this command's own `--force`.
function parseArgs(argv) {
  const positionals = [];
  let force = false;
  for (const token of argv) {
    if (token === '--force') {
      force = true;
    } else if (token.startsWith('-') && token !== '-') {
      throw usage(`unknown flag '${token}'`);
    } else {
      positionals.push(token);
    }
  }
  return { positionals, force };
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

// The slug rule is `new`'s; a baseline must name the same kind of specification a scaffold does.
function assertName(name) {
  if (!NAME_PATTERN.test(name)) {
    throw new CliError('E_BAD_NAME', `'${name}' must match ${NAME_PATTERN.source}`);
  }
}

// The path a reader types: relative to the project root, always with `/` separators.
function display(file, projectRoot) {
  return path.relative(projectRoot, file).split(path.sep).join('/');
}

// One row per measured module directory, in the shape the components table carries: the directory
// name, its backticked path and how many source files it holds.
function moduleRow(module) {
  const label = module.path === '.' ? '.' : module.path.split('/').pop();
  return `| ${label} | \`${module.path}\` | ${module.files} source files |`;
}

// The other two inventories are written as subsections of `## Components`; the structure table
// declares that level-two section and no other for the module inventory, so a level-three heading is
// the only shape that cannot report itself as an undeclared section.
const NONE_FOUND = 'none found';

function symbolRow(entry) {
  return `| \`${entry.path}\` | \`${entry.name}\` |`;
}

function schemaRow(entry) {
  return `| \`${entry.path}\` |`;
}

// The exported-symbol and schema-file inventories: one table each, or the single line `none found`
// when the scan measured nothing of that kind.
function inventorySubsections(inventory) {
  const lines = ['', '### Exported symbols', ''];
  if (inventory.exports.length === 0) {
    lines.push(NONE_FOUND);
  } else {
    lines.push('| Path | Name |', '| --- | --- |', ...inventory.exports.map(symbolRow));
  }
  lines.push('', '### Schema files', '');
  if (inventory.schemas.length === 0) {
    lines.push(NONE_FOUND);
  } else {
    lines.push('| Path |', '| --- |', ...inventory.schemas.map(schemaRow));
  }
  return lines;
}

function compare(a, b) {
  return a === b ? 0 : a < b ? -1 : 1;
}

// A text tree of the module directories: the project root at the top, then every path segment,
// with a measured directory annotated by its file count and an intermediate one left plain.
function renderTree(modules) {
  if (modules.length === 0) {
    return [];
  }

  const root = { name: '.', files: null, children: new Map() };
  for (const module of modules) {
    const segments = module.path === '.' ? [] : module.path.split('/');
    let node = root;
    for (const segment of segments) {
      if (!node.children.has(segment)) {
        node.children.set(segment, { name: segment, files: null, children: new Map() });
      }
      node = node.children.get(segment);
    }
    node.files = module.files;
  }

  const label = (node) => (node.files === null ? node.name : `${node.name} (${node.files} source files)`);
  const lines = [label(root)];
  const walk = (node, prefix) => {
    const children = [...node.children.values()].sort((left, right) => compare(left.name, right.name));
    children.forEach((child, index) => {
      const last = index === children.length - 1;
      lines.push(`${prefix}${last ? '└── ' : '├── '}${label(child)}`);
      walk(child, `${prefix}${last ? '    ' : '│   '}`);
    });
  };
  walk(root, '');
  return lines;
}

// Replace the example inventory inside `## Components`: the table body rows, the fenced `text`
// block and the two extra inventories. Every other line of the section — the heading, the table
// header, the prose — is kept.
function replaceInventory(text, inventory) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split('\n').map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));

  const start = lines.findIndex((line) => COMPONENTS_HEADING.test(line));
  if (start === -1) {
    return text;
  }
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (SECTION_HEADING.test(lines[index])) {
      end = index;
      break;
    }
  }

  const section = lines.slice(start, end);

  const header = section.findIndex((line) => TABLE_HEADER.test(line));
  if (header !== -1 && TABLE_DIVIDER.test(section[header + 1] ?? '')) {
    let rows = header + 2;
    while (rows < section.length && section[rows].startsWith('|')) {
      rows += 1;
    }
    section.splice(header + 2, rows - (header + 2), ...inventory.modules.map(moduleRow));
  }

  const fence = section.findIndex((line) => FENCE_OPEN.test(line));
  if (fence !== -1) {
    let close = -1;
    for (let index = fence + 1; index < section.length; index += 1) {
      if (FENCE_CLOSE.test(section[index])) {
        close = index;
        break;
      }
    }
    if (close !== -1) {
      section.splice(fence + 1, close - fence - 1, ...renderTree(inventory.modules));
    }
  }

  // The two remaining inventories go last in the section, after the tree, and before the blank
  // line that separates the section from the next level-two heading.
  let tail = section.length;
  while (tail > 0 && section[tail - 1].trim() === '') {
    tail -= 1;
  }
  section.splice(tail, 0, ...inventorySubsections(inventory));

  lines.splice(start, end - start, ...section);
  return lines.join(eol);
}

// Write the artifacts, substituting the slug and the date in one pass and measuring the
// architecture file. A file that already exists is `replaced`, a new one is `created`.
function writeArtifacts(target, projectRoot, slug, inventory, specsDir) {
  const date = new Date().toISOString().slice(0, 10);
  const actions = [];
  for (const relative of ARTIFACTS) {
    const file = path.join(target, relative);
    const existed = existsSync(file);
    let text = substitute(templateText(projectRoot, relative, specsDir), slug, date);
    if (relative === 'architecture.md') {
      text = replaceInventory(text, inventory);
    }
    writeAtomic(file, text);
    actions.push({ path: display(file, projectRoot), status: existed ? 'replaced' : 'created' });
  }
  return actions;
}

function emit(spec, actions, inventory, json) {
  if (json) {
    const payload = {
      event: 'result',
      command: 'baseline',
      spec,
      modules: inventory.modules,
      exports: inventory.exports,
      schemas: inventory.schemas,
    };
    process.stdout.write(`${JSON.stringify(payload)}\n`);
    return;
  }
  process.stdout.write(actions.map((action) => `${action.status} ${action.path}\n`).join(''));
}

export async function run(name, argv, globals) {
  const { positionals, force } = parseArgs(argv);
  const slug = pickName(positionals);
  assertName(slug);

  const root = typeof globals?.dir === 'string' && globals.dir !== '' ? globals.dir : '.';
  const projectRoot = path.resolve(root);
  const config = readConfig(root);
  const specsDir = resolveSpecsDir({ config });
  const target = path.resolve(projectRoot, specsDir, slug);

  if (holdsArtifact(target) && !force) {
    const where = display(target, projectRoot);
    throw new CliError('E_SPEC_EXISTS', `${where} already holds a specification artifact; pass --force to overwrite`);
  }

  // The scan runs before the artifacts are written, so a custom specs directory that the scanner
  // does not skip by name still cannot invent a module out of the files this run creates.
  const inventory = scanProject(projectRoot);
  const actions = writeArtifacts(target, projectRoot, slug, inventory, specsDir);

  emit(slug, actions, inventory, globals?.json === true);
  return EXIT_OK;
}
