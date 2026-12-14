// `done` records the work a task delivered, and `init`'s scaffolding is not work.
//
// Measured on a bench task that touched three files: `evidence/1.json` listed 39 paths — the three
// agent kits, `.speclevel/`, both instruction files, `principles.md` and the rest — because `done`
// takes every untracked path since the claim commit, and `init` writes its files after that commit.
// The install record names what the run planned, so the record is what `done` leaves out. A path a
// task genuinely modified that the install also names stays the specification's: the whole list is
// excluded, with no exception.
//
// Every case works in its own temporary git repository, spawns the real binary against it, and
// removes the directory afterwards.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { read as readEvidence } from '../../src/evidence.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');
const RECORD = '.speclevel/install.json';

const TASKS = ['# Tasks: demo', '', '- [ ] 1. First task', ''].join('\n');

// A fixed identity keeps a machine without a global git identity working.
const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Test Owner',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test Owner',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function cli(dir, args) {
  const result = runCli([...args, '--dir', dir], {
    cwd: dir,
    env: { ...process.env, ...GIT_ENV, SPECLEVEL_OWNER: '' },
  });
  assert.equal(result.error, undefined, String(result.error));
  return result;
}

function evidence(dir, task) {
  return JSON.parse(readFileSync(path.join(dir, 'specs', 'demo', 'evidence', `${task}.json`), 'utf8'));
}

// A project with a specification and an empty history, before any install.
function withProject(body) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-scaffolding-'));
  try {
    git(dir, ['init', '-q']);
    git(dir, ['config', 'core.autocrlf', 'false']);
    git(dir, ['config', 'commit.gpgsign', 'false']);
    mkdirSync(path.join(dir, 'specs', 'demo'), { recursive: true });
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), TASKS);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'initial']);
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The install runs first and commits nothing, so every file it wrote is untracked at `done` time —
// the bench's arrangement. `--agent all` writes all three kits, which is the 39-path case without
// depending on what this machine happens to have installed.
function installScaffolding(dir) {
  const installed = cli(dir, ['init', '--agent', 'all']);
  assert.equal(installed.status, 0, installed.stderr);
  return JSON.parse(readFileSync(path.join(dir, RECORD), 'utf8'));
}

function deliverOneFile(dir) {
  assert.equal(cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1']).status, 0);
  mkdirSync(path.join(dir, 'src'));
  writeFileSync(path.join(dir, 'src', 'demo.js'), 'export const demo = 1;\n');
  const done = cli(dir, ['done', 'demo', '1']);
  assert.equal(done.status, 0, done.stderr);
}

cases("done records the one file a task wrote, not the scaffolding init left untracked (+2)", {
  "done records the one file a task wrote, not the scaffolding init left untracked": () => {
  withProject((dir) => {
    const record = installScaffolding(dir);
    assert.ok(record.paths.includes('principles.md'), 'the record names the rule set it wrote');
    assert.ok(record.paths.includes(RECORD), 'the record names itself');
    assert.ok(record.paths.includes('.opencode/skills/speclevel/SKILL.md'), 'the record names a kit file');

    deliverOneFile(dir);

    assert.deepEqual(evidence(dir, '1').files, ['src/demo.js']);
  });
},
  "a path in the manifest the task also modified stays the specification's": () => {
  withProject((dir) => {
    installScaffolding(dir);
    assert.equal(cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1']).status, 0);
    // The task edits the rule set and writes its own file: only the file is the task's.
    writeFileSync(path.join(dir, 'principles.md'), '# Principles\n\nOurs now.\n');
    mkdirSync(path.join(dir, 'src'));
    writeFileSync(path.join(dir, 'src', 'demo.js'), 'export const demo = 1;\n');
    assert.equal(cli(dir, ['done', 'demo', '1']).status, 0);

    assert.deepEqual(evidence(dir, '1').files, ['src/demo.js']);
  });
},
  "an unknown entry in the manifest is ignored, never fatal": () => {
  withProject((dir) => {
    const record = installScaffolding(dir);
    // A record written by a release that planned a path this project does not carry.
    writeFileSync(
      path.join(dir, RECORD),
      `${JSON.stringify({ ...record, paths: [...record.paths, 'src/ghost.js'] }, null, 2)}\n`,
    );

    deliverOneFile(dir);

    assert.deepEqual(evidence(dir, '1').files, ['src/demo.js'], 'the task\'s own file is still recorded');
  });
},
});



cases("a project with no install record keeps today's behaviour and lists the untracked paths (+1)", {
  "a project with no install record keeps today's behaviour and lists the untracked paths": () => {
  withProject((dir) => {
    assert.equal(cli(dir, ['claim', 'demo', '1', '--owner', 'agent-1']).status, 0);
    mkdirSync(path.join(dir, 'src'));
    writeFileSync(path.join(dir, 'src', 'demo.js'), 'export const demo = 1;\n');
    writeFileSync(path.join(dir, 'notes.md'), 'scratch\n');
    assert.equal(cli(dir, ['done', 'demo', '1']).status, 0);

    // Nothing is filtered: the run history beside the specification is untracked too, because this
    // project never ran `init` and so never received its ignore block.
    assert.deepEqual(evidence(dir, '1').files, ['.speclevel/history.jsonl', 'notes.md', 'src/demo.js']);
  });
},
  "an evidence record written before the change still reads": () => {
  // The change is which paths `done` writes, not the record's shape: a file that already lists the
  // scaffolding is read back byte for byte.
  withProject((dir) => {
    installScaffolding(dir);
    deliverOneFile(dir);
    const file = path.join(dir, 'specs', 'demo', 'evidence', '1.json');
    const older = { ...evidence(dir, '1'), files: ['.opencode/skills/speclevel/SKILL.md', 'src/demo.js'] };
    writeFileSync(file, `${JSON.stringify(older, null, 2)}\n`);

    assert.deepEqual(readEvidence(path.join(dir, 'specs', 'demo'), '1').files, older.files);
  });
},
});
