// The single port through which a checker may look at the filesystem: a checker
// receives a Tree, so it can be tested against memory and never imports node:fs.
//
// Every path is relative to the tree root and uses '/'. A leading slash or a
// '..' segment is a caller bug, so it throws a plain Error instead of reading
// somewhere unexpected.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { changedSince } from './git.js';

const NOT_FILE = 'E_NOT_FILE';

function toParts(target) {
  const raw = target === undefined || target === null ? '' : String(target);
  if (raw.startsWith('/') || raw.startsWith('\\')) {
    throw new Error(`tree path must be relative: ${raw}`);
  }
  const parts = raw.split(/[\\/]+/).filter((part) => part !== '' && part !== '.');
  if (parts.includes('..')) {
    throw new Error(`tree path must not ascend: ${raw}`);
  }
  return parts;
}

function compareNames(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

// Disk-backed tree rooted at `rootDir`. This is the only module that reads the
// disk for a checker; it writes nothing.
export function createTree(rootDir) {
  const root = rootDir === undefined || rootDir === null ? '.' : String(rootDir);
  const absolute = (target) => path.join(root, ...toParts(target));

  return {
    root,
    list(dir) {
      let entries;
      try {
        entries = readdirSync(absolute(dir), { withFileTypes: true });
      } catch {
        return [];
      }
      return entries
        .map((entry) => entry.name)
        .filter((name) => name !== '.' && name !== '..')
        .sort(compareNames);
    },
    read(target) {
      const full = absolute(target);
      let info;
      try {
        info = statSync(full);
      } catch {
        throw new Error(NOT_FILE);
      }
      if (!info.isFile()) {
        throw new Error(NOT_FILE);
      }
      return readFileSync(full, 'utf8');
    },
    exists(target) {
      try {
        statSync(absolute(target));
        return true;
      } catch {
        return false;
      }
    },
    isDir(target) {
      try {
        return statSync(absolute(target)).isDirectory();
      } catch {
        return false;
      }
    },
    gitDiff(base) {
      if (!base) return [];
      return changedSince(String(base), root);
    },
  };
}

// In-memory tree. `files` maps a relative path to its text, or to null/true when
// the path is a directory marker (`{ 'specs/x/intent.md': '---...', 'specs/x': null }`).
// Parent directories are implied by any descendant. This never touches the disk.
export function createMemoryTree(files = {}) {
  const fileMap = new Map();
  const dirSet = new Set(['']);

  function addDir(key) {
    let current = key;
    for (;;) {
      dirSet.add(current);
      if (current === '') return;
      const cut = current.lastIndexOf('/');
      current = cut === -1 ? '' : current.slice(0, cut);
    }
  }

  for (const [target, value] of Object.entries(files)) {
    const key = toParts(target).join('/');
    if (value === null || value === true) {
      addDir(key);
    } else if (typeof value === 'string') {
      fileMap.set(key, value);
      const cut = key.lastIndexOf('/');
      addDir(cut === -1 ? '' : key.slice(0, cut));
    } else {
      throw new Error(`memory tree value must be text, true or null: ${target}`);
    }
  }

  function children(key) {
    const prefix = key === '' ? '' : `${key}/`;
    const names = new Set();
    for (const fileKey of fileMap.keys()) {
      if (fileKey.startsWith(prefix)) {
        names.add(fileKey.slice(prefix.length).split('/')[0]);
      }
    }
    for (const dirKey of dirSet) {
      if (dirKey !== key && dirKey.startsWith(prefix)) {
        const rest = dirKey.slice(prefix.length);
        if (rest !== '') {
          names.add(rest.split('/')[0]);
        }
      }
    }
    return [...names].filter((name) => name !== '').sort(compareNames);
  }

  return {
    root: '',
    list(dir) {
      const key = toParts(dir).join('/');
      if (!dirSet.has(key)) return [];
      return children(key);
    },
    read(target) {
      const key = toParts(target).join('/');
      if (!fileMap.has(key)) {
        throw new Error(NOT_FILE);
      }
      return fileMap.get(key);
    },
    exists(target) {
      const key = toParts(target).join('/');
      return fileMap.has(key) || dirSet.has(key);
    },
    isDir(target) {
      return dirSet.has(toParts(target).join('/'));
    },
    gitDiff() {
      return [];
    },
  };
}
