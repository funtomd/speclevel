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

import { assertCheckIsGreen } from '../src/commands/check.js';
import { runExecution } from '../src/execution/engine.js';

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

// The minimal edit a fill-ready scaffold asks for: every TODO placeholder phrase replaced once by
// the author's answer; nothing else in the skeleton changes. Row-shaped keys come before the
// shorter phrases they contain so the boundaries and matrix cells become real behavioral rows.
const FILL = Object.freeze([
  ['(observable: TODO)', '(observable: the redirect keeps the query string)'],
  ['TODO operation', 'toggle the query flag'],
  ['TODO sibling, field and order stay unchanged; repeated toggle; set-same no-op', 'toggle leaves siblings, fields and order unchanged'],
  ['Questions: none — TODO.', 'Questions: none — the change is one line.'],
  ['- [ ] 1. TODO title', '- [ ] 1. Carry the query string through the redirect'],
  ['TODO blank or padded input | trim | TODO refusal code or none', 'query | trim | none'],
  ['TODO mixed-case input | trim+lower | none | keeps TODO state', 'query | trim+lower | none | keeps previous state'],
  ['TODO input | trim | TODO refusal or none', 'query | trim | none'],
  ['TODO blank or padded input', 'padded query'],
  ['TODO mixed-case input', 'mixed-case query'],
  ['TODO refusal code or none', 'none'],
  ['TODO state', 'previous state'],
  ['TODO rule conflict result', 'request wins over target'],
  ['TODO conflict', 'request wins over target'],
  ['TODO blank, whitespace, case, padding or wrong type result', 'padded query trims to none'],
  ['TODO blank, whitespace, case, padding, wrong type', 'blank query trims to none'],
  ['TODO bug', 'a padded query'],
  ['TODO corrected', 'keeps the query'],
  ['TODO duplicate input', 'duplicate padded query'],
  ['TODO repro', 'reported failing input keeps the query'],
  ['TODO invalid', 'refused input leaves query unchanged'],
  ['TODO order', 'repeated transition stays ordered'],
  ['TODO state unchanged after refusal', 'refused input leaves query unchanged'],
  ['TODO file:line', 'not ok 1 - keeps query at test/link.test.js:1'],
  ['TODO evidence or N/A with reason', 'no dependency added; npm test runs the change'],
  ['TODO evidence', 'no dependency added'],
  ['TODO observable outcome', 'A moved page keeps its query string'],
  ['TODO capability', 'a redirect to keep it'],
  ['TODO benefit', 'lists stay filtered'],
  ['TODO role', 'visitor'],
  ['TODO trigger', 'a request carries a query string'],
  ['TODO edge', 'the target already carries the value'],
  ['TODO observable result', 'keep the query string'],
  ['TODO observable', 'the redirect keeps the query string'],
  ['TODO file', 'test/link.test.js'],
  ['TODO name', 'keeps query'],
  ['TODO src file', 'src/link.js'],
  ['TODO path', 'src/link.js'],
  ['TODO component', 'redirect'],
  ['TODO responsibility', 'carries the query string'],
  ['TODO data model', 'None.'],
  ['TODO proves', 'keeps the query string'],
  ['TODO seam', 'no seam is touched.'],
  ['TODO impact', 'None.'],
  ['TODO behaviour proved', 'keeps the query string'],
  ['TODO domain', 'redirect'],
  ['TODO signature and behaviour', '`redirectUrl(target, requestUrl)` keeps the query string.'],
  ['TODO input', 'requestUrl'],
  ['TODO meaning', 'incoming request URL'],
  ['TODO output', 'url'],
  ['TODO question?', 'Should the value be kept?'],
  ['TODO recommended answer.', 'Keep it once.'],
  ['TODO owner answer.', 'Keep it once, the request value wins.'],
  ['TODO scope', 'The redirect keeps the query string.'],
  ['TODO non-goal', 'Redirects between hosts.'],
  ['TODO reason.', 'the change is one line.'],
  ['TODO behaviour.', 'A moved page keeps the query string.'],
  ['TODO oos', 'Redirects between hosts.'],
  ['TODO boundary', 'duplicate input keeps request value'],
  ['TODO failing test or entry point', 'test/link.test.js'],
  ['TODO source clause', 'Keep the query string across a redirect.'],
  ['TODO result', 'keeps the query string'],
  ['TODO title', 'keep the query string'],
]);

function fillBlocks(text) {
  let out = text;
  for (const [from, to] of FILL) {
    out = out.split(from).join(to);
  }
  return out;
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
      'speclevel finalize demo --agreed-by speclevel-review --reviewer speclevel-review --notes "autonomous clean round"',
      'after status approved: STOP; never run author/check/finalize/stage again',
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
    assert.ok(Buffer.byteLength(blocks) <= 4 * 1024, `heavy blocks.txt is ${Buffer.byteLength(blocks)} bytes`);
    assert.match(blocks, /terse \(~1500 words target; 2200 advisory only, not enforced; no word counting, no trim edits\)/);
    assert.equal(/<=\d+ words/.test(blocks), false, 'the heavy word guidance is advisory, not a cap');
    assert.match(blocks, /source: Keep the query string across a redirect\./);
    assert.match(blocks, /verify: /);
    assert.match(blocks, /Fill every TODO placeholder below/);
    assert.match(blocks, /no source path or file:line in ## Behaviour\/## Acceptance(?: or requirement)? prose \(PROSE_PATH critical\)/);
    assert.match(blocks, /cite file:line only in Verification\/Diagnosis\/\(check: \.\.\.\)\/Files-Outputs-Inputs-Modifies/);
    assert.match(blocks, /NO colon after keyword/);
    assert.match(blocks, /unchanged p\.empty/);
    const order = ['@@intent', '@@architecture', '@@contracts/core', '@@tasks', '@@grill']
      .map((marker) => blocks.indexOf(`\n${marker}\n`));
    assert.ok(order.every((index) => index !== -1), 'every heavy marker is present');
    assert.deepEqual(order, [...order].sort((a, b) => a - b), 'the markers follow lane order');
    for (const skeleton of [
      '## Source Clauses', '## Scope', '## Non-Goals', '#### Acceptance Criteria',
      '| operation | empty | exhausted | position | repeat | interleave | failure |',
      '| input | normalize | refusals (in order) | after |',
      '| TODO input | trim | TODO refusal or none | unchanged |',
      '| TODO mixed-case input | trim+lower | none | keeps TODO state |',
      '## Components', '## Data Model', '## Error Model', '## Verification', '## Seams',
      '## Data Impact', '## Testing', '## Contracts', '## Interface', '## Inputs', '## Outputs', '## Errors',
      '## Acceptance Matrix', '| category | concrete assertion/test | proof (observable/check) |',
      '| validation precedence | TODO conflict |', '| invalid input | TODO blank, whitespace, case, padding, wrong type |',
      '- _Type: backend_', '- _Tests: yes_', '_Verify: ', '## Task Dependency Graph', '"waves"', '"after"',
      '## Constitution Check', '- 1. pass: TODO evidence', '- 6. pass: TODO evidence',
      '### Q1.', '**Recommended.**', '**Answer.**', '**Change.**',
    ]) {
      assert.ok(blocks.includes(skeleton), `the heavy scaffold carries ${skeleton}`);
    }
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
    assert.ok(Buffer.byteLength(blocks) <= 2.5 * 1024, `light blocks.txt is ${Buffer.byteLength(blocks)} bytes`);
    assert.ok(Buffer.byteLength(blocks) >= 1.2 * 1024, 'the light scaffold is fill-ready, not a stub');
    assert.match(blocks, /terse \(~500 words target; 600 advisory only, not enforced; no word counting, no trim edits\)/);
    assert.equal(/<=\d+ words/.test(blocks), false, 'the light word guidance is advisory, not a cap');
    assert.match(blocks, /source: Keep the query string/);
    assert.match(blocks, /verify: /);
    assert.ok(blocks.includes('@@brief') && blocks.includes('@@tasks'));
    assert.equal(blocks.includes('@@intent'), false);
    for (const skeleton of [
      '## Behaviour', '## Acceptance', '## Acceptance Matrix',
      '| category | concrete assertion/test | proof (observable/check) |',
      '| validation precedence | TODO rule conflict result |',
      '| invalid input | TODO blank, whitespace, case, padding or wrong type result |',
      '## Boundaries', '| input | normalize | refusals (in order) | after |',
      '| TODO blank or padded input | trim | TODO refusal code or none | unchanged |',
      '| TODO mixed-case input | trim+lower | none | keeps TODO state |',
      '## Out of Scope', '## Verification', 'State: open', 'Questions: none', '- _Tests: yes_',
      '## Task Dependency Graph', '"waves"', '- 1. pass: TODO evidence', '- 3. pass: TODO evidence', '- 4. pass: TODO evidence',
    ]) {
      assert.ok(blocks.includes(skeleton), `the light scaffold carries ${skeleton}`);
    }
    assert.equal(/^\| UI flow \|/m.test(blocks), false, 'a non-UI scaffold carries no UI matrix row');
    assert.match(blocks, /no source path or file:line in ## Behaviour\/## Acceptance(?: or requirement)? prose \(PROSE_PATH critical\)/);
    assert.match(blocks, /cite file:line only in Verification\/Diagnosis\/\(check: \.\.\.\)\/Files-Outputs-Inputs-Modifies/);
    assert.match(blocks, /NO colon after keyword/);
    assert.match(blocks, /unchanged p\.empty/);
    assert.equal(blocks.includes('## Diagnosis'), false, 'a change brief carries no Diagnosis block');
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

for (const kind of ['heavy', 'light', 'bug']) {
  test(`the ${kind} scaffold passes author and check --all after a minimal TODO fill`, () => {
    const dir = project();
    try {
      const created = kind === 'heavy'
        ? cli(dir, ['new', 'demo', '--source', 'Keep the query string across a redirect.'])
        : cli(dir, ['new', 'demo', '--kind', kind, '--source', 'Keep the query string across a redirect.']);
      assert.equal(created.status, 0, created.stderr);
      const blocksPath = path.join(dir, 'specs', 'demo', 'blocks.txt');
      const blocks = readFileSync(blocksPath, 'utf8');
      const filled = fillBlocks(blocks);
      assert.notEqual(filled, blocks, 'the fill edits the scaffold');
      if (kind === 'bug') {
        assert.match(blocks, /^- Command: `[^`]+` TODO failing test or entry point$/m);
        assert.match(blocks, /^- Exit: 1$/m);
        assert.match(blocks, /^- Observed: .*file:line/m);
      }
      writeFileSync(blocksPath, filled);
      const authored = cli(dir, ['author', 'demo', '--file', 'specs/demo/blocks.txt']);
      assert.equal(authored.status, 0, authored.stderr);
      for (const file of ['intent.md', 'architecture.md', 'tasks.md', 'grill.md', 'brief.md']) {
        const absolute = path.join(dir, 'specs', 'demo', file);
        if (existsSync(absolute)) {
          const text = readFileSync(absolute, 'utf8');
          assert.equal(/TODO|TBD|FIXME|NEEDS CLARIFICATION/.test(text), false, `${file} keeps no placeholder after the fill`);
        }
      }
      const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
      assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`);
      const report = reportOf(checked);
      assert.equal(report.summary.critical, 0, 'the first check after a filled scaffold has 0 critical');
      assert.equal(report.summary.warn, 0, JSON.stringify(report.checked.flatMap((entry) => entry.findings)));
      const codes = report.checked.flatMap((entry) => entry.findings.map((finding) => finding.code));
      for (const code of ['BOUNDARY_UNSTATED', 'EDGE_MATRIX_UNSTATED', 'INTENT_PLACEHOLDER', 'PROSE_PATH', 'BRIEF_DIAGNOSIS_MISSING']) {
        assert.equal(codes.includes(code), false, `${kind} first check has no ${code}`);
      }
      if (kind === 'bug' || kind === 'light') {
        const tasks = read(dir, 'specs/demo/tasks.md');
        assert.match(tasks, /- _Tests: yes_/);
        assert.match(tasks, /Files: `src\/link\.js`, `test\/link\.test\.js`/);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

for (const kind of ['light', 'bug']) {
  test(`the filled ${kind} scaffold following the V8 boundary grammar passes its first check --all with 0 critical and 0 warnings`, () => {
    const dir = project();
    try {
      const created = cli(dir, ['new', 'demo', '--kind', kind, '--source', 'Keep the query string across a redirect.']);
      assert.equal(created.status, 0, created.stderr);
      const blocksPath = path.join(dir, 'specs', 'demo', 'blocks.txt');
      const original = readFileSync(blocksPath, 'utf8');
      assert.match(original, /normalize none\|trim\|trim\+lower\|number\|exact: <values>/);
      assert.match(original, /after unchanged\|resets <target>\|keeps <target>\|navigates <target>\|defaults to <value>; NO colon after keyword/);
      assert.match(original, /\| blank submit \| none \| none \| unchanged p\.empty \|/);
      assert.match(original, /no source path or file:line in ## Behaviour\/## Acceptance prose \(PROSE_PATH critical\)/);
      const boundaryRows = [
        '| blank submit | none | none | unchanged p.empty |',
        '| blank or padded query | trim | none | unchanged |',
        '| mixed-case query | trim+lower | none | keeps request |',
        '| priority | number | none | resets to normal |',
        '| route | exact: home / about | none | navigates to home |',
        '| fallback | trim | none | defaults to normal |',
      ].join('\n');
      const filled = fillBlocks(original).replace(
        /\| query \| trim \| none \| unchanged \|\n\| query \| trim\+lower \| none \| keeps previous state \|/,
        boundaryRows,
      );
      assert.notEqual(filled, fillBlocks(original), 'the fixture replaces the scaffold boundary rows with legal V8 grammar variants');
      writeFileSync(blocksPath, filled);
      assert.equal(cli(dir, ['author', 'demo', '--file', 'specs/demo/blocks.txt']).status, 0);
      // Exactly one check --all is the first check, with no edit/check round.
      const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
      assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`);
      const report = reportOf(checked);
      assert.equal(report.summary.critical, 0, 'first check has 0 critical');
      assert.equal(report.summary.warn, 0, JSON.stringify(report.checked.flatMap((entry) => entry.findings)));
      const codes = report.checked.flatMap((entry) => entry.findings.map((finding) => finding.code));
      assert.equal(codes.includes('BOUNDARY_UNSTATED'), false, 'first check has no BOUNDARY_UNSTATED');
      assert.equal(codes.includes('PROSE_PATH'), false, 'first check has no PROSE_PATH');
      const brief = read(dir, 'specs/demo/brief.md');
      assert.doesNotMatch(brief, /<!-- (?:Boundary:|Keep:)/, 'scaffold grammar comments do not survive into the authored brief');
      if (kind === 'bug') {
        assert.match(brief, /^type: bug$/m);
        assert.match(brief, /^## Diagnosis$/m);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('light and heavy skills carry the no-prose-path rule and the no-colon boundary grammar', () => {
  for (const relative of [
    'assets/skills/internal/speclevel-light/SKILL.md',
    'assets/skills/internal/speclevel-author/SKILL.md',
  ]) {
    const text = readSkill(relative).replace(/\s+/g, ' ');
    assert.match(text, /source path or `file:line` in `## Behaviour`\/`## Acceptance`/, `${relative} forbids paths in behaviour prose`);
    assert.match(text, /`PROSE_PATH` critical/, `${relative} marks the prose path critical`);
    assert.match(text, /`## Verification`\/`## Diagnosis`\/`?\(check: \.\.\.\)`?/, `${relative} names the source-fact carriers`);
    assert.match(text, /Files:`\/`Outputs:`\/`Inputs:`\/`Modifies:`/, `${relative} names the task file lines`);
    assert.match(text, /NO colon after the keyword/, `${relative} forbids a colon after the after keyword`);
    assert.match(text, /unchanged <target>, resets <target>, keeps <target>, navigates <target> or defaults to <value>/, `${relative} lists the after forms`);
    assert.match(text, /unchanged p\.empty/, `${relative} shows a valid unchanged-target row`);
  }
});

test('the strict checker still rejects a path in behaviour prose and a colon after the after keyword', () => {
  const dir = project();
  try {
    assert.equal(cli(dir, ['new', 'demo', '--kind', 'light', '--source', 'Keep the query string across a redirect.']).status, 0);
    const blocksPath = path.join(dir, 'specs', 'demo', 'blocks.txt');
    const filled = fillBlocks(readFileSync(blocksPath, 'utf8'))
      .replace('A moved page keeps the query string.', 'Keeps the query at `app/src/app.html:15`.')
      .replace('| query | trim | none | unchanged |', '| query | trim | none | unchanged: query kept |');
    assert.match(filled, /app\/src\/app\.html:15/);
    assert.match(filled, /unchanged: query kept/);
    writeFileSync(blocksPath, filled);
    assert.equal(cli(dir, ['author', 'demo', '--file', 'specs/demo/blocks.txt']).status, 0);
    const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
    assert.equal(checked.status, 1, 'the strict checker exits 1');
    const report = reportOf(checked);
    const codes = report.checked.flatMap((entry) => entry.findings.map((finding) => finding.code));
    assert.ok(codes.includes('PROSE_PATH'), 'a source path in behaviour prose is PROSE_PATH');
    assert.ok(codes.includes('BOUNDARY_UNSTATED'), 'a colon after the after keyword is BOUNDARY_UNSTATED');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('scaffold headers carry the warning-advisory rule, proof/observable matrix rule, criterion column and source linkage', () => {
  for (const kind of ['heavy', 'light', 'bug']) {
    const dir = project();
    try {
      const args = kind === 'heavy'
        ? ['new', 'demo', '--source', 'Keep the query string across a redirect.']
        : ['new', 'demo', '--kind', kind, '--source', 'Keep the query string across a redirect.'];
      assert.equal(cli(dir, args).status, 0);
      const blocks = readFileSync(path.join(dir, 'specs', 'demo', 'blocks.txt'), 'utf8');
      for (const phrase of [
        kind === 'bug' ? '# Fill:' : '# Fill every TODO placeholder below:',
        'ordinary exit 0 = finalize',
        'no rewrite/re-check',
        'quality warn = ONE targeted fix pass',
        'ONE fix turn',
        'finalize logs warns',
        '(check: path/to/file.test.ts > test name); no backticks around the whole check value.',
        'every non-N/A cell carries (observable: ...) or (check: ...); n/a allowed',
        '| category | concrete assertion/test | proof (observable/check) |',
        '(observable: TODO)',
        '(check: ',
      ]) {
        assert.ok(blocks.includes(phrase), `${kind} scaffold carries "${phrase}"`);
      }
      if (kind === 'heavy') {
        assert.ok(blocks.includes('| Code | Condition | Order | Exit | Criterion |'), 'heavy contract Errors table has a Criterion column');
        assert.ok(blocks.includes('source sentence rows and contract E_ errors name criterion ids'), 'heavy header shows clause and criterion linkage');
        assert.ok(blocks.includes('| failed operation | TODO state unchanged after refusal | (observable: TODO) |'), 'heavy matrix shows an observable cell');
      } else {
        assert.match(blocks, /^# ordering: all-done vs items\.length, last-item transition \(becomes empty \/ returns to zero \/ after the last item\), blank submit, empty state\.$/m);
        assert.equal(/^# ordering:.*\bremove\b/m.test(blocks), false, 'the ordering hint never uses the deletion trigger word');
      }
      assert.ok(blocks.includes(kind === 'heavy'
        ? '2200 advisory only, not enforced; no word counting, no trim edits'
        : '600 advisory only, not enforced; no word counting, no trim edits'));
      assert.equal(/<=\d+ words/.test(blocks), false, `${kind} scaffold has no enforced word cap`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('filled heavy and light scaffolds pass the first check with no EDGE_MATRIX_UNSTATED or CONTRACT_ERROR_NO_CRITERION warning', () => {
  for (const kind of ['heavy', 'light']) {
    const dir = project();
    try {
      const created = kind === 'heavy'
        ? cli(dir, ['new', 'demo', '--source', 'Keep the query string across a redirect.'])
        : cli(dir, ['new', 'demo', '--kind', kind, '--source', 'Keep the query string across a redirect.']);
      assert.equal(created.status, 0, created.stderr);
      const blocksPath = path.join(dir, 'specs', 'demo', 'blocks.txt');
      writeFileSync(blocksPath, fillBlocks(readFileSync(blocksPath, 'utf8')));
      assert.equal(cli(dir, ['author', 'demo', '--file', 'specs/demo/blocks.txt']).status, 0);
      const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
      assert.equal(checked.status, 0, `${kind}: ${checked.stdout}\n${checked.stderr}`);
      const report = reportOf(checked);
      assert.equal(report.summary.critical, 0, `${kind} first check has 0 critical`);
      const codes = report.checked.flatMap((entry) => entry.findings.map((finding) => finding.code));
      assert.equal(codes.includes('EDGE_MATRIX_UNSTATED'), false, `${kind} first check has no EDGE_MATRIX_UNSTATED`);
      assert.equal(codes.includes('CONTRACT_ERROR_NO_CRITERION'), false, `${kind} first check has no CONTRACT_ERROR_NO_CRITERION`);
      assert.equal(codes.includes('SOURCE_CLAUSE_UNCOVERED'), false, `${kind} first check has no SOURCE_CLAUSE_UNCOVERED`);
      assert.equal(report.summary.warn, 0, `${kind}: ${JSON.stringify(report.checked.flatMap((entry) => entry.findings))}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('the bug scaffold writes type: bug and the Diagnosis skeleton', () => {
  const dir = project();
  try {
    const created = cli(dir, ['new', 'demo', '--kind', 'bug', '--source', 'Keep the query string across a redirect.']);
    assert.equal(created.status, 0, created.stderr);
    const brief = read(dir, 'specs/demo/brief.md');
    assert.match(brief, /^type: bug$/m);
    const blocks = read(dir, 'specs/demo/blocks.txt');
    assert.ok(Buffer.byteLength(blocks) <= 2.5 * 1024, `bug blocks.txt is ${Buffer.byteLength(blocks)} bytes`);
    assert.match(blocks, /## Diagnosis/);
    assert.match(blocks, /- Command: /);
    assert.match(blocks, /- Exit: 1/);
    assert.match(blocks, /- Observed: /);
    assert.match(blocks, /file:line/);
    for (const category of ['reported reproduction', 'boundary variants', 'invalid input', 'repeated or ordered transitions']) {
      assert.ok(blocks.includes(`| ${category} |`), `the bug scaffold matrix carries the ${category} category`);
    }
    assert.match(blocks, /## Acceptance Matrix/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function fillAndAuthor(dir, kind) {
  const created = kind === 'heavy'
    ? cli(dir, ['new', 'demo', '--source', 'Keep the query string across a redirect.'])
    : cli(dir, ['new', 'demo', '--kind', kind, '--source', 'Keep the query string across a redirect.']);
  assert.equal(created.status, 0, created.stderr);
  const blocksPath = path.join(dir, 'specs', 'demo', 'blocks.txt');
  writeFileSync(blocksPath, fillBlocks(readFileSync(blocksPath, 'utf8')));
  assert.equal(cli(dir, ['author', 'demo', '--file', 'specs/demo/blocks.txt']).status, 0);
  const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
}

for (const lane of [
  { kind: 'heavy', primary: 'intent.md', stages: { intent: 'agent', requirements: 'agent', clarify: 'agent', design: 'agent', contracts: 'agent', tasks: 'agent' } },
  { kind: 'light', primary: 'brief.md', stages: { requirements: 'agent' } },
  { kind: 'bug', primary: 'brief.md', stages: { requirements: 'agent' } },
]) {
  test(`finalize records the mechanical round and agent stages, and start waits for the human stage for the ${lane.kind} lane`, () => {
    const dir = project();
    try {
      fillAndAuthor(dir, lane.kind);
      const date = new Date().toISOString().slice(0, 10);
      const finalized = cli(dir, [
        'finalize', 'demo', '--agreed-by', 'e2e', '--reviewer', 'speclevel-review',
        '--notes', 'autonomous clean round',
      ]);
      assert.equal(finalized.status, 0, finalized.stderr);
      assert.match(finalized.stdout, /finalize demo · round 1 · verdict APPROVED · reviewer speclevel-review/);
      assert.match(finalized.stdout, /human stage pending: requirements/);
      const primary = read(dir, `specs/demo/${lane.primary}`);
      assert.match(primary, /^status: approved$/m);
      assert.match(primary, /^verdict: APPROVED$/m);
      assert.match(primary, /^blockers: 0$/m);
      assert.match(primary, /^reviewer: speclevel-review$/m);
      assert.match(primary, /^reviewed: \d{4}-\d{2}-\d{2}$/m);
      assert.match(primary, /^agreed_by: e2e$/m);
      assert.match(primary, /^scope: .+/m);
      for (const [stage, state] of Object.entries(lane.stages)) {
        assert.match(primary, new RegExp(`^stage-${stage}: ${state}$`, 'm'));
      }
      assert.equal(primary.includes('stage-requirements: human'), false, 'finalize writes no human stage');
      const review = read(dir, 'specs/demo/review.md');
      assert.match(review, new RegExp(`^## Round 1 — ${date} — speclevel-review$`, 'm'));
      assert.match(review, /^- kind: text$/m);
      assert.match(review, /^- mechanical: true$/m);
      assert.match(review, /^- reviewer: speclevel-review$/m);
      assert.match(review, /^- check: speclevel check specs\/demo --all · 0 critical · 0 warn$/m);
      assert.match(review, new RegExp(`^\\*\\*Verdict: APPROVED\\*\\* · mode ${lane.kind === 'heavy' ? 'heavy' : 'light'} · 0 blockers$`, 'm'));
      assert.equal(review.includes('kind: human:'), false, 'finalize fabricates no human round');
      assert.equal(review.includes('## Round 2'), false, 'finalize appends only its own text round');

      // An approved spec below its stage level is red until the human records the stage.
      const beforeHuman = cli(dir, ['check', 'specs/demo', '--all', '--json']);
      assert.equal(beforeHuman.status, 1);
      assert.ok(reportOf(beforeHuman).checked
        .flatMap((entry) => entry.findings)
        .some((finding) => finding.code === 'STAGES_INCOMPLETE'), 'check reports the pending human stage');
      const refusedStart = cli(dir, ['start', 'demo', '--branch', 'feature/demo']);
      assert.equal(refusedStart.status, 1, refusedStart.stdout + refusedStart.stderr);
      assert.match(refusedStart.stderr, /E_STAGES_INCOMPLETE/);

      const staged = cli(dir, ['stage', 'demo', 'requirements', '--human', '--note', 'the criteria are right']);
      assert.equal(staged.status, 0, staged.stderr);
      assert.match(read(dir, `specs/demo/${lane.primary}`), /^stage-requirements: human$/m);
      assert.match(read(dir, 'specs/demo/review.md'), /^- kind: human:requirements$/m);
      assert.match(read(dir, 'specs/demo/review.md'), /^- note: the criteria are right$/m);

      const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
      assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`);
      assert.equal(reportOf(checked).summary.critical, 0);
      // The finalized approval is mechanical only: start refuses until an independent non-mechanical
      // APPROVED text round is recorded after it.
      const beforeIndependent = cli(dir, ['start', 'demo', '--branch', 'feature/demo']);
      assert.equal(beforeIndependent.status, 1, beforeIndependent.stdout + beforeIndependent.stderr);
      assert.match(beforeIndependent.stderr, /E_INDEPENDENT_REVIEW/);
      writeFileSync(
        path.join(dir, 'specs', 'demo', 'review.md'),
        `${read(dir, 'specs/demo/review.md').trimEnd()}\n\n## Round 3 \u2014 ${date} \u2014 speclevel-review\n\n- kind: text\n- reviewer: speclevel-review\n\n**Verdict: APPROVED** \u00b7 0 blockers\n`,
      );
      const started = cli(dir, ['start', 'demo', '--branch', 'feature/demo']);
      assert.equal(started.status, 0, started.stdout + started.stderr);
      assert.match(started.stdout, /^demo: approved -> in-progress$/m);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('a finalize-created approval blocks exec start with independent-review-required', async () => {
  const dir = project();
  try {
    fillAndAuthor(dir, 'light');
    const finalized = cli(dir, [
      'finalize', 'demo', '--agreed-by', 'e2e', '--reviewer', 'speclevel-review',
      '--notes', 'autonomous clean round',
    ]);
    assert.equal(finalized.status, 0, finalized.stderr);
    const result = await runExecution({
      root: dir,
      slug: 'demo',
      specsDir: 'specs',
      specDir: path.join(dir, 'specs', 'demo'),
      runId: 'exec-mechanical',
      mode: 'start',
      config: {},
      git: { status: async () => [], head: async () => null },
      cli: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
      runRole: async () => { throw new Error('no worker may start'); },
      runCommand: async () => { throw new Error('no command may run'); },
    });
    assert.equal(result.outcome, 'blocked');
    assert.equal(result.reason, 'independent-review-required');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finalize refuses a third call after approval and leaves the files untouched', () => {
  const dir = project();
  try {
    fillAndAuthor(dir, 'light');
    assert.equal(cli(dir, ['finalize', 'demo', '--agreed-by', 'e2e', '--reviewer', 'speclevel-review', '--notes', 'ok']).status, 0);
    const before = read(dir, 'specs/demo/brief.md');
    const reviewBefore = read(dir, 'specs/demo/review.md');
    const again = cli(dir, ['finalize', 'demo', '--agreed-by', 'e2e', '--reviewer', 'speclevel-review', '--notes', 'again']);
    assert.equal(again.status, 1, again.stderr);
    assert.match(again.stderr, /E_FINALIZE_STATE/);
    assert.match(again.stderr, /STOP: after status approved/);
    assert.equal(read(dir, 'specs/demo/brief.md'), before);
    assert.equal(read(dir, 'specs/demo/review.md'), reviewBefore);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finalize refuses a red tree before writing a round or a stage field', () => {
  const dir = project();
  try {
    assert.equal(cli(dir, ['new', 'demo', '--kind', 'light', '--source', 'Keep the query string across a redirect.']).status, 0);
    const blocksPath = path.join(dir, 'specs', 'demo', 'blocks.txt');
    // Fill everything except one critical: the first acceptance item names no proof.
    writeFileSync(blocksPath, fillBlocks(readFileSync(blocksPath, 'utf8')).replace(' (check: `test/link.test.js` > keeps query)', ''));
    assert.equal(cli(dir, ['author', 'demo', '--file', 'specs/demo/blocks.txt']).status, 0);
    const red = cli(dir, ['check', 'specs/demo', '--all']);
    assert.equal(red.status, 1, 'the tree is red before finalize');
    const before = read(dir, 'specs/demo/brief.md');
    const refused = cli(dir, ['finalize', 'demo', '--agreed-by', 'e2e', '--reviewer', 'speclevel-review', '--notes', 'not green']);
    assert.equal(refused.status, 1, refused.stderr);
    assert.match(refused.stderr, /E_FINALIZE_CHECK/);
    assert.equal(read(dir, 'specs/demo/brief.md'), before);
    assert.equal(existsSync(path.join(dir, 'specs', 'demo', 'review.md')), false, 'a refused finalize writes no ledger');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finalize refuses missing flags as a usage error', () => {
  const dir = project();
  try {
    fillAndAuthor(dir, 'light');
    const missing = cli(dir, ['finalize', 'demo', '--agreed-by', 'e2e']);
    assert.equal(missing.status, 2, missing.stderr);
    assert.match(missing.stderr, /E_USAGE/);
    const newline = cli(dir, ['finalize', 'demo', '--agreed-by', 'e2e', '--reviewer', 'reviewer', '--notes', 'two\nlines']);
    assert.equal(newline.status, 2, newline.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const kind of ['heavy', 'light', 'bug']) {
  test(`the filled ${kind} scaffold following the V10 hints passes the first check with 0 critical and 0 warnings within its byte cap`, () => {
    const dir = project();
    try {
      const source = 'Keep the query string across a redirect. Preserve the target host.';
      const created = kind === 'heavy'
        ? cli(dir, ['new', 'demo', '--source', source])
        : cli(dir, ['new', 'demo', '--kind', kind, '--source', source]);
      assert.equal(created.status, 0, created.stderr);
      const blocksPath = path.join(dir, 'specs', 'demo', 'blocks.txt');
      const blocks = readFileSync(blocksPath, 'utf8');
      const cap = kind === 'heavy' ? 4096 : 2560;
      assert.ok(Buffer.byteLength(blocks) <= cap, `${kind} blocks.txt is ${Buffer.byteLength(blocks)} bytes (cap ${cap})`);
      assert.match(blocks, /every non-N\/A cell carries \(observable: \.\.\.\) or \(check: \.\.\.\); n\/a allowed/);
      writeFileSync(blocksPath, fillBlocks(blocks));
      const authored = cli(dir, ['author', 'demo', '--file', 'specs/demo/blocks.txt']);
      assert.equal(authored.status, 0, authored.stderr);
      const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
      assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`);
      const report = reportOf(checked);
      assert.equal(report.summary.critical, 0, `${kind} first check has 0 critical`);
      assert.equal(report.summary.warn, 0, `${kind}: ${JSON.stringify(report.checked.flatMap((entry) => entry.findings))}`);
      const findings = report.checked.flatMap((entry) => entry.findings);
      for (const code of [
        'EDGE_MATRIX_UNSTATED', 'SOURCE_CLAUSE_UNCOVERED', 'CONTRACT_ERROR_NO_CRITERION',
        'PROOF_REF_UNRESOLVED', 'BOUNDARY_UNSTATED',
      ]) {
        assert.equal(findings.some((finding) => finding.code === code), false, `${kind} has no ${code}`);
      }
      if (kind === 'heavy') {
        const intent = read(dir, 'specs/demo/intent.md');
        const rows = intent.split('\n').filter((line) => /^\| (?!clause)(?!---).* \| 1\.1 \|$/.test(line));
        assert.equal(rows.length, 2, 'Source Clauses carries one row per source sentence');
        assert.ok(rows.some((line) => line.includes('| Keep the query string across a redirect | 1.1 |')));
        assert.ok(rows.some((line) => line.includes('| Preserve the target host | 1.1 |')));
        assert.match(intent, /\| toggle the query flag \| \(observable: .+\) \|/);
        const contract = read(dir, 'specs/demo/contracts/core.md');
        assert.match(contract, /\| Code \| Condition \| Order \| Exit \| Criterion \|/);
        assert.equal(contract.includes('<!-- Errors:'), false, 'the Errors hint is stripped from the authored artifact');
      } else if (kind === 'light') {
        assert.match(read(dir, 'specs/demo/brief.md'), /\| ordering and independence \|/);
      }
      if (kind === 'bug') {
        const brief = read(dir, 'specs/demo/brief.md');
        assert.match(brief, /duplicate\/independent/);
        assert.match(brief, /rejected\/blank input leaves state unchanged/);
        assert.match(brief, /repeated toggles\/counters/);
      }
      if (kind === 'light') {
        const finalized = cli(dir, ['finalize', 'demo', '--agreed-by', 'e2e', '--reviewer', 'speclevel-review',
          '--notes', 'fixture clean pass', '--json']);
        assert.equal(finalized.status, 0, finalized.stderr);
        const payload = JSON.parse(finalized.stdout.trim().split(/\r?\n/).filter((line) => line.startsWith('{')).pop());
        assert.equal(payload.warnings, 0, 'finalize records the warn count');
        assert.match(read(dir, 'specs/demo/review.md'), /^- check: speclevel check specs\/demo --all · 0 critical · 0 warn$/m);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('proof failures are blocking/critical and finalize refuses unresolved proof codes', () => {
  for (const [replacement, code, severity, checkExit] of [
    ['(check: test/missing.test.js > keeps query)', 'INTENT_CHECK_FILE_MISSING', 'critical', 1],
    ['(check: 9.9)', 'PROOF_REF_UNRESOLVED', 'critical', 1],
    ['(check: test/link.test.js)', 'INTENT_CHECK_UNNAMED', 'warn', 0],
  ]) {
    const dir = project();
    try {
      assert.equal(cli(dir, ['new', 'demo', '--source', 'Keep the query string across a redirect.']).status, 0);
      const blocksPath = path.join(dir, 'specs', 'demo', 'blocks.txt');
      writeFileSync(blocksPath, fillBlocks(readFileSync(blocksPath, 'utf8')));
      assert.equal(cli(dir, ['author', 'demo', '--file', 'specs/demo/blocks.txt']).status, 0);
      const intentPath = path.join(dir, 'specs', 'demo', 'intent.md');
      const original = readFileSync(intentPath, 'utf8');
      let mutated = original.replace('(check: `test/link.test.js` > keeps query)', replacement);
      if (code === 'INTENT_CHECK_UNNAMED') {
        mutated = mutated.replace('| (check: 1.1) |', '| n/a |');
      }
      assert.notEqual(mutated, original, 'the fixture mutates a criterion proof');
      writeFileSync(intentPath, mutated);

      const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
      assert.equal(checked.status, checkExit, `${code} check exit`);
      const report = reportOf(checked);
      if (severity === 'critical') {
        assert.ok(report.summary.critical >= 1, `${code} is critical at authoring check`);
      } else {
        assert.equal(report.summary.critical, 0, `${code} stays an authoring warning`);
      }
      const finding = report.checked.flatMap((entry) => entry.findings)
        .find((entry) => entry.code === code);
      assert.ok(finding, `${code} is reported`);
      assert.equal(finding.severity, severity, `${code} severity`);

      const before = readFileSync(intentPath, 'utf8');
      const refused = cli(dir, ['finalize', 'demo', '--agreed-by', 'e2e', '--reviewer', 'speclevel-review', '--notes', 'not green']);
      assert.equal(refused.status, 1, `${code} blocks finalize`);
      assert.match(refused.stderr, /E_FINALIZE_CHECK/);
      assert.ok(refused.stderr.includes(code), 'finalize names the blocking proof code');
      assert.match(refused.stderr, /blocking proof finding|critical finding/);
      assert.equal(readFileSync(intentPath, 'utf8'), before, 'finalize leaves the tree untouched');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('a spec that passes check and finalize proof validation also passes closing-check on the same content', () => {
  const dir = project();
  try {
    assert.equal(cli(dir, ['new', 'demo', '--source', 'Keep the query string across a redirect.']).status, 0);
    const blocksPath = path.join(dir, 'specs', 'demo', 'blocks.txt');
    writeFileSync(blocksPath, fillBlocks(readFileSync(blocksPath, 'utf8')));
    assert.equal(cli(dir, ['author', 'demo', '--file', 'specs/demo/blocks.txt']).status, 0);
    const intentPath = path.join(dir, 'specs', 'demo', 'intent.md');
    const original = readFileSync(intentPath, 'utf8');
    const wrapped = original.replace('(check: `test/link.test.js` > keeps query)', '(check: `test/link.test.js > keeps query`)');
    assert.notEqual(wrapped, original, 'the fixture uses the whole-wrapped check form');
    writeFileSync(intentPath, wrapped);

    const checked = cli(dir, ['check', 'specs/demo', '--all', '--json']);
    assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`);
    const report = reportOf(checked);
    assert.equal(report.summary.critical, 0);
    assert.equal(report.summary.warn, 0, JSON.stringify(report.checked.flatMap((entry) => entry.findings)));

    const finalized = cli(dir, ['finalize', 'demo', '--agreed-by', 'e2e', '--reviewer', 'speclevel-review', '--notes', 'proof parity']);
    assert.equal(finalized.status, 0, finalized.stderr);
    assert.equal(cli(dir, ['stage', 'demo', 'requirements', '--human', '--note', 'proof parity']).status, 0);
    const close = assertCheckIsGreen({
      rootDir: dir,
      specsDir: 'specs',
      spec: { relative: 'specs/demo' },
      slug: 'demo',
      command: 'close',
      code: 'E_CLOSE_CHECK',
      phase: 'close',
    });
    assert.equal(close.critical, 0, 'closing-check accepts the same content');
    const checkedAgain = cli(dir, ['check', 'specs/demo', '--all', '--json']);
    assert.equal(checkedAgain.status, 0);
    assert.equal(reportOf(checkedAgain).summary.critical, 0);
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
