// Read-only project scan for `baseline` (Requirement 28).
//
// The scan is a measurement, never a write: it walks the project tree once, skips the dependency
// tree, the specification root, the build outputs and every directory whose name starts with a dot
// (a dot-directory is a tool's own workspace, not product source), and records three inventories —
// module directories, exported symbols and schema files. Paths are repository-relative with `/`
// separators and sorted, so the same tree always produces the same architecture.
//
// Exported symbols have no single syntax across languages, so each family has one rule and only
// what the rule names is counted:
//   - JavaScript/TypeScript: `export function|const|let|class` (an `async function` included) and
//     every name in an `export { … }` list;
//   - Python: a module has no `export` keyword, so the names come from `__all__`; a top-level
//     `def`/`class` counts only when the module declares `__all__`, and then only those two
//     shapes — a bare `def` in a module without `__all__` is a definition, not a public name;
//   - Go: `func <Capital>` and `type <Capital>`;
//   - Rust: `pub fn|struct|enum|trait|const`;
//   - Java: `public class|interface|enum`;
//   - C#: `public class|interface|enum|record`.

import { readdirSync } from 'node:fs';
import path from 'node:path';

import { CliError } from './exit.js';
import { readText } from './fs-utils.js';

// The extension that makes a file a source file, and the language id its exports carry.
const SOURCE_KINDS = new Map([
  ['.js', 'js'],
  ['.mjs', 'js'],
  ['.ts', 'ts'],
  ['.py', 'py'],
  ['.go', 'go'],
  ['.rs', 'rs'],
  ['.java', 'java'],
  ['.cs', 'cs'],
]);

// Directories that never hold product source: the dependency tree, the specification root and the
// two conventional build outputs. Every dot-directory is skipped by its leading dot instead.
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'specs', 'dist', 'build']);

function compare(a, b) {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

// A file is a schema when its base name names one, or when its extension says SQL.
function isSchemaFile(name) {
  const lower = name.toLowerCase();
  return lower.includes('schema') || lower.includes('migration') || lower.endsWith('.sql');
}

const JS_NAMED = /^\s*export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/;
const JS_LIST = /^\s*export\s*\{([^}]*)\}/;
const JS_IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function javascriptNames(text) {
  const names = [];
  for (const line of text.split('\n')) {
    const named = JS_NAMED.exec(line);
    if (named !== null) {
      names.push(named[1]);
      continue;
    }
    const listed = JS_LIST.exec(line);
    if (listed !== null) {
      for (const piece of listed[1].split(',')) {
        const parts = piece.trim().split(/\s+as\s+/);
        const candidate = (parts[parts.length - 1] ?? '').trim();
        if (JS_IDENTIFIER.test(candidate)) {
          names.push(candidate);
        }
      }
    }
  }
  return names;
}

const PY_ALL = /^__all__\s*=\s*[\[(]([\s\S]*?)[\])]/m;
const PY_QUOTED = /['"]([A-Za-z_]\w*)['"]/g;
const PY_DEFINITION = /^(?:async\s+def|def|class)\s+([A-Za-z_]\w*)/gm;

function pythonNames(text) {
  const declared = PY_ALL.exec(text);
  if (declared === null) {
    return [];
  }
  const names = [];
  for (const match of declared[1].matchAll(PY_QUOTED)) {
    names.push(match[1]);
  }
  for (const match of text.matchAll(PY_DEFINITION)) {
    names.push(match[1]);
  }
  return names;
}

const GO_DECLARATION = /^(?:func\s+([A-Z]\w*)|type\s+([A-Z]\w*))/gm;

function goNames(text) {
  const names = [];
  for (const match of text.matchAll(GO_DECLARATION)) {
    names.push(match[1] ?? match[2]);
  }
  return names;
}

const RUST_DECLARATION = /^\s*pub\s+(?:fn|struct|enum|trait|const)\s+([A-Za-z_]\w*)/gm;

function rustNames(text) {
  return [...text.matchAll(RUST_DECLARATION)].map((match) => match[1]);
}

const JAVA_DECLARATION = /^\s*public\s+(?:class|interface|enum)\s+([A-Za-z_]\w*)/gm;

function javaNames(text) {
  return [...text.matchAll(JAVA_DECLARATION)].map((match) => match[1]);
}

const CSHARP_DECLARATION = /^\s*public\s+(?:class|interface|enum|record)\s+([A-Za-z_]\w*)/gm;

function csharpNames(text) {
  return [...text.matchAll(CSHARP_DECLARATION)].map((match) => match[1]);
}

const EXTRACTORS = new Map([
  ['js', javascriptNames],
  ['ts', javascriptNames],
  ['py', pythonNames],
  ['go', goNames],
  ['rs', rustNames],
  ['java', javaNames],
  ['cs', csharpNames],
]);

// The absolute path of a repository-relative file path.
function absoluteOf(rootDir, relative) {
  return relative === '' ? rootDir : path.join(rootDir, ...relative.split('/'));
}

// The names one source file exports, in the order the language names them.
function exportsOf(text, kind) {
  const extract = EXTRACTORS.get(kind);
  if (extract === undefined) {
    return [];
  }
  const seen = new Set();
  const names = [];
  for (const name of extract(text)) {
    if (!seen.has(name)) {
      seen.add(name);
      names.push(name);
    }
  }
  return names;
}

/**
 * Measure a project tree.
 *
 * `rootDir` is the project root. Returns `{ modules, exports, schemas }`: module directories that
 * hold two or more source files with their file count, exported symbols as `{ path, name, kind }`
 * with the language id as the kind, and schema files as `{ path }`. Every path is relative to
 * `rootDir`, uses `/` and is sorted. A directory that cannot be read is `E_IO`.
 */
export function scanProject(rootDir) {
  const root = rootDir === undefined || rootDir === null || rootDir === '' ? '.' : String(rootDir);
  const base = path.resolve(root);

  const modules = [];
  const exports = [];
  const schemas = [];

  const walk = (relativeDir) => {
    const absolute = absoluteOf(base, relativeDir);
    let entries;
    try {
      entries = readdirSync(absolute, { withFileTypes: true });
    } catch (error) {
      throw new CliError('E_IO', `cannot read ${absolute}: ${error.message}`);
    }

    let sources = 0;
    const directories = [];
    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        continue;
      }
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || SKIPPED_DIRECTORIES.has(entry.name)) {
          continue;
        }
        directories.push(entry.name);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }

      const file = relativeDir === '' ? entry.name : `${relativeDir}/${entry.name}`;
      if (isSchemaFile(entry.name)) {
        schemas.push({ path: file });
      }
      const kind = SOURCE_KINDS.get(path.extname(entry.name).toLowerCase());
      if (kind !== undefined) {
        sources += 1;
        const text = readText(absoluteOf(base, file));
        for (const name of exportsOf(text, kind)) {
          exports.push({ path: file, name, kind });
        }
      }
    }

    if (sources >= 2) {
      modules.push({ path: relativeDir === '' ? '.' : relativeDir, files: sources });
    }
    directories.sort(compare);
    for (const name of directories) {
      walk(relativeDir === '' ? name : `${relativeDir}/${name}`);
    }
  };

  walk('');

  modules.sort((left, right) => compare(left.path, right.path));
  exports.sort(
    (left, right) =>
      compare(left.path, right.path) || compare(left.name, right.name) || compare(left.kind, right.kind),
  );
  schemas.sort((left, right) => compare(left.path, right.path));

  return { modules, exports, schemas };
}
