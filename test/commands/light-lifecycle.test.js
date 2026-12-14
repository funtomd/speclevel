// The light lane's lifecycle state pair: one writer moves the frontmatter `status` and the brief's
// `State:` line together, so every resting point of the loop — after `new`/`author`, `status
// grilled`, `start`, `claim`, `done`, `close` and `ship` — yields zero `BRIEF_STATE_MISMATCH` and
// zero `LIFECYCLE_STATUS_DRIFT` findings.

import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { runCli } from '../../test-support/cli.js';
import { checkBrief } from '../../src/checker/brief.js';
import { parseTasks, planStateOf } from '../../src/markers.js';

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

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function read(dir, file) {
  return readFileSync(path.join(dir, file), 'utf8');
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

const BRIEF_BODY = `# Brief: keep the query string across a redirect

State: open
Questions: none \u2014 two acceptance items, and the owner answered both.

## Behaviour

A request to a moved page keeps its query string after the redirect.

## Acceptance

1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry the same
   query string (check: test/link.test.js).
2. WHEN the target page already carries the parameter THEN THE REDIRECT SHALL keep the request
   value once (check: test/link.test.js).

## Out of Scope

- Redirects between hosts.
- The status code of the redirect.

## Verification

\`\`\`bash
npm test
\`\`\`
`;

const TASKS_BODY = `# Tasks: demo

- [ ] 1. Carry the query string through the redirect
  - Files: \`src/link.js\`
  - Outputs: \`src/link.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1, 2_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]}]}
\`\`\`

## Constitution Check

- 1. pass
- 3. pass
- 4. pass
`;

const GRILL_BODY = `# Grill: demo

### Q1. Which query string survives a redirect?

**Answer.** The request's own query string, exactly once.
**Change.** The brief's acceptance items state the rule.

### Q2. What happens when the target carries the same parameter?

**Answer.** The request value wins, once.
**Change.** Acceptance item 2 records the rule.

### Q3. Which redirects are out of scope?

**Answer.** Cross-host redirects.
**Change.** The brief's out-of-scope list names them.
`;

const MARKERS = [
  '@@brief',
  BRIEF_BODY,
  '@@tasks',
  TASKS_BODY,
  '@@grill',
  GRILL_BODY,
].join('\n');

function project(name) {
  const dir = mkdtempSync(path.join(tmpdir(), `speclevel-${name}-`));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'core.autocrlf', 'false']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  return dir;
}

function statusOf(brief) {
  const match = /^status:[ \t]*(.*)$/m.exec(brief);
  return match === null ? null : match[1].trim();
}

function stateOf(brief) {
  const match = /^State:[ \t]*(.*?)[ \t]*$/m.exec(brief);
  return match === null ? null : match[1].trim();
}

function stageCalls(loop) {
  return loop.filter((verb) => verb === 'stage').length;
}

function reportOf(dir) {
  const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
  const lines = checked.stdout.split(/\r?\n/).filter((line) => line.trim() !== '');
  const payload = JSON.parse(lines[lines.length - 1]);
  assert.equal(payload.event, 'report', `${checked.stdout}\n${checked.stderr}`);
  const entry = payload.report.checked.find((item) => item.spec === 'specs/demo');
  return entry === undefined ? [] : entry.findings;
}

// One resting point: the pair on disk, the whole `check` run and the brief checker agree there is
// neither a state mismatch nor a status drift.
function assertRested(dir, label, expected) {
  const brief = read(dir, 'specs/demo/brief.md');
  assert.equal(statusOf(brief), expected.status, `${label}: status`);
  assert.equal(stateOf(brief), expected.state, `${label}: State line`);

  const codes = reportOf(dir).map((finding) => finding.code);
  assert.equal(codes.includes('BRIEF_STATE_MISMATCH'), false, `${label}: check reports ${codes.join(', ')}`);
  assert.equal(codes.includes('LIFECYCLE_STATUS_DRIFT'), false, `${label}: check reports ${codes.join(', ')}`);

  const tasks = read(dir, 'specs/demo/tasks.md');
  const direct = checkBrief({
    text: brief,
    status: statusOf(brief),
    grill: existsSync(path.join(dir, 'specs', 'demo', 'grill.md')),
    planState: planStateOf(parseTasks(tasks).items),
  }).map((finding) => finding.code);
  assert.equal(
    direct.includes('BRIEF_STATE_MISMATCH'),
    false,
    `${label}: brief checker reports ${direct.join(', ')}`,
  );
}

cases("the light lifecycle writes both halves of the state at every resting point", {
  "task -> author -> check -> stage requirements --human -> review -> start -> claim -> done -> close": () => {
  const dir = project('light-lifecycle');
  try {
    assert.equal(cli(dir, ['new', 'demo', '--kind', 'light']).status, 0);
    write(dir, 'blocks.txt', MARKERS);
    const loop = [];
    const step = (argv) => {
      loop.push(argv[0]);
      return cli(dir, argv);
    };

    const opened = step(['task', 'demo']);
    assert.equal(opened.status, 0, opened.stderr);
    const authored = step(['author', 'demo', '--file', 'blocks.txt']);
    assert.equal(authored.status, 0, authored.stderr);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'the authored light specification']);

    assertRested(dir, 'draft', { status: 'draft', state: 'open' });

    const checked = step(['check', 'specs/demo', '--all']);
    assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`);

    const staged = step(['stage', 'demo', 'requirements', '--human', '--note', 'the owner signed the criteria']);
    assert.equal(staged.status, 0, `${staged.stdout}\n${staged.stderr}`);
    assert.equal(stageCalls(loop), 1, 'the light stage walk is one call');
    assertRested(dir, 'staged', { status: 'draft', state: 'open' });

    const reviewOpened = step(['review', 'demo']);
    assert.equal(reviewOpened.status, 0, reviewOpened.stderr);
    assertRested(dir, 'grilled', { status: 'grilled', state: 'open' });
    write(dir, 'specs/demo/review.md', [
      read(dir, 'specs/demo/review.md'),
      `## Round 2 \u2014 ${today()} \u2014 speclevel-review`,
      '',
      '**Verdict: APPROVED** \u00b7 mode light \u00b7 0 blockers',
      '',
    ].join('\n'));
    const recorded = step(['review', 'demo', '--scope', '--agreed-by', 'e2e']);
    assert.equal(recorded.status, 0, recorded.stderr);
    assertRested(dir, 'approved', { status: 'approved', state: 'open' });

    const started = step(['start', 'demo', '--branch', 'feature/demo']);
    assert.equal(started.status, 0, started.stderr);
    assertRested(dir, 'in-progress', { status: 'in-progress', state: 'open' });

    const claimed = step(['claim', 'demo', '1', '--owner', 'e2e']);
    assert.equal(claimed.status, 0, claimed.stderr);
    assertRested(dir, 'claimed', { status: 'in-progress', state: 'claimed' });

    write(dir, 'src/link.js', 'export const link = 1;\n');
    const done = step(['done', 'demo', '1', '--owner', 'e2e']);
    assert.equal(done.status, 0, done.stderr);
    assertRested(dir, 'done', { status: 'done', state: 'done' });

    // The 25-step light loop is the cost driver: from `task` to `close` the CLI is called at most
    // ten times, and `close` (which runs the check itself) is the last of them.
    const closed = step(['close', 'demo']);
    assert.equal(closed.status, 0, `${closed.stdout}\n${closed.stderr}`);
    assert.ok(loop.length <= 10, `the light loop used ${loop.length} invocations: ${loop.join(', ')}`);
    assert.equal(loop.at(-1), 'close');
    assert.equal(loop.includes('check'), true, 'one check runs before review');
    assert.equal(loop.filter((verb) => verb === 'check').length, 1, 'no second check trails close');
    assertRested(dir, 'closed', { status: 'done', state: 'done' });

    const sha = git(dir, ['rev-parse', 'HEAD']);
    const shipped = cli(dir, ['ship', 'demo', '--commit', sha]);
    assert.equal(shipped.status, 0, shipped.stderr);
    assertRested(dir, 'shipped', { status: 'shipped', state: 'done' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a brief whose state line really disagrees with the status still reports BRIEF_STATE_MISMATCH": () => {
  const dir = project('light-mismatch');
  try {
    assert.equal(cli(dir, ['new', 'demo', '--kind', 'light']).status, 0);
    write(dir, 'blocks.txt', MARKERS);
    assert.equal(cli(dir, ['author', 'demo', '--file', 'blocks.txt']).status, 0);
    // A hand-edited status that moved to done while the brief still claims a task is in flight.
    const brief = read(dir, 'specs/demo/brief.md')
      .replace('status: draft', 'status: done')
      .replace('State: open', 'State: claimed');
    write(dir, 'specs/demo/brief.md', brief);

    const codes = reportOf(dir).map((finding) => finding.code);
    assert.ok(codes.includes('BRIEF_STATE_MISMATCH'), `check reports ${codes.join(', ')}`);
    const direct = checkBrief({ text: brief, status: 'done' })
      .find((finding) => finding.code === 'BRIEF_STATE_MISMATCH');
    assert.ok(direct, 'the brief checker reports the mismatch');
    assert.equal(direct.message, 'state "claimed" but the specification is "done", not in-progress');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a default light brief from new --kind light and author is green on the four former leaks": () => {
  const dir = project('light-default');
  try {
    assert.equal(cli(dir, ['new', 'demo', '--kind', 'light', '--source', 'keep the query string across a redirect']).status, 0);
    const blocks = [
      '@@brief',
      '# Brief: keep the query string across a redirect',
      '',
      'State: NEEDS CLARIFICATION',
      'Questions: none \u2014 two acceptance items, and the owner answered both.',
      '',
      '## Behaviour',
      '',
      '1. First step describes the redirect.',
      '2. Second step names the query string.',
      '3. Third step keeps the parameter.',
      '4. Fourth step reports a conflict.',
      '',
      '## Acceptance',
      '',
      '1. WHEN the owner adds a parameter THEN THE REDIRECT SHALL keep the query string (check: test/link.test.js).',
      '2. WHEN the target already carries the parameter THEN THE REDIRECT SHALL keep one value (observable: the query string appears once).',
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
      '',
      '@@tasks',
      '# Tasks: demo',
      '',
      '- [ ] 1. Keep the query string through the redirect',
      '  - Files: `src/link.js`',
      '  - Outputs: `src/link.js`',
      '  - Inputs: none',
      '  - The redirect keeps the request query string once.',
      '  - _Type: backend_',
      '  - _Requirements: 1, 2_',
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
      '- 3. pass',
      '- 4. pass',
      '',
    ].join('\n');
    write(dir, 'blocks.txt', blocks);
    const authored = cli(dir, ['author', 'demo', '--file', 'blocks.txt']);
    assert.equal(authored.status, 0, authored.stderr);
    assert.match(read(dir, 'specs/demo/brief.md'), /^State: open$/m, 'the tool-owned state survives the placeholder');

    const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
    assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`);
    const lines = checked.stdout.split(/\r?\n/).filter((line) => line.trim() !== '');
    const payload = JSON.parse(lines[lines.length - 1]);
    const entry = payload.report.checked.find((item) => item.spec === 'specs/demo');
    const codes = entry.findings.map((finding) => finding.code);
    assert.equal(payload.report.summary.critical, 0, codes.join(', '));
    for (const absent of ['EDGE_MATRIX_UNSTATED', 'CONSTITUTION_UNANSWERED', 'ALGORITHM_IN_PROSE', 'BRIEF_NO_STATE']) {
      assert.equal(codes.includes(absent), false, `light brief reports ${absent}: ${codes.join(', ')}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});
