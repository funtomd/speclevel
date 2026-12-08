// The merge gate: the specifications a diff touched, judged by the frontmatter
// of each (Requirement 27). The fixtures are real temporary repositories, because
// the gate's input is `git diff --name-only <base>`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { run } from '../../src/commands/check.js';
import { validate } from '../../src/schema.js';

function git(cwd, args) {
  const result = spawnSync(
    'git',
    [
      '-c', 'user.name=Gate Test',
      '-c', 'user.email=gate@example.test',
      '-c', 'commit.gpgsign=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout;
}

function write(dir, file, text) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function intent(status, blockers) {
  return `---\nstatus: ${status}\nupdated: 2026-12-07\nrevision: 1\nblockers: ${blockers}\n---\n\n# Intent\n`;
}

// The light lane's lifecycle block lives in its brief, and its lane in the same
// frontmatter (`contracts/lanes.md`, "Interface").
function brief(status) {
  return `---\nkind: light\nstatus: ${status}\nupdated: 2026-12-07\nblockers: 0\n---\n\n# Brief: light\n\nState: open\n`;
}

function commit(dir, message) {
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-qm', message]);
}

// A repository whose base commit holds one approved specification.
function repository() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-gate-'));
  git(dir, ['init', '-q']);
  write(dir, 'README.md', '# Demo\n');
  write(dir, 'specs/demo/intent.md', intent('draft', 0));
  write(dir, 'specs/demo/architecture.md', '# Architecture\n');
  commit(dir, 'base');
  return dir;
}

async function gate(dir, { json = true } = {}) {
  const lines = [];
  const code = await run('check', ['--gate', '--base=HEAD'], {
    dir,
    json,
    out: (text) => lines.push(text),
  });
  return { code, lines };
}

function reportOf(lines) {
  return JSON.parse(lines[lines.length - 1]).report;
}

function codesOf(report) {
  return report.checked.flatMap((entry) => entry.findings.map((finding) => finding.code));
}

test('a touched approved specification with no blocker passes', async () => {
  const dir = repository();
  try {
    write(dir, 'specs/demo/intent.md', intent('approved', 0));
    const { code, lines } = await gate(dir);
    const report = reportOf(lines);

    assert.equal(code, 0);
    assert.deepEqual(report.checked.map((entry) => entry.spec), ['specs/demo']);
    assert.deepEqual(codesOf(report), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a touched specification that is not approved fails the gate', async () => {
  const dir = repository();
  try {
    write(dir, 'specs/demo/intent.md', intent('grilled', 0));
    const { code, lines } = await gate(dir);
    const report = reportOf(lines);

    assert.equal(code, 1);
    assert.ok(codesOf(report).includes('GATE_NOT_APPROVED'));
    assert.equal(report.checked[0].status, 'grilled');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a touched specification with open blockers fails the gate', async () => {
  const dir = repository();
  try {
    write(dir, 'specs/demo/intent.md', intent('approved', 2));
    const { code, lines } = await gate(dir);
    const report = reportOf(lines);

    assert.equal(code, 1);
    assert.ok(codesOf(report).includes('GATE_OPEN_BLOCKERS'));
    assert.equal(report.checked[0].status, 'approved');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a diff that touches no specification passes', async () => {
  const dir = repository();
  try {
    write(dir, 'README.md', '# Demo\n\nA changed line.\n');
    const { code, lines } = await gate(dir);
    const report = reportOf(lines);

    assert.equal(code, 0);
    assert.deepEqual(report.checked, []);
    assert.deepEqual(codesOf(report), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the text output names each gated specification with its status and blockers', async () => {
  const dir = repository();
  try {
    write(dir, 'specs/demo/intent.md', intent('grilled', 1));
    const { code, lines } = await gate(dir, { json: false });

    assert.equal(code, 1);
    assert.equal(lines[0], 'specs/demo grilled blockers=1\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Requirement 1.5: the report names the lane it judged, and the gate judges a
// specification by its frontmatter without running a checker set of its own.
test('the gate report names the heavy lane of the specification it judged', async () => {
  const dir = repository();
  try {
    write(dir, 'specs/demo/intent.md', intent('approved', 0));
    const { code, lines } = await gate(dir);
    const report = reportOf(lines);

    assert.equal(code, 0);
    assert.equal(report.checked[0].lane, 'heavy');
    assert.deepEqual(validate('report', report), { ok: true }, JSON.stringify(validate('report', report)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the gate report names the light lane a brief declares', async () => {
  const dir = repository();
  try {
    write(dir, 'specs/light/brief.md', brief('draft'));
    commit(dir, 'the light specification');
    write(dir, 'specs/light/brief.md', brief('approved'));

    const { lines } = await gate(dir);
    const report = reportOf(lines);
    const entry = report.checked.find((record) => record.spec === 'specs/light');

    assert.ok(entry !== undefined, 'the gate must judge the touched light specification');
    assert.equal(entry.lane, 'light');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
