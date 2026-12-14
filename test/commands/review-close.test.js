// `review <slug> --close` (Requirement 12.7, contracts/review.md): the closing round is the one
// file the command writes. It appends exactly one round — the heading with its date and agent, the
// kind `close` and the reviewer identifier `--owner` or `SPECLEVEL_OWNER` names — and leaves every
// earlier round and the primary artifact byte-identical. The verdict is the reviewing skill's and
// is appended under that heading; the command never invents one. A second closing round is refused
// with the artifact untouched, because the finished work is judged once.
//
// Every case builds a throwaway project in an OS temp directory and calls the command module.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { run as reviewRun } from '../../src/commands/review.js';

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function read(dir, file) {
  return readFileSync(path.join(dir, file), 'utf8');
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function review(dir, argv, env = {}) {
  const sink = capture();
  const previous = process.env.SPECLEVEL_OWNER;
  if (env.SPECLEVEL_OWNER === undefined) {
    delete process.env.SPECLEVEL_OWNER;
  } else {
    process.env.SPECLEVEL_OWNER = env.SPECLEVEL_OWNER;
  }
  try {
    const code = await reviewRun('review', argv, { dir, out: sink.out });
    return { code, stdout: sink.lines.join('') };
  } finally {
    if (previous === undefined) {
      delete process.env.SPECLEVEL_OWNER;
    } else {
      process.env.SPECLEVEL_OWNER = previous;
    }
  }
}

function intent(status = 'in-progress') {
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
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-review-close-'));
  write(dir, 'specs/demo/intent.md', intent());
  write(dir, 'specs/demo/grill.md', '# Grill: demo\n');
  return dir;
}

cases("the closing round is appended once, after the earlier rounds, with its kind and reviewer (+2)", {
  "the closing round is appended once, after the earlier rounds, with its kind and reviewer": async () => {
  const dir = project();
  try {
    const textRound = [
      '# Review: demo',
      '',
      '## Round 1 \u2014 2026-12-08 \u2014 spec-review',
      '',
      '**Verdict: APPROVED** \u00b7 0 blockers',
      '',
    ].join('\n');
    write(dir, 'specs/demo/review.md', textRound);
    const before = read(dir, 'specs/demo/intent.md');

    const { code, stdout } = await review(dir, ['demo', '--close', '--owner', 'agent-3']);

    assert.equal(code, 0);
    assert.equal(stdout, 'review demo --close \u00b7 specs/demo/intent.md \u00b7 run /speclevel-review demo\n');
    const log = read(dir, 'specs/demo/review.md');
    assert.ok(log.startsWith(textRound), 'every byte of the earlier round is left where it was');
    assert.match(log, /^## Round 2 \u2014 \d{4}-\d{2}-\d{2} \u2014 speclevel-review$/m);
    assert.match(log, /^- kind: close$/m);
    assert.match(log, /^- reviewer: agent-3$/m);
    assert.equal(log.match(/^- kind: close$/gm).length, 1, 'exactly one closing round is appended');
    assert.equal(read(dir, 'specs/demo/intent.md'), before, 'a closing round writes no frontmatter field');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the first closing round is round 1 when the specification carries no review file yet": async () => {
  const dir = project();
  try {
    const { code } = await review(dir, ['demo', '--close'], { SPECLEVEL_OWNER: 'agent-3' });
    assert.equal(code, 0);
    const log = read(dir, 'specs/demo/review.md');
    assert.match(log, /^## Round 1 \u2014 \d{4}-\d{2}-\d{2} \u2014 speclevel-review$/m);
    assert.match(log, /^- reviewer: agent-3$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the reviewer comes from SPECLEVEL_OWNER when the flag is absent, and the identifier is trimmed": async () => {
  const dir = project();
  try {
    const { code } = await review(dir, ['demo', '--close'], { SPECLEVEL_OWNER: '  agent-3  ' });
    assert.equal(code, 0);
    assert.match(read(dir, 'specs/demo/review.md'), /^- reviewer: agent-3$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("no reviewer at all is E_NO_OWNER and writes nothing (+2)", {
  "no reviewer at all is E_NO_OWNER and writes nothing": async () => {
  const dir = project();
  try {
    const sink = capture();
    await assert.rejects(reviewRun('review', ['demo', '--close'], { dir, out: sink.out }), (error) => {
      assert.equal(error.code, 'E_NO_OWNER');
      assert.match(error.description, /--owner <name>/);
      assert.match(error.description, /SPECLEVEL_OWNER/);
      return true;
    });
    assert.equal(sink.lines.join(''), '');
    assert.throws(() => read(dir, 'specs/demo/review.md'), /ENOENT/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a reviewer spanning two lines is a usage error, so the round keeps one field per line": async () => {
  const dir = project();
  try {
    const sink = capture();
    await assert.rejects(
      reviewRun('review', ['demo', '--close', '--owner', 'agent-3\n- kind: text'], { dir, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'E_USAGE');
        return true;
      },
    );
    assert.throws(() => read(dir, 'specs/demo/review.md'), /ENOENT/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a second closing round is refused and the file is untouched": async () => {
  const dir = project();
  try {
    const closing = [
      '# Review: demo',
      '',
      '## Round 3 \u2014 2026-12-09 \u2014 speclevel-review',
      '',
      '- kind: close',
      '- reviewer: agent-3',
      '',
      '**Verdict: APPROVED** \u00b7 0 blockers',
      '',
    ].join('\n');
    write(dir, 'specs/demo/review.md', closing);

    const sink = capture();
    await assert.rejects(
      reviewRun('review', ['demo', '--close', '--owner', 'agent-4'], { dir, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'E_REVIEW_STATE');
        assert.equal(error.exit, 1);
        assert.match(error.description, /closing round 3/);
        assert.match(error.description, /speclevel close demo/);
        return true;
      },
    );
    assert.equal(sink.lines.join(''), '');
    assert.equal(read(dir, 'specs/demo/review.md'), closing);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("the closing round opens while the status is in-progress or done, and before ship", {
  "a done specification takes the closing round before ship": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/intent.md', intent('done'));

    const { code, stdout } = await review(dir, ['demo', '--close', '--owner', 'agent-3']);

    assert.equal(code, 0);
    assert.equal(stdout, 'review demo --close \u00b7 specs/demo/intent.md \u00b7 run /speclevel-review demo\n');
    const log = read(dir, 'specs/demo/review.md');
    assert.match(log, /^- kind: close$/m);
    assert.match(log, /^- reviewer: agent-3$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a second closing round on a done specification is refused with the round it already carries": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/intent.md', intent('done'));
    assert.equal((await review(dir, ['demo', '--close', '--owner', 'agent-3'])).code, 0);
    const closed = read(dir, 'specs/demo/review.md');

    const sink = capture();
    await assert.rejects(
      reviewRun('review', ['demo', '--close', '--owner', 'agent-4'], { dir, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'E_REVIEW_STATE');
        assert.equal(error.exit, 1);
        assert.match(error.description, /closing round 1/);
        assert.match(error.description, /speclevel close demo/);
        return true;
      },
    );
    assert.equal(sink.lines.join(''), '');
    assert.equal(read(dir, 'specs/demo/review.md'), closed);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a draft, grilled, approved or shipped status still refuses the closing round": async () => {
  for (const status of ['draft', 'grilled', 'approved', 'shipped']) {
    const dir = project();
    try {
      write(dir, 'specs/demo/intent.md', intent(status));
      await assert.rejects(
        reviewRun('review', ['demo', '--close', '--owner', 'agent-3'], { dir, out: capture().out }),
        (error) => {
          assert.equal(error.code, 'E_REVIEW_STATE');
          assert.equal(error.exit, 1);
          assert.ok(error.description.includes(`the status is "${status}"`), error.description);
          assert.match(error.description, /not "in-progress" or "done"/);
          return true;
        },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
},
});

cases("--self-review writes the closing round with its reason and keeps the reviewer (+2)", {
  "--self-review writes the closing round with its reason and keeps the reviewer": async () => {
  const dir = project();
  try {
    const { code, stdout } = await review(dir, [
      'demo', '--close', '--owner', 'agent-3',
      '--self-review', '--reason', 'one session, no second agent was reachable',
    ]);
    assert.equal(code, 0);
    assert.equal(stdout, 'review demo --close \u00b7 specs/demo/intent.md \u00b7 run /speclevel-review demo\n');
    const log = read(dir, 'specs/demo/review.md');
    assert.match(log, /^- kind: close$/m);
    assert.match(log, /^- reviewer: agent-3$/m);
    assert.match(log, /^- self-review: one session, no second agent was reachable$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--self-review without a reason is a usage error and writes nothing": async () => {
  const dir = project();
  try {
    for (const argv of [
      ['demo', '--close', '--owner', 'agent-3', '--self-review'],
      ['demo', '--close', '--owner', 'agent-3', '--self-review', '--reason', '   '],
    ]) {
      const sink = capture();
      await assert.rejects(reviewRun('review', argv, { dir, out: sink.out }), (error) => {
        assert.equal(error.code, 'E_USAGE');
        assert.match(error.description, /--reason/);
        return true;
      });
      assert.equal(sink.lines.join(''), '');
      assert.throws(() => read(dir, 'specs/demo/review.md'), /ENOENT/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--reason belongs to the closing round alone": async () => {
  const dir = project();
  try {
    const sink = capture();
    await assert.rejects(
      reviewRun('review', ['demo', '--reason', 'because'], { dir, out: sink.out }),
      (error) => {
        assert.equal(error.code, 'E_USAGE');
        assert.match(error.description, /--close/);
        return true;
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});
