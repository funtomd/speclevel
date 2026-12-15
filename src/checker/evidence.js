// Evidence and drift checker: a done task whose record is missing, and an open
// task whose every declared output already exists in the working tree without the
// task declaring that it changes rather than creates them.
//
// Pure: a parsed task set, an evidence reader and a Tree port in, findings out.
// The module imports no filesystem module of its own - the reader is the
// caller's binding of src/evidence.js, and the Tree port answers exactly one
// question, whether an output path exists. A caller that hands over no reader,
// or no tree, proves nothing, so that finding does not fire.
//
// Both findings are about a marker, and the marker lives in `tasks.md`, so both
// are filed there with the task's line. The record a done task should have is
// named in the message (`evidence/<task>.json` under `specDir`), never used as
// the finding's own location: that file is absent, so a path to it names a place
// nobody can open. An absent artifact is filed at its own path only with
// `line: null`, which would say nothing about which task lied.

import { makeFinding } from '../findings.js';
import { parseInterfaceSymbols } from './contracts.js';

const TASKS_FILE = 'tasks.md';

// The record directory is spelled out here as well as exported by
// src/evidence.js, on purpose: that module reads the disk through node:fs, and
// a checker may not import it, because a checker sees the filesystem only
// through the Tree port. The name is a contract, not duplicated logic.
const EVIDENCE_DIR = 'evidence';

// A task is open only when its marker is ` `. `~` is claimed - work in flight,
// which the drift code must not contradict - and `x` is done. See
// contracts/spec-format.md, "tasks.md grammar": three markers, three states.
const OPEN_MARKERS = new Set([' ']);

function isTaskSet(value) {
  return value !== null && typeof value === 'object' && value.items instanceof Map;
}

// The record's path inside the spec directory, for the message only.
function evidenceFile(number) {
  return `${EVIDENCE_DIR}/${number}.json`;
}

// The same path under the caller's spec directory, for the message only.
function recordPath(specDir, number) {
  const base = typeof specDir === 'string' ? specDir.replace(/[\\/]+$/, '') : '';
  return base === '' ? evidenceFile(number) : `${base}/${evidenceFile(number)}`;
}

// A record is absent only when the reader proves it. No reader proves nothing,
// so the finding cannot fire, exactly like the drift finding without a tree.
function hasRecord(readEvidence, number) {
  if (typeof readEvidence !== 'function') {
    return true;
  }
  const record = readEvidence(number);
  return record !== null && record !== undefined;
}

function existsIn(tree, target) {
  if (tree === null || tree === undefined || typeof tree.exists !== 'function') {
    return false;
  }
  const path = String(target ?? '').trim();
  if (path === '') {
    return false;
  }
  try {
    return tree.exists(path) === true;
  } catch {
    return false;
  }
}

// An empty list is not "all outputs exist": `Outputs: none` says the task writes
// nothing, so no tree can prove it done.
function allOutputsExist(tree, outputs) {
  return outputs.length > 0 && outputs.every((output) => existsIn(tree, output));
}

// A task whose outputs all exist is already implemented only when it creates them. A task that names
// one of those outputs on `Modifies:` says it changes a file that was already there, which is what a
// plan that edits existing code looks like, so the existing file proves nothing about the task.
function changesAnOutput(task, outputs) {
  const modifies = Array.isArray(task.modifies) ? task.modifies : [];
  return modifies.length > 0 && outputs.some((output) => modifies.includes(output));
}

// The repository files the evidence records of the closed tasks name, or null when no reader can
// prove which files a closed task touched. An empty list means the closed tasks recorded none.
function closedTaskFiles(tasks, readEvidence) {
  if (typeof readEvidence !== 'function') {
    return null;
  }
  const files = [];
  for (const number of tasks.order) {
    const task = tasks.items.get(number);
    if (task === undefined || task === null || task.manual === true || task.marker !== 'x') {
      continue;
    }
    let record;
    try {
      record = readEvidence(String(task.number ?? number));
    } catch {
      record = null;
    }
    if (record === null || record === undefined) {
      continue;
    }
    // The full changed-path list when the record carries one; legacy records only have `files`.
    const touched = Array.isArray(record.commitPaths)
      ? record.commitPaths
      : (Array.isArray(record.files) ? record.files : null);
    if (touched === null) {
      continue;
    }
    for (const file of touched) {
      if (typeof file === 'string' && file.trim() !== '') {
        files.push(file);
      }
    }
  }
  return files;
}

function readFileText(tree, file) {
  if (tree === null || tree === undefined || typeof tree.read !== 'function') {
    return null;
  }
  try {
    const text = tree.read(file);
    return typeof text === 'string' ? text : null;
  } catch {
    return null;
  }
}

function escapes(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// True when the task names a contract on its `Files:` or `Outputs:` line.
function namesContract(task, contractFile) {
  const file = String(contractFile ?? '').replace(/\\/g, '/');
  if (file === '') {
    return false;
  }
  const base = file.split('/').pop();
  const paths = [
    ...(Array.isArray(task.files) ? task.files : []),
    ...(Array.isArray(task.outputs) ? task.outputs : []),
  ];
  return paths.some((target) => {
    const path = String(target ?? '').replace(/\\/g, '/');
    return path === file || path.endsWith(`/${file}`) || path === base;
  });
}

// A contract is still in flight while any non-manual task naming it is not closed: a symbol it
// declares for that later task must not be reported as unused yet.
function contractPending(tasks, contractFile) {
  for (const number of tasks.order) {
    const task = tasks.items.get(number);
    if (task === undefined || task === null || task.manual === true || task.marker === 'x') {
      continue;
    }
    if (namesContract(task, contractFile)) {
      return true;
    }
  }
  return false;
}

function uniqueFiles(files) {
  const unique = [];
  const seen = new Set();
  for (const file of files) {
    const normalized = String(file).replace(/\\/g, '/');
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    unique.push(file);
  }
  return unique;
}

function readTexts(tree, files) {
  const texts = new Map();
  for (const file of files) {
    if (!texts.has(file)) {
      texts.set(file, readFileText(tree, file) ?? '');
    }
  }
  return texts;
}

// A public function or method a contract declares has to be called with call syntax in a file a
// closed task delivered. A bare mention of the name is not a call; the declaration lines the
// contract's own parser classifies in the contract file are subtracted from the count. Known false
// negatives: a name mentioned only in a test string masks it, a name colliding with a DOM or array
// word (`add`, `filter`, `count`) is masked by any other file, and a dead method inside its own
// declaring file is not caught. Only a run that has proof of the touched files can report it.
function unusedSymbols({ tasks, tree, readEvidence, contracts }) {
  const findings = [];
  const list = Array.isArray(contracts) ? contracts : [];
  if (list.length === 0) {
    return findings;
  }
  const files = closedTaskFiles(tasks, readEvidence);
  if (files === null || files.length === 0) {
    return findings;
  }
  const unique = uniqueFiles(files);
  const texts = readTexts(tree, unique);
  for (const contract of list) {
    if (contract === null || typeof contract !== 'object' || typeof contract.text !== 'string') {
      continue;
    }
    if (contractPending(tasks, contract.file)) {
      continue;
    }
    const symbols = parseInterfaceSymbols(contract.text);
    const declarations = new Set(symbols.map((symbol) => symbol.line));
    const contractFile = String(contract.file ?? '').replace(/\\/g, '/');
    for (const symbol of symbols) {
      const call = new RegExp(`(?<![\\w$])${escapes(symbol.name)}\\s*\\(`);
      let used = false;
      for (const file of unique) {
        const text = texts.get(file) ?? '';
        const lines = text.split(/\r?\n/);
        const normalized = String(file).replace(/\\/g, '/');
        for (let index = 0; index < lines.length; index += 1) {
          if (normalized === contractFile && declarations.has(index + 1)) {
            continue;
          }
          if (call.test(lines[index])) {
            used = true;
            break;
          }
        }
        if (used) {
          break;
        }
      }
      if (!used) {
        findings.push(makeFinding(
          'CONTRACT_SYMBOL_UNUSED',
          contract.file,
          symbol.line,
          `contract declares "${symbol.name}" but no file a closed task touched calls "${symbol.name}()"`,
        ));
      }
    }
  }
  return findings;
}

// Touched files of the duplicate scans: test files (`*.spec.*`, `*.test.*`) and Markdown artifacts
// are never source files, so a literal repeated in a spec document cannot fire the check.
function isSourceFile(file) {
  return !/\.(?:spec|test)\.[^/\\]+$/i.test(file) && !/\.md$/i.test(file);
}

function sourceFiles(tasks, readEvidence) {
  const files = closedTaskFiles(tasks, readEvidence);
  if (files === null) {
    return [];
  }
  return uniqueFiles(files)
    .filter((file) => isSourceFile(String(file).replace(/\\/g, '/')))
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
}

// Every quoted or backticked string literal of a source file with its value, line and span.
function stringLiterals(text) {
  const literals = [];
  let line = 1;
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '\n') {
      line += 1;
      index += 1;
      continue;
    }
    if (char !== '\'' && char !== '"' && char !== '`') {
      index += 1;
      continue;
    }
    const quote = char;
    const start = index;
    const startLine = line;
    let at = index + 1;
    let value = '';
    let closed = false;
    while (at < text.length) {
      const next = text[at];
      if (next === '\n') {
        break;
      }
      if (next === '\\') {
        if (at + 1 < text.length) {
          value += text[at + 1];
          at += 2;
          continue;
        }
        break;
      }
      if (next === quote) {
        closed = true;
        at += 1;
        break;
      }
      value += next;
      at += 1;
    }
    if (closed) {
      literals.push({ quote, value, start, end: at, line: startLine });
      index = at;
    } else {
      index += 1;
    }
  }
  return literals;
}

function literalGroups(text, literals) {
  const groups = [];
  let run = [];
  let lastEnd = -1;
  const flush = () => {
    if (run.length > 0) {
      const values = [...new Set(run.map((literal) => literal.value))];
      if (values.length >= 3) {
        values.sort();
        groups.push({ key: values.join('\u0000'), values, line: run[0].line });
      }
      run = [];
    }
  };
  for (const literal of literals) {
    if (literal.quote === '`' && literal.value.includes('${')) {
      flush();
      continue;
    }
    if (run.length > 0 && !/^[\s,|]*$/.test(text.slice(lastEnd, literal.start))) {
      flush();
    }
    run.push(literal);
    lastEnd = literal.end;
  }
  flush();
  return groups;
}

// Two mechanical warnings over the touched source files: the same closed literal set (three or more
// distinct quoted or backticked strings) in two files, and the same E_ error-code literal in two
// files. Neither proves duplicated logic; both catch a duplicated declaration cheaply.
function duplicateSourceFindings({ tasks, tree, readEvidence }) {
  const findings = [];
  const files = sourceFiles(tasks, readEvidence);
  if (files.length === 0) {
    return findings;
  }
  const setFirst = new Map();
  const codeFirst = new Map();
  for (const file of files) {
    const text = readFileText(tree, file) ?? '';
    const literals = stringLiterals(text);
    for (const group of literalGroups(text, literals)) {
      const first = setFirst.get(group.key);
      if (first === undefined) {
        setFirst.set(group.key, { file, line: group.line });
      } else if (first.file !== file) {
        findings.push(makeFinding(
          'DUPLICATE_LITERAL_SET',
          file,
          group.line,
          `literal set {${group.values.join(', ')}} already appears in ${first.file}:${first.line}`,
        ));
      }
    }
    const seenCodes = new Set();
    for (const literal of literals) {
      if (!/^E_[A-Z][A-Z0-9_]*$/.test(literal.value) || seenCodes.has(literal.value)) {
        continue;
      }
      seenCodes.add(literal.value);
      const first = codeFirst.get(literal.value);
      if (first === undefined) {
        codeFirst.set(literal.value, { file, line: literal.line });
      } else if (first.file !== file) {
        findings.push(makeFinding(
          'DUPLICATE_ERROR_CODE',
          file,
          literal.line,
          `error code ${literal.value} already appears in ${first.file}:${first.line}`,
        ));
      }
    }
  }
  return findings;
}

function compareFindings(a, b) {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  const left = a.line === null || a.line === undefined ? null : a.line;
  const right = b.line === null || b.line === undefined ? null : b.line;
  if (left !== right) {
    if (left === null) return -1;
    if (right === null) return 1;
    return left - right;
  }
  if (a.code !== b.code) {
    return a.code < b.code ? -1 : 1;
  }
  return 0;
}

/**
 * Check the two marker lies of a plan.
 *
 * `tasks` is a `parseTasks` result, `readEvidence(taskNumber)` returns the
 * record or null, `tree` is the Tree port (absent when the caller cannot look at
 * the working tree), and `specDir` is the specification directory the evidence
 * paths are relative to.
 *
 * Returns findings ordered by file, line and code, one per task per code.
 */
export function checkEvidence({ tasks, tree, readEvidence, specDir, contracts } = {}) {
  const findings = [];
  if (!isTaskSet(tasks)) {
    return findings;
  }

  for (const number of tasks.order) {
    const task = tasks.items.get(number);
    if (task === undefined || task === null || task.manual === true) {
      continue;
    }
    const label = String(task.number ?? number);
    const line = task.line === undefined ? null : task.line;

    if (task.marker === 'x') {
      if (!hasRecord(readEvidence, label)) {
        findings.push(
          makeFinding(
            'TASK_EVIDENCE_MISSING',
            TASKS_FILE,
            line,
            `task ${label} is marked done and ${recordPath(specDir, label)} is missing`,
          ),
        );
      }
      continue;
    }

    if (OPEN_MARKERS.has(task.marker)) {
      const outputs = Array.isArray(task.outputs) ? task.outputs : [];
      if (allOutputsExist(tree, outputs) && !changesAnOutput(task, outputs)) {
        findings.push(
          makeFinding(
            'TASK_ALREADY_IMPLEMENTED',
            TASKS_FILE,
            line,
            `task ${label} is open and every output it declares already exists: ${outputs.join(', ')}`,
          ),
        );
      }
    }
  }

  findings.push(...unusedSymbols({ tasks, tree, readEvidence, contracts }));
  findings.push(...duplicateSourceFindings({ tasks, tree, readEvidence }));

  findings.sort(compareFindings);
  return findings;
}
