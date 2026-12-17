// The lane trigger table and the lane verdict: facts in, a verdict out.
//
// The table is data, not prose and not a branch: `src/lane/triggers.json` holds
// every pattern, so this module never carries a second copy of one. The single
// read is that shipped file, lazy and cached, the way `src/version.js` reads the
// manifest. Nothing here reads the project tree, spawns a process or prints.

import { readFileSync } from 'node:fs';

import { parseTasks } from './markers.js';

const TABLE_URL = new URL('./lane/triggers.json', import.meta.url);

let cached;

// The table, read once from the shipped file and cached.
export function laneTable() {
  if (cached === undefined) {
    cached = JSON.parse(readFileSync(TABLE_URL, 'utf8'));
  }
  return cached;
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalisePath(value) {
  return String(value).replace(/\\/g, '/');
}

function uniqueSorted(values) {
  return [...new Set(values)].sort();
}

// The paths a plan declares it writes: every task's `Files:`, `Outputs:` and `Modifies:`, normalised
// and deduplicated. Reading them from tasks.md lets the breadth trigger fire while the specification
// is still being authored (and at `start`), instead of only after evidence records exist at close.
export function planPathsOf(tasksText) {
  if (typeof tasksText !== 'string' || tasksText.trim() === '') {
    return null;
  }
  const tasks = parseTasks(tasksText);
  const paths = new Set();
  for (const task of tasks.items.values()) {
    for (const list of [task.files, task.outputs, task.modifies]) {
      for (const raw of Array.isArray(list) ? list : []) {
        const path = normalisePath(raw);
        if (path !== '') {
          paths.add(path);
        }
      }
    }
  }
  return [...paths].sort();
}

// The facts, built from whatever sources were supplied. A source that was not
// supplied is null, never [] or 0: an unmeasured fact must never read as an
// empty one. Precedence when one path is measured by several sources: the diff
// (the gated change) over evidence (the task record) over plan (the declared
// write set), later and stronger measurements winning.
export function laneFacts(input = {}) {
  const supplied = isObject(input) ? input : {};
  const hasEvidence = isObject(supplied.evidence);
  const hasDiff = isObject(supplied.diff);
  const hasPlan = isObject(supplied.plan);

  const contracts = typeof supplied.contracts === 'number' ? supplied.contracts : null;
  const words = Array.isArray(supplied.words)
    ? uniqueSorted(supplied.words.map((word) => String(word).toLowerCase()))
    : null;

  const pathSources = {};
  if (hasPlan) {
    for (const raw of asArray(supplied.plan.paths)) {
      pathSources[normalisePath(raw)] = 'plan';
    }
  }
  if (hasEvidence) {
    for (const raw of asArray(supplied.evidence.paths)) {
      pathSources[normalisePath(raw)] = 'evidence';
    }
  }
  if (hasDiff) {
    for (const raw of asArray(supplied.diff.paths)) {
      pathSources[normalisePath(raw)] = 'diff';
    }
  }

  const paths = hasEvidence || hasDiff || hasPlan ? Object.keys(pathSources).sort() : null;

  const deletions = hasDiff
    ? uniqueSorted(asArray(supplied.diff.deletions).map(normalisePath))
    : null;
  const deletionSources = {};
  for (const deletion of asArray(deletions)) {
    deletionSources[deletion] = 'diff';
  }

  const measured = [];
  if (contracts !== null || words !== null) measured.push('spec');
  if (hasPlan) measured.push('plan');
  if (hasEvidence) measured.push('evidence');
  if (hasDiff) measured.push('diff');

  return {
    contracts,
    words,
    paths,
    deletions,
    measured: measured.sort(),
    sources: { paths: pathSources, deletions: deletionSources },
  };
}

// The lowercased pattern is a substring of any lowercased '/'-separated segment.
function matchesPath(patterns, path) {
  const segments = String(path).toLowerCase().split('/');
  return patterns.some((pattern) => segments.some((segment) => segment.includes(pattern)));
}

// A token equals the lowercased pattern or starts with it.
export function matchesWord(patterns, word) {
  const token = String(word).toLowerCase();
  return patterns.some((pattern) => token === pattern || token.startsWith(pattern));
}

// The deletion row's word rule, shared by the brief tokenizer and the verdict so both read one rule:
// every deletion word is skipped when it names a noun (`a delete`, `delete action`), the strong
// verbs fire otherwise on their own, and `remove` also needs a data direct object.
const REMOVE_FORMS = /^remov(?:e|es|ed|ing|al)$/;
const REMOVE_FOLLOWERS = Object.freeze([
  'action', 'method', 'function', 'handler', 'case', 'operation', 'of',
]);
const REMOVE_LEADERS = Object.freeze(['a', 'an', 'the', 'any']);
const REMOVE_FILLERS = Object.freeze([
  'the', 'a', 'an', 'any', 'all', 'this', 'that', 'these', 'those',
  'completed', 'selected', 'existing',
]);

function lowerList(value) {
  return asArray(value).map((entry) => String(entry).toLowerCase());
}

function deletionRowOf(row) {
  const strong = lowerList(row.strong);
  const patterns = lowerList(row.patterns);
  return { strong: strong.length > 0 ? strong : patterns.filter((pattern) => pattern !== 'remove'), objects: lowerList(row.objects) };
}

function isStrongDeletionWord(strong, token) {
  return strong.length > 0 && matchesWord(strong, token);
}

// Word forms the data-object rule accepts: the noun itself, its -s plural, its -ies plural, and a
// variable-shaped token that carries one (`taskIds`, `itemList`, `recordSet`).
export function isDataObjectToken(token, objects) {
  const value = String(token).toLowerCase();
  const forms = [];
  for (const object of objects) {
    forms.push(object, `${object}s`);
    if (object.endsWith('y')) {
      forms.push(`${object.slice(0, -1)}ies`);
    }
  }
  if (forms.includes(value)) {
    return true;
  }
  for (const form of forms) {
    for (const suffix of ['list', 'array', 'ids', 'id', 'set', 'map', 'collection']) {
      if (value === `${form}${suffix}`) {
        return true;
      }
    }
  }
  return false;
}

function followerIsName(token) {
  return REMOVE_FOLLOWERS.some((word) => token === word || token === `${word}s`);
}

// Whether one token of a clause is a real deletion trigger: no deletion word when it is used as a
// noun or name (an article before it, or a name word after it); otherwise strong verbs fire, and
// `remove` only as a verb followed by a data direct object.
export function isDeletionTriggerAt(row, tokens, index) {
  const { strong, objects } = deletionRowOf(row ?? {});
  const token = String(tokens[index] ?? '').toLowerCase();
  if (!matchesWord(lowerList(row?.patterns ?? []), token)) {
    return false;
  }
  const leader = index > 0 ? String(tokens[index - 1] ?? '').toLowerCase() : '';
  if (REMOVE_LEADERS.includes(leader)) {
    return false;
  }
  const follower = index + 1 < tokens.length ? String(tokens[index + 1] ?? '').toLowerCase() : '';
  if (followerIsName(follower)) {
    return false;
  }
  if (isStrongDeletionWord(strong, token)) {
    return true;
  }
  if (!REMOVE_FORMS.test(token)) {
    return false;
  }
  if (follower === '') {
    return false;
  }
  let cursor = index + 1;
  let steps = 0;
  while (cursor < tokens.length && steps < 4) {
    const candidate = String(tokens[cursor] ?? '').toLowerCase();
    if (isDataObjectToken(candidate, objects)) {
      return true;
    }
    if (!REMOVE_FILLERS.includes(candidate)) {
      return false;
    }
    cursor += 1;
    steps += 1;
  }
  return false;
}

// A word that reached the verdict from a filtered word source (`wordsOf`) has already passed the
// context rule. A bare `remove` still needs a data object somewhere in the measured words; a strong
// verb fires on its own.
export function matchesDeletionWord(row, word, words = null) {
  const { strong, objects } = deletionRowOf(row ?? {});
  const token = String(word).toLowerCase();
  if (!matchesWord(lowerList(row?.patterns ?? []), token)) {
    return false;
  }
  if (isStrongDeletionWord(strong, token)) {
    return true;
  }
  if (!REMOVE_FORMS.test(token)) {
    return false;
  }
  if (!Array.isArray(words)) {
    return true;
  }
  return words.some((entry) => isDataObjectToken(entry, objects));
}

function pathDeletionMatch(row, path) {
  const segments = String(path).toLowerCase().split('/');
  for (const segment of segments) {
    const tokens = segment.split(/[^a-z0-9]+/).filter((token) => token !== '');
    for (let index = 0; index < tokens.length; index += 1) {
      if (isDeletionTriggerAt(row, tokens, index)) {
        return true;
      }
    }
  }
  return false;
}

function contractTrigger(row, facts) {
  if (facts.contracts === null || facts.contracts === undefined) return null;
  if (!(facts.contracts > 0)) return null;
  const count = facts.contracts;
  return {
    id: row.id,
    fact: `contracts/ (${count} file${count === 1 ? '' : 's'})`,
    source: 'spec',
  };
}

// The source that measured most of the paths; ties go to the later measurement
// (diff over evidence over plan).
function dominantSource(facts) {
  const map = isObject(facts.sources) && isObject(facts.sources.paths) ? facts.sources.paths : {};
  const counts = { plan: 0, evidence: 0, diff: 0 };
  for (const path of facts.paths) {
    const source = map[path];
    if (Object.hasOwn(counts, source)) {
      counts[source] += 1;
    }
  }
  if (counts.diff >= counts.evidence && counts.diff >= counts.plan) {
    return 'diff';
  }
  return counts.evidence >= counts.plan ? 'evidence' : 'plan';
}

function breadthTrigger(row, facts, breadthLimit) {
  if (!Array.isArray(facts.paths)) return null;
  if (facts.paths.length <= breadthLimit) return null;
  return { id: row.id, fact: `${facts.paths.length} paths`, source: dominantSource(facts) };
}

function patternTrigger(row, facts) {
  const patterns = asArray(row.patterns).map((pattern) => String(pattern).toLowerCase());
  if (patterns.length === 0) return null;

  // The deletion row names the deleted path itself before it looks at a match.
  if (row.id === 'deletion' && Array.isArray(facts.deletions) && facts.deletions.length > 0) {
    return { id: row.id, fact: facts.deletions[0], source: 'diff' };
  }

  if (Array.isArray(facts.paths)) {
    const map = isObject(facts.sources) && isObject(facts.sources.paths) ? facts.sources.paths : {};
    for (const path of facts.paths) {
      const matched = row.id === 'deletion'
        ? pathDeletionMatch(row, path)
        : matchesPath(patterns, path);
      if (matched && map[path] !== undefined) {
        return { id: row.id, fact: path, source: map[path] };
      }
    }
  }

  if (Array.isArray(facts.words)) {
    for (const word of facts.words) {
      const matched = row.id === 'deletion'
        ? matchesDeletionWord(row, word, facts.words)
        : matchesWord(patterns, word);
      if (matched) {
        return { id: row.id, fact: word, source: 'spec' };
      }
    }
  }

  return null;
}

// The verdict, recomputed on every call and never stored. An unknown declaration
// behaves as heavy: the kind checker reports it, this function never throws.
export function laneVerdict(declared, facts) {
  const table = laneTable();
  const supplied = isObject(facts) ? facts : {};

  const triggers = [];
  for (const row of table.triggers) {
    let fired;
    if (row.id === 'contract') fired = contractTrigger(row, supplied);
    else if (row.id === 'breadth') fired = breadthTrigger(row, supplied, table.breadthLimit);
    else fired = patternTrigger(row, supplied);
    if (fired !== null) triggers.push(fired);
  }

  const light = declared === 'light';
  return {
    declared,
    verdict: light && triggers.length === 0 ? 'light' : 'heavy',
    understated: light && triggers.length > 0,
    triggers,
  };
}
