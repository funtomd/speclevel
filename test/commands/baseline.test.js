// Proofs for `baseline` (Requirements 28.1-28.6): the artifacts, the measured components
// inventory, the refusals and the JSON payload.
//
// Every case spawns the real binary against a throwaway project in an OS temp directory, so the
// proof covers the command boundary as well as the command module. The fixture holds the shapes the
// scanner must recognize and the trees it must skip.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkTree } from '../../src/checker/index.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');

const SPEC = path.join('specs', 'app');
// The four author-facing files and one contract file (Requirement 28.1, Q17). The contract is
// asserted because the generated `architecture.md` names it: a missing file would make the
// specification report its own reference as unknown.
const ARTIFACTS = Object.freeze([
  'intent.md',
  'architecture.md',
  'tasks.md',
  'grill.md',
  'contracts/example.md',
]);

// The three inventories the fixture must measure. Anything from a skipped tree is absent.
const MODULES = Object.freeze([
  { path: 'src/core', files: 2 },
  { path: 'src/util', files: 2 },
]);
const EXPORTS = Object.freeze([
  { path: 'src/core/loader.ts', name: 'PAGES', kind: 'ts' },
  { path: 'src/core/loader.ts', name: 'load', kind: 'ts' },
  { path: 'src/util/runner.py', name: 'run', kind: 'py' },
]);
const SCHEMAS = Object.freeze([{ path: 'db/schema.sql' }]);

function write(dir, relative, text) {
  const file = path.join(dir, ...relative.split('/'));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

// One module directory on the JavaScript side (two source files, the `.ts` exporting two names),
// one on the Python side (two source files, one exported name), a schema file, and three trees that
// must be skipped: the dependency directory, a dot-directory and the specification root. Each
// skipped tree holds at least two source files, so a scanner that failed to skip it would report a
// module and its exports.
function fixture(dir) {
  write(dir, 'src/core/loader.ts', 'export const PAGES = 10;\nexport function load(name) {\n  return name;\n}\n');
  write(dir, 'src/core/internal.ts', 'const cache = new Map();\n');
  write(dir, 'src/util/runner.py', "__all__ = ['run']\n\ndef run():\n    return 1\n");
  write(dir, 'src/util/helpers.py', 'def private():\n    return 2\n');
  write(dir, 'db/schema.sql', 'create table item (id integer);\n');

  write(dir, 'node_modules/pkg/index.js', 'export function ignored() {}\n');
  write(dir, 'node_modules/pkg/util.js', 'export function alsoIgnored() {}\n');
  write(dir, '.cache/generated.js', 'export function hidden() {}\n');
  write(dir, '.cache/other.js', 'export function alsoHidden() {}\n');
  write(dir, 'specs/other/a.js', 'export function foreign() {}\n');
  write(dir, 'specs/other/b.js', 'export function alsoForeign() {}\n');
  // The scaffolded intent's example criterion points at this test, so a project with a test file keeps
  // the baseline a clean pass instead of a false INTENT_CHECK_FILE_MISSING. One file is below the
  // scan's two-file module threshold, so it adds no module to the measured tree.
  write(
    dir,
    'test/example.test.js',
    "test('the first command writes the layout');\ntest('a second run reports each file unchanged');\n",
  );
}

function project() {
  return mkdtempSync(path.join(tmpdir(), 'speclevel-baseline-'));
}

function withProject(body, { build = true } = {}) {
  const dir = project();
  try {
    if (build) {
      fixture(dir);
    }
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function cli(cwd, args) {
  return runCli(['baseline', ...args, '--dir', cwd], { cwd });
}

function read(dir, relative) {
  return readFileSync(path.join(dir, relative), 'utf8');
}

// The findings a generated specification is expected to carry: the templates keep their placeholder
// markers and `tasks.md` stays unstarted, because a baseline is the first draft an author fills. Every
// other finding is a defect in the generator's own output. The pair that mattered here is
// `CONTRACTS_EMPTY` (critical) and `ARCH_UNKNOWN_CONTRACT` (warn), produced by a missing contract file
// that `architecture.md` references; `STRUCTURE_UNDECLARED` and `BLOCK_MALFORMED` guard the tables.
const EXPECTED_FINDINGS = new Set([
  'CLARIFY_OPEN',
  'INTENT_PLACEHOLDER',
  'INTENT_CHECK_UNNAMED',
  'GRILL_TOO_FEW',
  'GRILL_UNANSWERED',
  'SOURCE_MISSING',
  'TASK_STATUS',
]);

function unexpectedFindings(dir) {
  const { checked } = checkTree({ rootDir: dir, specsDir: 'specs', options: { all: true } });
  return checked
    .flatMap((entry) => entry.findings)
    .filter((finding) => !EXPECTED_FINDINGS.has(finding.code))
    .map((finding) => `${finding.code} ${finding.file}:${finding.line ?? '-'}`);
}

cases("baseline writes the artifacts and measures the tree into the components section (+2)", {
  "baseline writes the artifacts and measures the tree into the components section": () => {
  withProject((dir) => {
    const result = cli(dir, ['app']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');

    for (const relative of ARTIFACTS) {
      const file = path.join(dir, SPEC, relative);
      assert.ok(existsSync(file), `${relative} was not created`);
      assert.doesNotMatch(readFileSync(file, 'utf8'), /\{\{(name|date)\}\}/, `${relative} kept a known token`);
    }

    const lines = result.stdout.trimEnd().split('\n');
    assert.equal(lines.length, ARTIFACTS.length, result.stdout);
    for (const [index, relative] of ARTIFACTS.entries()) {
      assert.equal(lines[index], `created specs/app/${relative.split(path.sep).join('/')}`, result.stdout);
    }

    const intent = read(dir, path.join(SPEC, 'intent.md'));
    assert.match(intent, /^status: draft$/m);
    assert.match(intent, /^# Intent: app$/m);

    const architecture = read(dir, path.join(SPEC, 'architecture.md'));
    assert.match(architecture, /^\| core \| `src\/core` \| 2 source files \|$/m);
    assert.match(architecture, /^\| util \| `src\/util` \| 2 source files \|$/m);
    // The example inventory is gone, and a skipped tree never appears.
    assert.doesNotMatch(architecture, /example module/);
    assert.doesNotMatch(architecture, /example\.js/);
    for (const skipped of ['node_modules', '.cache', 'specs/other']) {
      assert.ok(!architecture.includes(skipped), `${skipped} leaked into the measured inventory`);
    }
    // The fenced text block lists the module directories as a tree under the project root.
    assert.match(architecture, /^\.$/m);
    assert.match(architecture, /^└── src$/m);
    assert.match(architecture, /^ {4}├── core \(2 source files\)$/m);
    assert.match(architecture, /^ {4}└── util \(2 source files\)$/m);

    // The sum of the inventory reaches the artifact, not only the `--json` payload: the exported
    // symbols and the schema files are subsections of `## Components`, and the row count is exact,
    // so a skipped tree cannot leak in beside them (Requirement 28.2).
    const tableRows = (title) => {
      const section = architecture.split(/\r?\n/);
      const start = section.indexOf(title);
      assert.notEqual(start, -1, `architecture.md has no "${title}" subsection`);
      const rows = [];
      for (let index = start + 1; index < section.length; index += 1) {
        if (/^#{2,3}[ \t]/.test(section[index])) {
          break;
        }
        if (section[index].startsWith('|')) {
          rows.push(section[index]);
        }
      }
      return rows;
    };

    const symbols = tableRows('### Exported symbols');
    for (const symbol of EXPORTS) {
      assert.ok(
        symbols.includes(`| \`${symbol.path}\` | \`${symbol.name}\` |`),
        `architecture.md does not list ${symbol.path}:${symbol.name} among the exported symbols`,
      );
    }
    assert.equal(symbols.length, EXPORTS.length + 2, `exported-symbol rows: ${symbols.join(' / ')}`);

    const schemas = tableRows('### Schema files');
    for (const schema of SCHEMAS) {
      assert.ok(
        schemas.includes(`| \`${schema.path}\` |`),
        `architecture.md does not list ${schema.path} among the schema files`,
      );
    }
    assert.equal(schemas.length, SCHEMAS.length + 2, `schema rows: ${schemas.join(' / ')}`);

    assert.deepEqual(unexpectedFindings(dir), []);
  });
},
  "a second run without --force is E_SPEC_EXISTS and --force replaces every artifact": () => {
  withProject((dir) => {
    assert.equal(cli(dir, ['app']).status, 0);
    const before = read(dir, path.join(SPEC, 'intent.md'));
    writeFileSync(path.join(dir, SPEC, 'intent.md'), 'local edit\n');

    const second = cli(dir, ['app']);
    assert.equal(second.status, 1);
    assert.equal(second.stdout, '');
    assert.match(second.stderr, /^E_SPEC_EXISTS: /);
    assert.equal(read(dir, path.join(SPEC, 'intent.md')), 'local edit\n');

    const forced = cli(dir, ['app', '--force']);
    assert.equal(forced.status, 0, forced.stderr);
    assert.equal(forced.stdout.trimEnd().split('\n').length, ARTIFACTS.length);
    assert.ok(forced.stdout.split('\n').every((line) => line === '' || line.startsWith('replaced specs/app/')));
    assert.equal(read(dir, path.join(SPEC, 'intent.md')), before);
  });
},
  "an empty project still writes every artifact and exits 0": () => {
  withProject(
    (dir) => {
      const result = cli(dir, ['blank']);
      assert.equal(result.status, 0, result.stderr);
      for (const relative of ARTIFACTS) {
        assert.ok(existsSync(path.join(dir, 'specs', 'blank', relative)), `${relative} was not created`);
      }
      assert.match(read(dir, path.join('specs', 'blank', 'intent.md')), /^status: draft$/m);
      const architecture = read(dir, path.join('specs', 'blank', 'architecture.md'));
      assert.doesNotMatch(architecture, /example module/);
    },
    { build: false },
  );
},
});



cases("an invalid name is E_BAD_NAME and builds no path (+1)", {
  "an invalid name is E_BAD_NAME and builds no path": () => {
  withProject((dir) => {
    for (const name of ['../escape', 'Bad_Name', '']) {
      const result = cli(dir, [name]);
      assert.equal(result.status, 2, `${JSON.stringify(name)} exited ${result.status}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^E_BAD_NAME: /);
    }
    assert.equal(existsSync(path.join(dir, 'specs', 'app')), false, 'a refused name wrote the target');
    assert.equal(existsSync(path.resolve(dir, '..', 'escape')), false, 'a refused name escaped the project');
  });
},
  "--json prints the inventory as one result object": () => {
  withProject((dir) => {
    const result = cli(dir, ['app', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trimEnd().split('\n').length, 1, 'the result is one line');

    const payload = JSON.parse(result.stdout);
    assert.equal(payload.event, 'result');
    assert.equal(payload.command, 'baseline');
    assert.equal(payload.spec, 'app');
    assert.deepEqual(payload.modules, MODULES);
    assert.deepEqual(payload.exports, EXPORTS);
    assert.deepEqual(payload.schemas, SCHEMAS);
    for (const relative of ARTIFACTS) {
      assert.ok(existsSync(path.join(dir, SPEC, relative)), `${relative} is reported but absent`);
    }
  });
},
});
