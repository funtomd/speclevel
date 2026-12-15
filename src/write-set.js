// Declared write sets and the plan facts built from them.
//
// A task's write set is the union of its `Files:`, `Outputs:` and `Modifies:` paths, normalised with
// `src/checker/forward.js`'s resolver: `/` separators, no `./`, sorted, and a directory keeps its
// trailing slash so it covers every path beneath it. Pure: parsed tasks in, values out.

import { covers, keyOf, resolvePath } from './checker/forward.js';
import { sharedPathLabels } from './shared-paths.js';

const DONE = 'x';

// One task's normalised, sorted, deduplicated write set.
export function writeSetOf(task) {
  const paths = [];
  for (const group of [task?.files, task?.outputs, task?.modifies]) {
    if (Array.isArray(group)) {
      paths.push(...group);
    }
  }
  const set = new Set();
  for (const raw of paths) {
    if (String(raw ?? '').trim() === '') {
      continue;
    }
    const resolved = resolvePath(raw);
    if (resolved.path === '' && !resolved.directory) {
      continue;
    }
    set.add(keyOf(resolved));
  }
  return [...set].sort();
}

// True when `file` is in `writeSet`: exact match, or beneath a declared directory.
export function writeSetCovers(writeSet, file) {
  const key = keyOf(resolvePath(file));
  return writeSet.some((entry) => covers(entry, key));
}

// True when two write sets share a path. The two directories' trailing slashes make the check
// symmetric on its own, and it is applied in both directions for clarity.
export function writeSetsOverlap(left, right) {
  return left.some((a) => right.some((b) => covers(a, b) || covers(b, a)));
}

function conflict(left, right) {
  if (writeSetsOverlap(left.writeSet, right.writeSet)) {
    return true;
  }
  return left.sharedLabels.some((label) => right.sharedLabels.includes(label));
}

function numericCompare(left, right) {
  return Number(left) - Number(right);
}

// Plan facts for every task: `{ writeSet, parallelSafe, conflictGroup }`.
//
// `parallelSafe` is false when any declared path is a shared/generated conflict path or when the
// write set overlaps another task that is not done. `conflictGroup` is the sorted, comma-joined
// task numbers of the connected component of tasks whose write sets overlap or share a shared-path
// rule; a task with no conflicts gets its own number as a string.
export function writeSetFacts(tasks) {
  const entries = tasks.order.map((number) => {
    const task = tasks.items.get(number);
    const writeSet = writeSetOf(task);
    const sharedLabels = [...new Set(writeSet.flatMap((entry) => sharedPathLabels(entry)))].sort();
    return { number, done: task?.marker === DONE, writeSet, sharedLabels };
  });

  const parent = new Map(entries.map((entry) => [entry.number, entry.number]));
  const find = (number) => {
    let current = number;
    while (parent.get(current) !== current) {
      parent.set(current, parent.get(parent.get(current)));
      current = parent.get(current);
    }
    return current;
  };
  const union = (a, b) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) {
      parent.set(rootB, rootA);
    }
  };

  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      if (conflict(entries[i], entries[j])) {
        union(entries[i].number, entries[j].number);
      }
    }
  }

  const components = new Map();
  for (const entry of entries) {
    const root = find(entry.number);
    if (!components.has(root)) {
      components.set(root, []);
    }
    components.get(root).push(entry.number);
  }
  for (const numbers of components.values()) {
    numbers.sort(numericCompare);
  }

  const facts = new Map();
  for (const entry of entries) {
    const overlapsNonDone = entries.some(
      (other) => other.number !== entry.number
        && !other.done
        && writeSetsOverlap(entry.writeSet, other.writeSet),
    );
    const component = components.get(find(entry.number));
    facts.set(entry.number, {
      writeSet: entry.writeSet,
      parallelSafe: entry.sharedLabels.length === 0 && !overlapsNonDone,
      conflictGroup: component.join(','),
    });
  }
  return facts;
}
