// Proof resolution: every proof token a specification or a table cell names must resolve to an
// existing test file and fragment, an observable, or a non-empty command. A bare criterion id in a
// criterion or a table cell chains to that criterion's own proof with cycle protection, and the
// chain must end in a concrete proof, an observable or a command.

import { makeFinding } from '../findings.js';
import { resolvePath } from './forward.js';

const CHECK_SEPARATOR = /\s>/;
const CRITERION_ID = /^\d+(?:\.\d+)+$/;
const OBSERVABLE_REFERENCE = /\(observable:\s*([^)]*)\)/;
const PROOF_TOKEN = /\(\s*(check|observable):\s*([^)]*)\)/g;

export function stripTicks(value) {
  const text = String(value ?? '').trim();
  return text.length >= 2 && text.startsWith('`') && text.endsWith('`')
    ? text.slice(1, -1).trim()
    : text;
}

// A proof value is often copied from Markdown: trim it and strip matching surrounding backticks
// or quotes, repeatedly, so a whole wrapped check (`file > test`) and a wrapped file token
// (`file` > test) both resolve to the clean path and fragment.
function unwrapProofValue(value) {
  let text = String(value ?? '').trim();
  while (text.length >= 2) {
    const first = text[0];
    const last = text[text.length - 1];
    if (
      first === last
      && (first === '`' || first === "'" || first === '"')
      && !text.slice(1, -1).includes(first)
    ) {
      text = text.slice(1, -1).trim();
    } else {
      break;
    }
  }
  return text;
}

function normalizeProofFile(raw) {
  return resolvePath(unwrapProofValue(raw)).path;
}

/**
 * Split a `(check: ...)` value into what it names. Returns `{ criterion }` for a bare criterion id
 * (`3.1`), `{ command, file: null, test: null }` for `cmd: <command>`, or `{ file, test }` for a
 * path and optional `> fragment`. Returns null when the value itself is null.
 */
export function parseCheckTarget(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const text = unwrapProofValue(value);
  if (CRITERION_ID.test(text)) {
    return { criterion: text, file: null, test: null };
  }
  const criteria = text.split(',').map((part) => unwrapProofValue(part));
  if (criteria.length > 1 && criteria.every((part) => CRITERION_ID.test(part))) {
    return { criteria, file: null, test: null };
  }
  if (/^cmd:/i.test(text)) {
    return { command: text.slice(4).trim(), file: null, test: null };
  }
  const at = text.search(CHECK_SEPARATOR);
  if (at === -1) {
    return { file: normalizeProofFile(text), test: null };
  }
  const file = normalizeProofFile(text.slice(0, at));
  const test = unwrapProofValue(text.slice(at + 2));
  return { file, test: test === '' ? null : test };
}

export function observableReference(text) {
  const match = OBSERVABLE_REFERENCE.exec(String(text ?? ''));
  if (match === null) {
    return null;
  }
  const value = match[1].trim();
  return value === '' ? null : value;
}

/** Every proof token in a string, in order: `{ kind: 'check'|'observable', value }`. */
export function proofTokensIn(text) {
  const tokens = [];
  const source = String(text ?? '');
  PROOF_TOKEN.lastIndex = 0;
  let match = PROOF_TOKEN.exec(source);
  while (match !== null) {
    tokens.push({ kind: match[1].toLowerCase(), value: match[2].trim() });
    match = PROOF_TOKEN.exec(source);
  }
  return tokens;
}

// Unresolved proof references are critical in every phase: an authoring check or finalize can
// never accept a specification that close or the merge gate would reject for the same proof.
export function proofSeverity() {
  return 'critical';
}

export function proofFinding(file, line, message, phase = 'check') {
  return { ...makeFinding('PROOF_REF_UNRESOLVED', file, line, message), severity: proofSeverity(phase) };
}

// A path an open task declares in `Outputs:` is deferred while that task is open.
export function deferredByOpenTask(file, tasks) {
  if (!Array.isArray(tasks)) {
    return false;
  }
  return tasks.some((task) => {
    if (task === null || typeof task !== 'object' || task.done === true) {
      return false;
    }
    const outputs = Array.isArray(task.outputs) ? task.outputs : [];
    return outputs.some((output) => normalizeProofFile(output) === file);
  });
}

// A test title written with an escaped quote (`it('the item\'s flag', ...)`) holds a backslash the
// criterion fragment does not. Match the raw content first, then the content with a backslash
// before a quote unescaped.
const ESCAPED_QUOTE = /\\(['"`])/g;

export function fragmentInContent(content, fragment) {
  if (typeof content !== 'string' || typeof fragment !== 'string') {
    return false;
  }
  if (content.includes(fragment)) {
    return true;
  }
  return content.replace(ESCAPED_QUOTE, '$1').includes(fragment);
}

function canRead(tree) {
  return tree !== null && tree !== undefined
    && typeof tree.exists === 'function' && typeof tree.read === 'function';
}

function resolveConcrete(target, tree, tasks) {
  if (!target.file || target.test === null) {
    return { ok: false, reason: 'names a check without a test fragment' };
  }
  if (!canRead(tree)) {
    return { ok: true, skipped: true };
  }
  if (deferredByOpenTask(target.file, tasks)) {
    return { ok: true };
  }
  const isFile = tree.exists(target.file)
    && !(typeof tree.isDir === 'function' && tree.isDir(target.file));
  if (!isFile) {
    return { ok: false, reason: `names a check file that does not exist: ${target.file}` };
  }
  let content = null;
  try {
    content = tree.read(target.file);
  } catch {
    content = null;
  }
  if (!fragmentInContent(content, target.test)) {
    return { ok: false, reason: `names text "${target.test}" that ${target.file} does not contain` };
  }
  return { ok: true };
}

/**
 * Follow a criterion reference from `id` through the map built by `criteriaMapFrom` until a
 * concrete test proof, an observable or a command is reached. Unknown ids, cycles, criteria with no
 * proof and a chain ending in a missing file or fragment all fail.
 */
export function resolveCriterionRef(id, { criteriaById = new Map(), tree = null, tasks = null } = {}) {
  const resolve = (current, visiting) => {
    if (visiting.has(current)) {
      return { ok: false, reason: `criterion reference cycle through ${current}` };
    }
    visiting.add(current);
    try {
      const entry = criteriaById.get(current);
      if (entry === undefined) {
        return { ok: false, reason: `criterion ${current} does not exist` };
      }
      if (entry.checkRef === null || entry.checkRef === undefined) {
        if (entry.observable !== null && entry.observable !== undefined) {
          return { ok: true };
        }
        return { ok: false, reason: `criterion ${current} names no proof` };
      }
      const target = parseCheckTarget(entry.checkRef);
      if (target === null) {
        return { ok: false, reason: `criterion ${current} names no proof` };
      }
      if (target.criterion !== undefined) {
        return resolve(target.criterion, visiting);
      }
      if (target.criteria !== undefined) {
        for (const next of target.criteria) {
          const resolved = resolve(next, visiting);
          if (!resolved.ok) {
            return resolved;
          }
        }
        return { ok: true };
      }
      if (target.command !== undefined) {
        return target.command === ''
          ? { ok: false, reason: `criterion ${current} names a cmd: check with no command` }
          : { ok: true };
      }
      const resolved = resolveConcrete(target, tree, tasks);
      if (!resolved.ok) {
        return { ok: false, reason: `criterion ${current} ${resolved.reason}` };
      }
      return resolved;
    } finally {
      visiting.delete(current);
    }
  };
  return resolve(id, new Set());
}

/** Resolve a parsed check target that names one criterion id or a comma-separated list of them. */
export function resolveCriterionTarget(target, options = {}) {
  if (target !== null && target !== undefined && target.criteria !== undefined) {
    for (const id of target.criteria) {
      const resolved = resolveCriterionRef(id, options);
      if (!resolved.ok) {
        return resolved;
      }
    }
    return { ok: true };
  }
  return resolveCriterionRef(target.criterion, options);
}

export function criteriaMapFrom(requirements) {
  const map = new Map();
  for (const requirement of Array.isArray(requirements) ? requirements : []) {
    if (requirement === null || typeof requirement !== 'object') {
      continue;
    }
    for (const criterion of Array.isArray(requirement.criteria) ? requirement.criteria : []) {
      const match = /^\s*(\d+)\./.exec(String(criterion?.text ?? ''));
      if (match === null) {
        continue;
      }
      const id = `${requirement.number}.${match[1]}`;
      const block = typeof criterion.block === 'string' ? criterion.block : String(criterion.text ?? '');
      map.set(id, {
        line: criterion.line,
        checkRef: criterion.checkRef === undefined ? null : criterion.checkRef,
        observable: observableReference(block),
      });
    }
  }
  return map;
}

/**
 * Validate every proof token in a table cell. A bare criterion id is followed through
 * `resolveCriterionRef` until a concrete test proof, an observable or a command is reached; an
 * unknown id, a cycle or a chain ending in a missing file or fragment is unresolved. Returns one
 * message per unresolved token.
 */
export function validateCellProofs(text, { tree = null, tasks = null, criteriaById = new Map() } = {}) {
  const problems = [];
  for (const token of proofTokensIn(text)) {
    if (token.kind === 'observable') {
      if (token.value === '') {
        problems.push('names an empty observable proof');
      }
      continue;
    }
    const target = parseCheckTarget(token.value);
    if (target === null) {
      problems.push('names an empty check proof');
      continue;
    }
    if (target.criterion !== undefined || target.criteria !== undefined) {
      const label = target.criteria !== undefined
        ? `criteria ${target.criteria.join(', ')} do not resolve`
        : `criterion ${target.criterion} does not resolve`;
      const resolved = resolveCriterionTarget(target, { criteriaById, tree, tasks });
      if (!resolved.ok) {
        problems.push(`${label}: ${resolved.reason}`);
      }
      continue;
    }
    if (target.command !== undefined) {
      if (target.command === '') {
        problems.push('names a cmd: check with no command');
      }
      continue;
    }
    if (target.file === '' || target.test === null) {
      problems.push(`names a check without a test fragment: ${token.value}`);
      continue;
    }
    const resolved = resolveConcrete(target, tree, tasks);
    if (!resolved.ok) {
      problems.push(`proof ${token.value} ${resolved.reason}`);
    }
  }
  return problems;
}
