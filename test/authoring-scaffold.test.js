// The authoring scaffold and one-pass brief: `new` writes exact artifact files with TODO markers,
// a lane block scaffold and the exact next commands; the worked example in each lane skill, written
// through one `author --file` call, passes `check --all` with no finding. Heavier checks stay in
// skill-author.test.js, skill-light.test.js and authoring-one-pass.test.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = path.join(ROOT, 'bin', 'speclevel.js');
const TICK = String.fromCharCode(96);

function cli(dir, args) {
  return spawnSync(process.execPath, [BIN, ...args, '--dir', dir], { encoding: 'utf8' });
}

function read(dir, relative) {
  return readFileSync(path.join(dir, ...relative.split('/')), 'utf8');
}

function readSkill(relative) {
  return readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8').replace(/\r\n/g, '\n');
}

// The worked example a lane skill carries: the first four-backtick `text` fence.
function workedExample(relative) {
  const text = readSkill(relative);
  const fence = TICK.repeat(4);
  const start = text.indexOf(`${fence}text`);
  assert.notEqual(start, -1, `${relative} carries a text example fence`);
  const bodyStart = start + `${fence}text`.length;
  const end = text.indexOf(fence, bodyStart + fence.length);
  assert.notEqual(end, -1, `${relative} closes its example fence`);
  return `${text.slice(bodyStart, end).trim()}\n`;
}

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-scaffold-'));
  writeFileSync(
    path.join(dir, 'principles.md'),
    readFileSync(path.join(ROOT, 'assets', 'templates', 'principles.md')),
  );
  mkdirSync(path.join(dir, 'test'), { recursive: true });
  writeFileSync(path.join(dir, 'test', 'link.test.js'), "test('keeps query', () => {});\n");
  return dir;
}

function reportOf(result) {
  const payload = JSON.parse(
    result.stdout.trim().split(/\r?\n/).filter((line) => line.startsWith('{')).pop(),
  );
  return payload.report;
}

test('heavy scaffold writes the exact artifacts, TODO markers, block scaffold and next commands', () => {
  const dir = project();
  try {
    writeFileSync(path.join(dir, 'request.txt'), 'Keep the query string across a redirect.\n');
    const created = cli(dir, ['new', 'demo', '--source-file', 'request.txt']);
    assert.equal(created.status, 0, created.stderr);
    for (const line of [
      'speclevel author demo --file specs/demo/blocks.txt',
      'speclevel check specs/demo --all',
      'speclevel review demo',
      'speclevel review demo --scope --agreed-by speclevel-review',
      'speclevel stage demo requirements --human --note "autonomous clean round"',
      'after status approved: STOP',
    ]) {
      assert.ok(created.stdout.includes(line), `${line} is a next command`);
    }

    const intent = read(dir, 'specs/demo/intent.md');
    for (const heading of ['## Source Clauses', '## Scope', '## Non-Goals', '### Requirement 1:', '#### Acceptance Criteria']) {
      assert.ok(intent.includes(heading), `intent carries ${heading}`);
    }
    assert.ok(intent.includes('| clause | answer |'));
    assert.ok(intent.includes('(check: '));
    assert.ok(intent.includes('TODO'), 'intent keeps TODO markers');

    const architecture = read(dir, 'specs/demo/architecture.md');
    for (const heading of ['## Components', '## Data Model', '## Error Model', '## Verification', '## Seams', '## Data Impact', '## Testing', '## Contracts']) {
      assert.ok(architecture.includes(heading), `architecture carries ${heading}`);
    }

    const tasks = read(dir, 'specs/demo/tasks.md');
    for (const piece of [
      '## Task Dependency Graph', '## Constitution Check', '_Verify: ', '_Requirements: ', '_Type: backend_',
      '"waves"', '"after"', '- [ ] 1.',
    ]) {
      assert.ok(tasks.includes(piece), `tasks carries ${piece}`);
    }

    const blocks = read(dir, 'specs/demo/blocks.txt');
    assert.ok(Buffer.byteLength(blocks) <= 3 * 1024, `heavy blocks.txt is ${Buffer.byteLength(blocks)} bytes`);
    assert.match(blocks, /2200 words/);
    const order = ['@@intent', '@@architecture', '@@contracts/example', '@@tasks', '@@grill']
      .map((marker) => blocks.indexOf(`\n${marker}\n`));
    assert.ok(order.every((index) => index !== -1), 'every heavy marker is present');
    assert.deepEqual(order, [...order].sort((a, b) => a - b), 'the markers follow lane order');
    assert.match(read(dir, 'specs/demo/intent.md'), /^source: Keep the query string across a redirect\.$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('light scaffold writes the brief, the plan, the block scaffold and next commands', () => {
  const dir = project();
  try {
    const created = cli(dir, ['new', 'demo', '--kind', 'light', '--source', 'Keep the query string.']);
    assert.equal(created.status, 0, created.stderr);
    assert.ok(created.stdout.includes('speclevel author demo --file specs/demo/blocks.txt'));
    assert.ok(created.stdout.includes('speclevel check specs/demo --all'));
    const brief = read(dir, 'specs/demo/brief.md');
    for (const heading of ['## Behaviour', '## Acceptance', '## Boundaries', '## Out of Scope', '## Verification', '## Diagnosis']) {
      assert.ok(brief.includes(heading), `brief carries ${heading}`);
    }
    assert.ok(brief.includes('| input | normalize | refusals (in order) | after |'));
    assert.ok(brief.includes('State: open'));
    assert.ok(brief.includes('TODO'), 'brief keeps TODO markers');
    const blocks = read(dir, 'specs/demo/blocks.txt');
    assert.ok(Buffer.byteLength(blocks) <= 1.5 * 1024, `light blocks.txt is ${Buffer.byteLength(blocks)} bytes`);
    assert.match(blocks, /550 words/);
    assert.ok(blocks.includes('@@brief') && blocks.includes('@@tasks'));
    assert.equal(blocks.includes('@@intent'), false);
    const tasks = read(dir, 'specs/demo/tasks.md');
    assert.ok(tasks.includes('## Task Dependency Graph') && tasks.includes('_Verify: '));
    assert.ok(tasks.includes('- 1. pass') && tasks.includes('- 3. pass') && tasks.includes('- 4. pass'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const lane of [
  { kind: 'heavy', skill: 'assets/skills/internal/speclevel-author/SKILL.md' },
  { kind: 'light', skill: 'assets/skills/internal/speclevel-light/SKILL.md' },
]) {
  test(`the ${lane.kind} worked example passes check --all after one author --file call`, () => {
    const dir = project();
    try {
      const created = cli(dir, ['new', 'demo', '--kind', lane.kind, '--source', 'Keep the query string across a redirect.']);
      assert.equal(created.status, 0, created.stderr);
      writeFileSync(path.join(dir, 'blocks.txt'), workedExample(lane.skill));
      const authored = cli(dir, ['author', 'demo', '--file', 'blocks.txt']);
      assert.equal(authored.status, 0, authored.stderr);
      const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
      assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`);
      const report = reportOf(checked);
      assert.equal(report.summary.critical, 0);
      assert.equal(report.summary.warn, 0, JSON.stringify(report.checked.flatMap((entry) => entry.findings)));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

for (const lane of [
  { kind: 'heavy', skill: 'assets/skills/internal/speclevel-author/SKILL.md', mode: 'heavy' },
  { kind: 'light', skill: 'assets/skills/internal/speclevel-light/SKILL.md', mode: 'light' },
]) {
  test(`the ${lane.kind} autonomous clean-round recipe reaches status approved with check green`, () => {
    const dir = project();
    try {
      assert.equal(cli(dir, ['new', 'demo', '--kind', lane.kind, '--source', 'Keep the query string across a redirect.']).status, 0);
      writeFileSync(path.join(dir, 'blocks.txt'), workedExample(lane.skill));
      assert.equal(cli(dir, ['author', 'demo', '--file', 'blocks.txt']).status, 0);
      assert.equal(cli(dir, ['check', 'specs/demo', '--all', '--json']).status, 0);
      assert.equal(cli(dir, ['review', 'demo']).status, 0);
      const date = new Date().toISOString().slice(0, 10);
      const tick = '`';
      writeFileSync(path.join(dir, 'specs', 'demo', 'review.md'), [
        `## Round 1 — ${date} — ${tick}speclevel-review${tick} on deepseek-v4.1-flash`,
        '- kind: text',
        '- reviewer: speclevel-review',
        '',
        `**Verdict: APPROVED** · mode ${lane.mode} · 0 blockers`,
        '',
        'Check --all is green; no blockers.',
        '',
      ].join('\n'));
      const stages = lane.kind === 'heavy'
        ? [
          ['intent', '--agent'],
          ['requirements', '--agent'],
          ['requirements', '--human', '--note', 'autonomous clean round'],
          ['clarify', '--agent'],
          ['design', '--agent'],
          ['contracts', '--agent'],
          ['tasks', '--agent'],
        ]
        : [['requirements', '--human', '--note', 'autonomous clean round']];
      for (const stage of stages) {
        const staged = cli(dir, ['stage', 'demo', ...stage]);
        assert.equal(staged.status, 0, `${stage.join(' ')}: ${staged.stderr}`);
      }
      const approved = cli(dir, ['review', 'demo', '--scope', '--agreed-by', 'speclevel-review']);
      assert.equal(approved.status, 0, approved.stderr);
      const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
      assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`);
      const report = reportOf(checked);
      assert.equal(report.summary.critical, 0);
      const primary = read(dir, `specs/demo/${lane.kind === 'light' ? 'brief.md' : 'intent.md'}`);
      assert.match(primary, /^status: approved$/m);
      assert.match(primary, /^verdict: APPROVED$/m);
      assert.match(primary, /^blockers: 0$/m);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('the bug scaffold passes author, check, review/approve once and needs no post-approval edits', () => {
  const dir = project();
  try {
    assert.equal(cli(dir, ['new', 'demo', '--kind', 'bug', '--source', 'Keep the query string across a redirect.']).status, 0);
    const lightBlocks = workedExample('assets/skills/internal/speclevel-light/SKILL.md');
    const bugBlocks = lightBlocks.replace('\n@@tasks\n', '\n## Diagnosis\n\n- Command: `npm test -- test/link.test.js`\n- Exit: 1\n- Observed: `not ok 1 - keeps query`\n\n@@tasks\n');
    assert.notEqual(bugBlocks, lightBlocks, 'the bug block file carries the Diagnosis section');
    writeFileSync(path.join(dir, 'blocks.txt'), bugBlocks);
    assert.equal(cli(dir, ['author', 'demo', '--file', 'blocks.txt']).status, 0);
    assert.equal(cli(dir, ['check', 'specs/demo', '--all', '--json']).status, 0);
    assert.equal(cli(dir, ['review', 'demo']).status, 0);
    const date = new Date().toISOString().slice(0, 10);
    writeFileSync(path.join(dir, 'specs', 'demo', 'review.md'), [
      `## Round 1 — ${date} — \`speclevel-review\` on deepseek-v4.1-flash`,
      '- kind: text',
      '- reviewer: speclevel-review',
      '',
      '**Verdict: APPROVED** · mode light · 0 blockers',
      '',
    ].join('\n'));
    assert.equal(cli(dir, ['stage', 'demo', 'requirements', '--human', '--note', 'autonomous clean round']).status, 0);
    const approved = cli(dir, ['review', 'demo', '--scope', '--agreed-by', 'speclevel-review']);
    assert.equal(approved.status, 0, approved.stderr);
    const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
    assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`);
    assert.equal(reportOf(checked).summary.critical, 0);
    const brief = read(dir, 'specs/demo/brief.md');
    assert.match(brief, /^type: bug$/m);
    assert.match(brief, /^status: approved$/m);
    assert.match(brief, /^verdict: APPROVED$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('new --kind light preflights the source words and refuses a heavy trigger before writing', () => {
  const dir = project();
  try {
    const result = cli(dir, ['new', 'wrong', '--kind', 'light', '--source', 'Migrate the billing database.']);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /R_HEAVY_TRIGGER/);
    assert.match(result.stderr, /--kind heavy/);
    assert.equal(existsSync(path.join(dir, 'specs')), false, 'a refused preflight writes no file');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
