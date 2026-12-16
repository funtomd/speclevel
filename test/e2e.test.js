// End-to-end proofs for the whole command surface (Requirement 1.5, 2.5, 3.1, 35.3; task 46).
//
// One scratch project is built once in the OS temp directory and every step of the surface is one
// `test(...)` over it: `init`, `baseline`, `new`, `status`, `start`, `plan`, `context`, `claim`,
// `done`, `ship`, `check`, the merge gate and the incremental mode. Each step runs the real CLI
// boundary in-process (the same `main()` the binary calls, with the process streams captured), so
// the exit code, the two streams and the file the step changed are judged at the boundary this
// suite exists to prove; the installed binary's own process exit is covered by the binary test in
// test/commands/transition.test.js.
//
// The project is a fresh git repository with a local identity and one initial commit, so `claim`,
// `done` and the merge gate exercise real history. A second run of `new` and a different `start`
// prove the two refusals that are state, not faults. The four negative cases live in their own
// scratch copies, because each one needs a tree the happy path must never have.
//
// Finally the authoring loop of task 39 is replayed on a third specification: each `add` command
// writes its skeleton, the skeleton is resolved to its filled form, the matching `check --only`
// gates it, and the whole-spec gate then finds no mechanical finding at all.
//
// A separate scratch repository then drives the light lane end to end (Requirement 7.8): `new
// --kind light` writes one brief and no heavy artifact, `start` opens its lifecycle, the claim
// family moves its one state line with every other byte preserved, `check` judges the brief
// rather than the heavy suite, and `ship` closes it. A second light brief, carrying one critical
// defect, is the negative case that proves `check` still reports a file:line and exits 1.
//
// Both kinds close through a review artifact whose rounds carry their mode (task 5, Requirements
// 2.1 and 4.1): the light lane's rounds say `mode light`, the heavy lane's say `mode heavy` in the
// base fan-out-and-merge shape, and `check` reads both with no finding — the mode is provenance the
// checker parses off the verdict line, never a finding. The delta refusal has no subprocess behind
// it, so it is asserted in the skill's own test and not here.

import test, { after, before } from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../test-support/cli.js';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chatCommandFile, chatCommandRows } from '../src/verbs.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');
const OPENCODE_COMMANDS = [
  ...chatCommandRows().map((row) => `.opencode/commands/${chatCommandFile(row)}`),
  '.opencode/commands/speclevel-review.md',
  '.opencode/commands/speclevel.md',
].sort();

// A fixed identity keeps a machine without a global git identity working, and `autocrlf` off keeps
// the bytes `git show` returns equal to the bytes the commands write.
const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Test Owner',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test Owner',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

// The em dash the principles rule grammar requires between the title and the statement.
const DASH = '\u2014';

// The detection reads the home directory and the execution path, so every command in this file is
// run on one machine: an empty home directory, and a PATH holding the one directory `git` lives in
// and no agent binary. A host carrying `claude` would otherwise install a kit this file never writes.
const MACHINE = mkdtempSync(path.join(tmpdir(), 'speclevel-e2e-machine-'));

function executableDirectory(name) {
  const lookup = process.platform === 'win32'
    ? spawnSync('where', [name], { encoding: 'utf8', windowsHide: true })
    : spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' });
  const first = (lookup.stdout ?? '').split(/\r?\n/).map((line) => line.trim()).find((line) => line !== '');
  return first === undefined ? null : path.dirname(first);
}

const GIT_DIRECTORY = executableDirectory('git');
const MACHINE_PATH = [MACHINE, GIT_DIRECTORY].filter((directory) => directory !== null).join(path.delimiter);

let dir;
let initialCommit;
let workCommit;

function git(cwd, args) {
  const result = spawnSync('git', [
    '-c', 'user.name=Test Owner',
    '-c', 'user.email=test@example.invalid',
    '-c', 'core.autocrlf=false',
    '-c', 'commit.gpgsign=false',
    ...args,
  ], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV },
    shell: false,
    windowsHide: true,
  });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

// The boundary under test: the CLI entry point, the two streams, and the project as cwd.
function cli(cwd, args) {
  const result = runCli(args, {
    cwd,
    env: {
      ...process.env,
      ...GIT_ENV,
      SPECLEVEL_OWNER: '',
      HOME: MACHINE,
      USERPROFILE: MACHINE,
      PATH: MACHINE_PATH,
      Path: MACHINE_PATH,
    },
  });
  assert.equal(result.error, undefined, String(result.error));
  return result;
}

// A project file is written with LF here, but `core.autocrlf=true` is not the only way a checked
// out or rebuilt file arrives with CRLF, so the read normalises before any anchored assertion.
function read(projectDir, relative) {
  return readFileSync(path.join(projectDir, ...relative.split('/')), 'utf8').replace(/\r\n/g, '\n');
}

function write(projectDir, relative, text) {
  const full = path.join(projectDir, ...relative.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function block(lines) {
  return `${lines.join('\n')}\n`;
}

// The answering grill a heavy specification needs before it may enter `grilled` (the R_GRILL lock):
// three questions, each answered with a change, and no placeholder marker left.
function answerGrill(projectDir, spec) {
  write(projectDir, `specs/${spec}/grill.md`, block([
    `# Grill: ${spec}`,
    '',
    '### Q1. What is printed?',
    '',
    '**Answer.** The answer line.',
    '',
    '**Change.** Requirement 1 names the one line.',
    '',
    '### Q2. What happens on empty input?',
    '',
    '**Answer.** The empty-input code is printed.',
    '',
    '**Change.** Requirement 1 gained the error code.',
    '',
    '### Q3. Where does the contract live?',
    '',
    '**Answer.** Under the contracts directory.',
    '',
    '**Change.** The architecture names `contracts/core.md`.',
  ]));
}

// The reviewing flow's two writes (contracts/review.md, "The round"): the round the skill appends
// and the frontmatter verdict it records beside it — the two facts `status <slug> approved` reads
// before it writes (contracts/lifecycle.md, "The review lock").
function reviewRound(projectDir, spec, artifact = 'intent.md', date = '2026-12-07') {
  write(projectDir, `specs/${spec}/review.md`, block([
    `## Round 1 \u2014 ${date} \u2014 spec-review`,
    '',
    '- agent: spec-review',
    '- model: test',
    `- date: ${date}`,
    '- kind: text',
    '- verdict: APPROVED',
    '',
    '**Verdict: APPROVED** \u00b7 0 blockers',
  ]));
  const file = `specs/${spec}/${artifact}`;
  write(projectDir, file, read(projectDir, file).replace('\nverdict:\n', '\nverdict: APPROVED\n'));
}

// The value of one key of the leading frontmatter block, or null when the block or the key is absent.
function frontmatterValue(text, key) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (match === null) {
    return null;
  }
  for (const line of match[1].split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon === -1) {
      continue;
    }
    if (line.slice(0, colon).trim() === key) {
      return line.slice(colon + 1).trim();
    }
  }
  return null;
}

// Every path under `root`, sorted: "nothing was written" is compared against the whole tree.
function listing(root) {
  const found = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      const relative = path.relative(root, full).split(path.sep).join('/');
      if (entry.isDirectory()) {
        found.push(`${relative}/`);
        walk(full);
      } else {
        found.push(relative);
      }
    }
  };
  walk(root);
  return found.sort();
}

// Every path under `root` with its bytes, so "nothing was written" is a byte comparison rather than
// a listing: a path that appears is a write, and so is a byte that changed under an existing one.
function treeBytes(root) {
  return listing(root).map((relative) => [
    relative,
    relative.endsWith('/')
      ? ''
      : readFileSync(path.join(root, ...relative.split('/'))).toString('base64'),
  ]);
}

// The report of a `--json` run: the last non-empty line is the payload.
function lastReport(result) {
  const lines = result.stdout.split(/\r?\n/).filter((line) => line.trim() !== '');
  const payload = JSON.parse(lines[lines.length - 1]);
  assert.equal(payload.event, 'report', 'the last JSON line must be the report');
  return payload.report;
}

function scratch(name) {
  return mkdtempSync(path.join(tmpdir(), `speclevel-e2e-${name}-`));
}

before(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'speclevel-e2e-'));
  git(dir, ['init', '-q']);
});

after(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(MACHINE, { recursive: true, force: true });
});

// Step 1: `init --templates` lays out the workspace, the project copy of the template set and the
// opencode convention it detects when no agent directory exists. The one initial commit records that
// scaffold, so the merge gate of step 12 judges only what a later step touched. The opt-in is what
// this long walk needs: step 13 expects the ignored `_template` directory to exist.
cases("init --templates writes the workspace, the template copy and the managed block (+2)", {
  "init --templates writes the workspace, the template copy and the managed block": () => {
  const result = cli(dir, ['init', '--templates']);
  assert.equal(result.status, 0, result.stderr);

  const config = JSON.parse(read(dir, '.speclevel/config.json'));
  assert.equal(config.version, 1);
  assert.equal(config.specsDir, 'specs');
  assert.deepEqual(config.agents, ['opencode']);

  for (const relative of [
    'specs/_template/intent.md',
    'specs/_template/architecture.md',
    'specs/_template/tasks.md',
    'specs/_template/grill.md',
    'specs/_template/deviations.md',
    'specs/_template/amendment.md',
    'specs/_template/contracts/example.md',
  ]) {
    assert.ok(existsSync(path.join(dir, ...relative.split('/'))), `${relative} must exist`);
  }

  assert.match(read(dir, 'AGENTS.md'), /<!-- speclevel:entry:start -->/);
  for (const relative of [
    '.opencode/skills/speclevel/SKILL.md',
    '.opencode/skills/speclevel-format/SKILL.md',
    '.opencode/skills/speclevel-author/SKILL.md',
    '.opencode/skills/speclevel-light/SKILL.md',
    '.opencode/skills/speclevel-grill/SKILL.md',
    '.opencode/skills/speclevel-execute/SKILL.md',
    '.opencode/skills/speclevel-review/SKILL.md',
    '.opencode/agents/speclevel-review.md',
    '.opencode/commands/speclevel.md',
  ]) {
    assert.ok(existsSync(path.join(dir, ...relative.split('/'))), `${relative} must exist`);
  }
  assert.match(result.stdout, /created \.speclevel\/config\.json/);

  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'initial scaffold']);
  initialCommit = git(dir, ['rev-parse', 'HEAD']);
},
  "a default init copies no template and leaves the scaffolded project committable and clean": () => {
  const project = lightProject('fresh-default');
  try {
    const initialised = cli(project, ['init']);
    assert.equal(initialised.status, 0, initialised.stderr);

    const untracked = git(project, ['status', '--porcelain', '-uall'])
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => line.slice(3));
    assert.deepEqual(
      [...untracked].sort(),
      [
        '.gitignore',
        '.opencode/agents/speclevel-review.md',
        ...OPENCODE_COMMANDS,
        '.opencode/skills/explore-spec/SKILL.md',
        '.opencode/skills/speclevel-author/SKILL.md',
        '.opencode/skills/speclevel-execute/SKILL.md',
        '.opencode/skills/speclevel-format/SKILL.md',
        '.opencode/skills/speclevel-grill/SKILL.md',
        '.opencode/skills/speclevel-light/SKILL.md',
        '.opencode/skills/speclevel-review/SKILL.md',
        '.opencode/skills/speclevel/SKILL.md',
        '.speclevel/config.json',
        '.speclevel/install.json',
        '.speclevel/profiles/default.json',
        '.speclevel/profiles/expanded.json',
        '.speclevel/schema/heavy.yaml',
        '.speclevel/schema/light.yaml',
        'AGENTS.md',
        'CLAUDE.md',
        'principles.md',
      ],
      'after init alone the untracked set is the config, its record, the rules, both instruction files and the agent integration',
    );

    const created = cli(project, ['new', 'demo']);
    assert.equal(created.status, 0, created.stderr);
    git(project, ['add', '-A']);
    git(project, ['commit', '-q', '-m', 'scaffold']);

    const checked = cli(project, ['check', 'specs/demo']);
    assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`);
    assert.equal(
      git(project, ['status', '--porcelain', '-uall']),
      '',
      'neither the template tree nor the run state is committable',
    );
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
  "baseline demo writes the artifacts as a draft": () => {
  const result = cli(dir, ['baseline', 'demo']);
  assert.equal(result.status, 0, result.stderr);

  for (const relative of [
    'specs/demo/intent.md',
    'specs/demo/architecture.md',
    'specs/demo/tasks.md',
    'specs/demo/grill.md',
  ]) {
    assert.ok(existsSync(path.join(dir, ...relative.split('/'))), `${relative} must exist`);
  }
  assert.equal(frontmatterValue(read(dir, 'specs/demo/intent.md'), 'status'), 'draft');
  assert.match(result.stdout, /created specs\/demo\/intent\.md/);
},
});

// Step 1b: the default run and the owner's two acceptance cases, in a repository that starts empty.
// `init` writes the configuration, the agent integration and the ignore block, and no template; a
// scaffolded specification committed on top of that can be checked without leaving a dirty tree,
// because the run state beside it is ignored.

// Step 2: `baseline demo` scaffolds from the templates; its generated specification is a draft.

// Step 3: `new` writes a second skeleton, and a repeat on the same target is a refusal, not a fault.
cases("new second writes a skeleton and a repeat is refused (+2)", {
  "new second writes a skeleton and a repeat is refused": () => {
  const first = cli(dir, ['new', 'second']);
  assert.equal(first.status, 0, first.stderr);
  for (const relative of [
    'specs/second/intent.md',
    'specs/second/architecture.md',
    'specs/second/tasks.md',
    'specs/second/grill.md',
  ]) {
    assert.ok(existsSync(path.join(dir, ...relative.split('/'))), `${relative} must exist`);
  }
  const contracts = path.join(dir, 'specs', 'second', 'contracts');
  assert.ok(existsSync(contracts), 'the contracts directory is created empty');
  assert.deepEqual(readdirSync(contracts), [], 'no example contract is written');

  // The template's placeholder outputs are the ones every skeleton copies, so two skeletons in one
  // project would claim the same path; this unit names its own before the whole-tree relation reads
  // the plans.
  write(dir, 'specs/second/tasks.md', read(dir, 'specs/second/tasks.md')
    .replaceAll('src/example.js', 'src/second.js')
    .replaceAll('test/example.test.js', 'test/second.test.js'));

  const again = cli(dir, ['new', 'second']);
  assert.equal(again.status, 1, 'E_SPEC_EXISTS is a refusal and exits 1');
  assert.match(again.stderr, /E_SPEC_EXISTS/);
},
  "status demo grilled moves the frontmatter": () => {
  write(dir, 'specs/demo/intent.md', block([
    '---',
    'kind: heavy',
    'status: draft',
    'branch:',
    'started:',
    'shipped:',
    'archived:',
    'verdict:',
    'reviewed:',
    'blockers:',
    'updated: 2026-12-07',
    'revision: 1',
    'stage-intent: agent',
    'stage-requirements: human',
    'stage-clarify: agent',
    'stage-design: agent',
    'stage-contracts: agent',
    'stage-tasks: agent',
    '---',
    '',
    '# Intent: demo',
    '',
    '## Scope',
    '',
    'One visible behaviour behind one command.',
    '',
    '## Non-Goals',
    '',
    'Nothing beyond that behaviour.',
    '',
    '### Requirement 1: A visible answer',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js).',
    '2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: test/demo.test.js).',
    '',
    '#### Boundaries',
    '',
    '| input | normalize | refusals (in order) | after |',
    '| --- | --- | --- | --- |',
    '| input | trim | E_EMPTY | unchanged |',
    '',
    '### Requirement 2: The external account is recorded',
    '',
    'As a maintainer, I want the account identifier recorded, so that the next task can read it.',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the account is created THEN THE NOTE SHALL carry its identifier (check: test/demo.test.js).',
  ]));
  write(dir, 'specs/demo/grill.md', block([
    '# Grill: demo',
    '',
    '### Q1. What is printed?',
    '',
    '**Answer.** The answer line.',
    '',
    '**Change.** Requirement 1 names the one line.',
    '',
    '### Q2. What happens on empty input?',
    '',
    '**Answer.** The empty-input code is printed.',
    '',
    '**Change.** Requirement 1 gained the error code.',
    '',
    '### Q3. Where does the contract live?',
    '',
    '**Answer.** Under the contracts directory.',
    '',
    '**Change.** The architecture names `contracts/core.md`.',
  ]));

  // The scaffold's remaining placeholder markers are answered before the specification is started.
  for (const file of [
    'specs/demo/architecture.md',
    'specs/demo/tasks.md',
  ]) {
    write(dir, file, read(dir, file).replaceAll('TODO', 'the resolved detail'));
  }

  const result = cli(dir, ['status', 'demo', 'grilled']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'demo: draft -> grilled');
  assert.equal(frontmatterValue(read(dir, 'specs/demo/intent.md'), 'status'), 'grilled');
},
  "start demo requires the approval, records the branch and refuses a different one": () => {
  const unapproved = cli(dir, ['start', 'demo', '--branch', 'feature/demo']);
  assert.equal(unapproved.status, 1, 'a start before the approval is refused');
  assert.match(unapproved.stderr, /^R_APPROVED: /);
  assert.match(unapproved.stderr, /speclevel status demo approved/);

  reviewRound(dir, 'demo');
  const approved = cli(dir, [
    'status', 'demo', 'approved', '--agreed-by', 'e2e',
  ]);
  assert.equal(approved.status, 0, approved.stderr);

  const started = cli(dir, ['start', 'demo', '--branch', 'feature/demo']);
  assert.equal(started.status, 0, started.stderr);
  assert.match(started.stdout, /^demo: approved -> in-progress$/m);
  assert.match(started.stdout, /^wave 0 \u00b7 1 open$/m);
  assert.match(started.stdout, /^1\. Write the example module$/m);
  assert.match(started.stdout, /^  claim: speclevel claim demo 1$/m);

  const intent = read(dir, 'specs/demo/intent.md');
  assert.equal(frontmatterValue(intent, 'status'), 'in-progress');
  assert.equal(frontmatterValue(intent, 'branch'), 'feature/demo');
  assert.match(frontmatterValue(intent, 'started'), /^\d{4}-\d{2}-\d{2}$/);

  const again = cli(dir, ['start', 'demo', '--branch', 'feature/other']);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /E_TRANSITION/);
},
});

// Step 4: `status` moves the frontmatter forward and prints the documented one-line result. The
// authoring artifacts are filled first, because `start` refuses a specification whose own check is
// red and a `new` skeleton is red by design (its placeholders are critical findings).

// Step 5: the human approves, and `start` records the branch and the start date. A start before
// the approval is a refusal, and a differing branch on the same state is E_TRANSITION at exit 1.

// Step 6: `plan` prints one block per wave and the next task a worker may take.
cases("plan demo prints the wave and the next task (+2)", {
  "plan demo prints the wave and the next task": () => {
  const result = cli(dir, ['plan', 'demo']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^wave 0$/m);
  assert.match(result.stdout, /^1 ready wave 0 blocked-by none Write the example module$/m);
  assert.match(result.stdout, /^next: 1$/m);
},
  "context demo 1 prints the four sections and omits the empty one": () => {
  const result = cli(dir, ['context', 'demo', '1']);
  assert.equal(result.status, 0, result.stderr);
  for (const title of ['Requirements', 'Architecture', 'Task', 'Verification']) {
    assert.match(result.stdout, new RegExp(`^## ${title} - `, 'm'), `the ${title} section is missing`);
  }
  assert.doesNotMatch(result.stdout, /^## Contracts/m, 'a specification that holds no contract prints no Contracts heading');
  assert.match(result.stdout, /^## Requirements - specs\/demo\/intent\.md$/m);
},
  "claim demo 1 marks the line, writes the evidence and commits": () => {
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'specifications']);
  const beforeClaim = git(dir, ['rev-parse', 'HEAD']);

  const result = cli(dir, ['claim', 'demo', '1', '--owner', 'e2e']);
  assert.equal(result.status, 0, result.stderr);

  const tasks = read(dir, 'specs/demo/tasks.md');
  assert.match(tasks, /^- \[~\] 1\. Write the example module <!-- owner: e2e -->$/m);

  const evidence = JSON.parse(read(dir, 'specs/demo/evidence/1.json'));
  assert.equal(evidence.task, '1');
  assert.equal(evidence.owner, 'e2e');
  assert.equal(evidence.doneAt, null);
  assert.match(evidence.claimedAt, /^\d{4}-\d{2}-\d{2}T/);

  assert.notEqual(git(dir, ['rev-parse', 'HEAD']), beforeClaim, 'claim must commit the change');
},
});

// Step 7: `context` prints the five sections of the bundle, in contract order.

// Step 8: `claim` marks the line, records the owner in the comment, writes the evidence file and
// commits the two. The specification files are committed first, which is what a claim requires.

// Step 9: the work between claim and done is a commit, so the evidence lists the files the task
// actually changed; `done` closes the marker and drops the owner comment.
cases("done demo 1 closes the marker and fills the evidence files (+2)", {
  "done demo 1 closes the marker and fills the evidence files": () => {
  write(dir, 'src/example.js', 'export const answer = 42;\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'work on demo']);
  workCommit = git(dir, ['rev-parse', 'HEAD']);

  const result = cli(dir, ['done', 'demo', '1', '--owner', 'e2e']);
  assert.equal(result.status, 0, result.stderr);

  const tasks = read(dir, 'specs/demo/tasks.md');
  assert.match(tasks, /^- \[x\] 1\. Write the example module$/m);
  assert.doesNotMatch(tasks, /owner:/);

  const evidence = JSON.parse(read(dir, 'specs/demo/evidence/1.json'));
  assert.ok(Array.isArray(evidence.files), 'files must be a list');
  // The work the task produced, never the specification's own bookkeeping: the marker and the
  // evidence file are not changed paths.
  assert.deepEqual(evidence.files, ['src/example.js']);
  assert.match(evidence.doneAt, /^\d{4}-\d{2}-\d{2}T/);
},
  "ship demo refuses a specification that was never closed": () => {
  const result = cli(dir, ['ship', 'demo', '--commit', workCommit]);
  assert.equal(result.status, 1, 'a ship before the closing checks is refused');
  assert.match(result.stderr, /^E_TRANSITION: /);
  assert.match(result.stderr, /speclevel close demo/);
  assert.equal(frontmatterValue(read(dir, 'specs/demo/intent.md'), 'status'), 'in-progress');
},
  "close and ship finish the specification, and check exits 0": () => {
  write(dir, 'specs/demo/intent.md', block([
    '---',
    'status: in-progress',
    'agreed_by: e2e',
    'agreed_at: 2026-12-07',
    'branch: feature/demo',
    'started: 2026-12-07',
    'shipped:',
    'verdict: APPROVED',
    'reviewed: 2026-12-07',
    'blockers: 0',
    'updated: 2026-12-07',
    'revision: 1',
    '---',
    '',
    '# Intent: demo',
    '',
    '## Scope',
    '',
    'One visible behaviour behind one command.',
    '',
    '## Non-Goals',
    '',
    'Nothing beyond that behaviour.',
    '',
    '### Requirement 1: A visible answer',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js > the answer).',
    '2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: test/demo.test.js > E_EMPTY).',
    '',
    '#### Boundaries',
    '',
    '| input | normalize | refusals (in order) | after |',
    '| --- | --- | --- | --- |',
    '| input | trim | E_EMPTY | unchanged |',
  ]));
  write(dir, 'test/demo.test.js', "test('the answer', () => {});\ntest('E_EMPTY', () => {});\n");

  write(dir, 'specs/demo/architecture.md', block([
    '# Architecture: demo',
    '',
    '## Components',
    '',
    'One command module.',
    '',
    '## Data Model',
    '',
    'No stored data.',
    '',
    '## Error Model',
    '',
    'One error code.',
    '',
    '## CLI Surface',
    '',
    'One command.',
    '',
    '## Testing',
    '',
    'The demo test.',
    '',
    'The command is specified in `contracts/core.md`.',
  ]));

  write(dir, 'specs/demo/tasks.md', block([
    '# Tasks: demo',
    '',
    '- [x] 1. Print the answer',
    '  - Files: `src/demo.js`',
    '  - Outputs: `src/demo.js`',
    '  - Inputs: none',
    '  - The command prints the answer or the empty-input error.',
    '  - _Type: backend_',
    '  - _Requirements: 1.1, 1.2_',
    '  - _Tests: yes_',
    '',
    '## Task Dependency Graph',
    '',
    '```json',
    '{"waves":[{"id":0,"tasks":["1"]}]}',
    '```',
    '',
    '## Constitution Check',
    '',
    '- 1. pass',
    '- 2. pass',
    '- 3. pass',
    '- 4. pass',
    '- 5. pass',
  ]));

  write(dir, 'specs/demo/grill.md', block([
    '# Grill: demo',
    '',
    '### Q1. What is printed?',
    '',
    '**Answer.** The answer line.',
    '',
    '**Change.** Requirement 1 names the one line.',
    '',
    '### Q2. What happens on empty input?',
    '',
    '**Answer.** The empty-input code is printed.',
    '',
    '**Change.** Requirement 1 gained the error code.',
    '',
    '### Q3. Where does the contract live?',
    '',
    '**Answer.** Under the contracts directory.',
    '',
    '**Change.** The architecture names `contracts/core.md`.',
  ]));

  write(dir, 'specs/demo/contracts/core.md', block([
    '# Contract: core',
    '',
    '## Interface',
    '',
    'One command that prints an answer.',
    '',
    '## Inputs',
    '',
    '| Input | Type | Meaning |',
    '| --- | --- | --- |',
    '| `input` | string | The text to answer |',
    '',
    '## Outputs',
    '',
    'The answer as one line.',
    '',
    '## Errors',
    '',
    '| Code | Condition |',
    '| --- | --- |',
    '| `E_EMPTY` | The input is empty |',
  ]));

  write(dir, 'principles.md', block([
    '# Principles',
    '',
    `1. **Visible behaviour** ${DASH} a criterion states what a caller observes.`,
    '   Check: review Does the criterion name an observable effect?',
    '',
    `2. **Announced steps** ${DASH} a blocking step announces itself.`,
    '   Check: review Does the step print its start?',
    '',
    `3. **Stated conditions** ${DASH} every code names its condition.`,
    '   Check: review Does the code carry a condition?',
    '',
    `4. **One root** ${DASH} a specification lives in the specification root.`,
    '   Check: review Does the artifact live outside the root?',
    '',
    `5. **One language** ${DASH} the repository is written in English.`,
    '   Check: review Is the artifact in English?',
  ]));

  // The heavy review is the base one: a text round in the fan-out-and-merge shape (each artifact
  // read in its own pass, one merge pass over the links) and then a closing round, by an agent other
  // than the one that closed the task. The bold verdict line is the base round grammar's, `kind` and
  // `reviewer` are the closing round's fields, and `mode heavy` follows the verdict line in both
  // rounds alike — the checker reads it there and raises no finding for it.
  write(dir, 'specs/demo/review.md', block([
    '# Review: demo',
    '',
    '## Round 1 \u2014 2026-12-07 \u2014 spec-review on test',
    '',
    '- agent: spec-review',
    '- model: test',
    '- date: 2026-12-07',
    '- kind: text',
    '- verdict: APPROVED',
    '',
    '**Verdict: APPROVED** \u00b7 mode heavy \u00b7 0 blockers',
    '',
    'The intent, the architecture, the tasks, the contract and the grill were read in their own',
    'passes and the merge pass found no link the passes disagree on.',
    '',
    '## Round 2 \u2014 2026-12-07 \u2014 spec-review',
    '',
    '- agent: spec-review',
    '- model: test',
    '- date: 2026-12-07',
    '- kind: close',
    '- reviewer: spec-review',
    '- verdict: APPROVED',
    '',
    '**Verdict: APPROVED** \u00b7 mode heavy \u00b7 0 blockers',
    '',
    'Every task is closed, the evidence records the work, and the mechanical check is green.',
  ]));

  const closed = cli(dir, ['close', 'demo']);
  assert.equal(closed.status, 0, `${closed.stdout}\n${closed.stderr}`);
  assert.match(closed.stdout, /^demo: in-progress -> done$/m);
  assert.match(closed.stdout, /^check 5\/5: the closing review is not the last task's author$/m);

  const shipped = cli(dir, ['ship', 'demo', '--commit', workCommit]);
  assert.equal(shipped.status, 0, shipped.stderr);
  const finished = read(dir, 'specs/demo/intent.md');
  assert.equal(frontmatterValue(finished, 'status'), 'shipped');
  assert.equal(frontmatterValue(finished, 'shipped'), workCommit);
  assert.equal(frontmatterValue(finished, 'branch'), 'feature/demo');

  const result = cli(dir, ['check']);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /^1 specs, 0 critical, 0 warn, \d+ info$/m);
},
});

// Step 10: `ship` records a commit only for a specification that was closed; a specification that
// merely ran refuses with E_TRANSITION and names the missing step.

// Step 11: `close` and `ship` finish the specification, and `check` then exits 0 on a project
// nothing is critical in. The baseline scaffold is deliberately red — every placeholder marker is a
// critical finding by design (task 24) — so this step resolves `demo` to the finished state its own
// history describes (its one task done with its evidence, a closing review, its contract valid) and
// proves the whole project then passes.

// Step 12: the merge gate judges only the specifications the diff touched, by their frontmatter.
// `second` is still a draft, so touching its intent makes the gate refuse; approving it makes the
// same diff pass. Its scaffold is restored afterwards, because a red draft is not what the
// whole-tree checks of the later steps judge.
cases("check --gate refuses an unapproved spec and passes an approved one (+2)", {
  "check --gate refuses an unapproved spec and passes an approved one": () => {
  const draft = read(dir, 'specs/second/intent.md');
  const corrected = draft.replace(/\(check: [^)]*\)/g, '(check: cmd: npm test)');
  write(dir, 'specs/second/intent.md', `${corrected}Touched by the gate step.\n`);

  const blocked = cli(dir, ['check', '--gate', '--base', initialCommit, '--json']);
  assert.equal(blocked.status, 1, blocked.stderr);
  const blockedReport = lastReport(blocked);
  const refused = blockedReport.checked.find((entry) => entry.spec === 'specs/second');
  assert.ok(refused !== undefined, 'the gate must judge the touched specification');
  assert.ok(
    refused.findings.some((finding) => finding.code === 'GATE_NOT_APPROVED'),
    JSON.stringify(refused.findings),
  );

  // The same loop a person runs: the grill answered, the state earned, the round written.
  answerGrill(dir, 'second');
  assert.equal(cli(dir, ['status', 'second', 'grilled']).status, 0);
  reviewRound(dir, 'second');
  const approved = cli(dir, [
    'status', 'second', 'approved', '--agreed-by', 'e2e',
  ]);
  assert.equal(approved.status, 0, approved.stderr);
  assert.equal(frontmatterValue(read(dir, 'specs/second/intent.md'), 'status'), 'approved');

  const passing = cli(dir, ['check', '--gate', '--base', initialCommit, '--json']);
  assert.equal(passing.status, 0, `${passing.stdout}\n${passing.stderr}`);
  const passingReport = lastReport(passing);
  const judged = passingReport.checked.find((entry) => entry.spec === 'specs/second');
  assert.deepEqual(judged.findings, []);
  assert.ok(
    passingReport.checked.find((entry) => entry.spec === 'specs/demo').status === 'shipped',
    'the shipped specification must be part of the same gate',
  );

  write(dir, 'specs/second/intent.md', draft);
},
  "check --only=tasks runs one checker": () => {
  const result = cli(dir, ['check', '--only=tasks', '--json']);
  assert.equal(result.status, 0, result.stderr);

  const report = lastReport(result);
  assert.equal(report.subset, 'tasks');
  assert.equal(report.summary.critical, 0);
  assert.equal(report.summary.warn, 0);
  for (const entry of report.checked) {
    for (const finding of entry.findings) {
      assert.equal(finding.code, 'TASK_STATUS', `${entry.spec}: ${JSON.stringify(entry.findings)}`);
    }
  }
  assert.deepEqual(report.global.map((finding) => finding.code), ['SPEC_NAME_IGNORED']);
  assert.match(result.stdout, /TASK_STATUS/);
},
  "check reports a broken specification with a file:line and exits 1": () => {
  const broken = scratch('broken');
  try {
    write(broken, 'specs/broken/intent.md', block([
      '---',
      'status: nonsense',
      'updated: 2026-12-07',
      '---',
      '',
      '# Intent: broken',
      '',
      '## Scope',
      '',
      'One thing.',
      '',
      '## Non-Goals',
      '',
      'Nothing.',
    ]));

    const result = cli(broken, ['check']);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /intent\.md:2 LIFECYCLE_UNKNOWN_STATUS/);
    assert.match(result.stdout, /:\d+ [A-Z][A-Z_]+ /);
  } finally {
    rmSync(broken, { recursive: true, force: true });
  }
},
});

// Step 13: the incremental mode runs one checker over the tree and prints only its codes. The
// report carries `subset: "tasks"`, every specification finding is the tasks checker's own
// `TASK_STATUS`, and the sole global entry is the discovery note for the ignored `_template`
// directory that `init` created — no other checker's code appears anywhere.

// Negative: one critical finding prints as a file:line line and the command exits 1.

// Negative: an unknown command is a usage fault, exit 2, and nothing reaches stdout.
cases("an unknown command is a usage error with exit 2 (+2)", {
  "an unknown command is a usage error with exit 2": () => {
  const result = cli(dir, ['bogus']);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /E_USAGE/);
},
  "a live run lock refuses the second run and writes nothing": () => {
  const held = scratch('held');
  try {
    write(held, 'specs/held/intent.md', block([
      '---',
      'status: draft',
      'updated: 2026-12-07',
      '---',
      '',
      '# Intent: held',
      '',
      '## Scope',
      '',
      'One thing.',
      '',
      '## Non-Goals',
      '',
      'Nothing.',
    ]));
    const lock = block([
      JSON.stringify({
        command: 'check',
        startedAt: '2026-12-07T00:00:00.000Z',
        pid: process.pid,
        args: [],
      }),
    ]);
    write(held, 'specs/held/.run.json', lock);

    const before = listing(held);
    const result = cli(held, ['check', 'specs/held']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /E_RUN_ACTIVE/);
    assert.deepEqual(listing(held), before, 'the refused run must write nothing');
    assert.equal(existsSync(path.join(held, 'specs', 'held', '.run.jsonl')), false);
    assert.equal(read(held, 'specs/held/.run.json'), lock);
  } finally {
    rmSync(held, { recursive: true, force: true });
  }
},
  "a specification outside the specs root is reported only when the path names it": () => {
  const outside = scratch('outside');
  try {
    mkdirSync(path.join(outside, 'specs'), { recursive: true });
    write(outside, '.opencode/specs/hidden/intent.md', block([
      '---',
      'status: draft',
      'updated: 2026-12-07',
      '---',
      '',
      '# Intent: hidden',
      '',
      '## Scope',
      '',
      'One thing.',
      '',
      '## Non-Goals',
      '',
      'Nothing.',
    ]));

    const bare = cli(outside, ['check']);
    assert.equal(bare.status, 0, bare.stdout);
    assert.doesNotMatch(bare.stdout, /SPEC_OUTSIDE_ROOT/);

    const pointed = cli(outside, ['check', '.opencode/specs/hidden']);
    assert.equal(pointed.status, 1, pointed.stderr);
    assert.match(pointed.stdout, /SPEC_OUTSIDE_ROOT/);
    assert.match(pointed.stdout, /\.opencode\/specs\/hidden\/intent\.md/);
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
},
});

// Negative: a live lock refuses the run that did not take it and leaves the tree untouched.

// The outside-root rule: a specification under another tool's tree is not ours, so a bare `check`
// ignores it, and a path pointed at it on purpose is reported rather than silently skipped.

// The authoring loop (task 39, Requirement 35.3): each `add` command owns its block, the block is
// resolved to its filled form, the matching `check --only` gates it, and the whole-spec gate then
// finds no mechanical finding — the only finding an open task may leave is TASK_STATUS.
cases("the authoring loop leaves no mechanical finding at the whole-spec gate (+2)", {
  "the authoring loop leaves no mechanical finding at the whole-spec gate": () => {
  const created = cli(dir, ['new', 'authored']);
  assert.equal(created.status, 0, created.stderr);

  const requirement = cli(dir, ['add', 'authored', 'requirement']);
  assert.equal(requirement.status, 0, requirement.stderr);
  assert.match(requirement.stdout, /intent\.md 3$/m);
  assert.match(read(dir, 'specs/authored/intent.md'), /^### Requirement 3: /m);

  write(dir, 'specs/authored/intent.md', block([
    '---',
    'status: draft',
    'updated: 2026-12-07',
    'revision: 1',
    '---',
    '',
    '# Intent: authored',
    '',
    '## Scope',
    '',
    'The scaffold writes one file and reports one refusal.',
    '',
    '## Non-Goals',
    '',
    'Nothing beyond the single write and its refusal.',
    '',
    '### Requirement 1: The command writes the layout',
    '',
    'As a project author, I want the command to write the layout, so that a project starts from a known shape.',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the command runs THEN THE TOOL SHALL write the layout file (check: test/authored.test.js > write the layout file).',
    '2. WHEN the command runs twice THEN THE TOOL SHALL leave the layout file as it is (check: test/authored.test.js > leave the layout file as it is).',
    '',
    '#### Edge Matrix',
    '',
    '| operation | empty | exhausted | position | repeat | interleave | failure |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    '| writeLayout() | n/a | n/a | n/a | n/a | n/a | n/a |',
    '',
    '### Requirement 2: The command records the account',
    '',
    'As whoever owns the account, I want the command to record the account identifier, so that a later step reads it.',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the account is recorded THEN THE TOOL SHALL write the identifier into the note (check: test/authored.test.js > write the identifier into the note).',
    '',
    '#### Edge Matrix',
    '',
    '| operation | empty | exhausted | position | repeat | interleave | failure |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    '| recordAccount(id) | n/a | n/a | n/a | n/a | n/a | n/a |',
    '',
    '### Requirement 3: The command refuses an empty input',
    '',
    'As a caller, I want an empty input to be refused, so that a blank write never happens.',
    '',
    '#### Acceptance Criteria',
    '',
    '1. IF the input is empty THEN THE TOOL SHALL print E_EMPTY_INPUT (check: test/authored.test.js > E_EMPTY_INPUT).',
    '',
    '#### Boundaries',
    '',
    '| input | normalize | refusals (in order) | after |',
    '| --- | --- | --- | --- |',
    '| input | trim | E_EMPTY_INPUT | unchanged |',
  ]));
  write(dir, 'test/authored.test.js', [
    "test('write the layout file', () => {});",
    "test('leave the layout file as it is', () => {});",
    "test('write the identifier into the note', () => {});",
    "test('E_EMPTY_INPUT', () => {});",
    '',
  ].join('\n'));
  const intentGate = cli(dir, ['check', '--only=intent', 'specs/authored']);
  assert.equal(intentGate.status, 0, intentGate.stdout);

  const contract = cli(dir, ['add', 'authored', 'contract', '--domain', 'core']);
  assert.equal(contract.status, 0, contract.stderr);
  assert.ok(existsSync(path.join(dir, 'specs', 'authored', 'contracts', 'core.md')));

  write(dir, 'specs/authored/contracts/core.md', block([
    '# Contract: core',
    '',
    '## Interface',
    '',
    'One command that writes the layout file.',
    '',
    '## Inputs',
    '',
    '| Input | Type | Required | Meaning |',
    '| --- | --- | --- | --- |',
    '| `input` | string | yes | the text to write |',
    '',
    '## Outputs',
    '',
    '| Output | Type | Meaning |',
    '| --- | --- | --- |',
    '| `ok` | boolean | true when the write succeeded |',
    '',
    '## Errors',
    '',
    '| Code | Condition | Exit |',
    '| --- | --- | --- |',
    '| `E_EMPTY_INPUT` | the input is empty or missing | 2 |',
  ]));
  write(dir, 'specs/authored/architecture.md', block([
    '# Architecture: authored',
    '',
    '## Components',
    '',
    '| Component | Path | Responsibility |',
    '| --- | --- | --- |',
    '| writer | `src/authored.js` | writes the layout file |',
    '',
    '## Data Model',
    '',
    'The layout file `src/authored.js` is the only record.',
    '',
    '## Error Model',
    '',
    '| Code | Condition | Exit |',
    '| --- | --- | --- |',
    '| `E_EMPTY_INPUT` | the input is empty | 2 |',
    '',
    '## CLI Surface',
    '',
    '| Command | Meaning | Exit |',
    '| --- | --- | --- |',
    '| `authored run` | writes the layout | 0 |',
    '',
    '## Data Impact',
    '',
    'Nothing outside the project directory is touched.',
    '',
    '## Testing',
    '',
    '| Layer | Where | What proves it |',
    '| --- | --- | --- |',
    '| unit | `test/authored.test.js` | the write and the refusal |',
    '',
    'The command is specified in `contracts/core.md`.',
  ]));
  const contractsGate = cli(dir, ['check', '--only=contracts', 'specs/authored']);
  assert.equal(contractsGate.status, 0, contractsGate.stdout);
  const architectureGate = cli(dir, ['check', '--only=architecture', 'specs/authored']);
  assert.equal(architectureGate.status, 0, architectureGate.stdout);

  const task = cli(dir, ['add', 'authored', 'task', '--wave', '0']);
  assert.equal(task.status, 0, task.stderr);
  assert.match(task.stdout, /tasks\.md 3$/m);
  const appended = read(dir, 'specs/authored/tasks.md');
  assert.match(appended, /^- \[ \] 3\. /m);
  assert.match(appended, /"tasks": \["1", "2", "3"\]/);

  write(dir, 'specs/authored/tasks.md', block([
    '# Tasks: authored',
    '',
    '- [ ] 1. Write the layout file',
    '  - Files: `src/authored.js`, `test/authored.test.js`',
    '  - Outputs: `src/authored.js`, `test/authored.test.js`',
    '  - Inputs: none',
    '  - The task writes the layout file and its owning test.',
    '  - _Type: backend_',
    '  - _Requirements: 1.1, 1.2_',
    '  - _Tests: yes_',
    '',
    '- [ ] 2. [M] Record the external account',
    '  - Files: `docs/accounts.md`',
    '  - Outputs: `docs/accounts.md`',
    '  - Inputs: `src/authored.js`',
    '  - A person signs up for the account and records the identifier in the note.',
    '  - _Type: docs_',
    '  - _Requirements: 2.1_',
    '  - _Tests: no_',
    '',
    '- [ ] 3. Refuse the empty input',
    '  - Files: `src/authored.js`',
    '  - Outputs: none',
    '  - Inputs: none',
    '  - The writer prints the empty-input code when the input is blank.',
    '  - _Type: backend_',
    '  - _Requirements: 3.1_',
    '  - _Tests: yes_',
    '',
    '## Task Dependency Graph',
    '',
    '```json',
    '{',
    '  "waves": [ { "id": 0, "tasks": ["1", "2", "3"], "dependsOn": [] } ],',
    '  "after": { "2": ["1"] }',
    '}',
    '```',
    '',
    '## Constitution Check',
    '',
    '- 1. pass',
    '- 2. pass',
    '- 3. pass',
    '- 4. pass',
    '- 5. pass',
  ]));
  const tasksGate = cli(dir, ['check', '--only=tasks', 'specs/authored']);
  assert.equal(tasksGate.status, 0, tasksGate.stdout);
  const graphGate = cli(dir, ['check', '--only=graph', 'specs/authored']);
  assert.equal(graphGate.status, 0, graphGate.stdout);

  const question = cli(dir, ['add', 'authored', 'question']);
  assert.equal(question.status, 0, question.stderr);
  assert.match(question.stdout, /grill\.md 4$/m);
  assert.match(read(dir, 'specs/authored/grill.md'), /^### Q4\. /m);

  write(dir, 'specs/authored/grill.md', block([
    '# Grill: authored',
    '',
    '### Q1. What does the command write?',
    '',
    '**Answer.** The layout file.',
    '',
    '**Change.** Requirement 1 names the file.',
    '',
    '### Q2. Who records the account identifier?',
    '',
    '**Answer.** A person records it in the note.',
    '',
    '**Change.** Requirement 2 and its manual task were added.',
    '',
    '### Q3. What happens on an empty input?',
    '',
    '**Answer.** The command prints the empty-input code.',
    '',
    '**Change.** Requirement 3 and the core error table gained the code.',
    '',
    '### Q4. Where does the contract live?',
    '',
    '**Answer.** Under the contracts directory.',
    '',
    '**Change.** The architecture names the contract path `contracts/core.md`.',
  ]));
  const grillGate = cli(dir, ['check', '--only=grill', 'specs/authored']);
  assert.equal(grillGate.status, 0, grillGate.stdout);

  // A draft is skipped by a plain run, so the loop moves it to `grilled` before the whole-spec
  // gate — the state in which an author hands the specification to a reviewer.
  const moved = cli(dir, ['status', 'authored', 'grilled']);
  assert.equal(moved.status, 0, moved.stderr);

  const whole = cli(dir, ['check', '--json']);
  assert.equal(whole.status, 0, `${whole.stdout}\n${whole.stderr}`);
  const report = lastReport(whole);
  assert.equal(report.summary.critical, 0, JSON.stringify(report.summary));
  assert.equal(report.summary.warn, 0, JSON.stringify(report.summary));
  const authored = report.checked.find((entry) => entry.spec === 'specs/authored');
  assert.ok(authored !== undefined, 'the authored specification must be validated');
  assert.ok(authored.findings.length > 0, 'an open task must still report its status');
  for (const finding of authored.findings) {
    // The whole-spec gate is clean: the only informational findings are the
    // open task's status and the absent lane field a base specification carries.
    assert.ok(
      finding.code === 'TASK_STATUS' || finding.code === 'KIND_ABSENT',
      JSON.stringify(authored.findings),
    );
  }
},
  "a light specification is created, claimed, checked and shipped through its plan": () => {
  const project = lightProject('light-lane');
  try {
    const initialised = cli(project, ['init']);
    assert.equal(initialised.status, 0, initialised.stderr);

    const created = cli(project, ['new', 'demo', '--kind', 'light']);
    assert.equal(created.status, 0, created.stderr);
    assert.deepEqual(
      listing(path.join(project, 'specs', 'demo')),
      ['blocks.txt', 'brief.md', 'tasks.md'],
      'the light lane writes its brief, its plan and its block scaffold and no heavy artifact',
    );

    write(project, 'specs/demo/brief.md', lightBrief());
    write(project, 'specs/demo/tasks.md', lightPlan());
    assert.equal(frontmatterValue(read(project, 'specs/demo/brief.md'), 'kind'), 'light');

    // The light lane's loop is the same one: the human approves, then he says begin.
    const grilled = cli(project, ['status', 'demo', 'grilled']);
    assert.equal(grilled.status, 0, grilled.stderr);
    reviewRound(project, 'demo', 'brief.md', '2026-12-08');
    const approved = cli(project, [
      'status', 'demo', 'approved', '--agreed-by', 'e2e',
    ]);
    assert.equal(approved.status, 0, approved.stderr);

    const started = cli(project, ['start', 'demo', '--branch', 'feature/demo']);
    assert.equal(started.status, 0, started.stderr);
    const intent = read(project, 'specs/demo/brief.md');
    assert.equal(frontmatterValue(intent, 'status'), 'in-progress');
    assert.equal(frontmatterValue(intent, 'branch'), 'feature/demo');
    assert.match(frontmatterValue(intent, 'started'), /^\d{4}-\d{2}-\d{2}$/);

    git(project, ['add', '-A']);
    git(project, ['commit', '-q', '-m', 'light specification']);
    const beforeClaimBrief = read(project, 'specs/demo/brief.md');

    const claimed = cli(project, ['claim', 'demo', '1', '--owner', 'e2e']);
    assert.equal(claimed.status, 0, claimed.stderr);
    assert.equal(claimed.stdout.split('\n')[0], 'demo#1:   -> ~', 'the result line opens the output');
    assert.match(claimed.stdout, /^## Task - specs\/demo\/tasks\.md$/m, 'the claim prints the bundle too');
    assert.match(
      read(project, 'specs/demo/tasks.md'),
      /^- \[~\] 1\. Carry the query string through the redirect <!-- owner: e2e -->$/m,
    );
    // The brief's only change is its state line; the plan's only change is the marker.
    assert.deepEqual(changedLines(beforeClaimBrief, read(project, 'specs/demo/brief.md')), [{
      before: 'State: open',
      after: 'State: claimed',
    }]);

    const evidence = JSON.parse(read(project, 'specs/demo/evidence/1.json'));
    assert.equal(evidence.task, '1');
    assert.equal(evidence.owner, 'e2e');
    assert.equal(evidence.doneAt, null);
    // A marker never travels alone: the marker, the state line and the record are one commit.
    const claimedFiles = git(project, ['show', '--name-only', '--pretty=format:', 'HEAD'])
      .split('\n')
      .filter((file) => file !== '')
      .sort();
    assert.deepEqual(claimedFiles, [
      'specs/demo/brief.md',
      'specs/demo/evidence/1.json',
      'specs/demo/tasks.md',
    ]);
    assert.equal(git(project, ['status', '--porcelain']), '', 'the claim leaves a clean tree');

    const checked = cli(project, ['check', 'specs']);
    assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`);
    assert.match(checked.stdout, /^1 specs, 0 critical, \d+ warn, \d+ info$/m);

    const beforeDoneBrief = read(project, 'specs/demo/brief.md');
    const done = cli(project, ['done', 'demo', '1', '--owner', 'e2e']);
    assert.equal(done.status, 0, done.stderr);
    const afterDoneBrief = read(project, 'specs/demo/brief.md');
    // The last `done` moves the lifecycle with the plan: the status becomes `done` and the state
    // line reads `done` in the same write; `updated` may restamp to today.
    const doneChanges = changedLines(beforeDoneBrief, afterDoneBrief);
    const doneKeys = doneChanges.map((pair) => pair.before.slice(0, pair.before.indexOf(':')));
    assert.ok(
      doneKeys.every((key) => ['status', 'updated', 'State'].includes(key)),
      JSON.stringify(doneChanges),
    );
    assert.ok(
      doneChanges.some((pair) => pair.before === 'status: in-progress' && pair.after === 'status: done'),
      JSON.stringify(doneChanges),
    );
    assert.ok(
      doneChanges.some((pair) => pair.before === 'State: claimed' && pair.after === 'State: done'),
      JSON.stringify(doneChanges),
    );
    assert.equal(frontmatterValue(afterDoneBrief, 'status'), 'done');
    assert.match(read(project, 'specs/demo/tasks.md'), /^- \[x\] 1\. Carry the query string through the redirect$/m);
    assert.doesNotMatch(afterDoneBrief, /owner:/);

    // The light review is one pass over the brief, its plan, the diff and the rounds, so its text
    // round is one round, and the closing round the command opens receives the same verdict line.
    // Both carry `mode light` after the verdict, which is where the checker reads the mode and where
    // it raises nothing: a round's mode is provenance and never a finding.
    write(project, 'specs/demo/review.md', block([
      '# Review: demo',
      '',
      '## Round 1 \u2014 2026-12-08 \u2014 spec-review on test',
      '',
      '- agent: spec-review',
      '- model: test',
      '- date: 2026-12-08',
      '- kind: text',
      '- verdict: APPROVED',
      '',
      '**Verdict: APPROVED** \u00b7 mode light \u00b7 0 blockers',
      '',
      'The brief, its plan and the diff were read in one pass; no criterion failed its own check and',
      'the diff stays inside the boundary the brief states.',
      '',
      '## Round 2 \u2014 2026-12-08 \u2014 spec-review',
      '',
      '- agent: spec-review',
      '- model: test',
      '- date: 2026-12-08',
      '- kind: close',
      '- reviewer: spec-review',
      '- verdict: APPROVED',
      '',
      '**Verdict: APPROVED** \u00b7 mode light \u00b7 0 blockers',
    ]));
    const roundsBeforeClose = read(project, 'specs/demo/review.md');
    const closed = cli(project, ['close', 'demo']);
    assert.equal(closed.status, 0, `${closed.stdout}\n${closed.stderr}`);
    assert.equal(frontmatterValue(read(project, 'specs/demo/brief.md'), 'status'), 'done');
    assert.equal(
      read(project, 'specs/demo/review.md'),
      roundsBeforeClose,
      'close reads the rounds and rewrites none of them',
    );

    // `close` judged the tree itself; this is the same surface read alone, and it proves the two
    // mode-carrying rounds are what the checker calls green rather than a round it skipped.
    const afterClose = cli(project, ['check', 'specs']);
    assert.equal(afterClose.status, 0, `${afterClose.stdout}\n${afterClose.stderr}`);
    assert.match(afterClose.stdout, /^1 specs, 0 critical, \d+ warn, \d+ info$/m);

    const sha = git(project, ['rev-parse', 'HEAD']);
    const beforeShip = read(project, 'specs/demo/brief.md');
    const shipped = cli(project, ['ship', 'demo', '--commit', sha]);
    assert.equal(shipped.status, 0, shipped.stderr);
    const afterShip = read(project, 'specs/demo/brief.md');
    assert.equal(frontmatterValue(afterShip, 'status'), 'shipped');
    assert.equal(frontmatterValue(afterShip, 'shipped'), sha);
    assert.equal(frontmatterValue(afterShip, 'branch'), 'feature/demo');
    assert.match(frontmatterValue(afterShip, 'updated'), /^\d{4}-\d{2}-\d{2}$/);
    assert.match(afterShip, /^State: done$/m, 'ship moves the lifecycle, never the state line');

    const changed = changedLines(beforeShip, afterShip);
    for (const pair of changed) {
      const key = pair.before.slice(0, pair.before.indexOf(':'));
      assert.ok(['status', 'updated', 'shipped'].includes(key), JSON.stringify(changed));
    }
    const keys = changed.map((pair) => pair.before.slice(0, pair.before.indexOf(':')));
    assert.ok(keys.includes('status') && keys.includes('shipped'), JSON.stringify(changed));
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
  "a light brief with a critical defect is reported with a file:line and exits 1": () => {
  const project = scratch('light-broken');
  try {
    const created = cli(project, ['new', 'broken', '--kind', 'light']);
    assert.equal(created.status, 0, created.stderr);

    const defective = lightBrief('grilled').replace(
      '   same query string (check: test/link.test.js).',
      '   same query string.',
    );
    assert.notEqual(defective, lightBrief('grilled'), 'the defect must reach the file');
    write(project, 'specs/broken/brief.md', defective);
    const itemLine = defective.split('\n').findIndex((line) => line.startsWith('1. WHEN')) + 1;

    const result = cli(project, ['check', 'specs']);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, new RegExp(`brief\\.md:${itemLine} BRIEF_AC_UNTESTABLE `));
    assert.match(result.stdout, /^tasks\.md TASK_STATUS /m);
    assert.match(result.stdout, /^1 specs, 1 critical, \d+ warn, \d+ info$/m);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
});

// ---------------------------------------------------------------------------------------------
// The light lane, end to end (Requirement 7.8). One brief is the whole specification: the light
// lane's single task is its `State:` line, the lifecycle block sits in the same file, and the
// evidence record is `evidence/1.json`. The brief below is the one an author writes from the
// template — its markers replaced, one acceptance item carrying its check reference and the
// verification block naming the commands — with no path in `## Behaviour` and no trigger word
// that would raise the declaration to heavy.
// ---------------------------------------------------------------------------------------------

function lightBrief(status = 'draft') {
  return block([
    '---',
    'kind: light',
    'type: change',
    `status: ${status}`,
    'branch:',
    'started:',
    'shipped:',
    'updated: 2026-12-08',
    'verdict:',
    'reviewed:',
    'blockers:',
    'stage-intent: agent',
    'stage-requirements: human',
    'stage-clarify: agent',
    'stage-tasks: agent',
    '---',
    '',
    '# Brief: keep the query string across a redirect',
    '',
    'State: open',
    'Questions: none \u2014 the change is two lines of a command and the owner\u2019s table settled both.',
    '',
    '## Behaviour',
    '',
    'A request to a moved page keeps its query string, so a filtered list stays filtered after',
    'the redirect.',
    '',
    '## Acceptance',
    '',
    '1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry the',
    '   same query string (check: test/link.test.js).',
    '2. WHEN the target page already carries the same parameter THEN THE REDIRECT SHALL keep the',
    '   request value once (check: test/link.test.js).',
    '',
    '## Out of Scope',
    '',
    '- Redirects between hosts.',
    '- The status code of the redirect.',
    '',
    '## Verification',
    '',
    '```bash',
    'npm test',
    'node bin/speclevel.js check specs --fail-on=critical',
    '```',
  ]);
}

// Every line that differs between two renderings of the same file, paired. "One line moved, every
// other byte preserved" is the claim command family's own invariant, so the comparison is literal.
function changedLines(before, after) {
  const left = before.split('\n');
  const right = after.split('\n');
  assert.equal(left.length, right.length, 'the file keeps its line count');
  const changed = [];
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      changed.push({ before: left[index], after: right[index] });
    }
  }
  return changed;
}

function lightProject(name) {
  const project = scratch(name);
  git(project, ['init', '-q']);
  return project;
}

function lightPlan() {
  return block([
    '# Tasks: demo',
    '',
    '- [ ] 1. Carry the query string through the redirect',
    '  - Files: `src/link.js`',
    '  - Outputs: `src/link.js`',
    '  - Inputs: none',
    '  - The redirect keeps the request query string, once.',
    '  - _Type: backend_',
    '  - _Requirements: 1.1, 2.1_',
    '  - _Tests: yes_',
    '',
    '## Task Dependency Graph',
    '',
    '```json',
    '{"waves":[{"id":0,"tasks":["1"]}]}',
    '```',
  ]);
}



// ---------------------------------------------------------------------------------------------
// The surface end to end (Requirements 2.3, 4.4; task 9). A person has two routes to one verb —
// typing it, or saying what he wants — and both must name the same verb and the same slug. The
// sentence route infers both, so it creates nothing until the entry's one question is answered;
// the alias the shipped phrase table carries must reach the verb it stands for.
// ---------------------------------------------------------------------------------------------

cases("a typed verb and its free-text request print the same resolved line (+2)", {
  "a typed verb and its free-text request print the same resolved line": () => {
  const project = scratch('surface-routes');
  try {
    assert.equal(cli(project, ['init']).status, 0);
    assert.equal(cli(project, ['new', 'demo']).status, 0);

    // The typed route: the verb the person chose runs and prints its dispatch line.
    const typed = cli(project, ['spec', 'demo']);
    assert.equal(typed.status, 0, typed.stderr);
    assert.ok(typed.stdout.startsWith('spec demo \u00b7 load speclevel-author\n'));
    assert.ok(typed.stdout.includes('speclevel author <slug> --file <path>'));

    // The sentence route goes through the resolution with the slug the dialogue implies, which is
    // what `--slug` carries; one row matches, so the line prints and nothing else does.
    const free = cli(project, ['resolve', 'write a spec for demo', '--slug', 'demo']);
    assert.equal(free.status, 0, free.stderr);
    assert.equal(free.stdout, 'spec demo, heavy lane\n');

    // The verb and the slug are one string on both routes; the lane is the resolution's own
    // addition, because a typed verb prints none.
    assert.equal(
      typed.stdout.split(' \u00b7 ')[0],
      free.stdout.trim().split(', ')[0],
      'the two routes name one verb and one slug',
    );

    const payload = JSON.parse(
      cli(project, ['resolve', 'write a spec for demo', '--slug', 'demo', '--json']).stdout,
    );
    assert.equal(payload.verb, 'spec');
    assert.equal(payload.slug, 'demo');
    assert.equal(payload.lane, 'heavy');
    assert.equal(payload.line, free.stdout.trim(), 'the JSON line is the printed line');
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
  "free text writes nothing until its one question is answered": () => {
  const project = scratch('surface-question');
  try {
    assert.equal(cli(project, ['init']).status, 0);
    assert.equal(cli(project, ['new', 'demo']).status, 0);

    const before = treeBytes(project);
    const resolved = cli(project, ['resolve', 'fix a bug', '--slug', 'demo']);
    assert.equal(resolved.status, 0, resolved.stderr);
    assert.equal(resolved.stdout, 'fix demo, light lane\n');
    assert.deepEqual(
      treeBytes(project),
      before,
      'the sentence route wrote before the question it exists to ask was answered',
    );

    // A text check of the entry skill, not behavioural proof of the question: the question is asked
    // by the agent that loads the skill, so no process of this binary can print it. Requirement
    // 3.3's assertion lives in `test/skills.test.js`; what the run above proves is that the sentence
    // route created nothing before such a question could be answered, and the entry's text is read
    // here only to show it offers that question over the command the binary printed.
    const entry = readFileSync(path.join(ROOT, 'assets', 'skills', 'entry', 'SKILL.md'), 'utf8')
      .replace(/\r\n/g, '\n');
    assert.match(entry, /print that line and then ask exactly one question/, 'the entry asks once');
    assert.ok(
      entry.includes('ok? (or name another verb)'),
      'the question offers another verb beside the inferred one',
    );
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
  "the alias the phrase table carries reaches the verb it stands for": () => {
  const project = scratch('surface-alias');
  try {
    assert.equal(cli(project, ['init']).status, 0);
    assert.equal(cli(project, ['new', 'demo']).status, 0);

    // `implement` is the `go` phrase (Requirement 2.6): it reaches the same line as the canonical
    // phrase of its family and no other verb's. The typed alias travels with the `go` row, which
    // lands with its command module (`specs/verb-surface/tasks.md`, task 5's recorded debt), so the
    // phrase is the alias the shipped surface carries today.
    const alias = cli(project, ['resolve', 'implement', '--slug', 'demo']);
    const canonical = cli(project, ['resolve', 'continue', '--slug', 'demo']);
    assert.equal(alias.status, 0, alias.stderr);
    assert.equal(canonical.status, 0, canonical.stderr);
    assert.equal(alias.stdout, 'go demo, heavy lane\n');
    assert.equal(alias.stdout, canonical.stdout, 'the alias resolves to its verb and to no other line');
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
});



// The door refuses before it writes (Requirement 4.4; task 9's second criterion): a refused call
// exits 1, leaves every byte of the project as it was, and its stderr names the verb that fixes the
// case after `· run: speclevel `, the one refusal format the unit's contract states. `spec` is
// refused by an approved and by a shipped specification, `task` by a request whose words fire the
// migration trigger, and `fix` opens a fresh slug because the diagnosis is authored with the brief.
cases("the door refusals exit 1, write nothing and name the fixing command; fix opens a fresh slug (+2)", {
  "the door refusals exit 1, write nothing and name the fixing command": () => {
  const project = scratch('surface-doors');
  try {
    assert.equal(cli(project, ['init']).status, 0);
    assert.equal(cli(project, ['new', 'demo']).status, 0);
    // The template's grill is red by design (its answers are placeholders), so it is answered here:
    // a fresh scaffold reaches `grilled` only when the artifact behind the state exists.
    answerGrill(project, 'demo');
    assert.equal(cli(project, ['status', 'demo', 'grilled']).status, 0);
    reviewRound(project, 'demo');
    const approved = cli(project, [
      'status', 'demo', 'approved', '--agreed-by', 'e2e',
    ]);
    assert.equal(approved.status, 0, approved.stderr);
    assert.equal(cli(project, ['new', 'leg', '--kind', 'light']).status, 0);

    const refusals = [
      { args: ['spec', 'demo'], code: /^R_SPEC_EXISTS: /, fix: /· run: speclevel raise demo / },
      {
        args: ['task', 'add a migration to the users table'],
        code: /^R_HEAVY_TRIGGER: /,
        fix: /· run: speclevel spec add a migration /,
      },
    ];
    const before = treeBytes(project);
    for (const { args, code, fix } of refusals) {
      const result = cli(project, args);
      assert.equal(result.status, 1, `${args.join(' ')}: ${result.stderr}`);
      assert.equal(result.stdout, '', `${args.join(' ')} writes nothing to stdout`);
      assert.match(result.stderr, code);
      assert.match(result.stderr, fix);
      assert.deepEqual(treeBytes(project), before, `${args.join(' ')} writes nothing`);
    }

    // `fix` opens a fresh slug: the diagnosis is authored with the brief and checked at `check`.
    const specsBefore = treeBytes(path.join(project, 'specs'));
    const fixed = cli(project, ['fix', 'leg']);
    assert.equal(fixed.status, 0, fixed.stderr);
    assert.equal(fixed.stdout, 'fix leg \u00b7 load speclevel-light\n');
    assert.equal(fixed.stderr, '');
    assert.deepEqual(treeBytes(path.join(project, 'specs')), specsBefore, 'fix opens a slug without writing a specification file');

    // The shipped state is the other half of `spec`'s precondition, and the same door reads it.
    write(
      project,
      'specs/demo/intent.md',
      read(project, 'specs/demo/intent.md').replace('status: approved', 'status: shipped'),
    );
    const shipped = treeBytes(project);
    const refused = cli(project, ['spec', 'demo']);
    assert.equal(refused.status, 1, refused.stderr);
    assert.match(refused.stderr, /^R_SPEC_EXISTS: /);
    assert.match(refused.stderr, /· run: speclevel raise demo /);
    assert.match(refused.stderr, /shipped/, 'the reason names the state that covers the slug');
    assert.deepEqual(treeBytes(project), shipped, 'the refusal writes nothing under a shipped specification either');
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
  "a bare call prints the usage and the summary and exits 0": () => {
  const project = scratch('surface-bare');
  try {
    assert.equal(cli(project, ['init']).status, 0);
    assert.equal(cli(project, ['new', 'demo']).status, 0);

    const result = cli(project, []);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /^speclevel <verb> <argument>\n/);
    assert.match(result.stdout, /^1 specification \u00b7 0 in progress \u00b7 0 approved$/m);
    assert.match(result.stdout, /^specs\/demo {2}heavy {2}draft$/m);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
  "a project lane with a custom artifact needs no code: check exits 0": () => {
  const project = laneProject('third-lane');
  try {
    write(project, 'specs/demo/intent.md', RESEARCH_INTENT);
    write(project, 'test/demo.test.js', "test('the answer', () => {});\n");
    write(project, 'specs/demo/research.md', block([
      '# Research: demo',
      '',
      '## Question',
      '',
      'What is left?',
      '',
      '## Evidence',
      '',
      'The repository.',
    ]));

    const result = cli(project, ['check', '--json']);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

    const report = lastReport(result);
    assert.equal(report.summary.critical, 0, JSON.stringify(report.summary));
    assert.deepEqual(
      report.global.filter((finding) => finding.code !== 'PRINCIPLE_TEMPLATE_UNFILLED'),
      [],
      'the lane file and the installed data files are clean',
    );
    const demo = report.checked.find((entry) => entry.spec === 'specs/demo');
    assert.ok(demo !== undefined, 'the specification selecting the lane was checked');
    assert.deepEqual(demo.findings, [], 'a satisfied third lane reports nothing');

    // The lane's own artifact set is the whole specification: no heavy artifact it omits exists,
    // and the run demanded none of them.
    assert.deepEqual(
      listing(path.join(project, 'specs', 'demo')),
      ['intent.md', 'research.md'],
      'the third lane asked for its artifacts and no heavy artifact',
    );
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
});

// The bare call decides nothing and reports the project (Requirement 1.3, 2.3; task 9): the usage
// line with the table's verbs, one summary line for the one specification, and exit 0.

// ---------------------------------------------------------------------------------------------
// The third lane, end to end (task 16; contracts/data-files.md, contracts/exploration.md).
//
// A lane is data: the binary that ships today reads a project lane file, demands the artifacts it
// declares and checks the sections of its custom artifact, so a project gains a lane without a
// line of code. The first test is the happy path the whole specification exists for; each test
// after it breaks one data class in its own throwaway project and asserts the one finding the
// contract names, with the file and the line the loader points at.
// ---------------------------------------------------------------------------------------------

// A lane of the project's own: `intent` plus a custom `research` artifact with two sections. It
// declares no architecture, contracts, tasks or grill, and the specification below carries none of
// them, which is what makes it a third lane rather than a rewrite of `heavy`.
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

// The heavy intent that selects the project lane: `workflow` names the lane a run resolves and
// `kind` keeps the check set, exactly as contracts/data-files.md separates the two.
const RESEARCH_INTENT = `---
kind: heavy
workflow: research
status: grilled
updated: 2026-12-11
revision: 1
---

# Intent: demo

## Scope

One visible behaviour.

## Non-Goals

Nothing else.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js > the answer).
`;

// The exploration file of contracts/exploration.md: four level-two headings in order and the one
// options table with its three column titles.
const EXPLORATION = `# Exploration: store-admin

## Question

What is actually being decided.

## Options

| Option | Cost | Risk |
| --- | --- | --- |
| Build it | One task | It fails |

## Recommendation

Build it, because the fact decided it.

## Read

- \`src/cli.js\` — the surface.
`;

// A throwaway project with `init` done and its lane file written; the specification is added by
// the test that needs one.
function laneProject(name, lane = RESEARCH_LANE) {
  const project = lightProject(name);
  assert.equal(cli(project, ['init']).status, 0);
  write(project, '.speclevel/schema/research.yaml', lane);
  return project;
}

// A throwaway project with no specification: `init` writes the configuration and the bundled data
// files, and an empty root is all a whole-project run needs to judge a declared data file.
function dataProject(name) {
  const project = lightProject(name);
  assert.equal(cli(project, ['init']).status, 0);
  mkdirSync(path.join(project, 'specs'), { recursive: true });
  return project;
}

// Every finding of a `--json` run: the project bucket and every specification's, in one list.
function findingsOf(result) {
  const report = lastReport(result);
  return [...report.global, ...report.checked.flatMap((entry) => entry.findings)];
}

// The one finding a breakage test expects, or a failure naming what the run reported instead.
function oneFinding(result, code) {
  const found = findingsOf(result).filter((finding) => finding.code === code);
  assert.equal(found.length, 1, `${code}: ${JSON.stringify(findingsOf(result))}`);
  return found[0];
}

// The 1-based lines of a fixture text that carry `needle`, so a breakage asserts the line the
// loader points at rather than a number copied by hand.
function linesOf(text, needle) {
  const found = [];
  text.split('\n').forEach((line, at) => {
    if (line.includes(needle)) {
      found.push(at + 1);
    }
  });
  assert.ok(found.length > 0, `the fixture must carry ${needle}`);
  return found;
}


cases("a lane edge to an undeclared id is SCHEMA_REQUIRES_UNKNOWN (+2)", {
  "a lane edge to an undeclared id is SCHEMA_REQUIRES_UNKNOWN": () => {
  const lane = `version: 1
lane: research
artifacts:
  - id: intent
    path: intent.md
    kind: file
    required: true
    requires:
      - ghost
    sections: []
`;
  const project = dataProject('lane-requires-unknown');
  try {
    write(project, '.speclevel/schema/research.yaml', lane);
    const result = cli(project, ['check', '--json']);
    assert.equal(result.status, 1, result.stderr);

    const found = oneFinding(result, 'SCHEMA_REQUIRES_UNKNOWN');
    assert.equal(found.file, '.speclevel/schema/research.yaml');
    assert.equal(found.line, linesOf(lane, 'requires:')[0]);
    assert.match(found.message, /ghost/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
  "a requires cycle is SCHEMA_REQUIRES_CYCLE naming every artifact on it": () => {
  const lane = `version: 1
lane: research
artifacts:
  - id: intent
    path: intent.md
    kind: file
    required: true
    requires:
      - research
    sections: []
  - id: research
    path: research.md
    kind: file
    required: true
    requires:
      - intent
    sections: []
`;
  const project = dataProject('lane-cycle');
  try {
    write(project, '.speclevel/schema/research.yaml', lane);
    const result = cli(project, ['check', '--json']);
    assert.equal(result.status, 1, result.stderr);

    const found = oneFinding(result, 'SCHEMA_REQUIRES_CYCLE');
    assert.equal(found.file, '.speclevel/schema/research.yaml');
    // The edge that closes the cycle is the second record's `requires` line.
    assert.equal(found.line, linesOf(lane, 'requires:')[1]);
    assert.match(found.message, /intent -> research/, 'both artifacts on the cycle are named');
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
  "a duplicate path is SCHEMA_DUP_ARTIFACT naming both lines": () => {
  const lane = `version: 1
lane: research
artifacts:
  - id: intent
    path: intent.md
    kind: file
    required: true
    requires: []
    sections: []
  - id: research
    path: intent.md
    kind: file
    required: true
    requires: []
    sections:
      - Question
`;
  const project = dataProject('lane-duplicate');
  try {
    write(project, '.speclevel/schema/research.yaml', lane);
    const result = cli(project, ['check', '--json']);
    assert.equal(result.status, 1, result.stderr);

    const found = oneFinding(result, 'SCHEMA_DUP_ARTIFACT');
    assert.equal(found.file, '.speclevel/schema/research.yaml');
    const [first, second] = linesOf(lane, 'path: intent.md');
    assert.equal(found.line, second);
    assert.match(found.message, new RegExp(`lines ${first} and ${second}`));
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
});



cases("a path that leaves the specification directory is SCHEMA_PATH_OUTSIDE (+2)", {
  "a path that leaves the specification directory is SCHEMA_PATH_OUTSIDE": () => {
  const lane = `version: 1
lane: research
artifacts:
  - id: intent
    path: ../outside.md
    kind: file
    required: true
    requires: []
    sections: []
`;
  const project = dataProject('lane-path-outside');
  try {
    write(project, '.speclevel/schema/research.yaml', lane);
    const result = cli(project, ['check', '--json']);
    assert.equal(result.status, 1, result.stderr);

    const found = oneFinding(result, 'SCHEMA_PATH_OUTSIDE');
    assert.equal(found.file, '.speclevel/schema/research.yaml');
    assert.equal(found.line, linesOf(lane, 'path: ../outside.md')[0]);
    assert.match(found.message, /\.\. segment/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
  "a heavy lane missing one frame artifact is SCHEMA_HEAVY_INCOMPLETE": () => {
  // The bundled `heavy` replaced by a project file that declares every frame artifact but
  // `review`: the frame set is a constant in code, so the data cannot weaken the guarantee.
  const lane = `version: 1
lane: heavy
artifacts:
  - id: intent
    path: intent.md
    kind: file
    required: true
    requires: []
    sections: []
  - id: architecture
    path: architecture.md
    kind: file
    required: true
    requires: []
    sections: []
  - id: contracts
    path: contracts
    kind: dir
    required: true
    requires: []
    sections: []
  - id: tasks
    path: tasks.md
    kind: file
    required: true
    requires: []
    sections: []
  - id: grill
    path: grill.md
    kind: file
    required: true
    requires: []
    sections: []
`;
  const project = dataProject('lane-heavy-incomplete');
  try {
    write(project, '.speclevel/schema/heavy.yaml', lane);
    const result = cli(project, ['check', '--json']);
    assert.equal(result.status, 1, result.stderr);

    const found = oneFinding(result, 'SCHEMA_HEAVY_INCOMPLETE');
    assert.equal(found.file, '.speclevel/schema/heavy.yaml');
    assert.equal(found.line, linesOf(lane, 'lane: heavy')[0]);
    assert.match(found.message, /review/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
  "a profile exposing an unknown verb is PROFILE_UNKNOWN_VERB": () => {
  const project = dataProject('profile-unknown-verb');
  try {
    write(project, '.speclevel/profiles/default.json', block([
      '{"version": 1, "name": "default", "verbs": ["init", "teleport"]}',
    ]));

    const result = cli(project, ['check', '--json']);
    assert.equal(result.status, 1, result.stderr);

    const found = oneFinding(result, 'PROFILE_UNKNOWN_VERB');
    assert.equal(found.file, '.speclevel/profiles/default.json');
    assert.equal(found.line, null, 'a profile finding names the file and no line');
    assert.match(found.message, /teleport/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
});



cases("an exploration file under the specification tree is EXPLORE_INSIDE_SPECS (+2)", {
  "an exploration file under the specification tree is EXPLORE_INSIDE_SPECS": () => {
  const project = dataProject('explore-inside');
  try {
    write(project, 'specs/demo/exploration.md', EXPLORATION);

    const result = cli(project, ['check', '--json']);
    assert.equal(result.status, 1, result.stderr);

    const found = oneFinding(result, 'EXPLORE_INSIDE_SPECS');
    assert.equal(found.file, 'specs/demo/exploration.md');
    assert.equal(found.line, null);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
  "an explore link to a missing file is EXPLORE_LINK_UNKNOWN": () => {
  const project = dataProject('explore-link-unknown');
  try {
    write(project, 'specs/demo/intent.md', RESEARCH_INTENT.replace(
      'workflow: research\n',
      'workflow: research\nexplore: ghost\n',
    ));

    const result = cli(project, ['check', '--json']);
    assert.equal(result.status, 1, result.stderr);

    const found = oneFinding(result, 'EXPLORE_LINK_UNKNOWN');
    assert.equal(found.file, '.speclevel/explore/ghost.md');
    assert.equal(found.line, null);
    assert.match(found.message, /ghost/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
  "an exploration file never stands in for the grill": () => {
  // A heavy specification with its architecture, contract and plan present, its exploration file
  // written and linked — and no grill log. The link is valid, so the only critical is the grill.
  const intent = `---
kind: heavy
explore: store-admin
status: grilled
updated: 2026-12-11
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
  const project = dataProject('explore-no-grill');
  try {
    write(project, 'specs/demo/intent.md', intent);
    write(project, '.speclevel/explore/store-admin.md', EXPLORATION);
    write(project, 'specs/demo/architecture.md', block([
      '# Architecture: demo',
      '',
      '## Components',
      '',
      'One module.',
      '',
      '## Data Model',
      '',
      'Nothing stored.',
      '',
      '## Error Model',
      '',
      'One code.',
      '',
      '## CLI Surface',
      '',
      'One command.',
      '',
      '## Testing',
      '',
      'The demo test.',
      '',
      'The command is specified in `contracts/core.md`.',
    ]));
    write(project, 'specs/demo/contracts/core.md', block([
      '# Contract: core',
      '',
      '## Interface',
      '',
      'One command.',
      '',
      '## Inputs',
      '',
      '| Input | Type | Meaning |',
      '| --- | --- | --- |',
      '| `input` | string | the text |',
      '',
      '## Outputs',
      '',
      'The answer.',
      '',
      '## Errors',
      '',
      '| Code | Condition |',
      '| --- | --- |',
      '| `E_EMPTY` | empty input |',
    ]));
    write(project, 'specs/demo/tasks.md', block([
      '# Tasks: demo',
      '',
      '- [x] 1. Print the answer',
      '  - Files: `src/demo.js`',
      '  - Outputs: `src/demo.js`',
      '  - Inputs: none',
      '  - The command prints the answer.',
      '  - _Type: backend_',
      '  - _Requirements: 1.1_',
      '  - _Tests: yes_',
      '',
      '## Task Dependency Graph',
      '',
      '```json',
      '{"waves":[{"id":0,"tasks":["1"]}]}',
      '```',
    ]));

    const result = cli(project, ['check', '--json']);
    assert.equal(result.status, 1, result.stderr);

    const findings = findingsOf(result);
    const critical = findings.filter((finding) => finding.severity === 'critical');
    assert.deepEqual(critical.map((finding) => finding.code), ['GRILL_MISSING']);
    assert.equal(
      findings.some((finding) => finding.code.startsWith('EXPLORE_')),
      false,
      'the link and the file it names are valid, so they report nothing',
    );
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
},
});



// ---------------------------------------------------------------------------------------------
// The regression keeper of task 16 (Requirement 12.2). `specs/` is git-ignored, so a porcelain
// status proves nothing there: the observation this wave can make is the counter line
// `check specs/speclevel-mvp` prints. The constant was taken on 2026-12-11 at the end of wave 4 and
// moved 2026-12-12 by the task-width count, which finds seven wide blocks in that closed plan: a
// different count means a later task wrote into that specification's tree. The specification is
// a planning artefact a checkout cut from master does not carry, so a run without it skips.
// ---------------------------------------------------------------------------------------------

const MVP_SPEC = path.join(ROOT, 'specs', 'speclevel-mvp');
const MVP_SUMMARY = '1 specs, 73 critical, 58 warn, 2 info';

test('the first specification still prints the counter line recorded at this wave', {
  skip: existsSync(MVP_SPEC) ? false : 'the live specification is absent: specs/speclevel-mvp',
}, () => {
  const result = cli(ROOT, ['check', 'specs/speclevel-mvp']);
  assert.match(result.stdout, new RegExp(`^${MVP_SUMMARY}$`, 'm'), result.stdout);
});

// ---------------------------------------------------------------------------------------------
// Readiness end to end (blocked-frontier task 7; Requirements 2.1, 3.1, 3.2). A task whose declared
// sibling is still open is not handed out; the moment that sibling is done it is, inside the same
// wave. A claim on a specification that was never started exits 1 in both lanes. A light plan
// reports its blocks in the plan shape, the brief's declared set attached to the first of them.
// ---------------------------------------------------------------------------------------------

test('a blocked task waits for its sibling, a never-started claim refuses in both lanes, and a light plan carries its declared set', () => {
  const heavy = lightProject('readiness-heavy');
  const light = lightProject('readiness-light');
  try {
    assert.equal(cli(heavy, ['init']).status, 0);
    write(heavy, 'specs/gate/intent.md', block([
      '---',
      'status: in-progress',
      '---',
      '',
      '# Intent: gate',
    ]));
    write(heavy, 'specs/gate/tasks.md', block([
      '# Tasks: gate',
      '',
      '- [ ] 1. Open the first block',
      '  - Files: `src/one.js`',
      '  - Outputs: none',
      '  - Inputs: none',
      '  - Writes the first block.',
      '  - _BlockedBy: none_',
      '  - _Type: backend_',
      '  - _Requirements: 1.1_',
      '  - _Tests: yes_',
      '',
      '- [ ] 2. Open the second block',
      '  - Files: `src/two.js`',
      '  - Outputs: none',
      '  - Inputs: none',
      '  - Writes the second block.',
      '  - _BlockedBy: 1_',
      '  - _Type: backend_',
      '  - _Requirements: 1.1_',
      '  - _Tests: yes_',
      '',
      '## Task Dependency Graph',
      '',
      '```json',
      '{"waves":[{"id":0,"tasks":["1","2"]}]}',
      '```',
    ]));
    write(heavy, 'specs/draft/intent.md', block([
      '---',
      'status: draft',
      '---',
      '',
      '# Intent: draft',
    ]));
    write(heavy, 'specs/draft/tasks.md', block([
      '# Tasks: draft',
      '',
      '- [ ] 1. An unstarted block',
      '  - Files: `src/none.js`',
      '  - Outputs: none',
      '  - Inputs: none',
      '  - Writes nothing.',
      '  - _BlockedBy: none_',
      '  - _Type: backend_',
      '  - _Requirements: 1.1_',
      '  - _Tests: yes_',
      '',
      '## Task Dependency Graph',
      '',
      '```json',
      '{"waves":[{"id":0,"tasks":["1"]}]}',
      '```',
    ]));
    git(heavy, ['add', '-A']);
    git(heavy, ['commit', '-q', '-m', 'specifications']);

    // The declared sibling is open: the plan calls the second block blocked and hands out the first,
    // and its refusal is the plan's own — neither task is in the frontier but the ready one.
    const waiting = cli(heavy, ['plan', 'gate']);
    assert.equal(waiting.status, 0, waiting.stderr);
    assert.match(waiting.stdout, /^1 ready wave 0 blocked-by none Open the first block$/m);
    assert.match(waiting.stdout, /^2 blocked wave 0 blocked-by 1 Open the second block$/m);
    assert.match(waiting.stdout, /^next: 1$/m);
    const wavesBefore = waiting.stdout.match(/^wave .*$/gm);
    assert.deepEqual(wavesBefore, ['wave 0'], 'both blocks sit in one wave');

    const handedOut = cli(heavy, ['next', 'gate']);
    assert.equal(handedOut.status, 0, handedOut.stderr);
    assert.equal(handedOut.stdout, `1 Open the first block \u00b7 wave 0 \u00b7 blocked by none\n`);

    // The sibling finishes through the real family: claim, work, done.
    assert.equal(cli(heavy, ['claim', 'gate', '1', '--owner', 'e2e']).status, 0);
    write(heavy, 'src/one.js', 'export const one = 1;\n');
    git(heavy, ['add', '-A']);
    git(heavy, ['commit', '-q', '-m', 'first block']);
    const finished = cli(heavy, ['done', 'gate', '1', '--owner', 'e2e']);
    assert.equal(finished.status, 0, finished.stderr);

    // The blocked task is dispatched without a new wave beginning.
    const released = cli(heavy, ['plan', 'gate']);
    assert.equal(released.status, 0, released.stderr);
    assert.match(released.stdout, /^2 ready wave 0 blocked-by 1 Open the second block$/m);
    assert.match(released.stdout, /^next: 2$/m);
    assert.deepEqual(
      released.stdout.match(/^wave .*$/gm),
      wavesBefore,
      'the released task stays in the wave its sibling opened',
    );
    const nowHandedOut = cli(heavy, ['next', 'gate']);
    assert.equal(nowHandedOut.status, 0, nowHandedOut.stderr);
    assert.equal(nowHandedOut.stdout, `2 Open the second block \u00b7 wave 0 \u00b7 blocked by none\n`);

    // Requirement 3.1: a heavy specification earlier than in-progress refuses the claim, and the
    // refusal is decided before the first byte is written.
    const heavyClaim = cli(heavy, ['claim', 'draft', '1', '--owner', 'e2e']);
    assert.equal(heavyClaim.status, 1, heavyClaim.stdout);
    assert.match(heavyClaim.stderr, /^E_NOT_STARTED: /);
    assert.match(read(heavy, 'specs/draft/tasks.md'), /^- \[ \] 1\. An unstarted block$/m);
    assert.equal(existsSync(path.join(heavy, 'specs', 'draft', 'evidence')), false);

    assert.equal(cli(light, ['init']).status, 0);
    write(light, 'specs/demo/brief.md', block([
      '---',
      'kind: light',
      'type: change',
      'status: draft',
      'branch:',
      'started:',
      'shipped:',
      'updated: 2026-12-12',
      'verdict:',
      'reviewed:',
      'blockers:',
      '---',
      '',
      '# Brief: carry the query string through a redirect',
      '',
      'State: open',
      'Questions: none \u2014 two blocks, and the owner answered both of them.',
      '_BlockedBy: demo#2',
      '',
      '## Behaviour',
      '',
      'The first block carries the query string through the redirect; the second records it.',
      '',
      '## Acceptance',
      '',
      '1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry the',
      '   same query string (check: `test/link.test.js`).',
      '',
      '## Out of Scope',
      '',
      '- Redirects between hosts.',
      '',
      '## Verification',
      '',
      '```bash',
      'npm test',
      '```',
    ]));
    write(light, 'specs/demo/tasks.md', block([
      '# Tasks: demo',
      '',
      '- [ ] 1. Carry the query string through the redirect',
      '  - Files: `src/link.js`',
      '  - Outputs: `src/link.js`',
      '  - Inputs: none',
      '  - The redirect keeps the request query string, once.',
      '  - _Type: backend_',
      '  - _Requirements: 1.1_',
      '  - _Tests: yes_',
      '',
      '- [ ] 2. Record the redirect in the log',
      '  - Files: `src/log.js`',
      '  - Outputs: `src/log.js`',
      '  - Inputs: none',
      '  - The log names the redirect target.',
      '  - _Type: backend_',
      '  - _Requirements: 1.2_',
      '  - _Tests: yes_',
      '',
      '## Task Dependency Graph',
      '',
      '```json',
      '{"waves":[{"id":0,"tasks":["1","2"]}]}',
      '```',
    ]));

    // The brief's `_BlockedBy:` reaches the plan as the first block's blocker, and the second block
    // is what the plan hands out — the light lane's plan shape, one row per block.
    const planned = cli(light, ['plan', 'demo']);
    assert.equal(planned.status, 0, planned.stderr);
    assert.match(planned.stdout, /^1 open wave 0 blocked-by 2 Carry the query string through the redirect$/m);
    assert.match(planned.stdout, /^2 open wave 0 blocked-by none Record the redirect in the log$/m);
    assert.match(planned.stdout, /^next: 2$/m);

    // Requirement 3.2: the light lane refuses the same claim, with the same code and exit.
    const lightClaim = cli(light, ['claim', 'demo', '1', '--owner', 'e2e']);
    assert.equal(lightClaim.status, 1, lightClaim.stdout);
    assert.match(lightClaim.stderr, /^E_NOT_STARTED: /);
    assert.match(read(light, 'specs/demo/brief.md'), /^State: open$/m);
    assert.match(read(light, 'specs/demo/tasks.md'), /^- \[ \] 1\. Carry the query string through the redirect$/m);
    assert.equal(existsSync(path.join(light, 'specs', 'demo', 'evidence')), false);
  } finally {
    rmSync(heavy, { recursive: true, force: true });
    rmSync(light, { recursive: true, force: true });
  }
});
