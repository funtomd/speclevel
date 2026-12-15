// The verb surface: one table, read by the dispatch and by `--help`.
//
// The table is the contract's "### The verbs" table as shipped: one row per verb whose module
// exists, because a row for a verb that does not exist yet is a lie. The comparison below is
// Requirement 1.1 — every shipped row is compared with the contract's row as a verb and, for that
// verb, its argument, preconditions, artifact, skill and exit codes, read from the specification
// tree rather than restated here. The contract names the whole surface, so a verb it carries before
// its command ships is compared when its row arrives with the task that can honour it; the one row
// that text used to reserve, `retro`, has arrived and is compared like every other row.
//
// The rest of the file proves the observable consequences: a command token is unique, an alias
// resolves to its own row, an unknown verb lists the table, a bare call reports the state, a bad
// argument is a usage error, and each authoring verb measures its door before it prints the skill
// line.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../test-support/cli.js';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { main } from '../src/cli.js';
import { door, findVerb, helpText, verbCommands, verbRows, verbTable } from '../src/verbs.js';

// The directory a row's `module` resolves against: the dispatch imports it from `src/cli.js`, so
// './commands/<verb>.js' is a file under `src/`.
const SRC_DIR = new URL('../src/', import.meta.url);

// The installed binary, for the tests that prove a command's own output: a command writes to the
// process streams, so the run is the real one rather than an injected sink.
const CLI = fileURLToPath(new URL('../bin/speclevel.js', import.meta.url));

function cli(dir, args) {
  return runCli(['--dir', dir, ...args], { cwd: dir });
}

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
    .replace(/\\\|/g, '|')
    .replace(/`/g, '')
    .replace(/\u2014/g, 'none')
    .replace(/\s+/g, ' ')
    .trim();
}

// The rows of "### The verbs", keyed by the command word of every verb the line names: a line that
// groups `claim`, `done` and `release` is three rows, and `go`, alias `implement` is two. Grouping
// is a reading aid in the prose table and is not part of the comparison (the contract says so). The
// cells are split on an unescaped pipe, because an argument written `<slug\|ID>` carries one inside
// its backticks and a plain split would cut the row in the wrong place.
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
      .split(/(?<!\\)\|/)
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
    if (row.command === 'record' || row.command === 'flow') {
      // The recording verb ships with its own contract (`contracts/record.md`), and `flow` with
      // `specs/flow-harness/contracts/flow.md`; the dedicated tests compare them there instead of
      // against this table.
      continue;
    }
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

cases("every row carries the shape the dispatch and --help read (+3)", {
  "every row carries the shape the dispatch and --help read": () => {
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
    assert.notEqual(row.module, '', `${row.verb}: module`);
  }
},
  "the record row is the record contract's interface and the default profile lists it": () => {
  const row = findVerb('record');
  assert.ok(row, 'the table carries the recording verb');
  assert.equal(row.module, './commands/record.js');
  assert.equal(row.skill, null, 'the verb calls no model');
  assert.deepEqual(row.flags, ['--scope', '--specs-dir', '--agreed-by']);
  assert.deepEqual(row.exit, [0, 2]);
  if (RECORD_CONTRACT !== null) {
    assert.ok(RECORD_CONTRACT.includes('speclevel record <spec> --scope <paths>'));
    assert.match(row.usage, /^record <spec> --scope <paths>/);
  }

  const profile = JSON.parse(
    readFileSync(new URL('../assets/profiles/default.json', import.meta.url), 'utf8'),
  );
  assert.ok(profile.verbs.includes('record'), 'the bundled default profile hides the recording verb');
},
  "the flow row is the flow contract's interface and the expanded profile lists it": () => {
  const row = findVerb('flow');
  assert.ok(row, 'the table carries the flow row');
  assert.equal(row.module, './commands/flow.js');
  assert.equal(row.skill, null, 'the verb calls no model');
  assert.deepEqual(row.exit, [0, 1, 2]);
  assert.deepEqual(row.flags, ['--source', '--source-file', '--kind', '--branch', '--orchestration', '--specs-dir']);
  assert.equal(row.summary, 'Run or resume the scripted specification cycle');
  if (FLOW_CONTRACT !== null) {
    assert.ok(
      FLOW_CONTRACT.replace(/<slug>/g, '<spec>').includes(`speclevel ${row.usage}`),
      'the usage line is the contract interface line',
    );
    assert.ok(FLOW_CONTRACT.includes(row.summary), 'the summary is the contract summary');
    assert.ok(FLOW_CONTRACT.includes('| `flow` |'), 'the contract carries the flow row');
  }
  const expanded = JSON.parse(
    readFileSync(new URL('../assets/profiles/expanded.json', import.meta.url), 'utf8'),
  );
  const profile = JSON.parse(
    readFileSync(new URL('../assets/profiles/default.json', import.meta.url), 'utf8'),
  );
  assert.ok(expanded.verbs.includes('flow'), 'the expanded profile lists flow');
  assert.equal(profile.verbs.includes('flow'), false, 'the default profile hides flow');
},
  "the retro row carries both forms and the flags its command reads": () => {
  const row = findVerb('retro');
  assert.ok(row, 'the table carries the retro row');
  assert.ok(row.usage.startsWith('retro <spec>'));
  assert.deepEqual(row.flags, ['--specs-dir']);
  assert.deepEqual(row.exit, [0, 1, 2]);
  assert.equal(row.module, './commands/retro.js');
  assert.equal(row.skill, null, 'the verb calls no model');
  assert.match(row.argument, /apply/);
  assert.equal(verbCommands().filter((command) => command === 'retro').length, 1);
},
});

// The recording verb's row is compared with its own contract, not with the verb-surface table: the
// record contract states its interface as one line. Its absence from the bundled `default` profile
// would be `PROFILE_UNREACHABLE_VERB` at critical, so the profile is asserted here too.
const RECORD_CONTRACT = (() => {
  try {
    return readFileSync(new URL('../specs/schema-profiles-explore/contracts/record.md', import.meta.url), 'utf8');
  } catch {
    return null;
  }
})();

const FLOW_CONTRACT = (() => {
  try {
    return readFileSync(new URL('../specs/flow-harness/contracts/flow.md', import.meta.url), 'utf8');
  } catch {
    return null;
  }
})();


// The row the surface contract reserved now ships with its command. Both forms are one row — the
// dispatcher splits on the command token, so `apply` is a sub-token and never a second row — and the
// flag list and the usage string are the row's exact shape.

// The defect this case exists for: the row's `flags` are what the boundary accepts
// (`collectCommandArgs`), so a flag the command itself parses still fails at the door unless the row
// declares it. The run is the real binary on a throwaway project, exactly as README and the skill
// prescribe it, and the frontmatter proves it reached the command.
cases("the real CLI reaches record with --agreed-by and writes the attestation (+2)", {
  "the real CLI reaches record with --agreed-by and writes the attestation": () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-record-cli-'));
  try {
    mkdirSync(path.join(dir, 'specs', 'demo'), { recursive: true });
    writeFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), [
      '---',
      'kind: heavy',
      'status: grilled',
      'updated: 2026-12-01',
      'revision: 1',
      '---',
      '',
      '# Intent: demo',
      '',
      'The demo specification.',
      '',
    ].join('\n'));
    writeFileSync(path.join(dir, 'specs', 'demo', 'review.md'), [
      '## Round 1 \u2014 2026-12-09 \u2014 speclevel-review',
      '',
      '**Verdict: APPROVED** \u00b7 0 blockers',
      '',
    ].join('\n'));

    const result = cli(dir, ['record', 'demo', '--scope', 'intent.md, review.md', '--agreed-by', 'e2e']);
    assert.equal(result.status, 0, `record exits 0, got ${result.status}: ${result.stderr}`);

    const text = readFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), 'utf8');
    assert.match(text, /^status: approved$/m);
    assert.match(text, /^agreed_by: e2e$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "every row names a module on disk that exports run()": async () => {
  for (const row of verbRows()) {
    const moduleUrl = new URL(row.module, SRC_DIR);
    assert.ok(existsSync(fileURLToPath(moduleUrl)), `${row.verb}: ${row.module} does not exist`);
    const loaded = await import(moduleUrl.href);
    assert.equal(typeof loaded.run, 'function', `${row.verb}: ${row.module} exports no run()`);
  }
},
  "the table's verb set is the dispatch's set": () => {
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
},
});

// The defect this file exists to catch: a row whose `module` names a file that does not exist
// advertises a verb `--help` lists and the dispatch answers `E_INTERNAL` for. Every row is checked
// against the disk and loaded, so a dead row can never pass again. A verb that dispatches to a skill
// still ships the module that measures its door and prints the dispatch line, so there is no
// module-less row: that shape is the fault the dispatch reports.

// The set the dispatch advertises is the table's set: every command resolves through `findVerb`,
// and `--help` — which the dispatch renders from the table it accepts — lists exactly those.

cases("the command tokens are unique and an alias resolves to its own row (+2)", {
  "the command tokens are unique and an alias resolves to its own row": () => {
  const rows = verbRows();
  const commands = rows.map((row) => row.command);
  assert.equal(new Set(commands).size, commands.length, 'a command token repeats');

  // The `go` row carries the surface's one alias: `implement` resolves to that same row, not to a
  // second one, and a name no row carries resolves to nothing.
  assert.equal(findVerb('implement'), findVerb('go'), 'the alias and the verb are one row');
  assert.deepEqual(findVerb('go').aliases, ['implement']);
  assert.equal(findVerb('root'), null);

  const alias = 'boot';
  const aliased = {
    verbs: rows.map((row) => (row.command === 'init' ? { ...row, aliases: [alias] } : row)),
  };
  assert.equal(findVerb(alias, aliased), findVerb('init', aliased), 'the alias and the verb are one row');
  assert.equal(findVerb('init', aliased).command, 'init');
},
  "the three authoring rows name the skill each one opens": () => {
  for (const command of ['spec', 'task', 'fix']) {
    const row = findVerb(command);
    assert.ok(row, `the table carries the ${command} row`);
    const expected = command === 'spec' ? 'speclevel-author' : 'speclevel-light';
    assert.equal(row.skill, expected, `${command} names its skill`);
    assert.equal(row.module, `./commands/${command}.js`, `${command} ships its own module`);
    assert.deepEqual(row.exit, [0, 1, 2], `${command} exits 0, 1 or 2`);
  }
  assert.equal(findVerb('spec').door, 'spec-exists');
  assert.equal(findVerb('task').door, 'heavy-trigger');
  assert.equal(findVerb('fix').door, 'heavy-trigger');
  assert.match(findVerb('task').preconditions, /lane verdict is light/);
  assert.match(findVerb('fix').preconditions, /lane verdict is light/);
  assert.match(findVerb('fix').preconditions, /diagnosis/);
  assert.match(findVerb('fix').artifact, /diagnosis/);
},
  "the authoring rows advertise only the flags their commands honour": () => {
  assert.deepEqual(findVerb('spec').flags, ['--specs-dir'], 'spec reads its own --specs-dir');
  assert.deepEqual(findVerb('task').flags, [], 'task reads no flag of its own');
  assert.deepEqual(findVerb('fix').flags, [], 'fix reads no flag of its own');

  const dir = project();
  try {
    const forced = cli(dir, ['spec', 'billing', '--force']);
    assert.equal(forced.status, 2, '--force is a usage error, not a silent no-op');
    assert.equal(forced.stdout, '');
    assert.match(forced.stderr, /^E_USAGE: unknown flag '--force'$/m);

    const specsDir = cli(dir, ['task', 'small change', '--specs-dir', 'specs']);
    assert.equal(specsDir.status, 2, '--specs-dir is a usage error on task');
    assert.equal(specsDir.stdout, '');
    assert.match(specsDir.stderr, /^E_USAGE: unknown flag '--specs-dir'$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The three authoring rows this block owes: each names the author, and each ships the module that
// measures its own door before printing the skill line.

// A row advertises the flags its command reads and nothing else: `src/cli.js` takes a row's `flags`
// as the set it accepts, so a flag listed here and read nowhere is an advertisement the binary
// accepts and then ignores. `spec` never read `--force`, and `task` reads no file at all, so neither
// is carried; the boundary answers each with a usage error instead of passing it to a command that
// would drop it.

// The other half of the same advertisement: a row that lists `--specs-dir` must read it, because a
// flag the binary accepts and then ignores is the same lie as a flag it never reads. The project
// keeps every specification under `docs/specs` and none under the default `specs`, so `spec` can
// only answer from the flag: it refuses the approved specification it finds there, and without the
// flag the same call answers the opposite way, which is what proves the flag is what changed the
// answer. `fix` opens any fresh slug without reading a file and declares no flag of its own.
cases("the authoring commands read --specs-dir instead of ignoring it (+2)", {
  "the authoring commands read --specs-dir instead of ignoring it": () => {
  const dir = project('docs/specs');
  try {
    const covered = cli(dir, ['spec', 'fix-redirect', '--specs-dir', 'docs/specs']);
    assert.equal(covered.status, 1, 'the approved specification under the custom directory is a refusal');
    assert.equal(covered.stdout, '', 'a refusal writes nothing');
    assert.match(covered.stderr, /^R_SPEC_EXISTS: /);
    assert.match(covered.stderr, /fix-redirect/);

    // The default directory holds no specification, so the same call without the flag shows what
    // the answer above would have been had the flag been parsed and dropped.
    const unrooted = cli(dir, ['spec', 'fix-redirect']);
    assert.equal(unrooted.status, 0, 'the default directory does not hold the custom specification');

    const fresh = cli(dir, ['fix', 'fresh-slug']);
    assert.equal(fresh.status, 0, fresh.stderr);
    assert.equal(fresh.stdout, 'fix fresh-slug \u00b7 load speclevel-light\n');
    assert.equal(fresh.stderr, '');
    const unused = cli(dir, ['fix', 'fresh-slug', '--specs-dir', 'docs/specs']);
    assert.equal(unused.status, 2, '--specs-dir is a usage error on fix');
    assert.equal(unused.stdout, '');
    assert.match(unused.stderr, /^E_USAGE: unknown flag '--specs-dir'$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "go and implement are verbs of the table, and the alias is the same row": async () => {
  assert.equal(findVerb('implement'), findVerb('go'));
  assert.equal(findVerb('go').skill, 'speclevel-execute');
  assert.equal(findVerb('go').module, './commands/go.js');
  for (const command of ['go', 'implement']) {
    const written = { out: '', err: '' };
    const io = { out: (text) => { written.out += text; }, err: (text) => { written.err += text; } };
    const code = await main([command], { io });
    assert.equal(code, 2, `${command} with no argument is a usage error`);
    assert.equal(written.out, '');
    assert.match(written.err, /^E_USAGE: missing <spec>$/m);
  }
},
  "an authoring verb with no argument is a usage error at exit 2": async () => {
  for (const [command, argument] of [['spec', '<spec>'], ['task', '<ticket>'], ['fix', '<ticket>']]) {
    const written = { out: '', err: '' };
    const io = { out: (text) => { written.out += text; }, err: (text) => { written.err += text; } };
    const code = await main([command], { io });
    assert.equal(code, 2, `${command} with no argument exits 2`);
    assert.equal(written.out, '');
    assert.match(written.err, new RegExp(`^E_USAGE: missing ${argument}$`, 'm'));
  }
},
});

// The `go` row ships with its module, so both the verb and its alias are verbs of the table: the
// dispatch accepts each and answers its own command's usage error, and `implement` resolves to the
// one `go` row rather than to a line whose skill nobody can load.

// An authoring verb validates its argument before it measures anything, because a command that has
// begun must not start a conversation and a line with no subject names nothing to load the skill
// for. The refusal names the row's own argument.

// The door of `spec` (`contracts/cli.md`, "The door"): an approved or a shipped specification
// already covers the slug, so the verb refuses with `R_SPEC_EXISTS`, exits 1 and writes nothing; a
// slug no approved specification covers dispatches to the author.
cases("spec refuses an approved or a shipped specification and dispatches for a free slug (+2)", {
  "spec refuses an approved or a shipped specification and dispatches for a free slug": () => {
  const dir = project();
  try {
    const refused = cli(dir, ['spec', 'fix-redirect']);
    assert.equal(refused.status, 1, 'an approved specification is a refusal at exit 1');
    assert.equal(refused.stdout, '', 'a refusal writes nothing');
    assert.match(refused.stderr, /^R_SPEC_EXISTS: /);
    assert.match(refused.stderr, /fix-redirect/);
    assert.match(refused.stderr, /run: speclevel raise fix-redirect /);

    // A shipped specification refuses exactly as an approved one does, so the `task` door reading
    // its request leaves this one untouched.
    const shipped = path.join(dir, 'specs', 'fix-done');
    mkdirSync(shipped, { recursive: true });
    writeFileSync(
      path.join(shipped, 'brief.md'),
      '---\nkind: light\ntype: bug\nstatus: shipped\nupdated: 2026-12-08\n---\n\n# Brief: fix-done\n',
    );
    const done = cli(dir, ['spec', 'fix-done']);
    assert.equal(done.status, 1, 'a shipped specification is a refusal at exit 1');
    assert.equal(done.stdout, '', 'a refusal writes nothing');
    assert.match(done.stderr, /^R_SPEC_EXISTS: /);
    assert.match(done.stderr, /fix-done/);

    for (const suite of ['billing', 'fresh']) {
      const printed = cli(dir, ['spec', suite]);
      assert.equal(printed.status, 0, `${suite} dispatches at exit 0`);
      assert.ok(printed.stdout.startsWith(`spec ${suite} \u00b7 load speclevel-author\n`));
      assert.ok(printed.stdout.includes('speclevel author <slug> --file <path>'));
      assert.match(printed.stdout, /@@intent.*@@architecture.*@@contracts\/<name>.*@@tasks.*@@grill/);
      assert.match(printed.stdout, /@@brief.*@@tasks.*@@grill/);
      assert.equal(printed.stderr, '');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "task refuses a request whose words fire a heavy trigger": () => {
  const dir = project();
  try {
    const refused = cli(dir, ['task', 'migration of users']);
    assert.equal(refused.status, 1, 'a migration request is a refusal at exit 1');
    assert.equal(refused.stdout, '', 'a refusal writes nothing');
    assert.match(refused.stderr, /^R_HEAVY_TRIGGER: /);
    assert.match(refused.stderr, /migration/, 'the refusal names the trigger that fired');
    assert.match(refused.stderr, /run: speclevel spec /, 'the refusal names the spec verb as the fix');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "task dispatches a request that names nothing heavy": () => {
  const dir = project();
  try {
    const printed = cli(dir, ['task', 'small change to the copy']);
    assert.equal(printed.status, 0);
    assert.equal(printed.stdout, 'task small change to the copy \u00b7 load speclevel-light\n');
    assert.equal(printed.stderr, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The door of `task` reads the request it was given (`contracts/cli.md`, "The door"): the request's
// own words are the fact this command can measure, so a request that names a migration refuses with
// `R_HEAVY_TRIGGER` at exit 1, naming the trigger and the `spec` verb. The words are the shape
// `laneFacts` measures, so this door and the door of `raise --kind light` read one trigger table.

// The other side of the same door: a request whose words fire nothing heavy still dispatches, so
// reading the request did not turn the verb into a wall.

// The door of `fix` is the lane verdict `task` reads (`contracts/brief.md`, "The diagnostic block"):
// a fresh slug has no brief yet, so `fix` opens on it and the brief is authored with its diagnosis.
// A bug brief with no `## Diagnosis` is still the critical finding `BRIEF_DIAGNOSIS_MISSING` at
// `check`, which is where that guard lives.
cases("fix opens a fresh slug and a bug brief with no diagnosis still fails check (+2)", {
  "fix opens a fresh slug and a bug brief with no diagnosis still fails check": () => {
  const dir = project();
  try {
    const fresh = cli(dir, ['fix', 'fresh-slug']);
    assert.equal(fresh.status, 0, fresh.stderr);
    assert.equal(fresh.stdout, 'fix fresh-slug \u00b7 load speclevel-light\n');
    assert.equal(fresh.stderr, '');
    assert.equal(existsSync(path.join(dir, 'specs', 'fresh-slug')), false, 'the door writes nothing');

    const json = cli(dir, ['fix', 'fresh-slug', '--json']);
    assert.equal(json.status, 0, json.stderr);
    assert.deepEqual(JSON.parse(json.stdout), {
      event: 'result',
      command: 'fix',
      argument: 'fresh-slug',
      skill: 'speclevel-light',
    });

    const heavy = cli(dir, ['fix', 'add a migration']);
    assert.equal(heavy.status, 1, 'a defect request naming a heavy trigger is refused at exit 1');
    assert.equal(heavy.stdout, '');
    assert.match(heavy.stderr, /^R_HEAVY_TRIGGER: /);
    assert.match(heavy.stderr, /run: speclevel spec /);

    const bug = path.join(dir, 'specs', 'bug-no-diagnosis');
    mkdirSync(bug, { recursive: true });
    writeFileSync(path.join(bug, 'brief.md'), [
      '---',
      'kind: light',
      'type: bug',
      'status: grilled',
      'updated: 2026-12-08',
      '---',
      '',
      '# Brief: no diagnosis',
      '',
      'State: open',
      '',
      '## Behaviour',
      '',
      'A moved page keeps its query string.',
      '',
      '## Acceptance',
      '',
      '1. WHEN a redirect follows a move THE REDIRECT SHALL keep the query string (check: test/link.test.js).',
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
    ].join('\n'));
    const checked = cli(dir, ['check', 'specs/bug-no-diagnosis', '--only=brief', '--json']);
    assert.equal(checked.status, 1, checked.stdout);
    const report = JSON.parse(checked.stdout.trim().split('\n').pop()).report;
    const finding = report.checked[0].findings.find((row) => row.code === 'BRIEF_DIAGNOSIS_MISSING');
    assert.ok(finding, JSON.stringify(report.checked[0].findings));
    assert.equal(finding.severity, 'critical');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "spec answers --json with the result object and nothing else": () => {
  const dir = project();
  try {
    assert.deepEqual(authoringJson(dir, 'spec', 'billing'), {
      event: 'result',
      command: 'spec',
      argument: 'billing',
      skill: 'speclevel-author',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "task answers --json with the result object and nothing else": () => {
  const dir = project();
  try {
    assert.deepEqual(authoringJson(dir, 'task', 'small change to the copy'), {
      event: 'result',
      command: 'task',
      argument: 'small change to the copy',
      skill: 'speclevel-light',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// `--json` replaces the whole output of a dispatching verb (`contracts/cli.md`: "A verb that
// dispatches carries `"skill": "<name>"` in its result object, so a caller reads the same
// fact from either form"). The object is the only thing printed and its keys are the contract's,
// in the contract's order; the argument is the one the caller gave, not a normalised copy.
function authoringJson(dir, command, argument) {
  const skill = command === 'spec' ? 'speclevel-author' : 'speclevel-light';
  const printed = cli(dir, [command, argument, '--json']);
  assert.equal(printed.status, 0, `${command} --json dispatches at exit 0`);
  assert.equal(printed.stderr, '');
  assert.equal(printed.stdout, `${JSON.stringify({ event: 'result', command, argument, skill })}\n`);
  const payload = JSON.parse(printed.stdout);
  assert.deepEqual(Object.keys(payload), ['event', 'command', 'argument', 'skill']);
  assert.equal(payload.skill, skill, `${command} names the skill it dispatches to`);
  return payload;
}



cases("fix answers --json with the result object and nothing else (+2)", {
  "fix answers --json with the result object and nothing else": () => {
  const dir = project();
  try {
    assert.deepEqual(authoringJson(dir, 'fix', 'redirect-bug'), {
      event: 'result',
      command: 'fix',
      argument: 'redirect-bug',
      skill: 'speclevel-light',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a refused authoring call prints the refusal under --json, not the object": () => {
  const dir = project();
  try {
    const printed = cli(dir, ['spec', 'fix-redirect', '--json']);
    assert.equal(printed.status, 1, 'a refusal stays at exit 1');
    assert.equal(printed.stdout, '', 'a refusal writes nothing, the object included');
    assert.match(printed.stderr, /^R_SPEC_EXISTS: /);
    assert.equal(printed.stderr.includes('"event":"result"'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the table is the only list the dispatch reads: an unknown verb lists it": async () => {
  const written = { out: '', err: '' };
  const io = { out: (text) => { written.out += text; }, err: (text) => { written.err += text; } };
  const code = await main(['frobnicate'], { io });
  assert.equal(code, 2);
  assert.equal(written.out, '');
  assert.match(written.err, /^E_USAGE: unknown command 'frobnicate'; expected one of /);
  for (const command of verbCommands()) {
    assert.ok(written.err.includes(command), `the verb list omits ${command}`);
  }
},
});

// The door is measured before any output, so a refused call prints the refusal and not the object:
// a consumer that asks for `--json` must not read a result object for a call the verb did not
// perform, and the refusal keeps its own line, its own code and its exit 1.


// A throwaway project, so the bare call has a state of its own and never reads the repository. The
// specification root is a parameter, so a test can place the same three specifications under a
// custom directory and prove a verb reads `--specs-dir`.
function project(specsDir = 'specs') {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-verbs-'));
  const root = path.join(dir, ...specsDir.split('/'));
  const heavy = path.join(root, 'billing');
  mkdirSync(heavy, { recursive: true });
  writeFileSync(
    path.join(heavy, 'intent.md'),
    '---\nkind: heavy\nstatus: in-progress\nupdated: 2026-12-08\nrevision: 1\n---\n\n# Intent: billing\n',
  );
  const light = path.join(root, 'fix-redirect');
  mkdirSync(light, { recursive: true });
  writeFileSync(
    path.join(light, 'brief.md'),
    '---\nkind: light\ntype: bug\nstatus: approved\nupdated: 2026-12-08\n---\n\n# Brief: fix-redirect\n',
  );
  // A defect whose brief records the command that already fails, which is what `fix` measures.
  const defect = path.join(root, 'redirect-bug');
  mkdirSync(defect, { recursive: true });
  writeFileSync(
    path.join(defect, 'brief.md'),
    [
      '---',
      'kind: light',
      'type: bug',
      'status: grilled',
      'updated: 2026-12-08',
      '---',
      '',
      '# Brief: redirect-bug',
      '',
      'State: open',
      '',
      '## Behaviour',
      '',
      'A moved page keeps its query string.',
      '',
      '## Acceptance',
      '',
      '1. WHEN a redirect follows a move THE REDIRECT SHALL keep the query string (check: test/link.test.js).',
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
      '## Diagnosis',
      '',
      '- Command: npm test -- test/link.test.js',
      '- Exit: 1',
      '- Observed: not ok 1 - a redirect keeps the query string',
      '',
    ].join('\n'),
  );
  return dir;
}

cases("a bare call prints the usage and one summary line per specification, and exits 0 (+2)", {
  "a bare call prints the usage and one summary line per specification, and exits 0": async () => {
  const dir = project();
  try {
    const written = { out: '', err: '' };
    const io = { out: (text) => { written.out += text; }, err: (text) => { written.err += text; } };
    const code = await main(['--dir', dir], { io });
    assert.equal(code, 0);
    assert.equal(written.err, '');
    assert.match(written.out, /^speclevel <verb> <argument>\n/);
    assert.match(written.out, /3 specifications \u00b7 1 in progress \u00b7 1 approved/);
    assert.match(written.out, /^specs\/billing {2}heavy {2}in-progress$/m);
    assert.match(written.out, /^specs\/fix-redirect {2}light {2}approved$/m);
    assert.match(written.out, /^specs\/redirect-bug {2}light {2}grilled$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a bad argument is a usage error at exit 2, never a question": async () => {
  const written = { out: '', err: '' };
  const io = { out: (text) => { written.out += text; }, err: (text) => { written.err += text; } };
  const code = await main(['raise', 'billing'], { io });
  assert.equal(code, 2);
  assert.equal(written.out, '');
  assert.match(written.err, /^E_USAGE: missing --kind/);
  assert.equal(written.err.includes('?'), false, 'a usage error must not ask');
},
  "the status row carries the report form and the optional approver": () => {
  const row = findVerb('status');
  assert.ok(row.usage.startsWith('status [<spec> [<state>]]'));
  assert.deepEqual(row.exit, [0, 1, 2]);
  assert.ok(row.flags.includes('--agreed-by'), 'status does not accept --agreed-by');
  assert.equal(row.flags.includes('--agreed-words'), false, 'status must not accept --agreed-words');
},
});


// The surface promises what task 3 ships: `status` reports without a state, `start` hands out the
// batch it opens, and the three states a verb owns are named by the rows of the verbs that write
// them. The table is the contract's own text, so the row comparison above is the proof; these two
// probe the command surface the rows now describe.

// The `start` row carries the batch the command prints; the empty form and the JSON object are the
// same row's artifact.
cases("the start row promises the work batch it prints (+2)", {
  "the start row promises the work batch it prints": () => {
  const row = findVerb('start');
  assert.match(row.artifact, /work batch/);
  assert.match(row.preconditions, /task plan/);
},
  "the list, show and review rows ship with the commands that honour them": () => {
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
},
  "the next and close rows ship with the commands that honour them": () => {
  const next = findVerb('next');
  assert.equal(next.module, './commands/next.js');
  assert.deepEqual(next.exit, [0, 2]);
  const close = findVerb('close');
  assert.equal(close.module, './commands/close.js');
  assert.deepEqual(close.exit, [0, 1, 2]);
  assert.match(close.artifact, /status: done/);
  assert.match(findVerb('ship').usage, /--commit/);
},
});

// The three read verbs of amendment 003: each row names the module that honours it, the exits its
// contract states, and the skill only `review` dispatches to.


// The door is a pure function of a row and the state a command measured. Only `raise` has both a
// shipped row and a command today, and its refusal is proved through the command's own CLI path in
// test/commands/raise.test.js; the other rules are proved here against the row object each later
// command will carry, so a rule cannot rot before its verb ships.
function doorRow(command, rule) {
  return { verb: command, command, door: rule };
}

cases("the door refuses an approved or shipped specification with R_SPEC_EXISTS (+2)", {
  "the door refuses an approved or shipped specification with R_SPEC_EXISTS": () => {
  const row = doorRow('spec', 'spec-exists');
  assert.equal(door(row, { slug: 'billing', coveredBy: { status: 'approved' } }).code, 'R_SPEC_EXISTS');
  assert.equal(door(row, { slug: 'billing', coveredBy: { status: 'shipped' } }).code, 'R_SPEC_EXISTS');
  const refusal = door(row, { slug: 'billing', coveredBy: { status: 'approved' } });
  assert.match(refusal.reason, /billing/);
  assert.match(refusal.fix, /^speclevel raise billing --kind scope-change/);
  assert.equal(door(row, { slug: 'billing', coveredBy: { status: 'grilled' } }), null);
  assert.equal(door(row, { slug: 'billing' }), null);
},
  "the door refuses a light target while a trigger fires, naming its rows and the spec verb": () => {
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
},
  "the door refuses a defect request whose words fire a heavy trigger, exactly as task does": () => {
  const row = findVerb('fix');
  assert.equal(row.door, 'heavy-trigger');
  const refusal = door(row, { slug: 'add a migration', triggers: [{ id: 'migration' }] });
  assert.equal(refusal.code, 'R_HEAVY_TRIGGER');
  assert.match(refusal.fix, /^speclevel spec /);
  assert.equal(door(row, { slug: 'duplicate-task-add', triggers: [] }), null);
},
});



// The door belongs to the command, not to the dispatch: the dispatch applies no rule from a row and
// no state handed to `main`, because that state is not a measurement. A row that carries a door is
// dispatched exactly like one that does not, so the command runs and answers in its own shape. The
// one shipped refusal is `raise --kind light`, proved through that command's CLI path in
// test/commands/raise.test.js.
//
// The synthetic row carries an exposed command with `probe` as its alias, because the profile gates
// the command token and no bundled profile lists a verb that is not shipped.
cases("the dispatch applies no door: a row carrying one runs, and injected state refuses nothing (+1)", {
  "the dispatch applies no door: a row carrying one runs, and injected state refuses nothing": async () => {
  const table = verbTable();
  const probe = {
    verb: 'probe',
    command: 'plan',
    aliases: ['probe'],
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
},
  "the verb table is cached and reports the shipped file": () => {
  assert.equal(verbTable(), verbTable(), 'the table is read once');
  assert.equal(verbRows(), verbTable().verbs, 'the rows are the shipped file\'s rows');
},
});
