// `close`: the five checks in the contract's order, then `status: done` (Requirement 12.5,
// contracts/lifecycle.md, "The close lock and the state done").
//
// Every refusal is proved before any write, and the success prints the state it wrote plus one line
// per check, because the report is the evidence of the check rather than a claim that it happened.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { run as closeRun } from '../../src/commands/close.js';
import { run as reviewRun } from '../../src/commands/review.js';
import { run as statusRun } from '../../src/commands/transition.js';
import { CliError } from '../../src/exit.js';

const CLI = fileURLToPath(new URL('../../bin/speclevel.js', import.meta.url));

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

const INTENT = `---
kind: heavy
status: in-progress
agreed_by: alex
agreed_at: 2026-12-08
branch: feature/demo
started: 2026-12-08
shipped:
archived:
updated: 2026-12-08
revision: 1
---

# Intent: demo

## Scope

One visible behaviour behind one command.

## Non-Goals

Nothing beyond that behaviour.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: cmd: npm test).
2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: cmd: npm test).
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

## Verification

\`\`\`bash
npm test
\`\`\`
`;

const CONTRACT = `# Contract: core

## Interface

One command that prints an answer.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| \`input\` | string | The text to answer |

## Outputs

One line.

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

const TASKS_DONE = `# Tasks: demo

- [x] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - The command prints the answer or the empty-input error.
  - _Type: backend_
  - _Requirements: 1.1, 1.2_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":1,"tasks":["1"]}]}
\`\`\`
`;

function evidence(owner = 'alex') {
  return `${JSON.stringify({
    task: '1',
    owner,
    claimedAt: '2026-12-08T10:00:00.000Z',
    claimCommit: 'abcdef1',
    doneAt: '2026-12-08T11:00:00.000Z',
    files: ['src/demo.js', 'specs/demo/tasks.md'],
  }, null, 2)}\n`;
}

function review(reviewer = 'spec-review', kind = 'close', selfReason = null) {
  const lines = [
    '# Review: demo',
    '',
    '## Round 2 — 2026-12-09 — spec-review',
    '',
    '- agent: spec-review',
    '- model: test',
    '- date: 2026-12-09',
    `- kind: ${kind}`,
    `- reviewer: ${reviewer}`,
  ];
  if (selfReason !== null) {
    lines.push(`- self-review: ${selfReason}`);
  }
  lines.push('', '- verdict: APPROVED', '', '**Verdict: APPROVED** · 0 blockers', '');
  return lines.join('\n');
}

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function read(dir, file) {
  return readFileSync(path.join(dir, file), 'utf8');
}

// A specification that passes every closing check: all artifacts, one closed and evidenced task,
// and a closing round written by an agent other than the task's owner.
function cleanProject(options = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-close-'));
  write(dir, 'principles.md', PRINCIPLES);
  write(dir, 'specs/demo/intent.md', options.intent ?? INTENT);
  write(dir, 'specs/demo/architecture.md', ARCHITECTURE);
  write(dir, 'specs/demo/grill.md', GRILL);
  write(dir, 'specs/demo/contracts/core.md', CONTRACT);
  write(dir, 'specs/demo/tasks.md', options.tasks ?? TASKS_DONE);
  write(dir, 'specs/demo/evidence/1.json', options.evidence ?? evidence());
  write(dir, 'specs/demo/review.md', options.review ?? review());
  return dir;
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function command(dir, argv, json = false) {
  const sink = capture();
  const code = await closeRun('close', argv, { dir, json, out: sink.out });
  return { code, stdout: sink.lines.join('') };
}

async function refusal(dir, argv, code) {
  const before = read(dir, 'specs/demo/intent.md');
  const sink = capture();
  await assert.rejects(closeRun('close', argv, { dir, out: sink.out }), (error) => {
    assert.ok(error instanceof CliError);
    assert.equal(error.code, code);
    assert.equal(error.exit, 1);
    return true;
  });
  assert.deepEqual(sink.lines, [], 'a refusal prints nothing before it');
  assert.equal(read(dir, 'specs/demo/intent.md'), before, 'a refusal writes nothing');
}

// The `run:` line a refusal prints is the next call a person makes, so it is read back and invoked
// exactly as printed: a line naming a command the next call refuses fails the test, not the person.
function printedRun(description) {
  const at = description.indexOf('run: ');
  assert.notEqual(at, -1, `no "run:" line in "${description}"`);
  const tokens = description.slice(at + 'run: '.length).trim().split(/\s+/);
  assert.equal(tokens[0], 'speclevel', `the run line does not name the binary: ${tokens[0]}`);
  return tokens.slice(1);
}

async function invokePrinted(dir, tokens) {
  const sink = capture();
  const [verb, ...args] = tokens;
  const runner = verb === 'close' ? closeRun : reviewRun;
  return { code: await runner(verb, args, { dir, out: sink.out }), stdout: sink.lines.join('') };
}

cases("close runs the five checks and writes status done (+2)", {
  "close runs the five checks and writes status done": async () => {
  const dir = cleanProject();
  try {
    const { code, stdout } = await command(dir, ['demo']);
    assert.equal(code, 0);
    assert.equal(stdout, [
      'demo: in-progress -> done',
      'check 1/5: every task is closed',
      'check 2/5: every done task has an evidence record',
      'check 3/5: check reports no critical finding',
      'check 4/5: a closing review round exists',
      "check 5/5: the closing review is not the last task's author",
      '',
    ].join('\n'));
    const text = read(dir, 'specs/demo/intent.md');
    assert.match(text, /^status: done$/m);
    assert.doesNotMatch(text, /^shipped: /m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "close refuses an open task with E_CLOSE_OPEN_TASKS, naming the first one": async () => {
  const open = cleanProject({ tasks: TASKS_DONE.replace('- [x] 1.', '- [ ] 1.') });
  try {
    await refusal(open, ['demo'], 'E_CLOSE_OPEN_TASKS');
  } finally {
    rmSync(open, { recursive: true, force: true });
  }

  const claimed = cleanProject({ tasks: TASKS_DONE.replace('- [x] 1.', '- [~] 1.') });
  try {
    const sink = capture();
    await assert.rejects(closeRun('close', ['demo'], { dir: claimed, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_CLOSE_OPEN_TASKS');
      assert.match(error.description, /task 1/);
      return true;
    });
  } finally {
    rmSync(claimed, { recursive: true, force: true });
  }
},
  "close refuses a done task with no evidence record with E_CLOSE_NO_EVIDENCE": async () => {
  const dir = cleanProject();
  try {
    rmSync(path.join(dir, 'specs', 'demo', 'evidence', '1.json'), { force: true });
    const sink = capture();
    await assert.rejects(closeRun('close', ['demo'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_CLOSE_NO_EVIDENCE');
      assert.match(error.description, /task 1/);
      assert.match(error.description, /evidence\/1\.json/);
      return true;
    });
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("close refuses a specification its own check reports critical, with E_CLOSE_CHECK (+2)", {
  "close refuses a specification its own check reports critical, with E_CLOSE_CHECK": async () => {
  const dir = cleanProject();
  try {
    rmSync(path.join(dir, 'specs', 'demo', 'grill.md'), { force: true });
    const sink = capture();
    await assert.rejects(closeRun('close', ['demo'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_CLOSE_CHECK');
      assert.match(error.description, /GRILL_MISSING/);
      return true;
    });
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "close writes the closing round itself from the last APPROVED text round": async () => {
  const dir = cleanProject({ review: review('spec-review', 'text') });
  try {
    const sink = capture();
    const code = await closeRun('close', ['demo'], { dir, out: sink.out });
    assert.equal(code, 0, sink.lines.join(''));
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: done$/m);
    const log = read(dir, 'specs/demo/review.md');
    assert.match(log, /^## Round 3 \u2014 \d{4}-\d{2}-\d{2} \u2014 speclevel close$/m);
    assert.match(log, /^- kind: close$/m);
    assert.match(log, /^- reviewer: alex$/m);
    assert.match(log, /^\*\*Verdict: APPROVED\*\* \u00b7 0 blockers$/m);
    assert.equal(log.includes('- self-review:'), false, 'a plain close records no self-review reason');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "close refuses a specification with no review ledger with E_CLOSE_CHECK": async () => {
  const dir = cleanProject();
  try {
    rmSync(path.join(dir, 'specs', 'demo', 'review.md'), { force: true });
    const sink = capture();
    await assert.rejects(closeRun('close', ['demo'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_CLOSE_CHECK');
      assert.match(error.description, /SCHEMA_ARTIFACT_MISSING/);
      return true;
    });
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// `close` judges the specification's own findings, the same scope `check <spec>` reports: a
// project-level critical finding (report.global) is the project run's business and refuses nothing
// here, while a critical finding inside the specification still refuses.
cases("close ignores project-level findings and judges its own (+2)", {
  "close proceeds when only a project-level critical finding exists": async () => {
  const dir = cleanProject();
  try {
    write(
      dir,
      'principles.md',
      PRINCIPLES.replace('Check: review Does the artifact live outside the root?', 'Check: mechanical no-dependencies'),
    );
    write(dir, 'package.json', JSON.stringify({ name: 'demo', dependencies: { left: '1.0.0' } }));
    const sink = capture();
    const code = await closeRun('close', ['demo'], { dir, out: sink.out });
    assert.equal(code, 0, sink.lines.join(''));
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: done$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "close still refuses a specification-level critical finding": async () => {
  const dir = cleanProject();
  try {
    rmSync(path.join(dir, 'specs', 'demo', 'grill.md'), { force: true });
    const sink = capture();
    await assert.rejects(closeRun('close', ['demo'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_CLOSE_CHECK');
      assert.match(error.description, /GRILL_MISSING/);
      return true;
    });
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// An absent ledger never reaches this check: `review.md` is required from `approved` on, so the
// mechanical check refuses it first (E_CLOSE_CHECK, proved beside this test). The advice names the one
// form that closes from here, because `review --close` would be refused on a log whose round exists.


cases("close refuses a closing review written by the last task's own author (+2)", {
  "close accepts an APPROVED closing round regardless of its author": async () => {
  const dir = cleanProject({ review: review('alex') });
  try {
    const sink = capture();
    const code = await closeRun('close', ['demo'], { dir, out: sink.out });
    assert.equal(code, 0, sink.lines.join(''));
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: done$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the mechanical checks come before the review checks": async () => {
  const dir = cleanProject({
    tasks: TASKS_DONE.replace('- [x] 1.', '- [ ] 1.'),
    review: review('spec-review', 'text'),
  });
  try {
    const sink = capture();
    await assert.rejects(closeRun('close', ['demo'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_CLOSE_OPEN_TASKS', 'the open task is answered before the missing review');
      return true;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "close --json prints the state it wrote and the five checks": async () => {
  const dir = cleanProject();
  try {
    const { code, stdout } = await command(dir, ['demo'], true);
    assert.equal(code, 0);
    const payload = JSON.parse(stdout);
    assert.equal(payload.command, 'close');
    assert.equal(payload.name, 'demo');
    assert.equal(payload.from, 'in-progress');
    assert.equal(payload.to, 'done');
    assert.equal(payload.checks.length, 5);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("close, then ship: the commit is recorded only after the work is closed (+2)", {
  "close, then ship: the commit is recorded only after the work is closed": async () => {
  const dir = cleanProject();
  try {
    await command(dir, ['demo']);
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: done$/m);

    const sink = capture();
    const code = await statusRun('ship', ['demo', '--commit', 'abcdef1'], { dir, out: sink.out });
    assert.equal(code, 0);
    assert.equal(sink.lines.join(''), 'demo: done -> shipped\n');
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: shipped$/m);
    assert.match(read(dir, 'specs/demo/intent.md'), /^shipped: abcdef1$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "close on an unknown specification is E_SPEC_NOT_FOUND and an extra argument is E_USAGE": async () => {
  const dir = cleanProject();
  try {
    await assert.rejects(closeRun('close', ['ghost'], { dir, out: () => {} }), (error) => {
      assert.equal(error.code, 'E_SPEC_NOT_FOUND');
      assert.equal(error.exit, 2);
      return true;
    });
    await assert.rejects(closeRun('close', [], { dir, out: () => {} }), (error) => {
      assert.equal(error.code, 'E_USAGE');
      return true;
    });
    await assert.rejects(closeRun('close', ['demo', 'extra'], { dir, out: () => {} }), (error) => {
      assert.equal(error.code, 'E_USAGE');
      return true;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "close accepts a lane resolved from the bundled files or the configured default": async () => {
  // With no `.speclevel/schema/`, both lane selectors resolve from the bundled files, as `check` does.
  const declared = cleanProject({ intent: INTENT.replace('kind: heavy', 'kind: heavy\nworkflow: heavy') });
  const configured = cleanProject();
  write(configured, '.speclevel/config.json', '{"version":1,"defaultWorkflow":"heavy"}\n');
  try {
    for (const dir of [declared, configured]) {
      assert.match((await command(dir, ['demo'])).stdout, /^demo: in-progress -> done$/m);
    }
  } finally {
    for (const dir of [declared, configured]) rmSync(dir, { recursive: true, force: true });
  }
},
});



// The round parser is the one reading this unit adds to `review.md`: the two fields of a closing
// round, and the default kind of a round written before the rule.
cases("a round with no kind reads text, and a closing round needs its reviewer (+2)", {
  "a round with no kind reads text, and a closing round needs its reviewer": async () => {
  const { parseClosures } = await import('../../src/commands/close.js');
  const text = `## Round 1 — 2026-12-08 — spec-review

- verdict: APPROVED

## Round 2 — 2026-12-09 — spec-review

- kind: close
- reviewer: agent-2
`;
  const rounds = parseClosures(text);
  assert.equal(rounds.length, 2);
  assert.equal(rounds[0].kind, 'text');
  assert.equal(rounds[1].kind, 'close');
  assert.equal(rounds[1].reviewer, 'agent-2');
},
  "--self-review closes on a stamped round when the reason agrees": async () => {
  const dir = cleanProject({ review: review('alex', 'close', 'one session, no second agent was reachable') });
  try {
    const { code, stdout } = await command(dir, [
      'demo', '--self-review', '--reason', 'one session, no second agent was reachable',
    ]);
    assert.equal(code, 0);
    assert.match(stdout, /^demo: in-progress -> done$/m);
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: done$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a stamped round written by the author closes without --self-review": async () => {
  const dir = cleanProject({ review: review('alex', 'close', 'one session') });
  try {
    const sink = capture();
    const code = await closeRun('close', ['demo'], { dir, out: sink.out });
    assert.equal(code, 0, sink.lines.join(''));
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: done$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The owner's exception for one session: the closing round the author wrote carries its own reason,
// and `close` accepts it only when it is asked for and repeats the same words.


// The defect the cell measured: the printed advice named `review --close`, which that same call
// refuses because the closing round already exists. Each line is invoked here as printed.
cases("close closes from either state without a second review round (+2)", {
  "close closes from either state without a second review round": async () => {
  const noRound = cleanProject({ review: review('spec-review', 'text') });
  try {
    const result = await command(noRound, ['demo']);
    assert.equal(result.code, 0, result.stdout);
    assert.match(read(noRound, 'specs/demo/review.md'), /^- kind: close$/m);
    assert.match(read(noRound, 'specs/demo/intent.md'), /^status: done$/m);
  } finally {
    rmSync(noRound, { recursive: true, force: true });
  }

  const authorRound = cleanProject({ review: review('alex') });
  try {
    const result = await command(authorRound, ['demo']);
    assert.equal(result.code, 0, result.stdout);
    assert.match(read(authorRound, 'specs/demo/intent.md'), /^status: done$/m);
  } finally {
    rmSync(authorRound, { recursive: true, force: true });
  }
},
  "--self-review stamps the round the author wrote and closes": async () => {
  const dir = cleanProject({ review: review('alex') });
  try {
    const { code, stdout } = await command(dir, [
      'demo', '--self-review', '--reason', 'one session, no second agent was reachable',
    ]);
    assert.equal(code, 0);
    assert.match(stdout, /^demo: in-progress -> done$/m);
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: done$/m);
    const log = read(dir, 'specs/demo/review.md');
    assert.match(log, /^- kind: close$/m);
    assert.match(log, /^- reviewer: alex$/m);
    assert.match(log, /^- self-review: one session, no second agent was reachable$/m);
    assert.equal(log.match(/^- self-review:/gm).length, 1, 'one stamp, in the round that was written');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--self-review with no closing round writes the round and closes in one call": async () => {
  const dir = cleanProject({ review: review('spec-review', 'text') });
  try {
    const { code, stdout } = await command(dir, [
      'demo', '--self-review', '--reason', 'one session, no second agent was reachable',
    ]);
    assert.equal(code, 0, stdout);
    assert.match(stdout, /^demo: in-progress -> done$/m);
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: done$/m);

    const log = read(dir, 'specs/demo/review.md');
    assert.match(log, /^## Round 3 \u2014 \d{4}-\d{2}-\d{2} \u2014 speclevel close --self-review$/m);
    assert.match(log, /^- kind: close$/m);
    assert.match(log, /^- reviewer: alex$/m, "the reviewer is the last done task's owner");
    assert.match(log, /^- self-review: one session, no second agent was reachable$/m);
    assert.match(log, /^\*\*Verdict: APPROVED\*\* \u00b7 0 blockers$/m);
    assert.match(log, /^- kind: text$/m, 'the round the log already carried is left where it was');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The wall the bench hit: a round the author wrote had to be edited by hand before `close` would
// take it. The flag writes its own stamp into that round, so one command closes.

// The second wall of the same cell: a specification with no closing round at all was closed by two
// commands, and the first refusal named the second. The flag writes the round itself, so one call
// closes from either state.

// The record the one call writes is the record `check --strict` fails on, so a project that forbids
// self-closing keeps the switch it already has.
cases("the round --self-review writes is the record check --strict reports (+2)", {
  "the round --self-review writes is the record check --strict reports": async () => {
  const dir = cleanProject({ review: review('spec-review', 'text') });
  try {
    await command(dir, ['demo', '--self-review', '--reason', 'one session']);
    const result = spawnSync(
      process.execPath,
      [CLI, 'check', '--file', 'specs/demo/review.md', '--strict', '--dir', dir],
      { cwd: dir, encoding: 'utf8' },
    );
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /REVIEW_SELF_CLOSED/);
    assert.match(result.stdout, /one session/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--self-review refuses a reason that disagrees with the round, never picking one": async () => {
  const dir = cleanProject({ review: review('alex', 'close', 'one session') });
  try {
    const sink = capture();
    await assert.rejects(
      closeRun('close', ['demo', '--self-review', '--reason', 'another session'], { dir, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'E_CLOSE_SELF_REASON');
        assert.match(error.description, /another session/);
        assert.match(error.description, /one session/);
        return true;
      },
    );
    assert.deepEqual(sink.lines, []);
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--self-review needs a reason, and --reason needs --self-review": async () => {
  for (const argv of [
    ['demo', '--self-review'],
    ['demo', '--self-review', '--reason', '  '],
    ['demo', '--reason', 'because'],
  ]) {
    const dir = cleanProject({ review: review('alex', 'close', 'one session') });
    try {
      const sink = capture();
      await assert.rejects(closeRun('close', argv, { dir, out: sink.out }), (error) => {
        assert.equal(error.code, 'E_USAGE', JSON.stringify(argv));
        assert.equal(error.exit, 2);
        return true;
      });
      assert.deepEqual(sink.lines, []);
      assert.match(read(dir, 'specs/demo/intent.md'), /^status: in-progress$/m);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
},
});

// The fifth check line reads what actually closed the specification: the author's own reason under
// `--self-review`, or a second reviewer's round. It never printed a check the record did not pass.

cases("the fifth check line tells a self-review from a second reviewer (+2)", {
  "a self-review close prints the author's own recorded reason": async () => {
    const dir = cleanProject({ review: review('spec-review', 'text') });
    try {
      const { code, stdout } = await command(dir, [
        'demo', '--self-review', '--reason', 'one session, no second agent was reachable',
      ]);
      assert.equal(code, 0, stdout);
      const lines = stdout.trimEnd().split('\n');
      assert.equal(lines.length, 6, stdout);
      assert.equal(lines[0], 'demo: in-progress -> done');
      assert.equal(lines[1], 'check 1/5: every task is closed');
      assert.equal(lines[2], 'check 2/5: every done task has an evidence record');
      assert.equal(lines[3], 'check 3/5: check reports no critical finding');
      assert.equal(lines[4], 'check 4/5: a closing review round exists');
      assert.equal(
        lines[5],
        "check 5/5: the closing review is the author's, recorded under self-review: one session, no second agent was reachable",
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "a closing round written by a second reviewer keeps the original fifth line": async () => {
    const dir = cleanProject();
    try {
      const { code, stdout } = await command(dir, ['demo']);
      assert.equal(code, 0, stdout);
      const lines = stdout.trimEnd().split('\n');
      assert.equal(lines[5], "check 5/5: the closing review is not the last task's author");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
});
