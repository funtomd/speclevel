// The transition commands on a temporary project (Requirements 18.1-18.8, 19.3-19.5).
//
// The command is driven directly, with an `out` sink, so the result line and the
// `CliError` it raises are observed without a child process; three cases also run
// the installed binary to prove the boundary prints and exits as the error table
// says. `ship --branch` runs in a fresh git repository, because that form
// resolves a ref.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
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

// The states at or after `approved` carry the attestation fields the lifecycle checker requires;
// a start on them runs the in-process check, so a fixture without those fields is red.
const ATTESTED = new Set(['approved', 'in-progress', 'done', 'shipped', 'archived']);

// The review round every fixture carries: an approval is earned by it (contracts/lifecycle.md,
// "The review lock"), so a fixture that could not be approved would test the lock instead of the
// transition it names. The `verdict` field below is the same reviewed fact; the heading carries the
// date and the agent, so the round adds no finding.
const REVIEW = `# Review: demo

## Round 1 \u2014 2026-12-06 \u2014 spec-review

- agent: spec-review
- model: test
- date: 2026-12-06
- kind: text
- verdict: APPROVED

**Verdict: APPROVED** \u00b7 0 blockers
`;

function intent(status, overrides = {}) {
  const fields = {
    status,
    branch: '',
    started: '',
    shipped: '',
    archived: '',
    updated: '2026-12-06',
    revision: 1,
    verdict: 'APPROVED',
    reviewed: '2026-12-06',
    blockers: 0,
    'stage-intent': 'agent',
    'stage-requirements': 'human',
    'stage-clarify': 'agent',
    'stage-design': 'agent',
    'stage-contracts': 'agent',
    'stage-tasks': 'agent',
    ...(ATTESTED.has(status) ? { agreed_by: 'test', agreed_at: '2026-12-06' } : {}),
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

// A project with one specification whose `intent.md` and `tasks.md` are written. The four other
// artifacts are always present: `start` runs the in-process check, so a fixture that skipped them
// would refuse every start with `R_CHECK` instead of exercising the transition.
function project(status, overrides = {}, options = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-transition-'));
  write(dir, 'specs/demo/intent.md', intent(status, overrides));
  write(dir, 'specs/demo/tasks.md', tasks(options.marker ?? ' '));
  write(dir, 'principles.md', PRINCIPLES);
  write(dir, 'specs/demo/architecture.md', ARCHITECTURE);
  write(dir, 'specs/demo/contracts/core.md', CONTRACT);
  write(dir, 'specs/demo/grill.md', GRILL);
  write(dir, 'specs/demo/review.md', REVIEW);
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

cases("status moves one state forward and prints the arrow line (+2)", {
  "status moves one state forward and prints the arrow line": async () => {
  const dir = project('grilled');
  try {
    const { code, stdout } = await command(dir, 'status', [
      'demo', 'approved', '--agreed-by', 'alex',
    ]);
    assert.equal(code, 0);
    assert.equal(stdout, 'demo: grilled -> approved\n');
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: approved$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "status on the state a specification already holds says \"already\" and writes nothing": async () => {
  const dir = project('grilled');
  try {
    const before = read(dir, 'specs/demo/intent.md');
    const { code, stdout } = await command(dir, 'status', ['demo', 'grilled']);
    assert.equal(code, 0);
    assert.equal(stdout, 'demo: already grilled\n');
    assert.equal(read(dir, 'specs/demo/intent.md'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "status draft on a draft specification is an unchanged no-op": async () => {
  const dir = project('draft');
  try {
    const before = read(dir, 'specs/demo/intent.md');
    const { code, stdout } = await command(dir, 'status', ['demo', 'draft']);
    assert.equal(code, 0);
    assert.equal(stdout, 'demo: already draft\n');
    assert.equal(read(dir, 'specs/demo/intent.md'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("start records the branch and the started date, then prints the wave it opens (+2)", {
  "start records the branch and the started date, then prints the wave it opens": async () => {
  const dir = project('approved');
  try {
    const { code, stdout } = await command(dir, 'start', ['demo', '--branch', 'feature/store']);
    assert.equal(code, 0);
    assert.ok(stdout.startsWith('demo: approved -> in-progress\n'), stdout);
    assert.match(stdout, /^wave 1 \u00b7 1 open$/m);
    assert.match(stdout, /^1\. Print the answer$/m);
    assert.match(stdout, /^  claim: speclevel claim demo 1$/m);
    const text = read(dir, 'specs/demo/intent.md');
    assert.match(text, /^status: in-progress$/m);
    assert.match(text, /^branch: feature\/store$/m);
    assert.match(text, /^started: \d{4}-\d{2}-\d{2}$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "ship --commit records the sha of a closed specification": async () => {
  const dir = project('done', { branch: 'feature/store' });
  try {
    const { code, stdout } = await command(dir, 'ship', ['demo', '--commit', 'abcdef1']);
    assert.equal(code, 0);
    assert.equal(stdout, 'demo: done -> shipped\n');
    assert.match(read(dir, 'specs/demo/intent.md'), /^shipped: abcdef1$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "ship --branch resolves the ref to a sha in a git repository": async () => {
  const dir = project('done', { branch: 'feature/store' });
  try {
    git(dir, ['init', '-q']);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-qm', 'base']);
    const head = git(dir, ['rev-parse', 'HEAD']).trim();

    const { code, stdout } = await command(dir, 'ship', ['demo', '--branch', 'HEAD']);
    assert.equal(code, 0);
    assert.equal(stdout, 'demo: done -> shipped\n');
    assert.match(read(dir, 'specs/demo/intent.md'), new RegExp(`^shipped: ${head}$`, 'm'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("ship --branch with an unresolvable ref is E_GIT and leaves intent.md unchanged (+2)", {
  "ship --branch with an unresolvable ref is E_GIT and leaves intent.md unchanged": () => {
  const dir = project('done', { branch: 'feature/store' });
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
},
  "ship --branch outside a git repository is E_GIT and leaves intent.md unchanged": () => {
  const dir = project('done', { branch: 'feature/store' });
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
},
  "--json prints the one result payload": async () => {
  const dir = project('grilled');
  try {
    const { lines } = await command(dir, 'status', [
      'demo', 'approved', '--agreed-by', 'alex',
    ], true);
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
},
});



cases("an unknown specification is E_SPEC_NOT_FOUND and exits 2 (+2)", {
  "an unknown specification is E_SPEC_NOT_FOUND and exits 2": async () => {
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
},
  "start without --branch is E_NO_BRANCH and exits 2": async () => {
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
},
  "a state earlier than the current one is E_TRANSITION and exits 1 without touching the file": async () => {
  const dir = project('approved');
  try {
    const before = read(dir, 'specs/demo/intent.md');
    await assert.rejects(command(dir, 'status', ['demo', 'draft']), (error) => {
      assert.equal(error.code, 'E_TRANSITION');
      assert.equal(error.exit, 1);
      return true;
    });
    assert.equal(read(dir, 'specs/demo/intent.md'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// `status <spec> grilled` is the explicit step that opens the text gate, so a draft moves and a
// specification already at that state answers "already" without a write - the one shape a caller
// after `review` sees, since `review` opens the same state on its own path.
cases("status moves a draft to grilled, and the same call again says \"already\" and writes nothing (+2)", {
  "status moves a draft to grilled, and the same call again says \"already\" and writes nothing": async () => {
  const dir = project('draft');
  try {
    const first = await command(dir, 'status', ['demo', 'grilled']);
    assert.equal(first.code, 0);
    assert.equal(first.stdout, 'demo: draft -> grilled\n');
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: grilled$/m);

    const before = read(dir, 'specs/demo/intent.md');
    const second = await command(dir, 'status', ['demo', 'grilled']);
    assert.equal(second.code, 0);
    assert.equal(second.stdout, 'demo: already grilled\n');
    assert.equal(read(dir, 'specs/demo/intent.md'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "status grilled on a specification past grilled is the same no-op, and writes nothing": async () => {
  const dir = project('approved');
  try {
    const before = read(dir, 'specs/demo/intent.md');
    const { code, stdout } = await command(dir, 'status', ['demo', 'grilled']);
    assert.equal(code, 0, stdout);
    assert.equal(stdout, 'demo: already grilled\n');
    assert.equal(read(dir, 'specs/demo/intent.md'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "ship without a commit and without a branch is E_USAGE": async () => {
  const dir = project('done', { branch: 'feature/store' });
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
},
});



cases("ship refuses while an amendment is open (+2)", {
  "ship refuses while an amendment is open": async () => {
  const dir = project('done', { branch: 'feature/store' });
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
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: done$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "status archived is E_ARCHIVE_BLOCKED while a task is open": async () => {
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
},
  "status archived writes the date when the specification is clean": async () => {
  const dir = project('shipped', {
    branch: 'feature/store',
    shipped: 'abcdef1',
    agreed_by: 'alex',
    agreed_at: '2026-12-07',
  }, { marker: 'x' });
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
},
});



cases("archive is the verb form: it writes the date with no state argument (+2)", {
  "archive is the verb form: it writes the date with no state argument": async () => {
  const dir = project('shipped', {
    branch: 'feature/store',
    shipped: 'abcdef1',
    agreed_by: 'alex',
    agreed_at: '2026-12-07',
  }, { marker: 'x' });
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
},
  "archive refuses an open task with E_ARCHIVE_BLOCKED and writes nothing": async () => {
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
},
  "the installed binary prints the refusal and exits with its code": () => {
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
},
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

1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry the same query string (check: test/link.test.js).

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
    verdict: options.verdict ?? 'APPROVED',
    reviewed: '2026-12-08',
    blockers: options.blockers ?? '',
    'stage-intent': 'agent',
    'stage-requirements': 'human',
    'stage-clarify': 'agent',
    'stage-tasks': 'agent',
    ...(options.agreed_by === undefined ? {} : {
      agreed_by: options.agreed_by,
      agreed_at: options.agreed_at,
    }),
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
  const attestation = ATTESTED.has(status) && options.agreed_by === undefined
    ? { agreed_by: 'test', agreed_at: '2026-12-08' }
    : {};
  write(dir, 'specs/demo/brief.md', brief(status, { ...attestation, ...options }));
  write(dir, 'specs/demo/tasks.md', options.tasks ?? LIGHT_PLAN);
  write(dir, 'specs/demo/grill.md', '# Grill: demo\n');
  write(dir, 'specs/demo/review.md', REVIEW);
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

cases("status moves a light brief and leaves its body byte-identical (+2)", {
  "status moves a light brief and leaves its body byte-identical": async () => {
  const dir = lightProject('grilled');
  try {
    const before = read(dir, 'specs/demo/brief.md');
    const { code, stdout } = await command(dir, 'status', [
      'demo', 'approved', '--agreed-by', 'alex',
    ]);

    assert.equal(code, 0);
    assert.equal(stdout, 'demo: grilled -> approved\n');
    const after = read(dir, 'specs/demo/brief.md');
    assert.match(after, /^status: approved$/m);
    assert.match(after, /^State: open$/m);
    assert.equal(bodyOf(after), bodyOf(before), 'the body is unchanged byte for byte');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "start records the branch and the started date in a light brief": async () => {
  const dir = lightProject('approved');
  try {
    const before = read(dir, 'specs/demo/brief.md');
    const { code, stdout } = await command(dir, 'start', ['demo', '--branch', 'feature/store']);

    assert.equal(code, 0);
    assert.ok(stdout.startsWith('demo: approved -> in-progress\n'), stdout);
    assert.equal(stdout, 'demo: approved -> in-progress\nno task is ready to claim\n',
      'the light plan holds one manual task, so the wave hands out nothing');
    const after = read(dir, 'specs/demo/brief.md');
    assert.match(after, /^status: in-progress$/m);
    assert.match(after, /^branch: feature\/store$/m);
    assert.match(after, /^started: \d{4}-\d{2}-\d{2}$/m);
    assert.equal(bodyOf(after), bodyOf(before), 'the body is unchanged byte for byte');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "ship --commit records the sha in a light brief": async () => {
  const dir = lightProject('done', { branch: 'feature/store', state: 'done' });
  try {
    const before = read(dir, 'specs/demo/brief.md');
    const { code, stdout } = await command(dir, 'ship', ['demo', '--commit', 'abcdef1']);

    assert.equal(code, 0);
    assert.equal(stdout, 'demo: done -> shipped\n');
    const after = read(dir, 'specs/demo/brief.md');
    assert.match(after, /^status: shipped$/m);
    assert.match(after, /^shipped: abcdef1$/m);
    assert.equal(bodyOf(after), bodyOf(before), 'the body is unchanged byte for byte');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "ship moves a stale State line to done with the status, in the same write": async () => {
  const dir = lightProject('done', { branch: 'feature/store', state: 'claimed' });
  try {
    const before = read(dir, 'specs/demo/brief.md');
    const { code, stdout } = await command(dir, 'ship', ['demo', '--commit', 'abcdef1']);

    assert.equal(code, 0);
    assert.equal(stdout, 'demo: done -> shipped\n');
    const after = read(dir, 'specs/demo/brief.md');
    assert.match(after, /^status: shipped$/m);
    assert.match(after, /^shipped: abcdef1$/m);
    assert.match(after, /^State: done$/m, 'the stale state line moves with the status, not after it');
    assert.equal(
      bodyOf(after).replace('State: done', 'State: claimed'),
      bodyOf(before),
      'every other body byte is unchanged',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("status archived writes its date in a light brief whose State line is done (+2)", {
  "status archived writes its date in a light brief whose State line is done": async () => {
  const dir = lightProject('shipped', {
    branch: 'feature/store',
    shipped: 'abcdef1',
    state: 'done',
    agreed_by: 'alex',
    agreed_at: '2026-12-07',
  });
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
},
  "archive refuses a light brief whose plan holds a claimed task": async () => {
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
},
  "status <slug> approved records who agreed and when, and writes no agreed_words": async () => {
  const dir = project('grilled');
  try {
    const { code, stdout } = await command(dir, 'status', ['demo', 'approved', ...ATTESTATION]);
    assert.equal(code, 0);
    assert.equal(stdout, 'demo: grilled -> approved\n');
    const text = read(dir, 'specs/demo/intent.md');
    assert.match(text, /^agreed_by: alex$/m);
    assert.match(text, /^agreed_at: \d{4}-\d{2}-\d{2}$/m);
    assert.equal(/^agreed_words:/m.test(text), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// ---------------------------------------------------------------------------------------------
// The aligned lifecycle and the work batch (Requirements 10 and 12). The report forms live in
// test/commands/next.test.js beside `next`, the closing verb in test/commands/close.test.js.
// ---------------------------------------------------------------------------------------------

const ATTESTATION = ['--agreed-by', 'alex'];

// A git config file the attestation tests point at as `GIT_CONFIG_GLOBAL`, with the system config
// off, so the identity the command falls back to is written here and not read from this machine.
function gitConfig(dir, values) {
  const lines = ['[user]'];
  if (values.name !== undefined) lines.push(`\tname = ${values.name}`);
  if (values.email !== undefined) lines.push(`\temail = ${values.email}`);
  const file = path.join(dir, 'gitconfig');
  writeFileSync(file, `${lines.join('\n')}\n`);
  return file;
}

function withGitConfig(dir, file) {
  return { GIT_CONFIG_GLOBAL: file, GIT_CONFIG_NOSYSTEM: '1' };
}


cases("status <slug> approved takes the git user.name when no --agreed-by is given (+2)", {
  "status <slug> approved takes the git user.name when no --agreed-by is given": () => {
  const dir = project('grilled');
  try {
    const env = withGitConfig(dir, gitConfig(dir, { name: 'Rita Reviewer', email: 'rita@example.test' }));
    const result = binary(dir, ['status', 'demo', 'approved'], env);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'demo: grilled -> approved\n');
    const text = read(dir, 'specs/demo/intent.md');
    assert.match(text, /^agreed_by: Rita Reviewer$/m);
    assert.match(text, new RegExp(`^agreed_at: ${new Date().toISOString().slice(0, 10)}$`, 'm'));
    assert.equal(/^agreed_words:/m.test(text), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "status <slug> approved falls back to the git user.email when user.name is empty": () => {
  const dir = project('grilled');
  try {
    const env = withGitConfig(dir, gitConfig(dir, { name: '', email: 'only@example.test' }));
    const result = binary(dir, ['status', 'demo', 'approved'], env);
    assert.equal(result.status, 0, result.stderr);
    assert.match(read(dir, 'specs/demo/intent.md'), /^agreed_by: only@example\.test$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "status <slug> approved with no flag and no git identity is R_NO_ATTESTATION": () => {
  const dir = project('grilled');
  try {
    const before = read(dir, 'specs/demo/intent.md');
    const env = withGitConfig(dir, gitConfig(dir, { name: '', email: '' }));
    const result = binary(dir, ['status', 'demo', 'approved'], env);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^R_NO_ATTESTATION: /);
    assert.match(result.stderr, /--agreed-by/);
    assert.match(result.stderr, /git config user\.name/);
    assert.equal(read(dir, 'specs/demo/intent.md'), before, 'a refused approval writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("--agreed-words is an unknown flag at the boundary and writes nothing (+2)", {
  "--agreed-words is an unknown flag at the boundary and writes nothing": () => {
  const dir = project('grilled');
  try {
    const before = read(dir, 'specs/demo/intent.md');
    const result = binary(dir, ['status', 'demo', 'approved', '--agreed-words', 'x']);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^E_USAGE: unknown flag '--agreed-words'/);
    assert.equal(read(dir, 'specs/demo/intent.md'), before, 'nothing is written');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the attestation belongs only to the approval": async () => {
  const dir = project('draft');
  try {
    await assert.rejects(command(dir, 'status', ['demo', 'grilled', ...ATTESTATION]), (error) => {
      assert.equal(error.code, 'E_USAGE');
      return true;
    });
    await assert.rejects(command(dir, 'status', ATTESTATION), (error) => {
      assert.equal(error.code, 'E_USAGE');
      return true;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the three owned states are refused with R_STATE_OWNED and name their verb": async () => {
  for (const [state, verb] of [['in-progress', 'start'], ['done', 'close'], ['shipped', 'ship']]) {
    const dir = project('approved', { branch: 'feature/store' });
    try {
      const before = read(dir, 'specs/demo/intent.md');
      await assert.rejects(command(dir, 'status', ['demo', state]), (error) => {
        assert.equal(error.code, 'R_STATE_OWNED');
        assert.equal(error.exit, 1);
        assert.match(error.description, new RegExp(`speclevel ${verb} demo`));
        return true;
      });
      assert.equal(read(dir, 'specs/demo/intent.md'), before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
},
});



cases("start refuses a specification that is not approved with R_APPROVED (+2)", {
  "start refuses a specification that is not approved with R_APPROVED": async () => {
  for (const status of ['draft', 'grilled']) {
    const dir = project(status);
    try {
      const before = read(dir, 'specs/demo/intent.md');
      const sink = capture();
      await assert.rejects(
        run('start', ['demo', '--branch', 'feature/store'], { dir, out: sink.out }),
        (error) => {
          assert.equal(error.code, 'R_APPROVED');
          assert.equal(error.exit, 1);
          assert.match(error.description, new RegExp(`speclevel review demo`));
          assert.match(error.description, /speclevel status demo approved/);
          return true;
        },
      );
      assert.deepEqual(sink.lines, [], 'a refusal prints nothing before it');
      assert.equal(read(dir, 'specs/demo/intent.md'), before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
},
  "start prints the wave and the task list without the bundle, ending on the claim line": async () => {
  const dir = project('approved');
  try {
    git(dir, ['init', '-q']);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-qm', 'base']);
    const head = git(dir, ['rev-parse', 'HEAD']).trim();

    const { code, stdout } = await command(dir, 'start', ['demo', '--branch', 'feature/store']);
    assert.equal(code, 0);
    const lines = stdout.split('\n');
    assert.equal(lines[0], 'demo: approved -> in-progress');
    assert.equal(lines[1], 'wave 1 \u00b7 1 open');
    assert.equal(lines[2], '');
    assert.equal(lines[3], '1. Print the answer');
    assert.equal(lines[4], '  Files: src/demo.js');
    assert.equal(lines[5], '  Outputs: src/demo.js');
    assert.equal(lines[6], '  Inputs: none');
    assert.match(stdout, /^  claim: speclevel claim demo 1$/m);
    assert.equal(stdout.includes('  bundle:'), false, 'start prints no bundle');
    assert.equal(stdout.includes('## Task -'), false, 'the bundle body stays with claim');

    assert.equal(git(dir, ['rev-parse', 'HEAD']).trim(), head,
      'start writes the artifact and commits nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "start prints every ready task of the wave, in block order": async () => {
  const dir = project('approved');
  try {
    write(dir, 'specs/demo/tasks.md', twoWaveTasks());
    const { code, stdout } = await command(dir, 'start', ['demo', '--branch', 'feature/store']);
    assert.equal(code, 0);
    assert.match(stdout, /^wave 0 \u00b7 2 open$/m);
    assert.match(stdout, /^1\. Write the store$/m);
    assert.match(stdout, /^2\. Write the reader$/m);
    assert.equal(stdout.includes('3. Wire the command'), false, 'a blocked task is not in the batch');
    assert.match(stdout, /^  claim: speclevel claim demo 2$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});


// A plan with two open tasks in its first wave and one waiting behind them.
function twoWaveTasks() {
  return `# Tasks: demo

- [ ] 1. Write the store
  - Files: \`src/store.js\`
  - Outputs: \`src/store.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 2. Write the reader
  - Files: \`src/read.js\`
  - Outputs: \`src/read.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 3. Wire the command
  - Files: \`src/cli.js\`
  - Outputs: \`src/cli.js\`
  - Inputs: \`src/store.js\`
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1","2"]},{"id":1,"tasks":["3"]}]}
\`\`\`
`;
}


// The batch reads the same union: a task whose declared blocker is open is left out even though the
// wave order derives nothing between the two.
function declaredBatchTasks() {
  return `# Tasks: demo

- [ ] 1. Write the store
  - Files: \`src/store.js\`
  - Outputs: \`src/store.js\`
  - Inputs: none
  - _BlockedBy: 2
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 2. Write the reader
  - Files: \`src/read.js\`
  - Outputs: \`src/read.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 3. Wire the command
  - Files: \`src/cli.js\`
  - Outputs: \`src/cli.js\`
  - Inputs: \`src/store.js\`
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1","2"]},{"id":1,"tasks":["3"]}]}
\`\`\`
`;
}

cases("the start batch leaves out a task whose declared blocker is open (+2)", {
  "the start batch leaves out a task whose declared blocker is open": async () => {
  const dir = project('approved');
  try {
    write(dir, 'specs/demo/tasks.md', declaredBatchTasks());
    const { code, stdout } = await command(dir, 'start', ['demo', '--branch', 'feature/store']);
    assert.equal(code, 0);
    assert.match(stdout, /^wave 0 \u00b7 1 open$/m);
    assert.match(stdout, /^2\. Write the reader$/m);
    assert.equal(stdout.includes('1. Write the store'), false);
    assert.match(stdout, /^  claim: speclevel claim demo 2$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a wave with nothing ready prints one line and still performs the transition": async () => {
  const dir = project('approved', { branch: '' }, { marker: 'x' });
  try {
    const { code, stdout } = await command(dir, 'start', ['demo', '--branch', 'feature/store']);
    assert.equal(code, 0);
    assert.equal(stdout, 'demo: approved -> in-progress\nno task is ready to claim\n');
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "start --json prints the batch object in the contract's key order": async () => {
  const dir = project('approved');
  try {
    write(dir, 'specs/demo/tasks.md', twoWaveTasks());
    const { code, lines } = await command(dir, 'start', ['demo', '--branch', 'feature/store'], true);
    assert.equal(code, 0);
    assert.equal(lines.length, 1, '--json replaces the whole output');
    const payload = JSON.parse(lines[0]);

    assert.deepEqual(Object.keys(payload), ['event', 'command', 'spec', 'status', 'branch', 'wave', 'tasks', 'next']);
    assert.equal(payload.event, 'result');
    assert.equal(payload.command, 'start');
    assert.equal(payload.spec, 'demo');
    assert.equal(payload.status, 'in-progress');
    assert.equal(payload.branch, 'feature/store');
    assert.equal(payload.wave, 0);
    assert.equal(payload.next, '1');
    assert.deepEqual(payload.tasks.map((task) => task.number), ['1', '2']);
    for (const task of payload.tasks) {
      assert.deepEqual(Object.keys(task), ['number', 'title', 'wave', 'files', 'outputs', 'inputs', 'blockedBy', 'bundle']);
      assert.equal(task.wave, 0);
      assert.ok(Array.isArray(task.files) && task.files.length > 0);
      assert.ok(Object.hasOwn(task.bundle, 'verification'));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("start --json on an empty batch carries a null wave, no tasks and a null next (+2)", {
  "start --json on an empty batch carries a null wave, no tasks and a null next": async () => {
  const dir = project('approved', {}, { marker: 'x' });
  try {
    const { lines } = await command(dir, 'start', ['demo', '--branch', 'feature/store'], true);
    assert.deepEqual(JSON.parse(lines[0]), {
      event: 'result',
      command: 'start',
      spec: 'demo',
      status: 'in-progress',
      branch: 'feature/store',
      wave: null,
      tasks: [],
      next: null,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "start refuses a specification with no plan with E_NO_PLAN, before any output": async () => {
  // No tasks.md at all.
  const empty = mkdtempSync(path.join(tmpdir(), 'speclevel-transition-'));
  try {
    write(empty, 'specs/demo/intent.md', intent('approved'));
    const sink = capture();
    await assert.rejects(
      run('start', ['demo', '--branch', 'feature/store'], { dir: empty, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'E_NO_PLAN');
        assert.equal(error.exit, 1);
        assert.match(error.description, /no tasks\.md/);
        return true;
      },
    );
    assert.deepEqual(sink.lines, []);
    assert.match(read(empty, 'specs/demo/intent.md'), /^status: approved$/m);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }

  // A tasks.md the grammar reads as no block.
  const emptyPlan = project('approved');
  try {
    write(emptyPlan, 'specs/demo/tasks.md', '# Tasks: demo\n\nThere is no block here.\n');
    await assert.rejects(command(emptyPlan, 'start', ['demo', '--branch', 'feature/store']), (error) => {
      assert.equal(error.code, 'E_NO_PLAN');
      assert.match(error.description, /no task block/);
      return true;
    });
  } finally {
    rmSync(emptyPlan, { recursive: true, force: true });
  }
},
  "E_NO_PLAN comes first even on a specification that is already in progress": async () => {
  const dir = project('in-progress', { branch: 'feature/store' });
  try {
    rmSync(path.join(dir, 'specs', 'demo', 'tasks.md'), { force: true });
    await assert.rejects(command(dir, 'start', ['demo', '--branch', 'feature/store']), (error) => {
      assert.equal(error.code, 'E_NO_PLAN');
      return true;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a repeated start on the same branch is a no-op that still prints the batch (+2)", {
  "a repeated start on the same branch is a no-op that still prints the batch": async () => {
  const dir = project('in-progress', { branch: 'feature/store' });
  try {
    const before = read(dir, 'specs/demo/intent.md');
    const { code, stdout } = await command(dir, 'start', ['demo', '--branch', 'feature/store']);
    assert.equal(code, 0);
    assert.ok(stdout.startsWith('demo: in-progress -> in-progress\n'), stdout);
    assert.match(stdout, /^wave 1 \u00b7 1 open$/m);
    assert.equal(read(dir, 'specs/demo/intent.md'), before, 'the no-op writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a start on another branch refuses with E_TRANSITION and prints no batch": async () => {
  const dir = project('in-progress', { branch: 'feature/store' });
  try {
    const sink = capture();
    await assert.rejects(
      run('start', ['demo', '--branch', 'feature/other'], { dir, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'E_TRANSITION');
        assert.equal(error.exit, 1);
        return true;
      },
    );
    assert.deepEqual(sink.lines, [], 'the refusal comes before any output');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "ship refuses a specification that was never closed, naming close": async () => {
  const dir = project('in-progress', { branch: 'feature/store' });
  try {
    await assert.rejects(command(dir, 'ship', ['demo', '--commit', 'abcdef1']), (error) => {
      assert.equal(error.code, 'E_TRANSITION');
      assert.equal(error.exit, 1);
      assert.match(error.description, /speclevel close demo/);
      return true;
    });
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});
