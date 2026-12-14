// Proofs for `lane` (Requirements 2.4, 2.5): the printed report, the JSON object,
// the diff facts of a base ref and the one refusal. Every case builds a throwaway
// project in an OS temp directory and spawns the real binary against it, so the
// command's own path resolution, its output and its exit codes are exercised.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');

// The two sections the trigger table reads: no trigger word appears in either,
// because the table matches a word conservatively and this fixture is the calm one.
const BEHAVIOUR = 'A link with a query string reaches its target unchanged.';
const ACCEPTANCE = '1. The link keeps its query string on the way out (check: test/link.test.js).';

function brief(status = 'approved', behaviour = BEHAVIOUR) {
  return [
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
    '---',
    '',
    '# Brief: the redirect keeps its query string',
    '',
    'State: open',
    '',
    '## Behaviour',
    '',
    behaviour,
    '',
    '## Acceptance',
    '',
    ACCEPTANCE,
    '',
    '## Out of Scope',
    '',
    '- Editing an external link.',
    '',
    '## Verification',
    '',
    '```sh',
    'node --test',
    '```',
  ].join('\n');
}

function evidence(files) {
  return `${JSON.stringify({
    task: '1',
    owner: 'agent-1',
    claimedAt: '2026-12-08T00:00:00Z',
    claimCommit: 'abcdef',
    doneAt: '2026-12-08T01:00:00Z',
    files,
  }, null, 2)}\n`;
}

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function project(files = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-lane-'));
  for (const [file, text] of Object.entries(files)) {
    write(dir, file, text);
  }
  return dir;
}

function git(cwd, args) {
  const result = spawnSync(
    'git',
    [
      '-c', 'user.name=Lane Test',
      '-c', 'user.email=lane@example.test',
      '-c', 'commit.gpgsign=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout;
}

function lane(dir, args) {
  return runCli(['lane', ...args], { cwd: dir });
}

function jsonOf(result) {
  return JSON.parse(result.stdout.trim());
}

cases("a light specification with no trigger prints the contract report and exits 0 (+2)", {
  "a light specification with no trigger prints the contract report and exits 0": () => {
  const dir = project({
    'specs/demo/brief.md': brief(),
    'specs/demo/evidence/1.json': evidence(['src/link.js', 'src/route.js']),
  });
  try {
    const result = lane(dir, ['demo']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    const lines = result.stdout.split('\n');
    assert.equal(lines[0], 'specs/demo: light');
    assert.match(lines[1], /^  facts: no contract file, 2 paths \(evidence\), \d+ words \(spec\)$/);
    assert.equal(lines[2], '  triggers: none');
    assert.equal(lines[3], '  verdict: light');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an understated specification still exits 0 and names the trigger and the code": () => {
  const dir = project({
    'specs/demo/brief.md': brief(),
    'specs/demo/evidence/1.json': evidence(['src/billing/total.js']),
  });
  try {
    const result = lane(dir, ['demo']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^  triggers: money \(src\/billing\/total\.js\)$/m);
    assert.match(result.stdout, /^  verdict: heavy \(KIND_UNDERSTATED\)$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--json prints the one object the contract shows, with its keys": () => {
  const dir = project({
    'specs/demo/brief.md': brief(),
    'specs/demo/evidence/1.json': evidence(['src/link.js', 'src/route.js']),
  });
  try {
    const result = lane(dir, ['demo', '--json']);
    assert.equal(result.status, 0, result.stderr);
    const payload = jsonOf(result);

    assert.deepEqual(Object.keys(payload).sort(), [
      'command', 'event', 'facts', 'kind', 'spec', 'triggers', 'verdict',
    ]);
    assert.equal(payload.event, 'result');
    assert.equal(payload.command, 'lane');
    assert.equal(payload.spec, 'demo');
    assert.equal(payload.kind, 'light');
    assert.equal(payload.verdict, 'light');
    assert.deepEqual(payload.triggers, []);
    assert.deepEqual(Object.keys(payload.facts).sort(), [
      'contracts', 'deletions', 'measured', 'paths', 'words',
    ]);
    assert.equal(payload.facts.contracts, 0);
    assert.deepEqual(payload.facts.paths, ['src/link.js', 'src/route.js']);
    assert.equal(payload.facts.deletions, null);
    assert.deepEqual(payload.facts.measured, ['evidence', 'spec']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("--base adds the paths the diff touches and the paths it deletes (+2)", {
  "--base adds the paths the diff touches and the paths it deletes": () => {
  const dir = project();
  try {
    git(dir, ['init', '-q']);
    write(dir, 'specs/demo/brief.md', brief('draft'));
    write(dir, 'src/link.js', 'export const link = 1;\n');
    write(dir, 'src/old.js', 'export const old = 1;\n');
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-qm', 'base']);

    write(dir, 'src/new.js', 'export const next = 1;\n');
    git(dir, ['add', 'src/new.js']);
    rmSync(path.join(dir, 'src/old.js'));

    const result = lane(dir, ['demo', '--base', 'HEAD', '--json']);
    assert.equal(result.status, 0, result.stderr);
    const payload = jsonOf(result);

    assert.deepEqual(payload.facts.paths, ['src/new.js', 'src/old.js']);
    assert.deepEqual(payload.facts.deletions, ['src/old.js']);
    assert.ok(payload.facts.measured.includes('diff'));
    assert.ok(payload.facts.measured.includes('spec'));
    assert.deepEqual(payload.triggers.map((trigger) => trigger.id), ['deletion']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an unresolvable base ref is E_GIT at exit 2": () => {
  const dir = project({ 'specs/demo/brief.md': brief() });
  try {
    git(dir, ['init', '-q']);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-qm', 'base']);

    const result = lane(dir, ['demo', '--base', 'no-such-ref']);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_GIT:/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an unknown specification name is E_SPEC_NOT_FOUND at exit 2": () => {
  const dir = project();
  try {
    const result = lane(dir, ['missing']);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_SPEC_NOT_FOUND:/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});
