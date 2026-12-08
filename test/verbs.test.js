// The verb surface: one table, read by the dispatch and by `--help`.
//
// The expected set below is `contracts/cli.md`'s "### The verbs" table, one row per verb. Grouping
// in the prose table is not part of the comparison: `claim`, `done` and `release` share one prose
// line and are three rows here, and `amend apply` is one row whose dispatch token is `amend`.
//
// The rest of the file proves the observable consequences: an alias resolves to its own row, an
// unknown verb lists the table, a bare call reports the state, a bad argument is a usage error, and
// the door returns a refusal that names the reason and the verb that fixes it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { main } from '../src/cli.js';
import { door, findVerb, verbCommands, verbRows, verbTable } from '../src/verbs.js';

// The contract's rows, keyed by the verb label. The dispatch token is `command`; every row here is
// one verb of the contract table.
const EXPECTED = [
  ['init', 'init', [], 'none', 'none', 'workspace, templates, skills, entry block', null, [0, 1, 2]],
  ['new', 'new', [], 'slug, --kind', 'the target is free, or --force', "the lane's skeleton", null, [0, 1, 2]],
  ['spec', 'spec', [], 'slug', 'the slug is not covered by an approved or shipped specification', 'the heavy suite', 'speclevel-author', [0, 1, 2]],
  ['task', 'task', [], 'slug or ticket id', 'the lane verdict is light', 'the brief, type: change', 'speclevel-author', [0, 1, 2]],
  ['fix', 'fix', [], 'slug or ticket id', 'a failing command and its exit code are recorded', 'the brief, type: bug and its diagnosis', 'speclevel-author', [0, 1, 2]],
  ['check', 'check', [], 'optional path', 'none', 'the report', null, [0, 1, 2]],
  ['review', 'review', [], 'slug', 'the status is grilled or later, and the primary artifact parses', 'a round and the three frontmatter fields', 'speclevel-review', [0, 1, 2]],
  ['plan', 'plan', [], 'slug', 'none', 'the plan object', null, [0, 2]],
  ['next', 'next', [], 'slug', 'none', 'the recommended step', null, [0, 2]],
  ['go', 'go', ['implement'], 'slug', 'the status is approved, and the plan has a ready task', 'the executed tasks', 'speclevel-execute', [0, 1, 2]],
  ['status', 'status', [], 'optional slug, optional state', 'a transition moves forward only', 'a state report, or the frontmatter', null, [0, 1, 2]],
  ['start', 'start', [], 'slug, --branch', 'the status is not later than in-progress \u2014 at in-progress the transition is a no-op and the batch still prints, and a branch other than the recorded one is E_TRANSITION \u2014 a branch is given, and the specification carries a task plan', 'the primary artifact written with its branch and its start date, then the work batch', null, [0, 1, 2]],
  ['ship', 'ship', [], 'slug, --commit or --branch', 'the status is in progress', 'the frontmatter with the sha', null, [0, 1, 2]],
  ['archive', 'archive', [], 'slug', 'every task is done or manual, no critical finding, blockers zero', 'the frontmatter with the archive date', null, [0, 1, 2]],
  ['baseline', 'baseline', [], 'slug', 'the target is free', 'the heavy suite from the scan', null, [0, 1, 2]],
  ['lane', 'lane', [], 'slug, optional --base', 'none', 'the facts and the verdict', null, [0, 2]],
  ['raise', 'raise', [], 'slug and kind', 'raising to heavy always; raising to light only while no trigger fires; the three artifact kinds keep the base preconditions', 'the lane field, or the artifact skeleton the base raise writes', null, [0, 1, 2]],
  ['add', 'add', [], 'slug and the block kind', 'the target specification parses', 'the block skeleton and its number', null, [0, 1, 2]],
  ['amend apply', 'amend', [], 'slug and the amendment index', 'the amendment is approved and not yet applied', 'the applied record', null, [0, 1, 2]],
  ['resolve', 'resolve', [], 'free text, optional --slug', 'none', 'the resolved line, or one question', null, [0, 2]],
  ['claim', 'claim', [], 'slug and task', 'the base rules; claim needs a started specification and a diagnosis for a bug', 'the marker or the state line, and the evidence', null, [0, 1, 2]],
  ['done', 'done', [], 'slug and task', 'the base rules; claim needs a started specification and a diagnosis for a bug', 'the marker or the state line, and the evidence', null, [0, 1, 2]],
  ['release', 'release', [], 'slug and task', 'the base rules; claim needs a started specification and a diagnosis for a bug', 'the marker or the state line, and the evidence', null, [0, 1, 2]],
  ['context', 'context', [], 'slug and task', 'none', 'the bundle', null, [0, 2]],
];

const COMPARED = ['verb', 'command', 'aliases', 'argument', 'preconditions', 'artifact', 'skill', 'exit'];

function actualRow(row) {
  return COMPARED.map((key) => row[key]);
}

test('the shipped table is one row per contract verb, in help order', () => {
  const rows = verbRows();
  assert.deepEqual(rows.map(actualRow), EXPECTED);
});

test('every row carries the shape the dispatch and --help read', () => {
  for (const row of verbRows()) {
    assert.equal(typeof row.verb, 'string', 'verb');
    assert.equal(typeof row.command, 'string', `${row.verb}: command`);
    assert.ok(Array.isArray(row.aliases), `${row.verb}: aliases`);
    assert.equal(typeof row.argument, 'string', `${row.verb}: argument`);
    assert.equal(typeof row.preconditions, 'string', `${row.verb}: preconditions`);
    assert.equal(typeof row.artifact, 'string', `${row.verb}: artifact`);
    assert.ok(row.skill === null || typeof row.skill === 'string', `${row.verb}: skill`);
    assert.ok(Array.isArray(row.exit), `${row.verb}: exit`);
    assert.ok(row.exit.every((code) => [0, 1, 2].includes(code)), `${row.verb}: exit codes`);
    assert.equal(typeof row.usage, 'string', `${row.verb}: usage`);
    assert.equal(typeof row.summary, 'string', `${row.verb}: summary`);
    assert.ok(Array.isArray(row.flags), `${row.verb}: flags`);
    assert.equal(typeof row.module, 'string', `${row.verb}: module`);
  }
});

test('the command tokens are unique and an alias appears on its own row only', () => {
  const rows = verbRows();
  const commands = rows.map((row) => row.command);
  assert.equal(new Set(commands).size, commands.length, 'a command token repeats');

  const aliases = rows.flatMap((row) => row.aliases.map((alias) => [alias, row.command]));
  const names = aliases.map(([alias]) => alias);
  assert.equal(new Set(names).size, names.length, 'an alias repeats');
  for (const [alias] of aliases) {
    assert.equal(commands.includes(alias), false, `alias ${alias} is also a command token`);
  }

  const implement = findVerb('implement');
  assert.equal(implement.command, 'go', 'implement resolves to go');
  assert.equal(findVerb('go'), implement, 'the alias and the verb are the same row');
  assert.equal(findVerb('root'), null);
});

test('the table is the only list the dispatch reads: an unknown verb lists it', async () => {
  const written = { out: '', err: '' };
  const io = { out: (text) => { written.out += text; }, err: (text) => { written.err += text; } };
  const code = await main(['frobnicate'], { io });
  assert.equal(code, 2);
  assert.equal(written.out, '');
  assert.match(written.err, /^E_USAGE: unknown command 'frobnicate'; expected one of /);
  for (const command of verbCommands()) {
    assert.ok(written.err.includes(command), `the verb list omits ${command}`);
  }
});

// A throwaway project, so the bare call has a state of its own and never reads the repository.
function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-verbs-'));
  const heavy = path.join(dir, 'specs', 'billing');
  mkdirSync(heavy, { recursive: true });
  writeFileSync(
    path.join(heavy, 'intent.md'),
    '---\nkind: heavy\nstatus: in-progress\nupdated: 2026-12-08\nrevision: 1\n---\n\n# Intent: billing\n',
  );
  const light = path.join(dir, 'specs', 'fix-redirect');
  mkdirSync(light, { recursive: true });
  writeFileSync(
    path.join(light, 'brief.md'),
    '---\nkind: light\ntype: bug\nstatus: approved\nupdated: 2026-12-08\n---\n\n# Brief: fix-redirect\n',
  );
  return dir;
}

test('a bare call prints the usage and one summary line per specification, and exits 0', async () => {
  const dir = project();
  try {
    const written = { out: '', err: '' };
    const io = { out: (text) => { written.out += text; }, err: (text) => { written.err += text; } };
    const code = await main(['--dir', dir], { io });
    assert.equal(code, 0);
    assert.equal(written.err, '');
    assert.match(written.out, /^speclevel <verb> <argument>\n/);
    assert.match(written.out, /2 specifications \u00b7 1 in progress \u00b7 1 approved/);
    assert.match(written.out, /^specs\/billing {2}heavy {2}in-progress$/m);
    assert.match(written.out, /^specs\/fix-redirect {2}light {2}approved$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a bad argument is a usage error at exit 2, never a question', async () => {
  const written = { out: '', err: '' };
  const io = { out: (text) => { written.out += text; }, err: (text) => { written.err += text; } };
  const code = await main(['raise', 'billing'], { io });
  assert.equal(code, 2);
  assert.equal(written.out, '');
  assert.match(written.err, /^E_USAGE: missing --kind/);
  assert.equal(written.err.includes('?'), false, 'a usage error must not ask');
});

// The four door rules of the contract, each proved against the state a command measures.
test('the door refuses an approved or shipped specification with R_SPEC_EXISTS', () => {
  const row = findVerb('spec');
  assert.equal(door(row, { slug: 'billing', coveredBy: { status: 'approved' } }).code, 'R_SPEC_EXISTS');
  assert.equal(door(row, { slug: 'billing', coveredBy: { status: 'shipped' } }).code, 'R_SPEC_EXISTS');
  const refusal = door(row, { slug: 'billing', coveredBy: { status: 'approved' } });
  assert.match(refusal.reason, /billing/);
  assert.match(refusal.fix, /^speclevel raise billing --kind scope-change/);
  assert.equal(door(row, { slug: 'billing', coveredBy: { status: 'grilled' } }), null);
  assert.equal(door(row, { slug: 'billing' }), null);
});

test('the door refuses a light target while a trigger fires, naming its rows and the spec verb', () => {
  const task = findVerb('task');
  const refusal = door(task, { slug: 'billing', triggers: [{ id: 'contract' }, { id: 'money' }] });
  assert.equal(refusal.code, 'R_HEAVY_TRIGGER');
  assert.match(refusal.reason, /contract/);
  assert.match(refusal.reason, /money/);
  assert.match(refusal.fix, /^speclevel spec billing$/);
  assert.equal(door(task, { slug: 'billing', triggers: [] }), null);

  const raise = findVerb('raise');
  assert.equal(door(raise, { slug: 'billing', kind: 'heavy', triggers: [{ id: 'contract' }] }), null);
  const light = door(raise, { slug: 'billing', kind: 'light', triggers: [{ id: 'contract' }] });
  assert.equal(light.code, 'R_HEAVY_TRIGGER');
  assert.match(light.fix, /--kind heavy/);
});

test('the door refuses a defect with no failing command recorded, with R_NO_RED_COMMAND', () => {
  const row = findVerb('fix');
  assert.equal(door(row, { slug: 'ghost' }).code, 'R_NO_RED_COMMAND');
  assert.equal(door(row, { slug: 'ghost', redCommand: { exit: 0 } }).code, 'R_NO_RED_COMMAND');
  assert.equal(door(row, { slug: 'ghost', redCommand: { command: 'npm test', exit: 1 } }), null);
});

test('the dispatch prints a refused door line, exits 1 and writes nothing', async () => {
  const written = { out: '', err: '' };
  const io = { out: (text) => { written.out += text; }, err: (text) => { written.err += text; } };
  const code = await main(['go', 'billing'], {
    io,
    state: { status: 'grilled' },
  });
  assert.equal(code, 1);
  assert.equal(written.out, '', 'a refused door writes nothing to stdout');
  assert.equal(
    written.err.trimEnd(),
    'go billing: the specification is grilled, not approved \u00b7 run: speclevel review billing',
  );
});

test('the verb table is cached and reports the shipped file', () => {
  assert.equal(verbTable(), verbTable(), 'the table is read once');
  assert.equal(verbRows().length, EXPECTED.length);
});
