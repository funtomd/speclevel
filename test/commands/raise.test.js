// Proofs for `raise` (Requirements 36.1-36.3, 37.1): the three lanes, the numbering, the fields each
// lane writes and the refusals.
//
// Every case builds a throwaway project in an OS temp directory from the bundled templates and spawns
// the real binary against it, so the proof covers the command boundary as well as the module. No case
// ever points the command at the repository's own specification.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseFrontmatter } from '../../src/frontmatter.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');
const TEMPLATES = path.join(ROOT, 'assets', 'templates');

// The six artifacts a scope change copies, in the order `raise` writes them.
const SPEC_FILES = Object.freeze([
  'intent.md',
  'architecture.md',
  'tasks.md',
  'grill.md',
  'deviations.md',
  path.join('contracts', 'example.md'),
]);

function project() {
  return mkdtempSync(path.join(tmpdir(), 'speclevel-raise-'));
}

// A specification built from the templates, with the revision `raise` reads for an amendment. The
// deviation entry is optional, so a case can start with no deviation at all.
function spec(dir, name = 'store-admin', { deviations = true } = {}) {
  for (const relative of SPEC_FILES) {
    if (!deviations && relative === 'deviations.md') {
      continue;
    }
    cpSync(path.join(TEMPLATES, relative), path.join(dir, 'specs', name, relative));
  }
  const intent = path.join(dir, 'specs', name, 'intent.md');
  const original = readFileSync(intent, 'utf8');
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  writeFileSync(intent, original.replace('updated: {{date}}', `updated: 2026-12-07${eol}revision: 3`));
}

function cli(cwd, args) {
  return runCli([...args, '--dir', cwd], { cwd });
}

function read(dir, relative) {
  return readFileSync(path.join(dir, relative), 'utf8');
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function inProject(body) {
  const dir = project();
  try {
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

cases("raise --kind deviation appends the next numbered entry and fills the fields it was given (+2)", {
  "raise --kind deviation appends the next numbered entry and fills the fields it was given": () => {
  inProject((dir) => {
    spec(dir, 'store-admin', { deviations: false });

    const first = cli(dir, ['raise', 'store-admin', '--kind', 'deviation', '--task', '12', '--evidence', 'src/cli.js:88']);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(first.stderr, '');
    assert.equal(first.stdout, 'specs/store-admin/deviations.md\n');

    const deviations = read(dir, 'specs/store-admin/deviations.md');
    assert.match(deviations, /^## D1 \u2014 \d{4}-\d{2}-\d{2}$/m);
    assert.match(deviations, /^- task: 12$/m);
    assert.match(deviations, /^- status: open$/m);
    assert.match(deviations, /^- evidence: src\/cli\.js:88$/m);
    assert.match(deviations, /^- change: NEEDS CLARIFICATION$/m);
    assert.match(deviations, /^- why: NEEDS CLARIFICATION$/m);

    const second = cli(dir, ['raise', 'store-admin', '--kind', 'deviation']);
    assert.equal(second.status, 0, second.stderr);
    const after = read(dir, 'specs/store-admin/deviations.md');
    assert.match(after, /^## D2 \u2014 /m);
    assert.match(after, /^## D1 \u2014 /m, 'the first entry survives the second');
  });
},
  "raise --kind amendment writes the next number, the title slug and the given fields": () => {
  inProject((dir) => {
    spec(dir);

    const result = cli(dir, [
      'raise', 'store-admin', '--kind', 'amendment',
      '--title', 'Fix the Exit Table!', '--affects', '12, 14 , contracts/cli.md',
      '--evidence', 'src/cli.js:88 - the table cannot express the refusal',
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'specs/store-admin/amendments/001-fix-the-exit-table.md\n');

    const text = read(dir, 'specs/store-admin/amendments/001-fix-the-exit-table.md');
    const { fields, ok } = parseFrontmatter(text);
    assert.equal(ok, true);
    assert.equal(fields.status, 'draft');
    assert.equal(fields.revision, '3');
    assert.equal(fields.affects, '12, 14, contracts/cli.md');
    assert.equal(fields.evidence, 'src/cli.js:88 - the table cannot express the refusal');
    assert.match(text, /^# Amendment 001: fix the exit table$/m);

    const second = cli(dir, ['raise', 'store-admin', '--kind', 'amendment']);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(second.stdout, 'specs/store-admin/amendments/002-amendment.md\n');
  });
},
  "raise --kind amendment without --affects leaves the placeholder marker, not an empty list": () => {
  inProject((dir) => {
    spec(dir);

    const result = cli(dir, ['raise', 'store-admin', '--kind', 'amendment', '--title', 'widen the scope']);
    assert.equal(result.status, 0, result.stderr);

    const text = read(dir, 'specs/store-admin/amendments/001-widen-the-scope.md');
    assert.match(text, /^affects: NEEDS CLARIFICATION$/m);
    assert.doesNotMatch(text, /^affects:\s*$/m);
    assert.match(text, /^evidence: NEEDS CLARIFICATION$/m);
  });
},
});



cases("raise --json returns one result object naming the lane and the written path (+2)", {
  "raise --json returns one result object naming the lane and the written path": () => {
  inProject((dir) => {
    spec(dir);

    const result = cli(dir, ['raise', 'store-admin', '--kind', 'amendment', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trimEnd().split('\n').length, 1, 'the result is one line');
    assert.deepEqual(JSON.parse(result.stdout), {
      event: 'result',
      command: 'raise',
      kind: 'amendment',
      path: 'specs/store-admin/amendments/001-amendment.md',
    });
  });
},
  "raise --kind scope-change writes the templates and supersedes the source specification": () => {
  inProject((dir) => {
    spec(dir);

    const result = cli(dir, ['raise', 'store-admin', '--kind', 'scope-change', '--as', 'store-admin-v2']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'specs/store-admin-v2\n');

    for (const relative of SPEC_FILES) {
      const file = path.join(dir, 'specs', 'store-admin-v2', relative);
      assert.ok(existsSync(file), `${relative} was not created`);
      assert.doesNotMatch(readFileSync(file, 'utf8'), /\{\{(name|date)\}\}/, `${relative} kept a known token`);
    }
    assert.match(read(dir, 'specs/store-admin-v2/intent.md'), /^# Intent: store-admin-v2$/m);
    assert.match(read(dir, 'specs/store-admin-v2/tasks.md'), /^# Tasks: store-admin-v2$/m);

    const source = parseFrontmatter(read(dir, 'specs/store-admin/intent.md'));
    assert.equal(source.ok, true);
    assert.equal(source.fields.status, 'superseded');
    assert.equal(source.fields.superseded_by, 'store-admin-v2');
    assert.equal(source.fields.updated, today());
    assert.equal(source.fields.revision, '3', 'the rest of the source frontmatter survives');
  });
},
  "a scope change onto a directory that holds an artifact is E_SPEC_EXISTS and writes nothing": () => {
  inProject((dir) => {
    spec(dir);
    spec(dir, 'store-admin-v2');

    const result = cli(dir, ['raise', 'store-admin', '--kind', 'scope-change', '--as', 'store-admin-v2']);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_SPEC_EXISTS: /);
    const source = parseFrontmatter(read(dir, 'specs/store-admin/intent.md'));
    assert.equal(source.fields.status, 'draft', 'the source stays untouched');
  });
},
});



cases("a scope change whose --as is not a slug is E_BAD_NAME and builds no path (+2)", {
  "a scope change whose --as is not a slug is E_BAD_NAME and builds no path": () => {
  inProject((dir) => {
    spec(dir);

    for (const name of ['../escape', 'Bad_Name', '']) {
      const result = cli(dir, ['raise', 'store-admin', '--kind', 'scope-change', '--as', name]);
      assert.equal(result.status, 2, `${JSON.stringify(name)} exited ${result.status}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^E_BAD_NAME: /);
    }
    assert.equal(existsSync(path.resolve(dir, 'specs', '..', 'escape')), false, 'a refused name escaped specs/');
  });
},
  "an unknown specification is E_SPEC_NOT_FOUND before any file is touched": () => {
  inProject((dir) => {
    spec(dir);
    const before = read(dir, 'specs/store-admin/deviations.md');

    const result = cli(dir, ['raise', 'ghost', '--kind', 'deviation']);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_SPEC_NOT_FOUND: /);
    assert.equal(read(dir, 'specs/store-admin/deviations.md'), before);
  });
},
  "raise --kind light on a specification with no brief is E_BRIEF_MISSING and writes nothing": () => {
  inProject((dir) => {
    spec(dir);
    const before = read(dir, 'specs/store-admin/intent.md');

    const result = cli(dir, ['raise', 'store-admin', '--kind', 'light']);
    // The surface contract's errors table fixes this code at exit 1: it is a refusal that reports a
    // state, not a fault. The code is not in `REFUSAL_CODES`, so the command passes the exit itself.
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_BRIEF_MISSING: /);
    assert.match(result.stderr, /brief/, 'the message says the brief must exist first');
    assert.equal(read(dir, 'specs/store-admin/intent.md'), before, 'the lane field is unchanged');
  });
},
});



cases("raise --kind light refuses while a heavy trigger fires, and writes nothing (+2)", {
  "raise --kind light refuses while a heavy trigger fires, and writes nothing": () => {
  inProject((dir) => {
    spec(dir);
    // The light lane reads `brief.md` and the contract beside it fires the trigger, so the refusal
    // is reached on a specification that already carries the primary artifact the lane needs.
    const brief = path.join(dir, 'specs', 'store-admin', 'brief.md');
    cpSync(path.join(TEMPLATES, 'brief.md'), brief);
    const before = read(dir, 'specs/store-admin/brief.md');

    const result = cli(dir, ['raise', 'store-admin', '--kind', 'light']);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^R_HEAVY_TRIGGER: /);
    assert.match(result.stderr, /contract/);
    assert.match(result.stderr, /--kind heavy/);

    assert.equal(read(dir, 'specs/store-admin/brief.md'), before, 'the lane field is unchanged');
  });
},
  "raise --kind heavy and --kind light write the lane field of a triggered-free specification": () => {
  inProject((dir) => {
    // A light specification: a brief and its plan, no contract file, so no trigger fires.
    for (const relative of ['brief.md', 'tasks.md']) {
      cpSync(path.join(TEMPLATES, relative), path.join(dir, 'specs', 'store-admin', relative));
    }

    const heavy = cli(dir, ['raise', 'store-admin', '--kind', 'heavy']);
    assert.equal(heavy.status, 0, heavy.stderr);
    assert.equal(heavy.stdout, 'specs/store-admin/brief.md\n');
    assert.equal(parseFrontmatter(read(dir, 'specs/store-admin/brief.md')).fields.kind, 'heavy');

    const light = cli(dir, ['raise', 'store-admin', '--kind', 'light']);
    assert.equal(light.status, 0, light.stderr);
    assert.equal(parseFrontmatter(read(dir, 'specs/store-admin/brief.md')).fields.kind, 'light');
  });
},
  "raise --json names the lane kind and the written artifact": () => {
  inProject((dir) => {
    for (const relative of ['brief.md', 'tasks.md']) {
      cpSync(path.join(TEMPLATES, relative), path.join(dir, 'specs', 'store-admin', relative));
    }

    const result = cli(dir, ['raise', 'store-admin', '--kind', 'heavy', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      event: 'result',
      command: 'raise',
      kind: 'heavy',
      path: 'specs/store-admin/brief.md',
    });
  });
},
  "raising a draft light spec to heavy scaffolds the full heavy artifact set": () => {
  inProject((dir) => {
    const specDir = path.join(dir, 'specs', 'store-admin');
    for (const relative of ['brief.md', 'tasks.md']) {
      cpSync(path.join(TEMPLATES, relative), path.join(specDir, relative));
    }
    const brief = path.join(specDir, 'brief.md');
    writeFileSync(brief, readFileSync(brief, 'utf8').replace(/^source:$/m, 'source: keep the query string'));
    const tasksBefore = readFileSync(path.join(specDir, 'tasks.md'), 'utf8');

    // The reference set: what `new --kind heavy` writes.
    const fresh = cli(dir, ['new', 'fresh-heavy', '--kind', 'heavy']);
    assert.equal(fresh.status, 0, fresh.stderr);
    const freshDir = path.join(dir, 'specs', 'fresh-heavy');
    for (const relative of ['intent.md', 'architecture.md', 'tasks.md', 'grill.md']) {
      assert.ok(existsSync(path.join(freshDir, relative)), `new --kind heavy writes ${relative}`);
    }
    assert.ok(existsSync(path.join(freshDir, 'contracts')), 'new --kind heavy creates contracts/');

    const result = cli(dir, ['raise', 'store-admin', '--kind', 'heavy']);
    assert.equal(result.status, 0, result.stderr);

    for (const relative of ['intent.md', 'architecture.md', 'tasks.md', 'grill.md']) {
      const file = path.join(specDir, relative);
      assert.ok(existsSync(file), `raise --kind heavy produces ${relative}`);
    }
    assert.ok(existsSync(path.join(specDir, 'contracts')), 'raise --kind heavy creates contracts/');
    assert.equal(
      readFileSync(path.join(specDir, 'tasks.md'), 'utf8'),
      tasksBefore,
      'an existing tasks.md is preserved rather than replaced by the template',
    );
    assert.match(readFileSync(brief, 'utf8'), /^kind: heavy$/m, 'the light brief stops declaring light');
    assert.match(readFileSync(brief, 'utf8'), /^source: keep the query string$/m, 'the source survives');
    assert.match(readFileSync(path.join(specDir, 'intent.md'), 'utf8'), /^# Intent: store-admin$/m);
    assert.doesNotMatch(readFileSync(path.join(specDir, 'intent.md'), 'utf8'), /\{\{(name|date)\}\}/);
  });
},
  "a specification with no primary artifact refuses raise with E_SPEC_NOT_FOUND": () => {
  inProject((dir) => {
    const specDir = path.join(dir, 'specs', 'store-admin');
    cpSync(path.join(TEMPLATES, 'contracts', 'example.md'), path.join(specDir, 'contracts', 'example.md'));

    const result = cli(dir, ['raise', 'store-admin', '--kind', 'heavy']);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_SPEC_NOT_FOUND: /);
    assert.equal(existsSync(path.join(specDir, 'intent.md')), false, 'a refused raise writes nothing');
  });
},
});




test('a missing or unknown --kind, a scope change without --as and an unknown flag are E_USAGE', () => {
  inProject((dir) => {
    spec(dir);

    const cases = [
      ['raise', 'store-admin'],
      ['raise', 'store-admin', '--kind', 'rewrite'],
      ['raise', 'store-admin', '--kind', 'scope-change'],
      ['raise', 'store-admin', '--kind', 'deviation', '--bogus'],
      ['raise'],
    ];
    for (const args of cases) {
      const result = cli(dir, args);
      assert.equal(result.status, 2, `${args.join(' ')} exited ${result.status}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^E_USAGE: /, args.join(' '));
    }
  });
});
