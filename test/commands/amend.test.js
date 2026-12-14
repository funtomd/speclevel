// Proofs for `amend apply` (Requirements 39.1-39.5): one commit moves revision and `updated`,
// reopens every done task the amendment names, appends its new tasks in one new final wave whose
// graph agrees with `tasks.md`, and marks the amendment applied. Each refusal leaves the tree
// byte-for-byte untouched, and `--json` carries the contract's shape.
//
// Every case builds a throwaway git repository in an OS temp directory and spawns the real binary
// against it; nothing here touches the repository's own specification.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseGraph, checkGraph } from '../../src/checker/graph.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');
const SPEC = path.join('specs', 'demo');

function today() {
  return new Date().toISOString().slice(0, 10);
}

function git(cwd, args) {
  const result = spawnSync(
    'git',
    [
      '-c', 'user.name=Amend Test',
      '-c', 'user.email=amend@example.test',
      '-c', 'commit.gpgsign=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout;
}

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function writeSpec(dir, file, text) {
  write(dir, path.join(SPEC, file), text);
}

const INTENT = [
  '---',
  'status: in-progress',
  'branch: feature/demo',
  'updated: 2026-12-01',
  'revision: 3',
  '---',
  '',
  '# Intent: demo',
  '',
  'The body stays byte for byte as it was.',
  '',
].join('\n');

const TASKS = [
  '# Tasks: demo',
  '',
  '- [x] 7. Existing module',
  '  - Files: `src/existing.js`',
  '  - Outputs: `src/existing.js`',
  '  - Inputs: none',
  '  - _Type: backend_',
  '  - _Requirements: 1.1_',
  '  - _Tests: yes_',
  '',
  '- [ ] 8. Open module',
  '  - Files: `src/base.js`',
  '  - Outputs: `src/base.js`',
  '  - Inputs: `src/existing.js`',
  '  - _Type: backend_',
  '  - _Requirements: 1.1_',
  '  - _Tests: yes_',
  '',
  '## Task Dependency Graph',
  '',
  '```json',
  '{',
  '  "waves": [',
  '    { "id": 0, "tasks": ["7"], "dependsOn": [] },',
  '    { "id": 1, "tasks": ["8"], "dependsOn": [0] }',
  '  ],',
  '  "after": {}',
  '}',
  '```',
  '',
  '## Notes',
  '',
  'The waves above are read in order.',
  '',
].join('\n');

// An approved amendment: one fragment and two valid blocks under `## New tasks`. The numbers 20 and
// 21 are placeholders; the command must replace them with the next numbers of `tasks.md`.
const AMENDMENT = [
  '---',
  'status: approved',
  'revision: 3',
  'affects: 7',
  'evidence: test/demo.test.js:12',
  '---',
  '',
  '# Amendment 001-demo',
  '',
  '## Fragments',
  '',
  '### `contracts/example.md`',
  '',
  'before:',
  '',
  '```markdown',
  'old text',
  '```',
  '',
  'after:',
  '',
  '```markdown',
  'new text',
  '```',
  '',
  '## New tasks',
  '',
  '- [ ] 20. Add the first new module',
  '  - Files: `src/one.js`',
  '  - Outputs: `src/one.js`',
  '  - Inputs: `src/existing.js`',
  '  - _Type: backend_',
  '  - _Requirements: 1.1_',
  '  - _Tests: yes_',
  '',
  '- [ ] 21. Add the second new module',
  '  - Files: `src/two.js`',
  '  - Outputs: `src/two.js`',
  '  - Inputs: `src/one.js`',
  '  - _Type: backend_',
  '  - _Requirements: 1.1_',
  '  - _Tests: yes_',
  '',
].join('\n');

function amendment(status = 'approved') {
  return AMENDMENT.replace('status: approved', `status: ${status}`);
}

function repository() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-amend-'));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'user.name', 'Amend Test']);
  git(dir, ['config', 'user.email', 'amend@example.test']);
  git(dir, ['config', 'commit.gpgsign', 'false']);

  writeSpec(dir, 'intent.md', INTENT);
  writeSpec(dir, 'architecture.md', '# Architecture\n');
  writeSpec(dir, 'tasks.md', TASKS);
  writeSpec(dir, path.join('amendments', '001-demo.md'), AMENDMENT);
  write(dir, path.join('evidence', '7.json'), '{"task":"7"}\n');
  write(dir, 'README.md', '# Demo\n');

  git(dir, ['add', '-A']);
  git(dir, ['commit', '-qm', 'base']);
  return dir;
}

function cli(dir, args) {
  return runCli([...args, '--dir', dir], { cwd: dir });
}

function read(dir, ...parts) {
  return readFileSync(path.join(dir, ...parts), 'utf8');
}

function commitCount(dir) {
  return Number(git(dir, ['rev-list', '--count', 'HEAD']).trim());
}

// The repository-relative paths the commit at HEAD carries, sorted.
function commitPaths(dir) {
  return git(dir, ['show', '--name-only', '--format=', 'HEAD'])
    .trim()
    .split('\n')
    .sort();
}

// Everything a reader can see, `.git/` excluded: the whole tree, so "untouched" is a byte comparison
// and not a spot check.
function snapshot(dir) {
  const files = {};
  const walk = (relative) => {
    for (const entry of readdirSync(path.join(dir, relative), { withFileTypes: true })) {
      if (entry.name === '.git') {
        continue;
      }
      const next = relative === '' ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(next);
      } else {
        files[next] = readFileSync(path.join(dir, next), 'utf8');
      }
    }
  };
  walk('');
  return files;
}

function bodyOf(text) {
  const lines = text.split('\n');
  if (lines[0] !== '---') {
    return text;
  }
  const end = lines.indexOf('---', 1);
  return lines.slice(end + 1).join('\n');
}

function inRepository(body) {
  const dir = repository();
  try {
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

cases("amend apply moves revision and updated, reopens the done task and appends the new wave (+2)", {
  "amend apply moves revision and updated, reopens the done task and appends the new wave": () => {
  inRepository((dir) => {
    const before = commitCount(dir);
    const intentBefore = read(dir, SPEC, 'intent.md');
    const tasksBefore = read(dir, SPEC, 'tasks.md');

    const result = cli(dir, ['amend', 'apply', 'demo', '001']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, 'amend apply demo 001: revision 3 -> 4, reopened 1, added 2\n');

    assert.equal(commitCount(dir), before + 1, 'exactly one commit carries the change');
    assert.deepEqual(commitPaths(dir), [
      'specs/demo/amendments/001-demo.md',
      'specs/demo/intent.md',
      'specs/demo/tasks.md',
    ]);

    const intent = read(dir, SPEC, 'intent.md');
    assert.match(intent, /^revision: 4$/m);
    assert.match(intent, new RegExp(`^updated: ${today()}$`, 'm'));
    assert.equal(bodyOf(intent), bodyOf(intentBefore), 'every byte outside the block is unchanged');

    const tasks = read(dir, SPEC, 'tasks.md');
    assert.match(tasks, /^- \[ \] 7\. Existing module <!-- reopened-by: 001 -->$/m);
    assert.ok(!/^- \[x\] 7\./m.test(tasks), 'the done task is open again');
    assert.ok(tasks.includes('- [ ] 8. Open module\n'), 'the open task is untouched');
    assert.ok(existsSync(path.join(dir, 'evidence', '7.json')), 'the evidence file stays where it is');

    assert.match(tasks, /^- \[ \] 9\. Add the first new module$/m);
    assert.match(tasks, /^- \[ \] 10\. Add the second new module$/m);
    assert.ok(!tasks.includes(' 20. '), 'the placeholder numbers are gone');
    assert.ok(tasks.indexOf('- [ ] 10.') < tasks.indexOf('## Task Dependency Graph'), 'blocks precede the graph');

    const graph = parseGraph(tasks);
    assert.equal(graph.error, null);
    assert.equal(graph.waves.length, 3);
    assert.equal(graph.waves[2].id, 2);
    assert.deepEqual(graph.waves[2].tasks, ['9', '10']);
    assert.deepEqual(graph.waves[2].dependsOn, [1]);

    const findings = checkGraph({ text: tasks }).filter((finding) => finding.code.startsWith('GRAPH_'));
    assert.deepEqual(findings, [], JSON.stringify(findings));

    // The graph agrees with the blocks as they were written.
    assert.ok(tasksBefore.indexOf('- [ ] 8.') < tasks.indexOf('- [ ] 9.'));

    assert.match(read(dir, SPEC, 'amendments', '001-demo.md'), /^status: applied$/m);
  });
},
  "amend apply prints the contract payload with --json and only it": () => {
  inRepository((dir) => {
    const result = cli(dir, ['amend', 'apply', 'demo', '001', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trimEnd().split('\n').length, 1, 'the result is one line');
    assert.deepEqual(JSON.parse(result.stdout), {
      event: 'result',
      command: 'amend',
      spec: 'demo',
      revision: { from: 3, to: 4 },
      reopened: [7],
      added: [9, 10],
    });
  });
},
  "amend apply commits only the tracked subset and leaves an untracked path out": () => {
  inRepository((dir) => {
    // 005 exists on disk but was never added, so the index holds two of the three files.
    writeSpec(dir, path.join('amendments', '005-some.md'), AMENDMENT);
    const before = commitCount(dir);

    const result = cli(dir, ['amend', 'apply', 'demo', '005']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.equal(commitCount(dir), before + 1, 'exactly one commit carries the change');
    assert.deepEqual(commitPaths(dir), ['specs/demo/intent.md', 'specs/demo/tasks.md']);
    assert.equal(git(dir, ['ls-files', '--', 'specs/demo/amendments/005-some.md']), '');
    assert.match(read(dir, SPEC, 'amendments', '005-some.md'), /^status: applied$/m);
  });
},
});



cases("amend apply with nothing tracked writes the tree, makes no commit and prints one notice (+2)", {
  "amend apply with nothing tracked writes the tree, makes no commit and prints one notice": () => {
  inRepository((dir) => {
    git(dir, ['rm', '-r', '-q', '--cached', '--', SPEC]);
    const commits = commitCount(dir);

    const result = cli(dir, ['amend', 'apply', 'demo', '001']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'amend apply demo 001: revision 3 -> 4, reopened 1, added 2\n');
    assert.equal(
      result.stderr,
      'amend apply demo 001: applied, no commit (none of the three files is tracked)\n',
    );
    assert.equal(commitCount(dir), commits, 'no commit is made');

    assert.match(read(dir, SPEC, 'intent.md'), /^revision: 4$/m);
    assert.match(read(dir, SPEC, 'tasks.md'), /^- \[ \] 9\. Add the first new module$/m);
    assert.match(read(dir, SPEC, 'amendments', '001-demo.md'), /^status: applied$/m);
  });
},
  "a second run is E_AMEND_APPLIED and a draft is E_AMEND_NOT_APPROVED": () => {
  inRepository((dir) => {
    assert.equal(cli(dir, ['amend', 'apply', 'demo', '001']).status, 0);

    const applied = cli(dir, ['amend', 'apply', 'demo', '001']);
    assert.equal(applied.status, 1);
    assert.equal(applied.stdout, '');
    assert.match(applied.stderr, /^E_AMEND_APPLIED: /);

    writeSpec(dir, path.join('amendments', '002-draft.md'), amendment('draft'));
    const draft = cli(dir, ['amend', 'apply', 'demo', '002']);
    assert.equal(draft.status, 1);
    assert.equal(draft.stdout, '');
    assert.match(draft.stderr, /^E_AMEND_NOT_APPROVED: /);
  });
},
  "a missing amendment number is E_AMEND_NOT_FOUND exit 2": () => {
  inRepository((dir) => {
    const result = cli(dir, ['amend', 'apply', 'demo', '999']);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_AMEND_NOT_FOUND: /);
  });
},
});



cases("a new-task block without Outputs: is E_AMEND_BAD_TASKS and leaves the tree untouched (+2)", {
  "a new-task block without Outputs: is E_AMEND_BAD_TASKS and leaves the tree untouched": () => {
  inRepository((dir) => {
    writeSpec(
      dir,
      path.join('amendments', '003-no-outputs.md'),
      amendment().replace('  - Outputs: `src/one.js`\n', ''),
    );
    const before = snapshot(dir);
    const commits = commitCount(dir);

    const result = cli(dir, ['amend', 'apply', 'demo', '003']);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_AMEND_BAD_TASKS: /);
    assert.deepEqual(snapshot(dir), before);
    assert.equal(commitCount(dir), commits);
  });
},
  "a new-task block that repeats an existing output is E_AMEND_BAD_TASKS and writes nothing": () => {
  inRepository((dir) => {
    writeSpec(
      dir,
      path.join('amendments', '004-dup.md'),
      amendment()
        .replace('  - Outputs: `src/one.js`', '  - Outputs: `src/base.js`'),
    );
    const before = snapshot(dir);
    const commits = commitCount(dir);

    const result = cli(dir, ['amend', 'apply', 'demo', '004']);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_AMEND_BAD_TASKS: /);
    assert.deepEqual(snapshot(dir), before);
    assert.equal(commitCount(dir), commits);
  });
},
  "a form other than apply is a usage error": () => {
  inRepository((dir) => {
    for (const args of [
      ['amend', 'demo', '001'],
      ['amend', 'apply'],
      ['amend', 'apply', 'demo'],
    ]) {
      const result = cli(dir, args);
      assert.equal(result.status, 2, args.join(' '));
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^E_USAGE: /, args.join(' '));
    }
  });
},
});
