// `review` (Requirements 12.7, 12.8 and 14.4, contracts/review.md): the door to the reviewing skill.
// It checks its precondition and prints the line that starts the gate command; the round itself — its
// verdict, its blockers and the frontmatter fields of a text round — is the skill's. The text round
// opens the gate, so it also moves a `draft` to `grilled`, under the grill lock. The text round is the
// bare call and `--close` selects the closing round, which requires the status `in-progress` or
// `done`; the row carries no other kind flag, so `--text` and the global `--json` are refused as
// usage errors.
//
// Every case builds a throwaway project in an OS temp directory and calls the command module.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { run as reviewRun } from '../../src/commands/review.js';
import { checkGate } from '../../src/checker/gate.js';
import { createTree } from '../../src/tree.js';
import { findVerb, verbHelp } from '../../src/verbs.js';

const CLI = fileURLToPath(new URL('../../bin/speclevel.js', import.meta.url));

// The real binary, for the cases whose subject is the command boundary: the boundary is what lifts the
// global `--json` out of a verb's arguments.
function cli(dir, args) {
  return runCli([...args, '--dir', dir], { cwd: dir });
}

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function review(dir, argv) {
  const sink = capture();
  const json = argv.includes('--json');
  const code = await reviewRun('review', argv, { dir, json, out: sink.out });
  return { code, stdout: sink.lines.join('') };
}

function intent(status) {
  return `---
kind: heavy
status: ${status}
branch: feature/demo
started: 2026-12-08
updated: 2026-12-08
revision: 1
---

# Intent: demo
`;
}

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-review-'));
  write(dir, 'specs/demo/intent.md', intent('grilled'));
  write(dir, 'specs/started/intent.md', intent('in-progress'));
  write(dir, 'specs/draft/intent.md', intent('draft'));
  write(dir, 'specs/broken/intent.md', 'no frontmatter block at all\n');
  write(dir, 'specs/briefed/brief.md', `---
kind: light
type: change
status: approved
branch:
updated: 2026-12-08
---

# Brief: briefed

State: open
`);
  return dir;
}

cases("the text round prints the dispatch line, names the gate command and writes nothing (+2)", {
  "the text round prints the dispatch line, names the gate command and writes nothing": async () => {
  const dir = project();
  try {
    const before = readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8');
    const { code, stdout } = await review(dir, ['demo']);
    assert.equal(code, 0);
    assert.equal(stdout, 'review demo \u00b7 specs/demo/intent.md \u00b7 run /speclevel-review demo\n');
    assert.equal(readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8'), before);
    assert.equal(existsSync(path.join(dir, 'specs', 'demo', 'review.md')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "no branch prints the load-skill line, the closing round included": async () => {
  const dir = project();
  try {
    for (const [argv, expected] of [
      [['demo'], 'review demo \u00b7 specs/demo/intent.md \u00b7 run /speclevel-review demo\n'],
      [
        ['started', '--close', '--owner', 'agent-3'],
        'review started --close \u00b7 specs/started/intent.md \u00b7 run /speclevel-review started\n',
      ],
    ]) {
      const { code, stdout } = await review(dir, argv);
      assert.equal(code, 0, argv.join(' '));
      assert.equal(stdout, expected, 'the frozen head and the command tail, and nothing else');
      assert.equal(stdout.includes('\u00b7 load '), false, `review ${argv[0]} still asks for a skill load`);
      assert.match(stdout, /run \/speclevel-review (demo|started)$/m, 'the tail is the command the person types');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a closing round of a specification whose status is neither in-progress nor done is E_REVIEW_STATE at exit 1": async () => {
  const dir = project();
  try {
    const sink = capture();
    await assert.rejects(reviewRun('review', ['demo', '--close'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_REVIEW_STATE');
      assert.equal(error.exit, 1);
      assert.match(error.description, /in-progress/);
      return true;
    });
    assert.equal(sink.lines.join(''), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// Requirement 14.4: the head of the line is the frozen one and the tail names the gate command. No
// branch prints the line that loads the skill any more, so the prohibition is asserted on the load
// form itself and on every branch: the command's own name shares the word "speclevel" with the skill
// it replaced, and a test that searched for that word would pass on the wrong file.

// The closing round and its refusals are `test/commands/review-close.test.js`'s: the command now
// writes the round it used to only announce, so the old "writes nothing" case moved with the
// behaviour instead of being left here as a second owner.


// `review` is the verb that opens the text gate, so a `draft` is moved to `grilled` here — the one
// write a text round makes — under the same grill lock `status <spec> grilled` applies. The refusal
// stays for a status that is no lifecycle state at all.
cases("a text round moves a draft to grilled, and a critical grill still refuses the move (+2)", {
  "a text round moves a draft to grilled, and a critical grill still refuses the move": async () => {
  const dir = project();
  try {
    write(dir, 'specs/draft/grill.md', `# Grill: demo

### Q1. What is printed?

**Answer.** The answer line.
**Change.** One line.

### Q2. What happens on empty input?

**Answer.** The empty-input code.
**Change.** The error table gained the code.

### Q3. Where does the contract live?

**Answer.** Under the contracts directory.
**Change.** The architecture names the path.
`);

    const { code, stdout } = await review(dir, ['draft']);
    assert.equal(code, 0);
    assert.equal(stdout, 'review draft \u00b7 specs/draft/intent.md \u00b7 run /speclevel-review draft\n');
    assert.match(
      readFileSync(path.join(dir, 'specs', 'draft', 'intent.md'), 'utf8'),
      /^status: grilled$/m,
      'the text round opened the gate by moving the draft forward',
    );

    // The same move under a red grill is refused, exactly as `status <spec> grilled` refuses it.
    write(dir, 'specs/draft/intent.md', intent('draft'));
    write(dir, 'specs/draft/grill.md', '# Grill: demo\n\n### Q1. What is printed?\n\n**Answer.** ???\n');
    const sink = capture();
    await assert.rejects(reviewRun('review', ['draft'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'R_GRILL');
      assert.equal(error.exit, 1);
      assert.match(error.description, /review draft: .*speclevel add draft question/s);
      return true;
    });
    assert.equal(sink.lines.join(''), '');
    assert.match(readFileSync(path.join(dir, 'specs', 'draft', 'intent.md'), 'utf8'), /^status: draft$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a text round refuses a status the lifecycle does not know": async () => {
  const dir = project();
  try {
    write(dir, 'specs/odd/intent.md', intent('shipping'));
    const sink = capture();
    await assert.rejects(reviewRun('review', ['odd'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_REVIEW_STATE');
      assert.equal(error.exit, 1);
      assert.match(error.description, /not a lifecycle state/);
      return true;
    });
    assert.equal(sink.lines.join(''), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an artifact that does not parse is E_REVIEW_STATE, never a guess": async () => {
  const dir = project();
  try {
    const sink = capture();
    await assert.rejects(reviewRun('review', ['broken'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_REVIEW_STATE');
      assert.equal(error.exit, 1);
      assert.match(error.description, /does not parse/);
      return true;
    });
    assert.equal(sink.lines.join(''), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a repeated --close is E_REVIEW_KIND at exit 1 (+2)", {
  "a repeated --close is E_REVIEW_KIND at exit 1": async () => {
  const dir = project();
  try {
    const sink = capture();
    await assert.rejects(reviewRun('review', ['started', '--close', '--close'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_REVIEW_KIND');
      assert.equal(error.exit, 1);
      assert.match(error.description, /--close/);
      return true;
    });
    assert.equal(sink.lines.join(''), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a light specification is reviewed through its brief, the primary artifact of its lane": async () => {
  const dir = project();
  try {
    const { code, stdout } = await review(dir, ['briefed']);
    assert.equal(code, 0);
    assert.equal(stdout, 'review briefed \u00b7 specs/briefed/brief.md \u00b7 run /speclevel-review briefed\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an unknown name answers E_SPEC_NOT_FOUND at exit 2": async () => {
  const dir = project();
  try {
    const sink = capture();
    await assert.rejects(reviewRun('review', ['nope'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_SPEC_NOT_FOUND');
      assert.equal(error.exit, 2);
      return true;
    });
    assert.equal(sink.lines.join(''), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// The review row of `contracts/cli.md` carries `--close` and nothing else on the kind axis, so `--text`
// is not a flag the row accepts. The global `--json` is: it prints the same result as one payload line.
cases("review refuses --text as an unknown flag and advertises no kind flag but --close (+2)", {
  "review refuses --text as an unknown flag and advertises no kind flag but --close": async () => {
  const dir = project();
  try {
    assert.deepEqual(findVerb('review').flags, [
      '--close', '--self-review', '--reason', '--scope', '--agreed-by', '--specs-dir', '--owner',
    ]);
    // A closing round cannot be opened without a reviewer, so the verb's own usage line names the
    // flag that supplies one: the help a person reads is where the flag has to be found.
    assert.match(verbHelp(findVerb('review')), /--close --owner <name>/);

    const sink = capture();
    await assert.rejects(reviewRun('review', ['demo', '--text'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_USAGE');
      assert.equal(error.exit, 2);
      return true;
    });
    assert.equal(sink.lines.join(''), '', 'a refused call prints nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "review --json prints one payload line with the artifact and the kind": () => {
  const dir = project();
  try {
    const opened = cli(dir, ['review', 'demo']);
    assert.equal(opened.status, 0, opened.stderr);
    const text = cli(dir, ['review', 'demo']);
    const payload = cli(dir, ['review', 'demo', '--json']);
    assert.equal(payload.status, text.status, 'the json form exits as the text form does');
    assert.equal(payload.stdout.trim().split('\n').length, 1, 'one line');
    assert.deepEqual(JSON.parse(payload.stdout), {
      event: 'result',
      command: 'review',
      name: 'demo',
      kind: 'text',
      artifact: 'specs/demo/intent.md',
    });

    const closing = cli(dir, ['review', 'started', '--close', '--owner', 'agent-3', '--json']);
    assert.equal(closing.status, 0, closing.stderr);
    assert.equal(JSON.parse(closing.stdout).kind, 'close');

    // The recording form reports the line the text form prints, inside the same payload.
    write(dir, 'specs/demo/review.md', APPROVED_ROUND);
    const recorded = cli(dir, ['review', 'demo', '--scope', 'intent.md, review.md', '--agreed-by', 'alex', '--json']);
    assert.equal(recorded.status, 0, recorded.stderr);
    assert.equal(recorded.stdout.trim().split('\n').length, 1, 'one line');
    const recording = JSON.parse(recorded.stdout);
    assert.equal(recording.command, 'review');
    assert.match(recording.record, /^review demo \u00b7 round 1 \u00b7 verdict APPROVED .* status approved$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "review --json reports a refusal as the refusal it is": () => {
  const dir = project();
  try {
    const result = cli(dir, ['review', 'nope', '--json']);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^E_SPEC_NOT_FOUND: /);
    assert.equal(result.stdout, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The global `--json` reached every verb but this one: the door printed a sentence where the caller
// asked for a payload. It now prints the one result line like the rest, and the text form is unchanged.
// The call goes through the real boundary, because lifting `--json` out of the arguments is its job.

// A refusal is a refusal in both forms: the payload never stands in for the error.

// Item 2 of the speed loop: `review` records its own round. The agent writes the round; when it is
// APPROVED with zero blockers and the caller passes the scope, the same verb copies the fields and
// moves the status, so the loop needs no separate `record`.
cases("review copies an APPROVED round into the fields and moves a grilled specification to approved (+2)", {
  "review copies an APPROVED round into the fields and moves a grilled specification to approved": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/review.md', [
      '## Round 1 \u2014 2026-12-09 \u2014 speclevel-review',
      '',
      '**Verdict: APPROVED** \u00b7 0 blockers',
      '',
    ].join('\n'));
    const { code, stdout } = await review(dir, ['demo', '--scope', 'intent.md, review.md', '--agreed-by', 'alex']);
    assert.equal(code, 0);
    assert.equal(
      stdout,
      'review demo \u00b7 round 1 \u00b7 verdict APPROVED \u00b7 reviewed 2026-12-09 \u00b7 blockers 0 \u00b7 scope 2 path(s) \u00b7 status approved\n',
    );

    const text = readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8');
    assert.match(text, /^status: approved$/m);
    assert.match(text, /^verdict: APPROVED$/m);
    assert.match(text, /^reviewed: 2026-12-09$/m);
    assert.match(text, /^blockers: 0$/m);
    assert.match(text, /^agreed_by: alex$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "review --scope records a CHANGES REQUESTED round and leaves the status alone": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/review.md', [
      '## Round 1 \u2014 2026-12-09 \u2014 speclevel-review',
      '',
      '**Verdict: CHANGES REQUESTED** \u00b7 1 blockers',
      '',
    ].join('\n'));
    const { code, stdout } = await review(dir, ['demo', '--scope', 'intent.md, review.md', '--agreed-by', 'alex']);
    assert.equal(code, 0);
    assert.equal(
      stdout,
      'review demo \u00b7 round 1 \u00b7 verdict CHANGES REQUESTED \u00b7 reviewed 2026-12-09 \u00b7 blockers 1 \u00b7 scope 2 path(s) \u00b7 status unchanged\n',
    );

    const text = readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8');
    assert.match(text, /^status: grilled$/m, 'a rejected round records no approval');
    assert.match(text, /^verdict: CHANGES REQUESTED$/m);
    assert.match(text, /^reviewed: 2026-12-09$/m);
    assert.match(text, /^reviewer: speclevel-review$/m);
    assert.match(text, /^blockers: 1$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the recorded verdict and blocker count are what the merge gate reads": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/review.md', [
      '## Round 1 \u2014 2026-12-09 \u2014 speclevel-review',
      '',
      '**Verdict: CHANGES REQUESTED** \u00b7 2 blockers',
      '',
    ].join('\n'));
    const recorded = await review(dir, ['demo', '--scope', 'intent.md, review.md', '--agreed-by', 'alex']);
    assert.equal(recorded.code, 0, recorded.stdout);

    const { entries } = checkGate({
      tree: createTree(dir),
      base: 'HEAD',
      specsDir: 'specs',
      changed: ['specs/demo/intent.md'],
    });
    const codes = entries.flatMap((entry) => entry.findings).map((finding) => finding.code);
    assert.ok(codes.includes('GATE_NOT_APPROVED'), `the gate read the status: ${codes.join(', ')}`);
    assert.ok(codes.includes('GATE_OPEN_BLOCKERS'), `the gate read the blockers: ${codes.join(', ')}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// A round that exists and is not an approval is recorded too: the frontmatter is what the merge gate
// reads, so a `CHANGES REQUESTED` round left only in the ledger would make the next `review` start
// from fields that describe a round nobody recorded. Its status stays where it was.

// The reason the recording exists: the merge gate reads those fields, so a recorded round that is not
// an approval is refused there by its own blocker count instead of merging on an empty frontmatter.

// The door says so when a round it did not record exists: one line, and the verb that writes it.
cases("the plain door names review <spec> --scope when the ledger holds a round that is not approved (+2)", {
  "the plain door names review <spec> --scope when the ledger holds a round that is not approved": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/review.md', [
      '## Round 3 \u2014 2026-12-09 \u2014 speclevel-review',
      '',
      '**Verdict: BLOCKED** \u00b7 2 blockers',
      '',
    ].join('\n'));
    const before = readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8');
    const { code, stdout } = await review(dir, ['demo']);
    assert.equal(code, 0);
    assert.equal(
      stdout,
      'review demo \u00b7 round 3 \u00b7 verdict BLOCKED \u00b7 record it with speclevel review demo --scope\n',
    );
    assert.equal(readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "review --scope refuses E_REVIEW_NOT_RECORDED when the ledger holds no round": async () => {
  const dir = project();
  try {
    const before = readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8');
    const sink = capture();
    await assert.rejects(
      reviewRun('review', ['demo', '--scope', 'intent.md, review.md', '--agreed-by', 'alex'], { dir, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'E_REVIEW_NOT_RECORDED');
        assert.equal(error.exit, 1);
        assert.match(error.description, /no round could be recorded/);
        assert.match(error.description, /carries no round to record/);
        return true;
      },
    );
    assert.deepEqual(sink.lines, [], 'a refused recording prints no door line');
    assert.equal(readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "review --scope refuses a round it cannot read as a round": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/review.md', '## Round 1 \u2014 2026-12-09 \u2014 speclevel-review\n\nnothing was written here\n');
    const before = readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8');
    const sink = capture();
    await assert.rejects(
      reviewRun('review', ['demo', '--scope', 'intent.md, review.md', '--agreed-by', 'alex'], { dir, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'E_REVIEW_NOT_RECORDED');
        assert.equal(error.exit, 1);
        assert.match(error.description, /round 1 carries no verdict line/);
        return true;
      },
    );
    assert.equal(readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The measurement this refusal answers: `--scope` printed the door line and exited 0 while the
// frontmatter stayed empty, so the caller believed a round was recorded. A round the command cannot
// copy is `E_REVIEW_NOT_RECORDED` naming why, and nothing is written.

// A round file no reader can make a round of — here a heading with no verdict under it, the shape a
// file that was not UTF-8 arrives in — is the same refusal, with its own reason.

// The scope flag takes every honest spelling through `review` too: the door command parses its own
// argv, so the root-relative, split and repeated forms are proved here as well as through `record`.
const APPROVED_ROUND = [
  '## Round 1 \u2014 2026-12-09 \u2014 speclevel-review',
  '',
  '**Verdict: APPROVED** \u00b7 0 blockers',
  '',
].join('\n');

async function recordsWith(scopeArgs) {
  const dir = project();
  try {
    write(dir, 'specs/demo/review.md', APPROVED_ROUND);
    const result = await review(dir, ['demo', '--scope', ...scopeArgs, '--agreed-by', 'alex']);
    const text = readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8');
    return { ...result, text };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

cases("review records a project-root-relative --scope (+2)", {
  "review records a project-root-relative --scope": async () => {
  const { code, stdout, text } = await recordsWith(['specs/demo/intent.md, specs/demo/review.md']);
  assert.equal(code, 0, stdout);
  assert.match(stdout, /status approved$/m);
  assert.match(text, /^scope: intent\.md, review\.md$/m, 'the stored scope is normalised');
},
  "review records an unquoted --scope split into separate arguments": async () => {
  const { code, stdout } = await recordsWith(['intent.md', 'review.md']);
  assert.equal(code, 0, stdout);
  assert.match(stdout, /status approved$/m);
},
  "review accumulates a repeated --scope": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/review.md', APPROVED_ROUND);
    const { code, stdout } = await review(dir, ['demo', '--scope', 'intent.md', '--scope', 'review.md', '--agreed-by', 'alex']);
    assert.equal(code, 0, stdout);
    assert.match(stdout, /status approved$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// The same table `record` reads, through the door: the two verbs share one parser and one normaliser,
// so a spelling an agent types must reach the same set whichever verb it names.
const REVIEW_SPELLINGS = [
  ['an absolute Windows path', (dir) => [path.join(dir, 'specs', 'demo', 'intent.md'), path.join(dir, 'specs', 'demo', 'review.md')]],
  ['a quoted path', () => ['"intent.md"', '"review.md"']],
  ['a backslash path', () => ['specs\\demo\\intent.md', 'specs\\demo\\review.md']],
  ['a ./ prefix', () => ['./specs/demo/intent.md', './specs/demo/review.md']],
  ['a comma list in one token', () => ['intent.md,review.md']],
  ['a space list in one token', () => ['intent.md review.md']],
  ['a quoted list in one token', () => ['"intent.md, review.md"']],
];

for (const [name, entries] of REVIEW_SPELLINGS) {
  test(`review takes --scope given as ${name}`, async () => {
    const dir = project();
    try {
      write(dir, 'specs/demo/review.md', APPROVED_ROUND);
      const result = await review(dir, ['demo', '--scope', ...entries(dir), '--agreed-by', 'alex']);
      assert.equal(result.code, 0, result.stdout);
      const text = readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8');
      assert.match(text, /^scope: intent\.md, review\.md$/m, 'the stored scope is the normalised spec-relative set');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

cases("review takes an inline --scope=a,b as one set (+2)", {
  "review takes an inline --scope=a,b as one set": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/review.md', APPROVED_ROUND);
    const result = await review(dir, ['demo', '--scope=specs/demo/intent.md,specs/demo/review.md', '--agreed-by', 'alex']);
    assert.equal(result.code, 0, result.stdout);
    const text = readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8');
    assert.match(text, /^scope: intent\.md, review\.md$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "review still refuses a scope that genuinely omits a path": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/review.md', APPROVED_ROUND);
    const before = readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8');
    await assert.rejects(
      review(dir, ['demo', '--scope', '"review.md" "specs/demo/review.md"', '--agreed-by', 'alex']),
      (error) => {
        assert.equal(error.code, 'E_RECORD_SCOPE_NARROW');
        assert.equal(error.exit, 2);
        assert.ok(error.description.includes('intent.md'), 'the refusal names the missing intent');
        return true;
      },
    );
    assert.equal(readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8'), before, 'a narrow scope writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "review --scope on a draft refuses E_REVIEW_STATE and writes nothing": async () => {
  const dir = project();
  try {
    write(dir, 'specs/draft/review.md', APPROVED_ROUND);
    const before = readFileSync(path.join(dir, 'specs', 'draft', 'intent.md'), 'utf8');
    const sink = capture();
    await assert.rejects(
      reviewRun('review', ['draft', '--scope', 'intent.md', '--agreed-by', 'alex'], { dir, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'E_REVIEW_STATE');
        assert.equal(error.exit, 1);
        assert.match(error.description, /^review draft: the status is "draft", earlier than "grilled"/);
        return true;
      },
    );
    assert.equal(sink.lines.join(''), '', 'a refused recording prints nothing');
    assert.equal(readFileSync(path.join(dir, 'specs', 'draft', 'intent.md'), 'utf8'), before, 'a refused recording writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});


// The recording path judges the state: an APPROVED round copied onto a `draft` would approve a
// specification that was never grilled, so the verb's own state refusal stops it before a byte is
// written - the same code and shape every other state refusal of this verb uses.

// `--close` opens the closing round and `--scope` records a text round; a scope beside `--close`
// would be dropped silently, so the combination is a usage error naming both flags.
test('review --scope with no paths records the specification scope including task outputs', async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/review.md', APPROVED_ROUND);
    write(dir, 'specs/demo/tasks.md', [
      '# Tasks: demo',
      '',
      '- [ ] 1. Do the work',
      '  - Files: `src/demo.js`',
      '  - Outputs: `src/demo.js`',
      '  - Inputs: none',
      '  - _Type: backend_',
      '  - _Requirements: 1.1_',
      '  - _Tests: yes_',
      '',
    ].join('\n'));
    const result = await review(dir, ['demo', '--scope', '--agreed-by', 'alex']);
    assert.equal(result.code, 0, result.stdout);
    const text = readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8');
    assert.match(text, /^scope: intent\.md, tasks\.md, src\/demo\.js$/m);
    assert.match(text, /^status: approved$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('review --close --scope is E_USAGE naming both flags', async () => {
  const dir = project();
  try {
    const sink = capture();
    await assert.rejects(
      reviewRun('review', ['started', '--close', '--scope', 'intent.md', '--owner', 'agent-3'], { dir, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'E_USAGE');
        assert.equal(error.exit, 2);
        assert.match(error.description, /--close/);
        assert.match(error.description, /--scope/);
        return true;
      },
    );
    assert.equal(sink.lines.join(''), '');
    assert.equal(existsSync(path.join(dir, 'specs', 'started', 'review.md')), false, 'a refused call writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
