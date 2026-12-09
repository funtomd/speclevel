// The verb surface: one table, read by the dispatch and by `--help`.
//
// The table is the contract's "### The verbs" table as shipped: one row per verb whose module
// exists, because a row for a verb that does not exist yet is a lie. The comparison below is
// Requirement 1.1 — every shipped row is compared with the contract's row as a verb and, for that
// verb, its argument, preconditions, artifact, skill and exit codes, read from the specification
// tree rather than restated here. The contract names the whole surface, so the verbs it carries
// and the table does not yet — `spec`, `review`, `go` and their siblings — are compared when their
// rows arrive with the tasks that can honour them; until then the table is the shipped subset.
//
// The rest of the file proves the observable consequences: a command token is unique, an alias
// resolves to its own row, an unknown verb lists the table, a bare call reports the state, a bad
// argument is a usage error, and the door states a refusal without the dispatch imposing one.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { main } from '../src/cli.js';
import { door, findVerb, helpText, verbCommands, verbRows, verbTable } from '../src/verbs.js';

// The directory a row's `module` resolves against: the dispatch imports it from `src/cli.js`, so
// './commands/<verb>.js' is a file under `src/`.
const SRC_DIR = new URL('../src/', import.meta.url);

// The contract's own verb table. The specification is a planning artefact and not source: a
// checkout cut from master has no `specs/`, so the comparison skips with the missing path exactly
// as the other contract-reading tests do.
const CONTRACT = new URL('../specs/verb-surface/contracts/cli.md', import.meta.url);
const CONTRACT_LIVE = (() => {
  try {
    return { text: readFileSync(CONTRACT, 'utf8'), missing: null };
  } catch {
    return {
      text: null,
      missing: 'the live specification is absent: specs/verb-surface/contracts/cli.md',
    };
  }
})();

// The contract writes its cells in prose and backticks, and `—` where a verb states nothing; the
// table states the same fact as plain text and `none`. Normalising both sides is what makes the
// comparison a comparison of facts rather than of punctuation.
function fact(text) {
  return String(text ?? '')
    .replace(/`/g, '')
    .replace(/\u2014/g, 'none')
    .replace(/\s+/g, ' ')
    .trim();
}

// The rows of "### The verbs", keyed by the command word of every verb the line names: a line that
// groups `claim`, `done` and `release` is three rows, and `go`, alias `implement` is two. Grouping
// is a reading aid in the prose table and is not part of the comparison (the contract says so).
function contractRows() {
  const heading = '### The verbs';
  const start = CONTRACT_LIVE.text.indexOf(heading);
  assert.notEqual(start, -1, 'the contract holds the "### The verbs" section');
  const rest = CONTRACT_LIVE.text.slice(start + heading.length);
  const end = rest.indexOf('\n### ');
  const section = end === -1 ? rest : rest.slice(0, end);

  const rows = new Map();
  for (const line of section.split(/\r?\n/)) {
    if (!line.startsWith('| `')) {
      continue;
    }
    const [names, argument, preconditions, artifact, dispatch, exit] = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    const codes = exit.split(',').map((code) => Number.parseInt(code.trim(), 10));
    for (const declared of names.matchAll(/`([^`]+)`/g)) {
      rows.set(declared[1].split(/\s+/)[0], { argument, preconditions, artifact, dispatch, exit: codes });
    }
  }
  return rows;
}

// The cells where the contract states what a later task adds rather than what ships today. The
// specification is written before its implementation, so its text runs ahead of the table between
// the two: the report form of `status`, the work batch of `start`, the `done` state, the start lock
// and the ship lock of amendment 004 now ship with task 3, so only the `init` row keeps an entry —
// the `principles.md` it writes (amendment 003, decision 5) is task 8's. Each entry names the
// criterion that closes it, so the table reads as "everything that ships and nothing that does
// not". The list is declared rather than computed because a worktree carries a copy of the
// specification and the copy can lag the canonical text; an entry that no longer diverges is
// deleted with its task.
const AHEAD = Object.freeze({
  init: Object.freeze({
    artifact: 'amendment 003, decision 5: `init` writes `principles.md` when absent, at task 8',
  }),
});

const COMPARED_FIELDS = Object.freeze(['argument', 'preconditions', 'artifact']);

test('every shipped row is the contract\'s row, field by field', {
  skip: CONTRACT_LIVE.missing || false,
}, () => {
  const contract = contractRows();
  assert.ok(contract.size >= 15, 'the contract\'s verb table was parsed');

  for (const row of verbRows()) {
    const contractRow = contract.get(row.command);
    assert.ok(contractRow, `${row.verb}: the contract's table carries no row for "${row.command}"`);
    assert.deepEqual(row.exit, contractRow.exit, `${row.verb}: exit codes`);
    assert.equal(
      fact(row.skill === null ? 'none' : row.skill),
      fact(contractRow.dispatch),
      `${row.verb}: the skill the row dispatches to`,
    );
    for (const field of COMPARED_FIELDS) {
      if (fact(row[field]) === fact(contractRow[field])) {
        continue;
      }
      const declared = AHEAD[row.command] === undefined ? undefined : AHEAD[row.command][field];
      assert.ok(
        declared,
        `${row.verb}: the ${field} disagrees with the contract\n`
          + `  table:    ${row[field]}\n  contract: ${contractRow[field]}`,
      );
    }
  }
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

// The defect this file exists to catch: a row whose `module` names a file that does not exist
// advertises a verb `--help` lists and the dispatch answers `E_INTERNAL` for. Every row is checked
// against the disk and loaded, so a dead row can never pass again.
test('every row names a module on disk that exports run()', async () => {
  for (const row of verbRows()) {
    const moduleUrl = new URL(row.module, SRC_DIR);
    assert.ok(existsSync(fileURLToPath(moduleUrl)), `${row.verb}: ${row.module} does not exist`);
    const loaded = await import(moduleUrl.href);
    assert.equal(typeof loaded.run, 'function', `${row.verb}: ${row.module} exports no run()`);
  }
});

// The set the dispatch advertises is the table's set: every command resolves through `findVerb`,
// and `--help` — which the dispatch renders from the table it accepts — lists exactly those.
test('the table\'s verb set is the dispatch\'s set', () => {
  const commands = verbCommands();
  assert.ok(commands.length >= 15, 'the table lists too few commands to check');
  assert.equal(new Set(commands).size, commands.length, 'a command token repeats');
  for (const command of commands) {
    assert.equal(findVerb(command)?.command, command, `the dispatch does not resolve ${command}`);
  }

  const advertised = [];
  for (const line of helpText().split(/\r?\n/)) {
    const match = /^ {2}speclevel (\S+)/.exec(line);
    if (match !== null && !match[1].startsWith('-')) {
      advertised.push(match[1]);
    }
  }
  assert.deepEqual(advertised, commands, 'the dispatch advertises a command the table does not carry');
});

test('the command tokens are unique and an alias resolves to its own row', () => {
  const rows = verbRows();
  const commands = rows.map((row) => row.command);
  assert.equal(new Set(commands).size, commands.length, 'a command token repeats');

  // No shipped row carries an alias today, so `findVerb` proves the resolution on a table a caller
  // injects: an alias and its verb are one row, and a name no row carries resolves to nothing.
  assert.equal(findVerb('implement'), null, 'the `go` row that carried this alias does not ship yet');
  assert.equal(findVerb('root'), null);

  const alias = 'boot';
  const aliased = {
    verbs: rows.map((row) => (row.command === 'init' ? { ...row, aliases: [alias] } : row)),
  };
  assert.equal(findVerb(alias, aliased), findVerb('init', aliased), 'the alias and the verb are one row');
  assert.equal(findVerb('init', aliased).command, 'init');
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

// The surface promises what task 3 ships: `status` reports without a state, `start` hands out the
// batch it opens, and the three states a verb owns are named by the rows of the verbs that write
// them. The table is the contract's own text, so the row comparison above is the proof; these two
// probe the command surface the rows now describe.
test('the status row carries the report form and the attestation', () => {
  const row = findVerb('status');
  assert.equal(row.usage, 'status [<spec> [<state>]]');
  assert.deepEqual(row.exit, [0, 1, 2]);
  for (const flag of ['--agreed-by', '--agreed-words']) {
    assert.ok(row.flags.includes(flag), `status does not accept ${flag}`);
  }
});

// The `start` row carries the batch the command prints; the empty form and the JSON object are the
// same row's artifact.
test('the start row promises the work batch it prints', () => {
  const row = findVerb('start');
  assert.match(row.artifact, /work batch/);
  assert.match(row.preconditions, /task plan/);
});

// The three read verbs of amendment 003: each row names the module that honours it, the exits its
// contract states, and the skill only `review` dispatches to.
test('the list, show and review rows ship with the commands that honour them', () => {
  const list = findVerb('list');
  assert.equal(list.module, './commands/list.js');
  assert.deepEqual(list.exit, [0, 2]);
  assert.match(list.artifact, /one line per specification/);

  const show = findVerb('show');
  assert.equal(show.module, './commands/show.js');
  assert.deepEqual(show.exit, [0, 2]);
  assert.match(show.preconditions, /specification exists/);

  const review = findVerb('review');
  assert.equal(review.module, './commands/review.js');
  assert.equal(review.skill, 'speclevel-review');
  assert.deepEqual(review.exit, [0, 1, 2]);
  assert.match(review.preconditions, /grilled/);
  assert.match(review.preconditions, /in-progress/);
});

test('the next and close rows ship with the commands that honour them', () => {
  const next = findVerb('next');
  assert.equal(next.module, './commands/next.js');
  assert.deepEqual(next.exit, [0, 2]);
  const close = findVerb('close');
  assert.equal(close.module, './commands/close.js');
  assert.deepEqual(close.exit, [0, 1, 2]);
  assert.match(close.artifact, /status: done/);
  assert.match(findVerb('ship').usage, /--commit/);
});

// The door is a pure function of a row and the state a command measured. Only `raise` has both a
// shipped row and a command today, and its refusal is proved through the command's own CLI path in
// test/commands/raise.test.js; the other rules are proved here against the row object each later
// command will carry, so a rule cannot rot before its verb ships.
function doorRow(command, rule) {
  return { verb: command, command, door: rule };
}

test('the door refuses an approved or shipped specification with R_SPEC_EXISTS', () => {
  const row = doorRow('spec', 'spec-exists');
  assert.equal(door(row, { slug: 'billing', coveredBy: { status: 'approved' } }).code, 'R_SPEC_EXISTS');
  assert.equal(door(row, { slug: 'billing', coveredBy: { status: 'shipped' } }).code, 'R_SPEC_EXISTS');
  const refusal = door(row, { slug: 'billing', coveredBy: { status: 'approved' } });
  assert.match(refusal.reason, /billing/);
  assert.match(refusal.fix, /^speclevel raise billing --kind scope-change/);
  assert.equal(door(row, { slug: 'billing', coveredBy: { status: 'grilled' } }), null);
  assert.equal(door(row, { slug: 'billing' }), null);
});

test('the door refuses a light target while a trigger fires, naming its rows and the spec verb', () => {
  const task = doorRow('task', 'heavy-trigger');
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
  const row = doorRow('fix', 'red-command');
  assert.equal(door(row, { slug: 'ghost' }).code, 'R_NO_RED_COMMAND');
  assert.equal(door(row, { slug: 'ghost', redCommand: { exit: 0 } }).code, 'R_NO_RED_COMMAND');
  assert.equal(door(row, { slug: 'ghost', redCommand: { command: 'npm test', exit: 1 } }), null);
});

// The door belongs to the command, not to the dispatch: the dispatch applies no rule from a row and
// no state handed to `main`, because that state is not a measurement. A row that carries a door is
// dispatched exactly like one that does not, so the command runs and answers in its own shape. The
// one shipped refusal is `raise --kind light`, proved through that command's CLI path in
// test/commands/raise.test.js.
test('the dispatch applies no door: a row carrying one runs, and injected state refuses nothing', async () => {
  const table = verbTable();
  const probe = {
    verb: 'probe',
    command: 'probe',
    aliases: [],
    argument: 'slug',
    preconditions: 'none',
    artifact: 'nothing',
    skill: null,
    exit: [0, 2],
    usage: 'probe <spec>',
    summary: 'A row that carries a door',
    flags: [],
    module: './commands/plan.js',
    door: 'go-approved',
  };
  const written = { out: '', err: '' };
  const io = { out: (text) => { written.out += text; }, err: (text) => { written.err += text; } };
  const code = await main(['probe', 'demo'], {
    table: { ...table, verbs: [...table.verbs, probe] },
    io,
    // Under the old dispatch this state refused the verb before its module was imported.
    state: { slug: 'demo', status: 'grilled' },
  });
  assert.equal(code, 2, 'the command ran and answered with its own error, not a door refusal');
  assert.equal(written.out, '');
  assert.match(written.err, /^E_SPEC_NOT_FOUND: /);
  assert.equal(written.err.includes('not approved'), false, 'the dispatch printed a door refusal');
});

test('the verb table is cached and reports the shipped file', () => {
  assert.equal(verbTable(), verbTable(), 'the table is read once');
  assert.equal(verbRows(), verbTable().verbs, 'the rows are the shipped file\'s rows');
});
