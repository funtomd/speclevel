// `author`: write every artifact of a specification from one marker file.
//
// The marker file is plain text, one `@@<block>` line per block in the lane's artifact order:
// `@@intent`, `@@architecture`, `@@contracts/<name>`, `@@tasks`, `@@grill` for the heavy lane and
// `@@brief`, `@@tasks` for the light lane (`@@grill` there is optional). The body under a marker becomes that
// artifact's body; the frontmatter the tool owns is preserved from the existing file. Every block
// is validated before a single file is written, so a refusal leaves the tree untouched.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { discoverSpecs } from '../checker/discover.js';
import { specLane } from '../checker/index.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_OK } from '../exit.js';
import { parseFrontmatter } from '../frontmatter.js';
import { parseStateLine } from '../markers.js';
import { readText, writeAtomic } from '../fs-utils.js';
import { createTree } from '../tree.js';

const DOMAIN_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

const LANE_BLOCKS = Object.freeze({
  heavy: Object.freeze({
    files: Object.freeze({
      intent: 'intent.md',
      architecture: 'architecture.md',
      tasks: 'tasks.md',
      grill: 'grill.md',
    }),
    order: Object.freeze(['intent', 'architecture', 'contracts', 'tasks', 'grill']),
    required: Object.freeze(['intent', 'architecture', 'tasks', 'grill']),
  }),
  light: Object.freeze({
    files: Object.freeze({
      brief: 'brief.md',
      tasks: 'tasks.md',
      grill: 'grill.md',
    }),
    order: Object.freeze(['brief', 'tasks', 'grill']),
    required: Object.freeze(['brief', 'tasks']),
  }),
});

function usage(message) {
  return new CliError('E_USAGE', message);
}

function parseArgs(argv) {
  const positionals = [];
  let file;
  let specsDir;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--file' || token.startsWith('--file=')) {
      const value = token === '--file' ? tokens[index + 1] : token.slice('--file='.length);
      if (value === undefined) {
        throw usage("missing value for '--file'");
      }
      file = value;
      if (token === '--file') {
        index += 1;
      }
    } else if (token === '--specs-dir' || token.startsWith('--specs-dir=')) {
      const value = token === '--specs-dir' ? tokens[index + 1] : token.slice('--specs-dir='.length);
      if (value === undefined) {
        throw usage("missing value for '--specs-dir'");
      }
      specsDir = value;
      if (token === '--specs-dir') {
        index += 1;
      }
    } else if (token.startsWith('-') && token !== '-') {
      throw usage(`unknown flag '${token}'`);
    } else {
      positionals.push(token);
    }
  }
  return { positionals, file, specsDir };
}

function parseBlocks(text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let current = null;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('@@')) {
      current = { marker: trimmed, name: trimmed.slice(2).trim(), lines: [] };
      blocks.push(current);
    } else if (current !== null) {
      current.lines.push(line);
    }
  }
  return blocks.map((block) => ({
    marker: block.marker,
    name: block.name,
    body: block.lines.join('\n').trim(),
  }));
}

// The block name behind a marker: one of the lane's file blocks, or `contracts/<domain>`.
function blockOf(lane, name) {
  const files = LANE_BLOCKS[lane].files;
  if (Object.hasOwn(files, name)) {
    return { kind: 'file', id: name, path: files[name] };
  }
  if (name.startsWith('contracts/')) {
    const domain = name.slice('contracts/'.length);
    if (lane === 'heavy' && DOMAIN_PATTERN.test(domain)) {
      return { kind: 'contract', id: name, domain, path: `contracts/${domain}.md` };
    }
  }
  return null;
}

function withPreservedFrontmatter(existing, body) {
  if (typeof existing === 'string') {
    const parsed = parseFrontmatter(existing);
    if (parsed.ok) {
      const prefix = existing.slice(0, parsed.bodyStart).replace(/\r\n/g, '\n').trimEnd();
      return `${prefix}\n\n${body}\n`;
    }
  }
  return `${body}\n`;
}

const BRIEF_FENCE = /^ {0,3}(`{3,}|~{3,})/;
// Scaffold-only HTML guidance does not belong in the authored artifact; a body comment survives.
const SCAFFOLD_COMMENT = /^\s*<!-- (?:Boundary:|Boundaries grammar:|Errors:|Keep:|Keep applicable|Keep rows).*-->\s*$/;

function withoutScaffoldComments(body) {
  return body.split('\n').filter((line) => !SCAFFOLD_COMMENT.test(line)).join('\n');
}

// The `State:` line of an existing brief's body, outside a fenced block, or null.
function stateLineOf(text) {
  if (typeof text !== 'string') {
    return null;
  }
  const parsed = parseFrontmatter(text);
  if (!parsed.ok) {
    return null;
  }
  const lines = text.slice(parsed.bodyStart).split(/\r?\n/);
  let fence = null;
  for (const raw of lines) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const open = BRIEF_FENCE.exec(line);
    if (fence !== null) {
      if (open !== null && open[1][0] === fence.char && open[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    if (open !== null) {
      fence = { char: open[1][0], length: open[1].length };
      continue;
    }
    const state = parseStateLine(line);
    if (state !== null) {
      const owner = state.owner === null ? '' : ` <!-- owner: ${state.owner} -->`;
      return `State: ${state.state}${owner}`;
    }
  }
  return null;
}

// `State:` is tool-owned on a light brief: `new` writes it `open` and `claim`/`done`/`close` move
// it, so the authoring block never changes it. The existing line survives a block that carries a
// placeholder or another value, and is inserted after the title when the block carries none.
function withToolState(body, existing) {
  const line = stateLineOf(existing);
  if (line === null) {
    return body;
  }
  const lines = body.split('\n');
  let fence = null;
  let index = -1;
  for (let at = 0; at < lines.length; at += 1) {
    const text = lines[at].replace(/\r$/, '');
    const open = BRIEF_FENCE.exec(text);
    if (fence !== null) {
      if (open !== null && open[1][0] === fence.char && open[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    if (open !== null) {
      fence = { char: open[1][0], length: open[1].length };
      continue;
    }
    if (/^State:/.test(text)) {
      index = at;
      break;
    }
  }
  if (index !== -1) {
    lines[index] = line;
    return lines.join('\n');
  }
  const title = lines.findIndex((entry) => entry.trim() !== '');
  if (title === -1) {
    return `${line}\n\n${body}`;
  }
  const at = lines[title + 1] !== undefined && lines[title + 1].trim() === '' ? title + 2 : title + 1;
  lines.splice(at, 0, ...(at === title + 1 ? ['', line] : [line]));
  return lines.join('\n');
}

function display(file, projectRoot) {
  return path.relative(projectRoot, file).split(path.sep).join('/');
}

function findSpec(tree, specsDir, specName) {
  const found = discoverSpecs(tree, specsDir).specs
    .find((spec) => !spec.empty && (spec.name === specName || spec.dir === specName));
  if (found === undefined) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${specName}'`);
  }
  return found;
}

function resolveFile(projectRoot, file) {
  if (file === undefined || file === '') {
    throw usage('missing --file');
  }
  if (file === '-') {
    return readFileSync(0, 'utf8');
  }
  const absolute = path.resolve(projectRoot, file);
  if (!existsSync(absolute)) {
    throw new CliError('E_NOT_FOUND', `--file "${file}" does not exist`);
  }
  return readText(absolute);
}

// Validate every block of the marker file and return the targets in the lane's artifact order.
function targetsOf(lane, text) {
  const parsed = parseBlocks(text);
  const blocks = new Map();
  const contracts = [];
  for (const block of parsed) {
    if (block.name === '') {
      throw usage(`unknown block '${block.marker}'`);
    }
    const target = blockOf(lane, block.name);
    if (target === null) {
      throw usage(`unknown block '${block.marker}'`);
    }
    if (blocks.has(target.id)) {
      throw usage(`duplicate block '${block.marker}'`);
    }
    blocks.set(target.id, { ...target, marker: block.marker, body: block.body });
    if (target.kind === 'contract') {
      contracts.push(target.id);
    }
  }

  const laneBlocks = LANE_BLOCKS[lane];
  for (const id of laneBlocks.required) {
    if (!blocks.has(id)) {
      throw usage(`missing block '@@${id}'`);
    }
  }
  if (lane === 'heavy' && contracts.length === 0) {
    throw usage("missing block '@@contracts/<name>'");
  }

  const ordered = [];
  for (const name of laneBlocks.order) {
    if (name === 'contracts') {
      for (const id of contracts) {
        ordered.push(blocks.get(id));
      }
    } else if (blocks.has(name)) {
      ordered.push(blocks.get(name));
    }
  }
  for (const block of ordered) {
    if (block.body === '') {
      throw usage(`empty body for block '${block.marker}'`);
    }
  }
  return ordered;
}

export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const json = options.json === true;
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const { positionals, file, specsDir } = parseArgs(argv);
  if (positionals.length === 0) {
    throw usage('missing <spec>');
  }
  if (positionals.length > 1) {
    throw usage(`unexpected argument '${positionals[1]}'`);
  }
  const specName = positionals[0];
  const projectRoot = path.resolve(typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.');
  const config = readConfig(projectRoot);
  const resolvedSpecsDir = resolveSpecsDir({ flag: specsDir, config });
  const tree = createTree(projectRoot);
  const spec = findSpec(tree, resolvedSpecsDir, specName);
  const lane = specLane({ files: spec.files });
  const specDir = path.resolve(projectRoot, spec.dir);
  const text = resolveFile(projectRoot, file);
  const targets = targetsOf(lane, text);

  const actions = targets.map((target) => {
    const absolute = path.join(specDir, ...target.path.split('/'));
    const existing = existsSync(absolute) ? readText(absolute) : null;
    const cleaned = withoutScaffoldComments(target.body);
    const body = target.id === 'brief' ? withToolState(cleaned, existing) : cleaned;
    const rendered = withPreservedFrontmatter(existing, body);
    return { path: display(absolute, projectRoot), absolute, rendered };
  });

  for (const action of actions) {
    writeAtomic(action.absolute, action.rendered);
  }

  if (json) {
    out(`${JSON.stringify({ event: 'result', command: name, spec: spec.name, files: actions.map((action) => action.path) })}\n`);
    return EXIT_OK;
  }
  out(actions.map((action) => `wrote ${action.path}\n`).join(''));
  return EXIT_OK;
}
