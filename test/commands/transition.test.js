// The transition commands on a temporary project (Requirements 18.1-18.8, 19.3-19.5).
//
// The command is driven directly, with an `out` sink, so the result line and the
// `CliError` it raises are observed without a child process; three cases also run
// the installed binary to prove the boundary prints and exits as the error table
// says. `ship --branch` runs in a fresh git repository, because that form
// resolves a ref.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { run } from '../../src/commands/transition.js';
import { CliError } from '../../src/exit.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');

const PRINCIPLES = `# Principles

1. **Visible behaviour** - a criterion states what a caller observes.
   Check: review Does the criterion name an observable effect?

2. **Announced steps** - a blocking step announces itself.
   Check: review Does the step print its start?

3. **Stated conditions** - every code names its condition.
   Check: review Does the code carry a condition?

4. **One root** - a specification lives in the specification root.
   Check: review Does the artifact live outside the root?

5. **One language** - the repository is written in English.
   Check: review Is the artifact in English?
`;

const INTENT_BODY = `# Intent: demo

## Scope

One visible behaviour behind one command.

## Non-Goals

Nothing beyond that behaviour.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).
2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: test/demo.test.js).
`;

const ARCHITECTURE = `# Architecture: demo

## Components

One command module.

## Data Model

No stored data.

## Error Model

One error code.

## CLI Surface

One command.

## Testing

The demo test.

The command is specified in \`contracts/core.md\`.
`;

const CONTRACT = `# Contract: core

## Interface

One command that prints an answer.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| \`input\` | string | The text to answer |

## Outputs

The answer as one line.

## Errors

| Code | Condition |
| --- | --- |
| \`E_EMPTY\` | The input is empty |
`;

const GRILL = `# Grill: demo

### Q1. What is printed?

**Answer.** The answer line.
**Change.** The command prints one line.

### Q2. What happens on empty input?

**Answer.** The empty-input code is printed.
**Change.** The error table gained the code.

### Q3. Where does the contract live?

**Answer.** Under the contracts directory.
**Change.** The architecture names the path.
`;

const GRAPH = `## Task Dependency Graph

\`\`\`json
{"waves":[{"id":1,"tasks":[1]}]}
\`\`\`
`;

function tasks(marker) {
  return `# Tasks: demo

- [${marker}] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - The command prints the answer or the empty-input error.
  - _Type: backend_
  - _Requirements: 1.1, 1.2_
  - _Tests: yes_

${GRAPH}`;
}

function intent(status, overrides = {}) {
  const fields = {
    status,
    branch: '',
    started: '',
    shipped: '',
    archived: '',
    updated: '2026-12-06',
    revision: 1,
    ...overrides,
  };
  const lines = ['---'];
  for (const [key, value] of Object.entries(fields)) {
    lines.push(value === '' ? `${key}:` : `${key}: ${value}`);
  }
  lines.push('---', '');
  return `${lines.join('\n')}${INTENT_BODY}`;
}

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

// A project with one specification whose `intent.md` and `tasks.md` are written;
// the other artifacts are present only where a case needs a clean check.
function project(status, overrides = {}, options = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-transition-'));
  write(dir, 'specs/demo/intent.md', intent(status, overrides));
  write(dir, 'specs/demo/tasks.md', tasks(options.marker ?? ' '));
  if (options.clean === true) {
    write(dir, 'principles.md', PRINCIPLES);
    write(dir, 'specs/demo/architecture.md', ARCHITECTURE);
    write(dir, 'specs/demo/contracts/core.md', CONTRACT);
    write(dir, 'specs/demo/grill.md', GRILL);
  }
  return dir;
}

function read(dir, file) {
  return readFileSync(path.join(dir, file), 'utf8');
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function command(dir, name, argv, json = false) {
  const sink = capture();
  const code = await run(name, argv, { dir, json, out: sink.out });
  return { code, lines: sink.lines, stdout: sink.lines.join('') };
}

function git(cwd, args) {
  const result = spawnSync(
    'git',
    ['-c', 'user.name=Transition Test', '-c', 'user.email=transition@example.test',
      '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout;
}

// The installed binary, so a printed error line and an exit status are observed
// rather than reconstructed.
function binary(dir, args, env = {}) {
  return spawnSync(process.execPath, [CLI, ...args, '--dir', dir], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
}

test('status moves one state forward and prints the arrow line', async () => {
  const dir = project('grilled');
  try {
    const { code, stdout } = await command(dir, 'status', ['demo', 'approved']);
    assert.equal(code, 0);
    assert.equal(stdout, 'demo: grilled -> approved\n');
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: approved$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('status draft on a draft specification is an unchanged no-op', async () => {
  const dir = project('draft');
  try {
    const before = read(dir, 'specs/demo/intent.md');
    const { code, stdout } = await command(dir, 'status', ['demo', 'draft']);
    assert.equal(code, 0);
    assert.equal(stdout, 'demo: draft -> draft\n');
    assert.equal(read(dir, 'specs/demo/intent.md'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('start records the branch and the started date', async () => {
  const dir = project('approved');
  try {
    const { code, stdout } = await command(dir, 'start', ['demo', '--branch', 'feature/store']);
    assert.equal(code, 0);
    assert.equal(stdout, 'demo: approved -> in-progress\n');
    const text = read(dir, 'specs/demo/intent.md');
    assert.match(text, /^status: in-progress$/m);
    assert.match(text, /^branch: feature\/store$/m);
    assert.match(text, /^started: \d{4}-\d{2}-\d{2}$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ship --commit records the sha', async () => {
  const dir = project('in-progress', { branch: 'feature/store' });
  try {
    const { code, stdout } = await command(dir, 'ship', ['demo', '--commit', 'abcdef1']);
    assert.equal(code, 0);
    assert.equal(stdout, 'demo: in-progress -> shipped\n');
    assert.match(read(dir, 'specs/demo/intent.md'), /^shipped: abcdef1$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ship --branch resolves the ref to a sha in a git repository', async () => {
  const dir = project('in-progress', { branch: 'feature/store' });
  try {
    git(dir, ['init', '-q']);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-qm', 'base']);
    const head = git(dir, ['rev-parse', 'HEAD']).trim();

    const { code, stdout } = await command(dir, 'ship', ['demo', '--branch', 'HEAD']);
    assert.equal(code, 0);
    assert.equal(stdout, 'demo: in-progress -> shipped\n');
    assert.match(read(dir, 'specs/demo/intent.md'), new RegExp(`^shipped: ${head}$`, 'm'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ship --branch with an unresolvable ref is E_GIT and leaves intent.md unchanged', () => {
  const dir = project('in-progress', { branch: 'feature/store' });
  try {
    git(dir, ['init', '-q']);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-qm', 'base']);
    const before = readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'));

    const result = binary(dir, ['ship', 'demo', '--branch', 'refs/heads/does-not-exist']);

    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_GIT: /);
    assert.deepEqual(readFileSync(path.join(dir, 'specs', 'demo', 'intent.md')), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ship --branch outside a git repository is E_GIT and leaves intent.md unchanged', () => {
  const dir = project('in-progress', { branch: 'feature/store' });
  try {
    const before = readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'));

    // The directory is not a repository, and the ceiling keeps git from finding one
    // above it, so "git is unavailable" holds on every machine.
    const result = binary(dir, ['ship', 'demo', '--branch', 'main'], { GIT_CEILING_DIRECTORIES: dir });

    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_GIT: /);
    assert.deepEqual(readFileSync(path.join(dir, 'specs', 'demo', 'intent.md')), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--json prints the one result payload', async () => {
  const dir = project('grilled');
  try {
    const { lines } = await command(dir, 'status', ['demo', 'approved'], true);
    assert.deepEqual(JSON.parse(lines[lines.length - 1]), {
      event: 'result',
      command: 'status',
      name: 'demo',
      from: 'grilled',
      to: 'approved',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an unknown specification is E_SPEC_NOT_FOUND and exits 2', async () => {
  const dir = project('grilled');
  try {
    await assert.rejects(command(dir, 'status', ['missing', 'approved']), (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.code, 'E_SPEC_NOT_FOUND');
      assert.equal(error.exit, 2);
      return true;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('start without --branch is E_NO_BRANCH and exits 2', async () => {
  const dir = project('approved');
  try {
    await assert.rejects(command(dir, 'start', ['demo']), (error) => {
      assert.equal(error.code, 'E_NO_BRANCH');
      assert.equal(error.exit, 2);
      return true;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a backward status is E_TRANSITION and exits 1 without touching the file', async () => {
  const dir = project('approved');
  try {
    const before = read(dir, 'specs/demo/intent.md');
    await assert.rejects(command(dir, 'status', ['demo', 'grilled']), (error) => {
      assert.equal(error.code, 'E_TRANSITION');
      assert.equal(error.exit, 1);
      return true;
    });
    assert.equal(read(dir, 'specs/demo/intent.md'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ship without a commit and without a branch is E_USAGE', async () => {
  const dir = project('in-progress', { branch: 'feature/store' });
  try {
    await assert.rejects(command(dir, 'ship', ['demo']), (error) => {
      assert.equal(error.code, 'E_USAGE');
      assert.equal(error.exit, 2);
      return true;
    });
    await assert.rejects(
      command(dir, 'ship', ['demo', '--commit', 'abcdef1', '--branch', 'HEAD']),
      (error) => {
        assert.equal(error.code, 'E_USAGE');
        assert.equal(error.exit, 2);
        return true;
      },
    );
    await assert.rejects(command(dir, 'ship', ['demo', '--commit', 'not-a-sha']), (error) => {
      assert.equal(error.code, 'E_BAD_COMMIT');
      assert.equal(error.exit, 2);
      return true;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ship refuses while an amendment is open', async () => {
  const dir = project('in-progress', { branch: 'feature/store' });
  try {
    write(dir, 'specs/demo/amendments/001-open.md', `---
status: draft
revision: 1
affects: 1.1
evidence: \`test/demo.test.js\`
---

# Amendment: open
`);
    await assert.rejects(command(dir, 'ship', ['demo', '--commit', 'abcdef1']), (error) => {
      assert.equal(error.code, 'E_AMEND_OPEN');
      assert.equal(error.exit, 1);
      return true;
    });
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('status archived is E_ARCHIVE_BLOCKED while a task is open', async () => {
  const dir = project('shipped', { branch: 'feature/store', shipped: 'abcdef1' }, { marker: ' ' });
  try {
    const before = read(dir, 'specs/demo/intent.md');
    await assert.rejects(command(dir, 'status', ['demo', 'archived']), (error) => {
      assert.equal(error.code, 'E_ARCHIVE_BLOCKED');
      assert.equal(error.exit, 1);
      return true;
    });
    assert.equal(read(dir, 'specs/demo/intent.md'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('status archived writes the date when the specification is clean', async () => {
  const dir = project('shipped', { branch: 'feature/store', shipped: 'abcdef1' }, { marker: 'x', clean: true });
  try {
    const { code, stdout } = await command(dir, 'status', ['demo', 'archived']);
    assert.equal(code, 0);
    assert.equal(stdout, 'demo: shipped -> archived\n');
    const text = read(dir, 'specs/demo/intent.md');
    assert.match(text, /^status: archived$/m);
    assert.match(text, /^archived: \d{4}-\d{2}-\d{2}$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('archive is the verb form: it writes the date with no state argument', async () => {
  const dir = project('shipped', { branch: 'feature/store', shipped: 'abcdef1' }, { marker: 'x', clean: true });
  try {
    const { code, stdout } = await command(dir, 'archive', ['demo']);
    assert.equal(code, 0);
    assert.equal(stdout, 'demo: shipped -> archived\n');
    const text = read(dir, 'specs/demo/intent.md');
    assert.match(text, /^status: archived$/m);
    assert.match(text, /^archived: \d{4}-\d{2}-\d{2}$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('archive refuses an open task with E_ARCHIVE_BLOCKED and writes nothing', async () => {
  const dir = project('shipped', { branch: 'feature/store', shipped: 'abcdef1' }, { marker: ' ' });
  try {
    const before = read(dir, 'specs/demo/intent.md');
    await assert.rejects(command(dir, 'archive', ['demo']), (error) => {
      assert.equal(error.code, 'E_ARCHIVE_BLOCKED');
      return true;
    });
    assert.equal(read(dir, 'specs/demo/intent.md'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the installed binary prints the refusal and exits with its code', () => {
  const dir = project('grilled');
  try {
    const missing = spawnSync(process.execPath, [CLI, 'status', 'missing', 'approved', '--dir', dir], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(missing.status, 2);
    assert.equal(missing.stdout, '');
    assert.match(missing.stderr, /^E_SPEC_NOT_FOUND: /);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The light lane: the brief is the primary artifact, so every transition rewrites
// its frontmatter and leaves the body — the bytes below the closing `---` —
// untouched. `BRIEF_BODY` is that constant, and each case compares the file with
// it after the move.
function briefBody(state, owner) {
  const suffix = owner === null ? '' : ` <!-- owner: ${owner} -->`;
  return `# Brief: keep the query string across a redirect

State: ${state}${suffix}

## Behaviour

A request to a moved page keeps its query string after the redirect.

## Acceptance

1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry the same query string (check: \`test/link.test.js\`).

## Out of Scope

- Redirects between hosts.

## Verification

\`\`\`bash
npm test
\`\`\`
`;
}

function brief(status, options = {}) {
  const fields = {
    kind: 'light',
    type: 'change',
    status,
    branch: options.branch ?? '',
    started: options.started ?? '',
    shipped: options.shipped ?? '',
    updated: '2026-12-08',
    verdict: '',
    reviewed: '',
    blockers: options.blockers ?? '',
  };
  const lines = ['---'];
  for (const [key, value] of Object.entries(fields)) {
    lines.push(value === '' ? `${key}:` : `${key}: ${value}`);
  }
  lines.push('---', '');
  return `${lines.join('\n')}${briefBody(options.state ?? 'open', options.owner ?? null)}`;
}

// The light lane carries a plan too: the archive guard reads its markers, so every light fixture
// writes one. The default plan is one manual task, which is closed without an evidence record and
// leaves the plan's summary at `done`; a case that needs an open or claimed step passes its own.
const LIGHT_PLAN = `# Tasks: demo

- [ ] 1. [M] Ship the redirect
  - Files: \`src/link.js\`
  - Outputs: \`src/link.js\`
  - Inputs: none
  - _Type: docs_
  - _Requirements: 1.1_
  - _Tests: no_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]}]}
\`\`\`
`;

const CLAIMED_PLAN = `# Tasks: demo

- [~] 1. Keep the query string <!-- owner: agent-1 -->
  - Files: \`src/link.js\`
  - Outputs: \`src/link.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]}]}
\`\`\`
`;

function lightProject(status, options = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-transition-'));
  write(dir, 'specs/demo/brief.md', brief(status, options));
  write(dir, 'specs/demo/tasks.md', options.tasks ?? LIGHT_PLAN);
  write(dir, 'specs/demo/grill.md', '# Grill: demo\n');
  return dir;
}

// The body of a file: everything after the closing frontmatter line. A
// transition owns fields of the block alone, so this is the byte comparison the
// contract asks for.
function bodyOf(text) {
  const lines = text.split('\n');
  const close = lines.indexOf('---', 1);
  return lines.slice(close + 1).join('\n');
}

test('status moves a light brief and leaves its body byte-identical', async () => {
  const dir = lightProject('grilled');
  try {
    const before = read(dir, 'specs/demo/brief.md');
    const { code, stdout } = await command(dir, 'status', ['demo', 'approved']);

    assert.equal(code, 0);
    assert.equal(stdout, 'demo: grilled -> approved\n');
    const after = read(dir, 'specs/demo/brief.md');
    assert.match(after, /^status: approved$/m);
    assert.match(after, /^State: open$/m);
    assert.equal(bodyOf(after), bodyOf(before), 'the body is unchanged byte for byte');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('start records the branch and the started date in a light brief', async () => {
  const dir = lightProject('approved');
  try {
    const before = read(dir, 'specs/demo/brief.md');
    const { code, stdout } = await command(dir, 'start', ['demo', '--branch', 'feature/store']);

    assert.equal(code, 0);
    assert.equal(stdout, 'demo: approved -> in-progress\n');
    const after = read(dir, 'specs/demo/brief.md');
    assert.match(after, /^status: in-progress$/m);
    assert.match(after, /^branch: feature\/store$/m);
    assert.match(after, /^started: \d{4}-\d{2}-\d{2}$/m);
    assert.equal(bodyOf(after), bodyOf(before), 'the body is unchanged byte for byte');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ship --commit records the sha in a light brief', async () => {
  const dir = lightProject('in-progress', { branch: 'feature/store' });
  try {
    const before = read(dir, 'specs/demo/brief.md');
    const { code, stdout } = await command(dir, 'ship', ['demo', '--commit', 'abcdef1']);

    assert.equal(code, 0);
    assert.equal(stdout, 'demo: in-progress -> shipped\n');
    const after = read(dir, 'specs/demo/brief.md');
    assert.match(after, /^status: shipped$/m);
    assert.match(after, /^shipped: abcdef1$/m);
    assert.equal(bodyOf(after), bodyOf(before), 'the body is unchanged byte for byte');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('status archived writes its date in a light brief whose State line is done', async () => {
  const dir = lightProject('shipped', { branch: 'feature/store', shipped: 'abcdef1', state: 'done' });
  try {
    const before = read(dir, 'specs/demo/brief.md');
    const { code, stdout } = await command(dir, 'status', ['demo', 'archived']);

    assert.equal(code, 0);
    assert.equal(stdout, 'demo: shipped -> archived\n');
    const after = read(dir, 'specs/demo/brief.md');
    assert.match(after, /^status: archived$/m);
    assert.match(after, /^archived: \d{4}-\d{2}-\d{2}$/m);
    assert.equal(bodyOf(after), bodyOf(before), 'the body is unchanged byte for byte');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('archive refuses a light brief whose plan holds a claimed task', async () => {
  const dir = lightProject('shipped', {
    branch: 'feature/store',
    shipped: 'abcdef1',
    state: 'claimed',
    owner: 'agent-1',
    tasks: CLAIMED_PLAN,
  });
  try {
    const before = read(dir, 'specs/demo/brief.md');
    await assert.rejects(command(dir, 'status', ['demo', 'archived']), (error) => {
      assert.equal(error.code, 'E_ARCHIVE_BLOCKED');
      assert.equal(error.exit, 1);
      return true;
    });
    assert.equal(read(dir, 'specs/demo/brief.md'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
