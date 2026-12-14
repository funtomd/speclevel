// The light lane's bundle: `new --kind light` -> `author` -> `claim` renders the brief's own
// behaviour, acceptance items and verification commands, with no heavy-lane artifact heading.

import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { runCli } from '../../test-support/cli.js';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { git, GIT_ENV } from '../../test-support/claim-fixtures.js';

const BRIEF_BODY = [
  '# Brief: keep the query string across a redirect',
  '',
  'State: open',
  'Questions: none \u2014 the change is one line of a router and the owner settled it.',
  '',
  '## Behaviour',
  '',
  'A request to a moved page keeps its query string after the redirect.',
  '',
  '## Acceptance',
  '',
  '1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry the same query string (check: test/link.test.js).',
  '2. WHEN the target page already carries the same parameter THEN THE REDIRECT SHALL keep the request value once (check: test/link.test.js).',
  '',
  '## Out of Scope',
  '',
  '- Redirects between hosts.',
  '',
  '## Verification',
  '',
  '```bash',
  'npm test -- test/link.test.js',
  '```',
  '',
].join('\n');

const TASKS_BODY = [
  '# Tasks: demo',
  '',
  '- [ ] 1. Carry the query string',
  '  - Files: `src/link.js`',
  '  - Outputs: `src/link.js`',
  '  - Inputs: none',
  '  - The redirect keeps the request query string, once.',
  '  - _Type: backend_',
  '  - _Requirements: 1.1_',
  '  - _Tests: yes_',
  '',
  '## Task Dependency Graph',
  '',
  '```json',
  '{"waves":[{"id":0,"tasks":["1"]}]}',
  '```',
  '',
].join('\n');

const BLOCKS = [
  '@@brief',
  BRIEF_BODY,
  '@@tasks',
  TASKS_BODY,
  '@@grill',
  '# Grill: demo',
  '',
  '### Q1. Does the redirect keep the query string?',
  '',
  '**Answer.** Yes.',
  '',
  '**Change.** Acceptance item 1 names the redirect.',
  '',
].join('\n');

function withLightProject(body) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-light-bundle-'));
  try {
    git(dir, ['init', '-q']);
    git(dir, ['config', 'core.autocrlf', 'false']);
    git(dir, ['config', 'commit.gpgsign', 'false']);
    writeFileSync(path.join(dir, '.gitignore'), '.speclevel/\n');

    const created = runCli(['new', 'demo', '--kind', 'light', '--source', 'keep the query string', '--dir', dir], { cwd: dir });
    assert.equal(created.status, 0, created.stderr);
    writeFileSync(path.join(dir, 'blocks.txt'), BLOCKS);
    const authored = runCli(['author', 'demo', '--file', 'blocks.txt', '--dir', dir], { cwd: dir });
    assert.equal(authored.status, 0, authored.stderr);

    const briefFile = path.join(dir, 'specs', 'demo', 'brief.md');
    writeFileSync(
      briefFile,
      readFileSync(briefFile, 'utf8').replace(/^status: draft$/m, 'status: in-progress'),
    );
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'light demo']);
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

cases("the light bundle renders the brief's own text and no heavy-lane artifact heading (+2)", {
  "the light bundle renders the brief's own text and no heavy-lane artifact heading": () => {
  withLightProject((dir) => {
    const claimed = runCli(['claim', 'demo', '1', '--owner', 'tester', '--dir', dir], {
      cwd: dir,
      env: { ...process.env, ...GIT_ENV },
    });
    assert.equal(claimed.status, 0, claimed.stderr);
    const line = claimed.stdout.slice(0, claimed.stdout.indexOf('\n') + 1);
    assert.equal(line, 'demo#1:   -> ~\n');
    const bundle = claimed.stdout.slice(line.length);

    assert.match(bundle, /^## Requirements - specs\/demo\/brief\.md$/m);
    assert.match(bundle, /^## Verification - specs\/demo\/brief\.md$/m);
    assert.match(bundle, /^## Decisions - specs\/demo\/grill\.md$/m);
    assert.match(bundle, /^## Task - specs\/demo\/tasks\.md$/m);
    assert.doesNotMatch(bundle, /intent\.md/, 'the light lane names no intent.md');
    assert.doesNotMatch(bundle, /architecture\.md/, 'the light lane names no architecture.md');
    assert.doesNotMatch(bundle, /^## Architecture/m, 'the light lane prints no Architecture heading');
    assert.doesNotMatch(bundle, /_No requirement is named by this task\._/);
    assert.doesNotMatch(bundle, /_No architecture section matches this task\._/);
    assert.doesNotMatch(bundle, /_No verification command is declared for this task\._/);

    const requirements = bundle.slice(
      bundle.indexOf('## Requirements'),
      bundle.indexOf('## Verification'),
    );
    assert.ok(requirements.includes('A request to a moved page keeps its query string after the redirect.'));
    assert.ok(requirements.includes('THE REDIRECT SHALL carry the same query string'));
    const verification = bundle.slice(bundle.indexOf('## Verification'));
    assert.ok(verification.includes('npm test -- test/link.test.js'));

    const context = runCli(['context', 'demo', '1', '--dir', dir], { cwd: dir });
    assert.equal(context.status, 0, context.stderr);
    assert.equal(bundle, context.stdout, 'claim prints the same bundle context prints');
  });
},
  "a heavy bundle still renders intent.md and the Architecture heading": () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-heavy-bundle-'));
  try {
    const spec = path.join(dir, 'specs', 'demo');
    mkdirSync(spec, { recursive: true });
    writeFileSync(path.join(spec, 'intent.md'), [
      '# Intent: demo',
      '',
      '## Requirements',
      '',
      '### Requirement 1: One behaviour',
      '',
      '#### Acceptance Criteria',
      '',
      '1. WHEN it runs THE CLI SHALL print (check: test/a.test.js).',
      '',
    ].join('\n'));
    writeFileSync(path.join(spec, 'architecture.md'), '# Architecture: demo\n\n## Overview\n\nOne line.\n');
    writeFileSync(path.join(spec, 'tasks.md'), [
      '# Tasks: demo',
      '',
      '- [ ] 1. First task',
      '  - Files: `src/one.js`',
      '  - Outputs: `src/one.js`',
      '  - Inputs: none',
      '  - _Type: backend_',
      '  - _Requirements: 1.1_',
      '  - _Tests: yes_',
      '',
    ].join('\n'));
    const result = runCli(['context', 'demo', '1', '--dir', dir], { cwd: dir });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^## Requirements - specs\/demo\/intent\.md$/m);
    assert.match(result.stdout, /^## Architecture - specs\/demo\/architecture\.md$/m);
    assert.match(result.stdout, /^## Overview$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});
