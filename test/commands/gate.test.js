// The merge gate: the specifications a diff touched, judged by the frontmatter
// of each (Requirement 27). The fixtures are real temporary repositories, because
// the gate's input is `git diff --name-only <base>`.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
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
function lightBrief(status) {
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

cases("a touched approved specification with no blocker passes (+2)", {
  "a touched approved specification with no blocker passes": async () => {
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
},
  "a touched specification that is not approved fails the gate": async () => {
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
},
  "a touched specification with open blockers fails the gate": async () => {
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
},
});



cases("a diff that touches no specification passes (+2)", {
  "a diff that touches no specification passes": async () => {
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
},
  "--gate without a base refuses instead of judging nothing": async () => {
  const dir = repository();
  try {
    await assert.rejects(
      run('check', ['--gate'], { dir, out: () => {} }),
      (error) => {
        assert.equal(error.code, 'E_USAGE');
        assert.match(error.message, /--gate needs --base <ref>/);
        assert.match(error.message, /--gate --base origin\/main/);
        return true;
      },
    );
    await assert.rejects(
      run('check', ['--gate', '--base='], { dir, out: () => {} }),
      (error) => {
        assert.equal(error.code, 'E_USAGE');
        return true;
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a base with an empty diff passes and says nothing changed": async () => {
  const dir = repository();
  try {
    const lines = [];
    const code = await run('check', ['--gate', '--base=HEAD'], {
      dir,
      json: false,
      out: (text) => lines.push(text),
    });

    assert.equal(code, 0);
    assert.deepEqual(lines, ['no changes against HEAD\n', '0 specs, 0 critical, 0 warn, 0 info\n']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// A gate that cannot name its diff used to compare the working tree with HEAD: a clean checkout
// produced an empty report and exit 0, so the merge gate passed by judging nothing.


cases("the text output names each gated specification with its status and blockers (+2)", {
  "the text output names each gated specification with its status and blockers": async () => {
  const dir = repository();
  try {
    write(dir, 'specs/demo/intent.md', intent('grilled', 1));
    const { code, lines } = await gate(dir, { json: false });

    assert.equal(code, 1);
    assert.equal(lines[0], 'specs/demo grilled blockers=1\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the gate report names the heavy lane of the specification it judged": async () => {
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
},
  "a light declaration whose diff adds a payment path is refused naming money": async () => {
  const dir = lightRepository();
  try {
    write(dir, 'specs/demo/brief.md', brief('approved'));
    write(dir, 'src/billing/total.js', 'export const total = 0;\n');
    git(dir, ['add', 'src/billing/total.js']);

    const { code, lines } = await gate(dir);
    const report = reportOf(lines);
    const finding = findingOf(report, 'KIND_UNDERSTATED');

    assert.equal(code, 1);
    assert.ok(finding, 'the gate reports KIND_UNDERSTATED');
    assert.equal(finding.file, 'brief.md');
    assert.match(finding.message, /money/);
    assert.equal(report.checked[0].status, 'approved');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// Requirement 1.5: the report names the lane it judged, and the gate judges a
// specification by its frontmatter without running a checker set of its own.

// The light lane's primary artifact: the brief carries its own lifecycle block.
// Its behaviour names no trigger word, so each case proves one fact at a time.
const QUERY_BEHAVIOUR = 'The redirection keeps the query string.';

function brief(status) {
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
    QUERY_BEHAVIOUR,
    '',
    '## Acceptance',
    '',
    '1. The link keeps its query string (check: test/link.test.js).',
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

function heavyIntent(status) {
  return `---\nkind: heavy\nstatus: ${status}\nupdated: 2026-12-08\nrevision: 1\nblockers: 0\n---\n\n# Intent\n`;
}

// A repository whose base holds one light specification written as a draft, plus
// the one tracked path the deletion case removes.
function lightRepository() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-gate-light-'));
  git(dir, ['init', '-q']);
  write(dir, 'README.md', '# Demo\n');
  write(dir, 'specs/demo/brief.md', brief('draft'));
  write(dir, 'src/link.js', 'export const link = 1;\n');
  write(dir, 'src/old.js', 'export const old = 1;\n');
  commit(dir, 'base');
  return dir;
}

function findingOf(report, code) {
  return report.checked.flatMap((entry) => entry.findings).find((finding) => finding.code === code);
}


cases("the same payment path under a heavy declaration passes (+2)", {
  "the same payment path under a heavy declaration passes": async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-gate-heavy-'));
  try {
    git(dir, ['init', '-q']);
    write(dir, 'README.md', '# Demo\n');
    write(dir, 'specs/demo/intent.md', heavyIntent('draft'));
    write(dir, 'src/link.js', 'export const link = 1;\n');
    commit(dir, 'base');

    write(dir, 'specs/demo/intent.md', heavyIntent('approved'));
    write(dir, 'src/billing/total.js', 'export const total = 0;\n');
    git(dir, ['add', 'src/billing/total.js']);

    const { code, lines } = await gate(dir);
    const report = reportOf(lines);

    assert.equal(code, 0);
    assert.equal(findingOf(report, 'KIND_UNDERSTATED'), undefined);
    assert.equal(report.checked[0].status, 'approved');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the gate report names the light lane a brief declares": async () => {
  const dir = repository();
  try {
    write(dir, 'specs/light/brief.md', lightBrief('draft'));
    commit(dir, 'the light specification');
    write(dir, 'specs/light/brief.md', lightBrief('approved'));

    const { lines } = await gate(dir);
    const report = reportOf(lines);
    const entry = report.checked.find((record) => record.spec === 'specs/light');

    assert.ok(entry !== undefined, 'the gate must judge the touched light specification');
    assert.equal(entry.lane, 'light');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a diff that deletes a tracked path fires the deletion trigger": async () => {
  const dir = lightRepository();
  try {
    write(dir, 'specs/demo/brief.md', brief('approved'));
    rmSync(path.join(dir, 'src/old.js'));

    const { code, lines } = await gate(dir);
    const report = reportOf(lines);
    const finding = findingOf(report, 'KIND_UNDERSTATED');

    assert.equal(code, 1);
    assert.ok(finding, 'the gate reports KIND_UNDERSTATED');
    assert.match(finding.message, /deletion/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});
