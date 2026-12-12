// `retro` prints one line per finding of a specification's `retro.md`, and `retro apply <slug> <n>`
// stamps one finding applied (contracts/amendments.md: "The `retro` verb" and "Applying one").
//
// The reading form writes nothing: a specification with no retro prints nothing and exits 0. The
// applying form writes the one applied line, rewrites that one line and commits the retro file
// alone; an index that names no finding and one already applied are usage errors, a tree carrying
// another change is a dirty refusal, and a commit git cannot make restores the file.
//
// The grammar belongs to `src/checker/retro.js`: `parseRetro` is the model here, and this module
// scans the block only to find where its last field line ends. The two edits a mechanical proposal
// needs are printed and never written, because the tool does not write code.

import { existsSync } from 'node:fs';
import path from 'node:path';

import { discoverSpecs } from '../checker/discover.js';
import { parseRetro } from '../checker/retro.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_OK } from '../exit.js';
import { readText, writeAtomic } from '../fs-utils.js';
import { commitOnly, dirtyPaths } from '../git.js';
import { createTree } from '../tree.js';

const RETRO = 'retro.md';

// The two lines of the block grammar this command needs to place the applied line: the finding
// heading and any of the four bold fields. The checker's own regexes stay private to it.
const FINDING = /^##\s+Finding\s+(\d+)\s*$/;
const FIELD = /^\s*[-*]\s*\*\*(?:Kind|Evidence|Proposal|Applied)\.\*\*/;
const INDEX = /^\d+$/;

function usage(description) {
  return new CliError('E_USAGE', description);
}

// This command's own flags. `--json` and `--dir` are lifted by the command boundary.
const VALUE_FLAGS = new Set(['--specs-dir']);

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }
    const equals = token.indexOf('=');
    const name = equals === -1 ? token : token.slice(0, equals);
    const inline = equals === -1 ? undefined : token.slice(equals + 1);
    if (!VALUE_FLAGS.has(name)) {
      throw usage(`unknown flag '${name}'`);
    }
    const value = inline === undefined ? argv[index + 1] : inline;
    if (value === undefined) {
      throw usage(`missing value for '${name}'`);
    }
    flags[name.slice(2)] = value;
    if (inline === undefined) {
      index += 1;
    }
  }
  return { positionals, flags };
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function stripCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

// The named specification, or E_SPEC_NOT_FOUND: a directory holding no artifact is not one.
function resolveSpec(rootDir, specsDir, slug) {
  const { specs } = discoverSpecs(createTree(rootDir), specsDir);
  const found = specs.find((entry) => entry.name === slug && entry.empty === false);
  if (found === undefined) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification matches '${slug}' under ${specsDir}`);
  }
  return found;
}

// The four columns of one line: the finding's number, its kind, its state and its proposal.
function rowOf(slug, finding) {
  const kind = finding.kind === null ? '(none)' : finding.kind;
  let proposal = '(none)';
  if (finding.proposal !== null && finding.proposal.kind === 'rule') {
    proposal = `checker rule ${finding.proposal.id}`;
  } else if (finding.proposal !== null) {
    proposal = `reviewer standard "${finding.proposal.question}"`;
  }
  const state = finding.applied === null ? 'open' : 'applied';
  return `${slug}#${finding.id}  ${kind.padEnd(12)}${state.padEnd(10)}${proposal}`;
}

// The two edits a mechanical proposal needs, named and never written.
function ruleEdits(id) {
  const fixture = id.toLowerCase().replaceAll('_', '-');
  return `  add: one row to the finding catalogue (src/findings.js), and one fixture beside it (test/fixtures/${fixture}/)`;
}

function writeRows(slug, findings) {
  for (const finding of findings) {
    process.stdout.write(`${rowOf(slug, finding)}\n`);
    if (finding.proposal !== null && finding.proposal.kind === 'rule') {
      process.stdout.write(`${ruleEdits(finding.proposal.id)}\n`);
    }
  }
}

// The text with the applied line inserted after the last of the finding's four field lines: one
// line added, every other byte kept.
function stamp(text, id) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => {
    const match = FINDING.exec(stripCr(line));
    return match !== null && match[1] === id;
  });
  if (start === -1) {
    throw new Error(`finding ${id} has no heading`);
  }
  let last = start;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = stripCr(lines[index]);
    if (FINDING.test(line)) {
      break;
    }
    if (FIELD.test(line)) {
      last = index;
    }
  }
  const cr = text.includes('\r\n') ? '\r' : '';
  lines.splice(last + 1, 0, `- **Applied.** ${today()}${cr}`);
  return lines.join('\n');
}

// The paths with an uncommitted change other than the retro itself. `git status` prints
// repository-root paths while the retro is named project-relative, so a nested `--dir` is matched
// by its tail. A tree git cannot read at all is E_GIT before anything is written.
function otherChanges(projectRoot, relative) {
  let dirty;
  try {
    dirty = dirtyPaths(projectRoot);
  } catch (error) {
    throw new CliError('E_GIT', `${relative} was not stamped: ${error.message}`);
  }
  return dirty.filter((file) => file !== relative && !file.endsWith(`/${relative}`));
}

export async function run(name, argv, globals) {
  if (name !== 'retro') {
    throw usage("the retro command is 'speclevel retro <spec>' or 'speclevel retro apply <spec> <n>'");
  }
  const { positionals, flags } = parseArgs(argv);
  const applying = positionals[0] === 'apply';
  const spec = applying ? positionals[1] : positionals[0];
  const index = applying ? positionals[2] : undefined;
  const extra = applying ? positionals.slice(3) : positionals.slice(1);
  if (spec === undefined) {
    throw usage('missing <spec>');
  }
  if (applying && index === undefined) {
    throw usage('missing <n>');
  }
  if (extra.length > 0) {
    throw usage(`unexpected argument '${extra[0]}'`);
  }
  if (applying && !INDEX.test(index)) {
    throw usage(`'${index}' is not a finding number`);
  }

  const projectRoot = path.resolve(globals.dir);
  const specsDir = resolveSpecsDir({ flag: flags['specs-dir'], config: readConfig(globals.dir) });
  const found = resolveSpec(projectRoot, specsDir, spec);
  const relative = `${found.dir}/${RETRO}`;
  const retroFile = path.resolve(projectRoot, found.dir, RETRO);
  const text = existsSync(retroFile) ? readText(retroFile) : null;
  const findings = text === null ? [] : parseRetro(text, relative).findings;

  if (!applying) {
    if (globals.json) {
      process.stdout.write(`${JSON.stringify({ event: 'result', command: 'retro', spec, findings })}\n`);
    } else {
      writeRows(spec, findings);
    }
    return EXIT_OK;
  }

  const finding = findings.find((entry) => Number(entry.id) === Number(index));
  if (finding === undefined) {
    throw usage(`no finding '${index}' in ${relative}`);
  }
  if (finding.applied !== null) {
    throw usage(`finding ${index} in ${relative} is already applied`);
  }
  const others = otherChanges(projectRoot, relative);
  if (others.length > 0) {
    throw new CliError('E_DIRTY', `${others[0]} has an uncommitted change; commit or revert it first`);
  }

  const date = today();
  writeAtomic(retroFile, stamp(text, finding.id));
  try {
    commitOnly([relative], `retro apply ${spec} ${finding.id}: applied ${date}`, projectRoot);
  } catch (error) {
    writeAtomic(retroFile, text);
    throw new CliError('E_GIT', `${relative} was restored: ${error.message}`);
  }

  if (globals.json) {
    process.stdout.write(`${JSON.stringify({
      event: 'result',
      command: 'retro',
      spec,
      finding: Number(finding.id),
      applied: date,
      path: relative,
    })}\n`);
  } else {
    process.stdout.write(`retro apply ${spec} ${finding.id}: applied ${date} in ${relative}\n`);
    writeRows(spec, [{ ...finding, applied: date }]);
  }
  return EXIT_OK;
}
