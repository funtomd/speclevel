// `list`: one line per specification and nothing else (Requirement 11.1, contracts/cli.md,
// "The read-only verbs"; the payload is the `list` row of contracts/schemas.md).
//
// The command reads the tree through the one discovery every reader uses and writes nothing: the
// line carries the relative directory, the lane, the lifecycle status, the done and total task
// counts, the plan's next task and the recorded branch. `--json` prints the contracted object,
// which the schema module checks before anything is printed. A tree with no specification prints
// nothing and exits 0, because a repository without a specification is not an error.

import path from 'node:path';

import { discoverSpecs, primaryArtifact } from '../checker/discover.js';
import { specLane } from '../checker/index.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { CliError, EXIT_OK } from '../exit.js';
import { parseFrontmatter } from '../frontmatter.js';
import { assertValid } from '../schema.js';
import { createTree } from '../tree.js';
import { readPlan } from './next.js';

// The dash the contract prints where a column has no value. It is an em dash, not a hyphen.
const NONE = '\u2014';

function usage(description) {
  return new CliError('E_USAGE', description);
}

// `--json` and `--dir` are lifted by the command boundary; what remains here is this command's own
// `--specs-dir`, and `list` takes no positional at all.
function parseArgs(argv) {
  const positionals = [];
  let specsDir;
  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--json') {
      continue;
    }
    if (token === '--specs-dir') {
      const value = tokens[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--specs-dir'");
      }
      specsDir = value;
      index += 1;
    } else if (token.startsWith('--specs-dir=')) {
      specsDir = token.slice('--specs-dir='.length);
    } else if (token.startsWith('-') && token !== '-') {
      throw usage(`unknown flag '${token}'`);
    } else {
      positionals.push(token);
    }
  }
  return { positionals, specsDir };
}

// The branch recorded in the primary artifact, or null: the empty field the templates write and an
// artifact without the field are the same answer, which the line prints as the dash.
function branchOf(files) {
  const primary = primaryArtifact(files);
  if (typeof primary.text !== 'string') {
    return null;
  }
  const parsed = parseFrontmatter(primary.text);
  const branch = parsed.ok && typeof parsed.fields.branch === 'string' ? parsed.fields.branch.trim() : '';
  return branch === '' ? null : branch;
}

// The plan's `next` as `{ number, title }`, or null when the plan hands out no task. `readPlan` is
// the plan's own reading (`src/commands/next.js`), so the line, the `next` command and the `start`
// batch can never disagree about which task comes next.
export function nextOf(specDir, projectRoot) {
  const plan = readPlan(specDir, projectRoot);
  if (plan.next === null) {
    return null;
  }
  const row = plan.rows.find((candidate) => candidate.number === plan.next);
  return row === undefined ? null : { number: row.number, title: row.title };
}

// `<number> <title>`, printed whole and never truncated, or the dash the contract prints. Exported
// because `show` prints its `next:` in this same shape.
export function nextLabel(next) {
  return next === null ? NONE : `${next.number} ${next.title}`;
}

// One row, in the key order the `list` object declares: spec, lane, status, done, tasks, next,
// branch. Exported because `status <slug>` is the same row, not a second reading of it: the two
// commands compose their text and their JSON from this one object, so they cannot disagree.
export function specRow(spec, projectRoot) {
  const plan = readPlan(path.resolve(projectRoot, spec.dir), projectRoot);
  const done = plan.rows.filter((row) => plan.items.get(row.number)?.marker === 'x').length;
  const nextRow = plan.next === null ? undefined : plan.rows.find((row) => row.number === plan.next);
  return {
    spec: spec.dir,
    lane: specLane({ files: spec.files }),
    status: spec.status,
    done,
    tasks: plan.rows.length,
    next: nextRow === undefined ? null : { number: nextRow.number, title: nextRow.title },
    branch: branchOf(spec.files),
  };
}

// The padded columns the report form uses: a value at least as wide as its column gets two spaces,
// so a long specification name never runs into the lane beside it.
function column(text, width) {
  const value = String(text);
  return value.length >= width ? `${value}  ` : value.padEnd(width);
}

// The text line: the three padded columns the report form uses, then the progress, the plan's next
// and the branch. A status the frontmatter cannot yield reads `unknown`, exactly as the bare call
// prints it. Exported for `status <slug>`, which prints this line byte for byte.
export function renderLine(row) {
  return `${column(row.spec, 20)}${column(row.lane, 7)}${column(row.status ?? 'unknown', 13)}`
    + `${row.done}/${row.tasks}  next ${nextLabel(row.next)}  branch ${row.branch ?? NONE}`;
}

export async function run(name, argv, globals = {}) {
  const options = globals !== null && typeof globals === 'object' ? globals : {};
  const json = options.json === true;
  const out = typeof options.out === 'function' ? options.out : (text) => process.stdout.write(text);
  const rootDir = typeof options.dir === 'string' && options.dir !== '' ? options.dir : '.';

  const { positionals, specsDir } = parseArgs(argv);
  if (positionals.length > 0) {
    throw usage(`unexpected argument '${positionals[0]}'`);
  }

  const config = readConfig(rootDir);
  const projectRoot = path.resolve(rootDir);
  const specs = discoverSpecs(createTree(projectRoot), resolveSpecsDir({ flag: specsDir, config }))
    .specs
    // A directory holding no artifact is a finding, not a specification: `show` and `review`
    // refuse it and `list` skips it, so the three agree and no row carries its null status.
    .filter((spec) => spec.empty !== true)
    .slice()
    .sort((left, right) => (left.dir < right.dir ? -1 : left.dir > right.dir ? 1 : 0));
  const rows = specs.map((spec) => specRow(spec, projectRoot));

  if (json) {
    const payload = { event: 'result', command: 'list', specs: rows };
    assertValid('list', payload);
    out(`${JSON.stringify(payload)}\n`);
  } else if (rows.length > 0) {
    out(`${rows.map(renderLine).join('\n')}\n`);
  }
  return EXIT_OK;
}
