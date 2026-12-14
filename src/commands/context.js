// `context` prints the execution bundle for one task (Requirement 21).
//
// The command reads the specification through the Tree port, hands the text to
// the pure builder in `src/context.js`, validates the payload against the
// `bundle` schema and writes the Markdown (or the JSON object) to stdout or to
// `--out`. Nothing is printed before the whole bundle is assembled, so a refusal
// leaves both streams and the target file untouched.

import path from 'node:path';

import { parseTasks } from '../markers.js';
import { buildBundle, renderBundle, taskContractRefs } from '../context.js';
import { readConfig, resolveSpecsDir } from '../config.js';
import { read as readEvidence } from '../evidence.js';
import { CliError, EXIT_OK } from '../exit.js';
import { writeAtomic } from '../fs-utils.js';
import { assertValid } from '../schema.js';
import { createTree } from '../tree.js';

function usage(description) {
  return new CliError('E_USAGE', description);
}

// `--json` and `--dir` are lifted by the command boundary; what remains here is
// the two positionals plus this command's own `--out` and `--specs-dir`.
function parseArgs(argv) {
  const positionals = [];
  let specsDir;
  let out;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--out') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usage("missing value for '--out'");
      }
      out = value;
      index += 1;
    } else if (token.startsWith('--out=')) {
      out = token.slice('--out='.length);
    } else if (token === '--specs-dir') {
      const value = argv[index + 1];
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
  return { positionals, specsDir, out };
}

// Exactly two positionals: the spec slug and the task number.
function pickArgs(positionals) {
  if (positionals.length < 2) {
    throw usage('missing <spec> or <task>');
  }
  if (positionals.length > 2) {
    throw usage(`unexpected argument '${positionals[2]}'`);
  }
  return { spec: positionals[0], task: positionals[1] };
}

// A specification and its files are relative paths under the project root, so a
// `--specs-dir` may be relative or absolute and the Tree still sees a relative
// path. A directory that resolves outside the root is not a specification here.
function specDirectory(projectRoot, specsDir, name) {
  const specsRoot = path.resolve(projectRoot, specsDir);
  const specRoot = path.resolve(specsRoot, name);
  const relative = path.relative(projectRoot, specRoot).split(path.sep).join('/');
  if (relative === '' || relative === '..' || relative.startsWith('../')) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification named '${name}' under ${specsDir}`);
  }
  return relative;
}

function readSpecFile(tree, file) {
  if (!tree.exists(file)) {
    return '';
  }
  try {
    return tree.read(file);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CliError('E_IO', `cannot read ${file}: ${reason}`);
  }
}

// Requirement 30.5: the evidence record lists the files the task actually
// touched. It is optional and never fatal, so a missing, empty or malformed
// record leaves the task block's own `Files:` line in charge.
function readEvidenceFiles(specDir, task) {
  let record;
  try {
    record = readEvidence(specDir, task);
  } catch {
    return null;
  }
  if (record === null || !Array.isArray(record.files) || record.files.length === 0) {
    return null;
  }
  return { files: record.files.map(String), source: `evidence/${task}.json` };
}

// One task's bundle, read from disk through the Tree port: the files it needs, the parsed
// task block, its evidence and the contracts it names, assembled and validated. `context`
// prints it and `claim` prints it for the task it just took, so both answer the same bytes
// for the same task.
export function buildTaskBundle({ projectRoot, tree, specDir, spec, taskNumber }) {
  const intentText = readSpecFile(tree, `${specDir}/intent.md`);
  const briefText = readSpecFile(tree, `${specDir}/brief.md`);
  const architectureText = readSpecFile(tree, `${specDir}/architecture.md`);
  const grillText = readSpecFile(tree, `${specDir}/grill.md`);
  const taskText = readSpecFile(tree, `${specDir}/tasks.md`);

  const task = parseTasks(taskText).items.get(taskNumber);
  if (task === undefined) {
    throw new CliError('E_TASK_NOT_FOUND', `tasks.md defines no task ${taskNumber}`);
  }

  const evidence = readEvidenceFiles(path.resolve(projectRoot, specDir), task.number);

  const contractTexts = [];
  for (const target of taskContractRefs(task, specDir)) {
    const file = `${specDir}/${target}`;
    if (tree.exists(file)) {
      contractTexts.push({ path: target, text: readSpecFile(tree, file) });
    }
  }

  // Every contract the specification holds, as the contract section names them when this task names
  // none: the files directly inside its `contracts/` directory, in name order.
  const contractsDir = `${specDir}/contracts`;
  const heldContracts = tree.isDir(contractsDir)
    ? tree
        .list(contractsDir)
        .filter((name) => !tree.isDir(`${contractsDir}/${name}`))
        .map((name) => `contracts/${name}`)
    : [];

  const payload = buildBundle({
    specName: spec,
    specDir,
    intentText,
    briefText,
    architectureText,
    grillText,
    taskText,
    task,
    contractTexts,
    heldContracts,
    evidence,
  });
  assertValid('bundle', payload);
  return payload;
}

export async function run(name, argv, globals) {
  const { positionals, specsDir, out } = parseArgs(argv);
  const { spec, task: taskNumber } = pickArgs(positionals);

  const config = readConfig(globals.dir);
  const projectRoot = path.resolve(globals.dir);
  const resolvedSpecsDir = resolveSpecsDir({ flag: specsDir, config });
  const tree = createTree(projectRoot);
  const specDir = specDirectory(projectRoot, resolvedSpecsDir, spec);

  if (!tree.isDir(specDir)) {
    throw new CliError('E_SPEC_NOT_FOUND', `no specification named '${spec}' under ${resolvedSpecsDir}`);
  }

  const payload = buildTaskBundle({ projectRoot, tree, specDir, spec, taskNumber });

  const text = globals.json
    ? `${JSON.stringify({ event: 'result', command: 'context', spec, ...payload })}\n`
    : renderBundle(payload);

  if (out !== undefined) {
    writeAtomic(path.resolve(out), text);
  } else {
    process.stdout.write(text);
  }

  return EXIT_OK;
}
