// The lane trigger table and the lane verdict: facts in, a verdict out.
//
// The table is data, not prose and not a branch: `src/lane/triggers.json` holds
// every pattern, so this module never carries a second copy of one. The single
// read is that shipped file, lazy and cached, the way `src/version.js` reads the
// manifest. Nothing here reads the project tree, spawns a process or prints.

import { readFileSync } from 'node:fs';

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

// The facts, built from whatever sources were supplied. A source that was not
// supplied is null, never [] or 0: an unmeasured fact must never read as an
// empty one. A path supplied by both evidence and the diff is attributed to the
// diff, because the gated diff is the later and stronger measurement.
export function laneFacts(input = {}) {
  const supplied = isObject(input) ? input : {};
  const hasEvidence = isObject(supplied.evidence);
  const hasDiff = isObject(supplied.diff);

  const contracts = typeof supplied.contracts === 'number' ? supplied.contracts : null;
  const words = Array.isArray(supplied.words)
    ? uniqueSorted(supplied.words.map((word) => String(word).toLowerCase()))
    : null;

  const pathSources = {};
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

  const paths = hasEvidence || hasDiff ? Object.keys(pathSources).sort() : null;

  const deletions = hasDiff
    ? uniqueSorted(asArray(supplied.diff.deletions).map(normalisePath))
    : null;
  const deletionSources = {};
  for (const deletion of asArray(deletions)) {
    deletionSources[deletion] = 'diff';
  }

  const measured = [];
  if (contracts !== null || words !== null) measured.push('spec');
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

// The source that measured most of the paths; a tie goes to the diff.
function dominantSource(facts) {
  const map = isObject(facts.sources) && isObject(facts.sources.paths) ? facts.sources.paths : {};
  let evidence = 0;
  let diff = 0;
  for (const path of facts.paths) {
    if (map[path] === 'evidence') evidence += 1;
    else if (map[path] === 'diff') diff += 1;
  }
  return evidence > diff ? 'evidence' : 'diff';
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
      if (matchesPath(patterns, path) && map[path] !== undefined) {
        return { id: row.id, fact: path, source: map[path] };
      }
    }
  }

  if (Array.isArray(facts.words)) {
    for (const word of facts.words) {
      if (matchesWord(patterns, word)) {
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
