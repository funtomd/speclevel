// `check <path>`: the path supplies the root (task 1's block; amendment 001, decision 6).
//
// The ordinary case is a checkout that carries the example and no configured `specs/` root. A path
// that exists resolves the search before the configured root is demanded; a run with no path, and a
// path that supplies no search of its own, still answer `E_NOT_FOUND` when the configured root is
// missing. Every case builds a throwaway project, so the command never reads the repository's own
// specifications.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { run } from '../../src/commands/check.js';
import { CliError } from '../../src/exit.js';

const CLEAN_FIXTURE = fileURLToPath(new URL('../fixtures/clean', import.meta.url));

const INTENT = `---
kind: heavy
status: grilled
updated: 2026-12-08
revision: 1
---

# Intent: demo

## Scope

One visible behaviour.

## Non-Goals

Nothing else.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).
`;

function project() {
  return mkdtempSync(path.join(tmpdir(), 'speclevel-check-'));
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

async function check(dir, argv) {
  const sink = capture();
  const code = await run('check', argv, { dir, json: true, out: sink.out });
  const events = sink.lines.map((line) => JSON.parse(line));
  return { code, report: events[events.length - 1].report };
}

async function notFound(argv, dir) {
  await assert.rejects(
    () => run('check', argv, { dir, json: true, out: () => {} }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.code, 'E_NOT_FOUND');
      return true;
    },
  );
}

cases("a path that names a project root supplies its own specs directory (+2)", {
  "a path that names a project root supplies its own specs directory": async () => {
  const dir = project();
  try {
    write(dir, 'examples/todo-cli/specs/demo/intent.md', INTENT);

    // No `specs/` at the project root, exactly as a clean checkout of this repository has none.
    const { code, report } = await check(dir, ['examples/todo-cli', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked.length, 1);
    assert.equal(report.checked[0].spec, 'specs/demo', 'the example is the root, so the path is short');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a path run ignores --specs-dir and still finds the folder's own specifications": async () => {
  const dir = project();
  try {
    // The subfolder carries its own `specs/` and the project root carries none, exactly as a clean
    // checkout of this repository has none. A path run does not consult the flag at all — the
    // configured root "is demanded only by a run that has no `<path>` to resolve"
    // (`contracts/cli.md`) — so the run still checks the example's own `specs/`.
    write(dir, 'examples/todo-cli/specs/demo/intent.md', INTENT);

    const { code, report } = await check(dir, ['examples/todo-cli', '--specs-dir', 'specs', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked.length, 1);
    assert.equal(report.checked[0].spec, 'specs/demo', 'the subfolder is the root, so the path is short');
    assert.equal(report.summary.specs, 1, 'the specification under the folder root was validated');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a path that names one specification is the target, with no configured root on disk": async () => {
  const dir = project();
  try {
    write(dir, 'examples/todo-cli/specs/demo/intent.md', INTENT);

    const { code, report } = await check(dir, ['examples/todo-cli/specs/demo', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked[0].spec, 'examples/todo-cli/specs/demo');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a path that names a specifications directory is the search (+2)", {
  "a path that names a specifications directory is the search": async () => {
  const dir = project();
  try {
    write(dir, 'my-specs/demo/intent.md', INTENT);

    const { code, report } = await check(dir, ['my-specs', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked[0].spec, 'my-specs/demo');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a run with no path still demands the configured root: E_NOT_FOUND": async () => {
  const dir = project();
  try {
    // No `specs/` directory at all, and no positional path to resolve.
    await notFound([], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a path that supplies no search still demands the configured root: E_NOT_FOUND": async () => {
  const dir = project();
  try {
    // The path names the project root and no root is configured. The path resolves to nothing of
    // its own, so the run cannot do without the configured root and refuses exactly as a bare call
    // does — a green report for a tree it never looked at is the defect this case guards.
    await notFound(['.'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a configured root named by --specs-dir that does not exist is E_NOT_FOUND (+2)", {
  "a configured root named by --specs-dir that does not exist is E_NOT_FOUND": async () => {
  const dir = project();
  try {
    await notFound(['--specs-dir', 'missing'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a path run ignores --specs-dir that repeats the path and checks the specifications it names": async () => {
  const dir = project();
  try {
    // The reproduction, `check specs --specs-dir specs`. The path names the specifications
    // directory, so it is the search; the flag adds nothing and must not be judged against the path
    // (which read `specs/specs` and refused a root that exists). A path run behaves exactly as if
    // the flag were not given (`contracts/cli.md`: the configured root "is demanded only by a run
    // that has no `<path>` to resolve").
    write(dir, 'specs/demo/intent.md', INTENT);

    const { code, report } = await check(dir, ['specs', '--specs-dir', 'specs', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked.length, 1);
    assert.equal(report.checked[0].spec, 'specs/demo');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a path run ignores --specs-dir naming nothing on disk": async () => {
  const dir = project();
  try {
    // The flag is not consulted on a path run: it may name something that does not exist and the
    // run must still check the tree the path supplies. The refusal the errors table states belongs
    // to a run with no path to resolve (`contracts/cli.md`).
    write(dir, 'examples/todo-cli/specs/demo/intent.md', INTENT);
    const { code, report } = await check(dir, ['examples/todo-cli', '--specs-dir', 'missing', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked.length, 1);
    assert.equal(report.checked[0].spec, 'specs/demo');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a path run reads the specs directory from the project config, not only from --specs-dir (+2)", {
  "a path run reads the specs directory from the project config, not only from --specs-dir": async () => {
  const dir = project();
  try {
    // The project configures another root; `specs/` does not exist, so a run that read only the flag
    // would search an empty tree and answer a green report for specifications it never looked at.
    write(dir, '.speclevel/config.json', '{"version":1,"specsDir":"my-specs"}\n');
    write(dir, 'my-specs/demo/intent.md', INTENT);

    const { code, report } = await check(dir, ['.', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked.length, 1, 'the configured root is the tree the path run checks');
    assert.equal(report.checked[0].spec, 'my-specs/demo');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a path that names a project root reads that project's own configured root": async () => {
  const dir = project();
  try {
    // The path is a project of its own, so the root it holds is the one its own config names. The
    // caller's config is not consulted: reading it would look for `examples/todo-cli/root-specs`,
    // find nothing, and fall through to a container search that reports a name the project does not
    // use. A path run resolves "using that project's own configured root" (`contracts/cli.md`).
    write(dir, '.speclevel/config.json', '{"version":1,"specsDir":"root-specs"}\n');
    write(dir, 'root-specs/other/intent.md', INTENT);
    write(dir, 'examples/todo-cli/.speclevel/config.json', '{"version":1,"specsDir":"my-specs"}\n');
    write(dir, 'examples/todo-cli/my-specs/demo/intent.md', INTENT);

    const { code, report } = await check(dir, ['examples/todo-cli', '--fail-on=none']);
    assert.equal(code, 0);
    assert.equal(report.checked.length, 1);
    assert.equal(report.checked[0].spec, 'my-specs/demo', 'the folder is the root, so the path is short');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a path that does not exist is E_NOT_FOUND": async () => {
  const dir = project();
  try {
    await notFound(['examples/ghost'], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// The lane and profile data files, the artifact selecting one, and the exploration link
// (`contracts/data-files.md`, "Selection at run time"; `contracts/exploration.md`).

// One lane of the project's own: `intent` plus a custom `research` artifact with two sections.
const RESEARCH_LANE = `version: 1
lane: research
artifacts:
  - id: intent
    path: intent.md
    kind: file
    required: true
    requires: []
    sections: []
  - id: research
    path: research.md
    kind: file
    required: true
    requires: []
    sections:
      - Question
      - Evidence
`;

// The heavy intent, selecting the research lane and linking an exploration file.
const RESEARCH_INTENT = INTENT.replace('kind: heavy', 'kind: heavy\nworkflow: research');

function codesOf(findings) {
  return findings.map((finding) => finding.code);
}

function newCodes(report) {
  return [...report.checked.flatMap((entry) => entry.findings), ...report.global]
    .map((finding) => finding.code)
    .filter((code) => /^(SCHEMA|SECTION|PROFILE|EXPLORE)_/.test(code));
}

cases("a declared lane selects its own checkers and checks its custom artifact (+2)", {
  "a declared lane selects its own checkers and checks its custom artifact": async () => {
  const dir = project();
  try {
    write(dir, '.speclevel/schema/research.yaml', RESEARCH_LANE);
    write(dir, 'specs/demo/intent.md', RESEARCH_INTENT);
    write(dir, 'specs/demo/research.md', '## Question\n\nWhat is left?\n');

    const { code, report } = await check(dir, ['--fail-on=none']);
    const codes = codesOf(report.checked[0].findings);

    for (const absent of ['ARCH_MISSING', 'CONTRACTS_EMPTY', 'TASK_NO_TASKS', 'GRILL_MISSING']) {
      assert.equal(codes.includes(absent), false, `${absent} belongs to an artifact the lane omits`);
    }
    assert.equal(codes.includes('SECTION_MISSING'), true, 'the declared Evidence section is absent');
    assert.equal(code, 0);

    // `--only` accepts the id the declared lane defines and runs its one section checker.
    const subset = await check(dir, ['--only=research', 'specs/demo']);
    assert.equal(subset.report.subset, 'research');
    assert.deepEqual(codesOf(subset.report.checked[0].findings), ['SECTION_MISSING']);

    // `--file` infers the same custom artifact from the path its lane declares.
    const byFile = await check(dir, ['--file', 'specs/demo/research.md']);
    assert.equal(byFile.report.subset, 'research');
    assert.deepEqual(codesOf(byFile.report.checked[0].findings), ['SECTION_MISSING']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a custom artifact resolves against every declared lane, not only the selected one": async () => {
  const dir = project();
  try {
    write(dir, '.speclevel/schema/research.yaml', RESEARCH_LANE);
    // No `workflow:`: the lane resolves to `heavy`, which no project file declares, so the custom
    // lookup has to consult the lane that does (`contracts/data-files.md`: `--only` "runs exactly
    // that one checker" and "`--file` behaves the same way").
    write(dir, 'specs/demo/intent.md', INTENT);
    write(dir, 'specs/demo/research.md', '## Question\n\nWhat is left?\n');

    const subset = await check(dir, ['--only=research', 'specs/demo']);
    assert.equal(subset.report.subset, 'research');
    assert.deepEqual(codesOf(subset.report.checked[0].findings), ['SECTION_MISSING']);

    const byFile = await check(dir, ['--file', 'specs/demo/research.md']);
    assert.equal(byFile.report.subset, 'research');
    assert.deepEqual(codesOf(byFile.report.checked[0].findings), ['SECTION_MISSING']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a lane file that does not parse is SCHEMA_INVALID in global[] and the run completes": async () => {
  const dir = project();
  try {
    // A tab is outside the restricted subset, so the lane loader refuses the whole file.
    write(dir, '.speclevel/schema/heavy.yaml', 'version: 1\nlane: heavy\nartifacts:\n\t- id: intent\n');
    write(dir, 'specs/demo/intent.md', INTENT);

    const { code, report } = await check(dir, ['--fail-on=none']);
    const invalid = report.global.filter((finding) => finding.code === 'SCHEMA_INVALID');

    assert.equal(invalid.length, 1);
    assert.equal(invalid[0].file, '.speclevel/schema/heavy.yaml', 'the path is project-relative');
    assert.equal(report.checked.length, 1, 'the specification was still checked');
    assert.equal(code, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a project profile naming an unknown verb is PROFILE_UNKNOWN_VERB (+2)", {
  "a project profile naming an unknown verb is PROFILE_UNKNOWN_VERB": async () => {
  const dir = project();
  try {
    write(dir, '.speclevel/profiles/default.json', '{"version":1,"name":"default","verbs":["init","teleport"]}\n');
    write(dir, 'specs/demo/intent.md', INTENT);

    const { report } = await check(dir, ['--fail-on=none']);
    const unknown = report.global.filter((finding) => finding.code === 'PROFILE_UNKNOWN_VERB');

    assert.equal(unknown.length, 1);
    assert.equal(unknown[0].file, '.speclevel/profiles/default.json');
    assert.match(unknown[0].message, /teleport/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a tree with no project data files yields no finding from the new families": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/intent.md', INTENT);

    const { report } = await check(dir, ['--fail-on=none']);
    assert.deepEqual(newCodes(report), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the default tree judges the bundled heavy lane, so an approved specification needs its review ledger": async () => {
  const dir = project();
  try {
    // No `.speclevel/schema/`: the lane falls back to the bundled `heavy`, whose review artifact is
    // required from `approved` on. The absent ledger is the specification's verdict, not the bytes of
    // a project lane file (`contracts/data-files.md`, "Selection at run time").
    write(dir, 'specs/demo/intent.md', INTENT.replace('status: grilled', 'status: approved'));

    const { code, report } = await check(dir, ['specs/demo']);
    const missing = report.checked[0].findings.filter((finding) => finding.code === 'SCHEMA_ARTIFACT_MISSING');

    assert.equal(missing.length, 1);
    assert.equal(missing[0].file, 'review.md');
    assert.equal(code, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// The light lane's primary artifact: the brief carries the lifecycle block, and the bundled lane
// requires no review ledger (`specs/light-lane/contracts/lanes.md`, "The light lane").
const LIGHT_BRIEF = `---
kind: light
status: approved
updated: 2026-12-08
revision: 1
---

# Brief: demo

State: open

## Behaviour

The command prints the answer to the caller.

## Acceptance

1. The command prints the answer (check: test/demo.test.js).
`;

const LIGHT_TASKS = `# Tasks: demo

- [ ] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_
`;

// A project light lane that declares the review ledger the bundled one omits.
const LIGHT_LANE_WITH_REVIEW = `version: 1
lane: light
artifacts:
  - id: intent
    path: intent.md
    kind: file
    required: true
    requires: []
    sections: []
  - id: tasks
    path: tasks.md
    kind: file
    required: true
    requires: []
    sections: []
  - id: review
    path: review.md
    kind: file
    required: true
    requires: []
    sections: []
`;

cases("the default tree judges a light specification against the bundled light lane, so no review ledger is required (+2)", {
  "the default tree judges a light specification against the bundled light lane, so no review ledger is required": async () => {
  const dir = project();
  try {
    // The case the heavy-only resolution got wrong: `kind: light` fell back to the bundled `heavy`
    // and demanded a ledger the lane the run itself selected does not declare (criterion 6.4: "a
    // required artifact of the selected lane").
    write(dir, 'specs/demo/brief.md', LIGHT_BRIEF);
    write(dir, 'specs/demo/tasks.md', LIGHT_TASKS);

    const { report } = await check(dir, ['--fail-on=none', 'specs/demo']);
    const schema = report.checked[0].findings.filter((finding) => finding.code.startsWith('SCHEMA_'));

    assert.deepEqual(codesOf(schema), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a light lane that declares the review ledger requires it, so the decision reads the lane object": async () => {
  const dir = project();
  try {
    write(dir, '.speclevel/schema/light.yaml', LIGHT_LANE_WITH_REVIEW);
    write(dir, 'specs/demo/brief.md', LIGHT_BRIEF);
    write(dir, 'specs/demo/tasks.md', LIGHT_TASKS);

    const { code, report } = await check(dir, ['specs/demo']);
    const missing = report.checked[0].findings.filter((finding) => finding.code === 'SCHEMA_ARTIFACT_MISSING');

    assert.equal(missing.length, 1);
    assert.equal(missing[0].file, 'review.md');
    assert.equal(code, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--only accepts an id the bundled lane declares in a tree with no project lane files": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/intent.md', INTENT);

    const { report } = await check(dir, ['--only=review', 'specs/demo']);
    assert.equal(report.subset, 'review');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("an explore link to a missing file is EXPLORE_LINK_UNKNOWN (+2)", {
  "an explore link to a missing file is EXPLORE_LINK_UNKNOWN": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/intent.md', INTENT.replace('kind: heavy', 'kind: heavy\nexplore: ghost'));

    const { report } = await check(dir, ['--fail-on=none']);
    const link = report.checked[0].findings.filter((finding) => finding.code === 'EXPLORE_LINK_UNKNOWN');

    assert.equal(link.length, 1);
    assert.equal(link[0].file, '.speclevel/explore/ghost.md');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a misplaced exploration file is EXPLORE_INSIDE_SPECS once per run": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/intent.md', INTENT);
    write(dir, 'specs/demo/exploration.md', '## Question\n\n## Options\n\n## Recommendation\n\n## Read\n');

    const { report } = await check(dir, ['--fail-on=none']);
    const misplaced = report.global.filter((finding) => finding.code === 'EXPLORE_INSIDE_SPECS');

    assert.equal(misplaced.length, 1);
    assert.equal(misplaced[0].file, 'specs/demo/exploration.md');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--only amendments keeps its frozen meaning and an id no lane declares is E_USAGE": async () => {
  const dir = project();
  try {
    write(dir, 'specs/demo/intent.md', INTENT);
    write(dir, 'specs/demo/amendments/001-fix.md', '---\nstatus: draft\nrevision: 1\naffects: 1\n---\n');

    const { code, report } = await check(dir, ['--only=amendments', 'specs/demo']);
    assert.equal(report.subset, 'amendments');
    assert.equal(codesOf(report.checked[0].findings).includes('AMENDMENT_NO_EVIDENCE'), true);
    assert.equal(code, 1);

    await assert.rejects(
      () => run('check', ['--only=teleport', 'specs/demo'], { dir, json: true, out: () => {} }),
      (error) => {
        assert.ok(error instanceof CliError);
        assert.equal(error.code, 'E_USAGE');
        return true;
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// The merge gate judges the recorded round, not only the frontmatter and the lane
// (`specs/schema-profiles-explore/contracts/record.md:101`: "`check --gate` refuses the specification
// on this finding"). The gate reads a real diff, so each case is a temporary repository whose working
// tree carries the record the gate must judge.

function git(dir, args) {
  const result = spawnSync(
    'git',
    ['-c', 'user.name=Gate Test', '-c', 'user.email=gate@example.test', '-c', 'commit.gpgsign=false', ...args],
    { cwd: dir, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout;
}

const GATE_TASKS = `# Tasks: demo

- [ ] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - The command prints the answer.
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_
`;

function recordedIntent(scope) {
  return `---\nkind: heavy\nstatus: approved\nupdated: 2026-12-09\nrevision: 1\nblockers: 0\nverdict: APPROVED\nreviewed: 2026-12-09\nscope: ${scope}\n---\n\n# Intent: demo\n\nA recorded round.\n`;
}

// A repository whose base holds the unrecorded specification and whose working tree carries the
// record: the state a review leaves before the diff is gated.
function gateRepository(scope) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-check-gate-'));
  git(dir, ['init', '-q']);
  write(dir, 'README.md', '# Demo\n');
  write(dir, 'src/demo.js', 'export const demo = 1;\n');
  write(dir, 'specs/demo/intent.md', '---\nkind: heavy\nstatus: approved\nupdated: 2026-12-09\nrevision: 1\nblockers: 0\n---\n\n# Intent: demo\n\nDraft.\n');
  write(dir, 'specs/demo/tasks.md', GATE_TASKS);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-qm', 'base']);
  write(dir, 'specs/demo/intent.md', recordedIntent(scope));
  return dir;
}

async function gate(dir) {
  const lines = [];
  const code = await run('check', ['--gate', '--base=HEAD'], { dir, json: true, out: (text) => lines.push(text) });
  const events = lines.map((line) => JSON.parse(line));
  return { code, report: events[events.length - 1].report };
}

cases("--gate refuses a specification whose recorded scope is a delta (+2)", {
  "--gate refuses a specification whose recorded scope is a delta": async () => {
  const dir = gateRepository('intent.md');
  try {
    const { code, report } = await gate(dir);
    const findings = report.checked[0].findings.filter((finding) => finding.code === 'RECORD_SCOPE_NARROW');

    assert.equal(code, 1);
    assert.equal(findings.length, 1, 'the gate carries the checker\'s finding instead of accepting the record');
    assert.equal(findings[0].severity, 'critical');
    assert.match(findings[0].message, /tasks\.md/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--gate passes a specification whose recorded scope is complete": async () => {
  const dir = gateRepository('intent.md, tasks.md, src/demo.js');
  try {
    const { code, report } = await gate(dir);

    assert.equal(code, 0);
    assert.deepEqual(report.checked.flatMap((entry) => entry.findings.map((finding) => finding.code)), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a self-closed review is an info finding a plain run passes and --strict fails": async () => {
  const dir = fileURLToPath(new URL('../fixtures/review-self-closed', import.meta.url));

  const plain = await check(dir, ['--file', 'specs/demo/review.md']);
  assert.equal(plain.code, 0);
  const [info] = plain.report.checked.flatMap((entry) => entry.findings);
  assert.equal(info.code, 'REVIEW_SELF_CLOSED');
  assert.equal(info.severity, 'info');
  assert.equal(info.line, 3);
  assert.match(info.message, /^closed by the author under self-review: /);

  const strict = await check(dir, ['--file', 'specs/demo/review.md', '--strict']);
  assert.equal(strict.code, 1);
  const [escalated] = strict.report.checked.flatMap((entry) => entry.findings);
  assert.equal(escalated.severity, 'warn');
},
});


// The self-review note is the one finding `--strict` escalates without a warning being present: a
// project that forbids self-closing turns the observation into the failure of the same switch.

cases("--strict fails the run on a warning while --fail-on=critical passes it (+2)", {
  "--strict fails the run on a warning while --fail-on=critical passes it": async () => {
  const dir = project();
  try {
    cpSync(CLEAN_FIXTURE, dir, { recursive: true });

    const relaxed = await check(dir, []);
    assert.equal(relaxed.code, 0, JSON.stringify(relaxed.report.summary));
    assert.equal(relaxed.report.summary.critical, 0);
    assert.ok(relaxed.report.summary.warn > 0, 'the fixture carries at least one warning');

    const strict = await check(dir, ['--strict']);
    assert.equal(strict.code, 1);
    assert.deepEqual(strict.report.summary, relaxed.report.summary, 'the report is unchanged');
    const levels = strict.report.checked
      .flatMap((entry) => entry.findings)
      .map((finding) => finding.severity);
    assert.ok(levels.includes('warn'), 'the report keeps the per-finding level');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a specification one requirement over the size guard warns, and --strict is what fails it": async () => {
  const dir = project();
  try {
    cpSync(CLEAN_FIXTURE, dir, { recursive: true });
    write(dir, 'specs/demo/intent.md', largeIntent(13));
    write(dir, 'specs/demo/tasks.md', largeTasks(13));

    const relaxed = await check(dir, []);
    assert.equal(relaxed.code, 0, JSON.stringify(relaxed.report.summary));
    const sized = relaxed.report.checked
      .flatMap((entry) => entry.findings)
      .filter((finding) => finding.code === 'SPEC_TOO_LARGE');
    assert.equal(sized.length, 1, 'thirteen requirements are one finding');
    assert.equal(sized[0].severity, 'warn');
    assert.match(sized[0].message, /13 requirements, more than 12/);

    const strict = await check(dir, ['--strict']);
    assert.equal(strict.code, 1, '--strict fails the run on the size warning');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a specification at the ceiling carries no size finding": async () => {
  const dir = project();
  try {
    cpSync(CLEAN_FIXTURE, dir, { recursive: true });
    write(dir, 'specs/demo/intent.md', largeIntent(12));
    write(dir, 'specs/demo/tasks.md', largeTasks(12));

    const { report } = await check(dir, []);

    assert.equal(
      report.checked.flatMap((entry) => entry.findings).filter((finding) => finding.code === 'SPEC_TOO_LARGE').length,
      0,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The size guard at the authoring door: a specification one requirement over the ceiling is a
// warning, so a plain run still exits 0 and only `--strict` fails it.
function largeIntent(count) {
  const blocks = Array.from({ length: count }, (_, index) => {
    const number = index + 1;
    return `### Requirement ${number}: Answer ${number}\n\n#### Acceptance Criteria\n\n`
      + `1. WHEN the command runs THE TOOL SHALL print answer ${number} (check: test/demo.test.js).\n`;
  });
  return `---\nstatus: grilled\nupdated: 2026-12-07\nrevision: 1\n---\n\n# Intent: demo\n\n`
    + `## Scope\n\nOne visible behaviour per requirement.\n\n## Non-Goals\n\nNothing beyond them.\n\n`
    + blocks.join('\n');
}

function largeTasks(count) {
  const refs = Array.from({ length: count }, (_, index) => `${index + 1}.1`).join(', ');
  return '# Tasks: demo\n\n'
    + '- [ ] 1. Print the answers\n'
    + '  - Files: `src/demo.js`\n'
    + '  - Outputs: `src/demo.js`\n'
    + '  - Inputs: none\n'
    + '  - The command prints every answer.\n'
    + '  - _Type: backend_\n'
    + `  - _Requirements: ${refs}_\n`
    + '  - _Tests: yes_\n\n'
    + '## Task Dependency Graph\n\n'
    + '```json\n{"waves":[{"id":1,"tasks":[1]}]}\n```\n';
}
