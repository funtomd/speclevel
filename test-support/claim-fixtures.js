// Shared fixtures for the claim, done and release suites: one committed template copied per case.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { runCli } from './cli.js';

export const TASKS = [
  '# Tasks: demo',
  '',
  '- [ ] 1. First task',
  '- [x] 2. Finished task',
  '- [ ] 3. [M] Manual step',
  '- [ ] 4. Second open task',
  '',
].join('\n');

// A fixed identity keeps a machine without a global git identity working.
export const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Test Owner',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test Owner',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};


export function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

// A commit can spawn background auto-maintenance that briefly holds `.git/objects/maintenance.lock`;
// copying the template while it runs fails on a vanished file. Disable it and retry one copy on that lock.
function disableAutoMaintenance(dir) {
  git(dir, ['config', 'gc.auto', '0']);
  git(dir, ['config', 'gc.autoDetach', 'false']);
  git(dir, ['config', 'maintenance.auto', 'false']);
}

function copyTemplate(source, dest) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      cpSync(source, dest, { recursive: true });
      return;
    } catch (error) {
      if (attempt === 0 && /maintenance\.lock/.test(String(error.message))) continue;
      throw error;
    }
  }
}

export function makeTemplate() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-claim-template-'));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'core.autocrlf', 'false']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  disableAutoMaintenance(dir);
  mkdirSync(path.join(dir, 'specs', 'demo'), { recursive: true });
  writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), TASKS);
  // The ignore block `init` writes: the run history is a project log, so a project that ran `init`
  // carries it ignored and `claim`/`done` leave a clean tree and an evidence record of the work only.
  writeFileSync(path.join(dir, '.gitignore'), '.speclevel/\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'initial']);
  return dir;
}

// A copy of the template per case: committing in one case never leaks into another.

const template = makeTemplate();
process.on('exit', () => rmSync(template, { recursive: true, force: true }));

export function withRepo(body) {
  const parent = mkdtempSync(path.join(tmpdir(), 'speclevel-claim-'));
  const dir = path.join(parent, 'repo');
  copyTemplate(template, dir);
  try {
    body(dir);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
}

export function cli(dir, args, env = {}) {
  const result = runCli([...args, '--dir', dir], {
    cwd: dir,
    env: { ...process.env, ...GIT_ENV, SPECLEVEL_OWNER: '', ...env },
  });
  assert.equal(result.error, undefined, String(result.error));
  return result;
}

export function claim(dir, task = '1', owner = 'agent-1') {
  return cli(dir, ['claim', 'demo', task, '--owner', owner]);
}

export function read(dir, relative) {
  return readFileSync(path.join(dir, relative), 'utf8');
}

export function tasksText(dir) {
  return read(dir, 'specs/demo/tasks.md');
}

export function recordFile(dir, task) {
  return path.join(dir, 'specs', 'demo', 'evidence', `${task}.json`);
}

export function evidenceExists(dir, task) {
  return existsSync(recordFile(dir, task));
}

export function evidence(dir, task) {
  return JSON.parse(read(dir, `specs/demo/evidence/${task}.json`));
}

export function head(dir) {
  const gitDir = path.join(dir, '.git');
  const headText = readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
  if (!headText.startsWith('ref: ')) {
    return headText;
  }
  const refFile = path.join(gitDir, ...headText.slice(5).trim().split('/'));
  if (existsSync(refFile)) {
    return readFileSync(refFile, 'utf8').trim();
  }
  return git(dir, ['rev-parse', 'HEAD']);
}

export function touchedFiles(dir) {
  return git(dir, ['show', '--name-only', '--format=', 'HEAD'])
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .sort();
}

// The state a refusal must leave untouched: the commit, the task file and one
// evidence file. Read before and after the command under test.
export function state(dir, task = '1') {
  const file = recordFile(dir, task);
  return {
    head: head(dir),
    text: tasksText(dir),
    record: existsSync(file) ? readFileSync(file, 'utf8') : null,
  };
}

export function assertRefused(dir, result, code, exit, before, task = '1') {
  assert.equal(result.status, exit, result.stderr);
  assert.match(result.stderr, new RegExp(`^${code}: `, 'm'));
  assert.deepEqual(state(dir, task), before, 'a refusal wrote nothing');
}

export function assertUnchanged(dir, result, stdout, before) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(resultLine(result.stdout), stdout);
  assert.deepEqual(state(dir), before, 'an unchanged answer wrote nothing');
}

// `claim` prints its result line and then the bundle `context` prints; the result line is the first.
export function resultLine(stdout) {
  const end = stdout.indexOf('\n');
  return end === -1 ? stdout : stdout.slice(0, end + 1);
}

// The light lane: the brief is the description and `tasks.md` is the work. A move changes that
// task's marker in the plan and rewrites the brief's `State:` line in the same commit, with the
// evidence record `evidence/<n>.json`. The fixture below is a two-task plan across two waves.
export const BRIEF = `---
kind: light
type: change
status: in-progress
branch: feature/link
started: 2026-12-07
shipped:
updated: 2026-12-08
verdict:
reviewed:
blockers:
---

# Brief: keep the query string across a redirect

State: open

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

export const LIGHT_TASKS = `# Tasks: demo

- [ ] 1. Carry the query string
  - Files: \`src/link.js\`
  - Outputs: \`src/link.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 2. Keep the target parameter
  - Files: \`src/query.js\`
  - Outputs: \`src/query.js\`
  - Inputs: \`src/link.js\`
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]},{"id":1,"tasks":["2"],"dependsOn":[0]}]}
\`\`\`
`;

// A copy of the brief with the named fragments substituted. Every other byte is
// the template's own, which is what makes "only the state line changed" a real
// assertion rather than a comparison of two renderings of the same builder.
export function briefWith(replacements) {
  let text = BRIEF;
  for (const [before, after] of replacements) {
    assert.ok(text.includes(before), `the brief fixture carries ${before}`);
    text = text.replace(before, after);
  }
  return text;
}

const lightTemplates = new Map();
process.on('exit', () => {
  for (const dir of lightTemplates.values()) rmSync(dir, { recursive: true, force: true });
});

export function withLightRepo(brief, body, tasks = LIGHT_TASKS) {
  const key = `${brief}\u0000${tasks}`;
  if (!lightTemplates.has(key)) {
    const source = mkdtempSync(path.join(tmpdir(), 'speclevel-claim-light-template-'));
    mkdirSync(path.join(source, 'specs', 'demo'), { recursive: true });
    git(source, ['init', '-q']);
    git(source, ['config', 'core.autocrlf', 'false']);
    git(source, ['config', 'commit.gpgsign', 'false']);
    disableAutoMaintenance(source);
    writeFileSync(path.join(source, 'specs', 'demo', 'brief.md'), brief);
    writeFileSync(path.join(source, 'specs', 'demo', 'tasks.md'), tasks);
    writeFileSync(path.join(source, '.gitignore'), '.speclevel/\n');
    git(source, ['add', '-A']);
    git(source, ['commit', '-q', '-m', 'initial']);
    lightTemplates.set(key, source);
  }
  const parent = mkdtempSync(path.join(tmpdir(), 'speclevel-claim-light-'));
  const dir = path.join(parent, 'repo');
  copyTemplate(lightTemplates.get(key), dir);
  try {
    body(dir);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
}

export function briefText(dir) {
  return read(dir, 'specs/demo/brief.md');
}

// The commit, the brief, the plan and the evidence record: a light-lane refusal must leave all four
// as they were, exactly as the heavy-lane `state` proves.
export function lightSnapshot(dir, task = '1') {
  const file = recordFile(dir, task);
  return {
    head: head(dir),
    brief: briefText(dir),
    tasks: tasksText(dir),
    record: existsSync(file) ? readFileSync(file, 'utf8') : null,
  };
}

// Every line that differs, paired. "One line changed, every other byte as it
// was" is the acceptance of a state move, so the comparison is literal.
export function changedLines(before, after) {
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

export function claimNext(dir, owner = 'agent-1') {
  return cli(dir, ['claim', 'demo', '--next', '--owner', owner]);
}

// A plan with nothing ready: task 2 waits on task 3, which is an open manual step the tool never
// moves, so neither can be handed out.
export const BLOCKED_TASKS = `# Tasks: demo

- [x] 1. First task
- [ ] 2. Second open task
- [ ] 3. [M] Manual step

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1","3"]},{"id":1,"tasks":["2"]}]}
\`\`\`
`;

