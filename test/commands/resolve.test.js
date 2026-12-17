// Proofs for `resolve` (Requirements 2.2, 2.3, 2.4, 2.5): the printed line with and without a
// lane, the derived slug, the question for a miss, the JSON object and the usage refusal. Every
// case spawns the real binary against a throwaway project, so the command boundary and the tree
// reading behind the named lane are exercised, not a hand-built call.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { verbCommands } from '../../src/verbs.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');

// A project with one heavy specification and one light one, so a named lane resolves to both
// kinds and the read-only guarantee has a tree to leave untouched.
function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-resolve-'));
  const heavy = path.join(dir, 'specs', 'billing');
  mkdirSync(heavy, { recursive: true });
  writeFileSync(
    path.join(heavy, 'intent.md'),
    '---\nkind: heavy\nstatus: in-progress\nupdated: 2026-12-08\nrevision: 1\n---\n\n# Intent: billing\n',
  );
  const light = path.join(dir, 'specs', 'fix-redirect');
  mkdirSync(light, { recursive: true });
  writeFileSync(
    path.join(light, 'brief.md'),
    '---\nkind: light\ntype: bug\nstatus: approved\nupdated: 2026-12-08\n---\n\n# Brief: fix-redirect\n',
  );
  return dir;
}

function resolve(dir, args) {
  return runCli(['--dir', dir, 'resolve', ...args], { cwd: ROOT });
}

// Every file under `dir`, relative and sorted, so a command that writes anything is a visible diff.
function snapshot(dir) {
  const found = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name);
      const relative = path.relative(dir, absolute).split(path.sep).join('/');
      found.push(relative);
      if (entry.isDirectory()) {
        walk(absolute);
      }
    }
  };
  walk(dir);
  return found.sort();
}

cases("a resolved text prints one line with the lane it read (+2)", {
  "a resolved text prints one line with the lane it read": () => {
  const dir = project();
  try {
    const result = resolve(dir, ['write a spec for billing', '--slug', 'billing']);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, 'spec billing, heavy lane\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a resolved text without a lane prints the verb and the slug only": () => {
  const dir = project();
  try {
    const continue_ = resolve(dir, ['continue']);
    assert.equal(continue_.status, 0);
    assert.equal(continue_.stdout, 'go continue\n');

    const status = resolve(dir, ['where are we']);
    assert.equal(status.status, 0);
    assert.equal(status.stdout, 'status\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the derived slug is printed when no --slug is given": () => {
  const dir = project();
  try {
    const spec = resolve(dir, ['write a spec for billing']);
    assert.equal(spec.stdout, 'spec write-spec-billing, heavy lane\n');

    const fix = resolve(dir, ['fix a bug']);
    assert.equal(fix.stdout, 'fix fix-bug, light lane\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a named specification supplies the lane of a `go` or `review` (+2)", {
  "a named specification supplies the lane of a `go` or `review`": () => {
  const dir = project();
  try {
    assert.equal(resolve(dir, ['continue billing', '--slug', 'billing']).stdout, 'go billing, heavy lane\n');
    assert.equal(
      resolve(dir, ['review the spec', '--slug', 'fix-redirect']).stdout,
      'review fix-redirect, light lane\n',
    );
    // A slug no specification carries resolves the verb with no lane.
    assert.equal(resolve(dir, ['continue', '--slug', 'nothing-here']).stdout, 'go nothing-here\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a text that matches no row prints the verb list and one question, and exits 0": () => {
  const dir = project();
  try {
    const result = resolve(dir, ['a an the to every each becomes']);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /^speclevel <verb> <argument>\n {2}/);
    for (const command of verbCommands()) {
      assert.ok(result.stdout.includes(command), `the verb list omits ${command}`);
    }
    assert.match(result.stdout, /no verb matches/);
    assert.match(result.stdout, /\?|name one of/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the JSON object carries the contract's keys in order for a clean match": () => {
  const dir = project();
  try {
    const result = resolve(dir, ['write a spec for billing', '--slug', 'billing', '--json']);
    assert.equal(result.status, 0);
    const payload = JSON.parse(result.stdout);
    assert.deepEqual(Object.keys(payload), [
      'event', 'command', 'text', 'verb', 'slug', 'lane', 'line', 'matched', 'inferred', 'question', 'verbs', 'note',
    ]);
    assert.equal(payload.event, 'result');
    assert.equal(payload.command, 'resolve');
    assert.equal(payload.text, 'write a spec for billing');
    assert.equal(payload.verb, 'spec');
    assert.equal(payload.slug, 'billing');
    assert.equal(payload.lane, 'heavy');
    assert.equal(payload.line, 'spec billing, heavy lane');
    assert.equal(payload.matched, 'write a spec');
    assert.equal(payload.inferred, true);
    assert.equal(payload.question, null);
    assert.deepEqual(payload.verbs, []);
    assert.equal(payload.note, null, 'a stored phrase needs no note');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("the JSON object of a miss carries the verb list and one question (+2)", {
  "the JSON object of a miss carries the verb list and one question": () => {
  const dir = project();
  try {
    const result = resolve(dir, ['a an the to every each becomes', '--json']);
    assert.equal(result.status, 0);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.verb, null);
    assert.equal(payload.slug, null);
    assert.equal(payload.line, null);
    assert.equal(payload.question !== null, true);
    assert.deepEqual(payload.verbs, verbCommands());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a missing text is a usage error at exit 2 and writes nothing": () => {
  const dir = project();
  try {
    const before = snapshot(dir);
    const result = resolve(dir, []);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_USAGE: missing <text>/);
    assert.deepEqual(snapshot(dir), before, 'the refusal wrote a file');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the resolution creates nothing": () => {
  const dir = project();
  try {
    const before = snapshot(dir);
    for (const text of ['write a spec for billing', 'continue', 'where are we', 'a sentence no row carries']) {
      resolve(dir, [text]);
    }
    assert.deepEqual(snapshot(dir), before, 'resolve created or removed a file');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// The keyword rule at the command boundary: a wish no stored phrase carries is read for its first
// intent word, and the printed answer shows both the line and the word that picked it, so an agent
// can see the inference instead of guessing what happened.
cases("a wish no phrase carries prints the verb, the derived slug and the keyword that picked it (+2)", {
  "a wish no phrase carries prints the verb, the derived slug and the keyword that picked it": () => {
  const dir = project();
  try {
    const result = resolve(dir, ['fix the broken undo']);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, 'fix undo\nno stored phrase matched; the keyword "broken" picked fix\n');

    const payload = JSON.parse(resolve(dir, ['fix the broken undo', '--json']).stdout);
    assert.equal(payload.verb, 'fix');
    assert.equal(payload.slug, 'undo');
    assert.equal(payload.lane, null);
    assert.equal(payload.line, 'fix undo');
    assert.equal(payload.matched, 'broken');
    assert.equal(payload.question, null);
    assert.equal(payload.note, 'no stored phrase matched; the keyword "broken" picked fix');
    assert.equal(payload.inferred, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the keyword rule takes the earlier row when a text carries two intents": () => {
  const dir = project();
  try {
    const result = resolve(dir, ['add a fix for the bug']);
    assert.equal(result.status, 0);
    assert.match(result.stdout.split('\n')[0], /^fix [a-z0-9-]+$/);
    assert.match(result.stdout, /the keyword "bug" picked fix/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a text naming only filler keeps the verb list, the question and exit 0": () => {
  const dir = project();
  try {
    const result = resolve(dir, ['the a an to every each becomes']);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /no verb matches "the a an to every each becomes"/);
    const payload = JSON.parse(resolve(dir, ['the a an to every each becomes', '--json']).stdout);
    assert.equal(payload.verb, null);
    assert.equal(payload.note, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// The two measured requests of the flow/reliability unit at the boundary: a feature sentence resolves
// to `new` with an object slug, and a defect sentence still resolves to `fix`.
test('a feature request with no intent word prints new and an object slug', () => {
  const dir = project();
  try {
    assert.equal(
      resolve(dir, ['add a priority to every task']).stdout,
      'new priority-task\nno stored phrase matched; the keyword "add" picked new\n',
    );
    assert.equal(
      resolve(dir, ['Removing a task becomes undoable']).stdout,
      'new task-undoable\nno stored phrase matched; no defect word, so new\n',
    );
    assert.equal(resolve(dir, ['priority']).stdout.split('\n')[0], 'new priority');
    assert.match(resolve(dir, ['the export fails']).stdout, /^fix export\n/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The Russian bugfix request recorded by the owner: a defect request in free Russian form resolves
// to `fix`, never to `new` or the heavy route, and `--slug` overrides the derived subject.
test('a Russian bugfix request resolves to fix, accepts --slug, and whole-token negatives stay new', () => {
  const dir = project();
  try {
    const real = resolve(dir, ['нам нужно ставить спеку на багфикс описание бага']);
    assert.equal(real.status, 0);
    assert.equal(real.stderr, '');
    assert.equal(
      real.stdout,
      'fix описание\nno stored phrase matched; the keyword "багфикс" picked fix\n',
    );

    const slugged = resolve(dir, ['нам нужно ставить спеку на багфикс описание бага', '--slug', 'bug-description']);
    assert.equal(slugged.status, 0);
    assert.equal(
      slugged.stdout,
      'fix bug-description\nno stored phrase matched; the keyword "багфикс" picked fix\n',
    );

    const stored = resolve(dir, ['почини баг']);
    assert.equal(stored.stdout, 'fix почини-баг, light lane\n');

    const feature = resolve(dir, ['add a dashboard for reports']);
    assert.equal(feature.stdout, 'new dashboard-reports\nno stored phrase matched; the keyword "add" picked new\n');

    const negative = resolve(dir, ['ошибочный']);
    assert.equal(negative.stdout, 'new ошибочный\nno stored phrase matched; no defect word, so new\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
