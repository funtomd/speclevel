// The command boundary is what wave 0 ships, so most tests spawn the real binary and judge its exit
// code and its two streams; the Node version gate is proven through the injection instead, so the
// suite never needs a second Node install.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../test-support/cli.js';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { main } from '../src/cli.js';
import { findVerb, verbCommands } from '../src/verbs.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = fileURLToPath(new URL('../bin/speclevel.js', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

// The verbs the shipped table carries, in help order, read from the table itself: a hand list is
// what let a dead row pass, so nothing here restates the set. `test/verbs.test.js` checks that every
// row's module exists and exports `run`, and that the set the dispatch advertises is this one.
const COMMANDS = verbCommands();

// A Node version below the gate, in the exact shape `process.versions.node` uses.
const OLD_NODE = '18.19.0';

function cli(args) {
  return runCli(args, { cwd: ROOT });
}

// The sink pair `main` accepts as `deps.io`, plus the concatenated text each one received.
function sink() {
  const written = { out: '', err: '' };
  return {
    io: {
      out: (text) => { written.out += text; },
      err: (text) => { written.err += text; },
    },
    out: () => written.out,
    err: () => written.err,
  };
}

cases("--version prints the manifest version as one semver line (+2)", {
  "--version prints the manifest version as one semver line": () => {
  const result = cli(['--version']);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, `${manifest.version}\n`);
},
  "--help names the seventeen command forms and the global flags": () => {
  const result = cli(['--help']);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  for (const name of COMMANDS) {
    assert.match(result.stdout, new RegExp(`^\\s+speclevel ${name}\\b`, 'm'), `--help omits ${name}`);
  }
  for (const flag of ['--dir', '--json', '--help', '--version']) {
    assert.ok(result.stdout.includes(flag), `--help omits ${flag}`);
  }
},
  "--help lists exactly the table's verbs and no other command word": () => {
  const result = cli(['--help']);
  const words = [];
  for (const line of result.stdout.split(/\r?\n/)) {
    const match = /^ {2}speclevel (\S+)/.exec(line);
    if (match !== null && !match[1].startsWith('-')) {
      words.push(match[1]);
    }
  }
  assert.deepEqual(words, COMMANDS);
},
});



cases("the raise usage line names all five --kind values (+2)", {
  "the raise usage line names all five --kind values": () => {
  const result = cli(['--help']);
  const line = result.stdout.split(/\r?\n/).find((entry) => entry.includes('speclevel raise'));
  assert.notEqual(line, undefined, '--help has no raise line');
  for (const kind of ['deviation', 'amendment', 'scope-change', 'heavy', 'light']) {
    assert.ok(line.includes(kind), `the raise usage line omits ${kind}`);
  }
},
  "an unknown command is a usage error on stderr": () => {
  const result = cli(['nope']);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^E_USAGE: unknown command 'nope'/);
},
  "a command no row names answers with the table's list, and every row is accepted": async () => {
  const unknown = cli(['frobnicate']);
  assert.equal(unknown.status, 2, 'a word no row carries is refused');
  assert.equal(unknown.stdout, '');
  assert.match(unknown.stderr, /^E_USAGE: unknown command 'frobnicate'; expected one of /);
  for (const command of COMMANDS) {
    assert.ok(unknown.stderr.includes(command), `the refusal omits ${command}`);
  }

  const dir = tmpProject();
  try {
    for (const command of COMMANDS) {
      const captured = sink();
      const code = await main([command, '--dir', dir], { io: captured.io });
      assert.equal(
        captured.err().includes(`unknown command '${command}'`),
        false,
        `the dispatch refuses ${command}, which the table carries`,
      );
      assert.equal(
        captured.err().includes('E_VERB_HIDDEN'),
        false,
        `the fallback profile hides ${command}, which the table carries`,
      );
      assert.ok([0, 1, 2].includes(code), `${command}: exit ${code} is outside the table`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});


// The table names only verbs that run, and the dispatch's set is the table's set. Two observations
// replace the hand lists this file used to carry: a command no row names is refused with the list,
// and every command the table carries is accepted — the boundary answers from its own command and
// never "unknown command". `test/verbs.test.js` proves each row's module exists and exports `run`.

cases("an unknown flag after the command is a usage error on stderr (+2)", {
  "an unknown flag after the command is a usage error on stderr": () => {
  const result = cli(['check', '--bogus']);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^E_USAGE: unknown flag '--bogus'/);
},
  "every verb accepts --help and prints its usage line and its flags": () => {
  for (const command of COMMANDS) {
    const row = findVerb(command);
    const result = cli([command, '--help']);
    assert.equal(result.status, 0, `${command} --help exits 0, got ${result.status}: ${result.stderr}`);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, new RegExp(`^speclevel ${row.usage.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
    for (const flag of row.flags) {
      assert.ok(result.stdout.includes(flag), `${command} --help omits ${flag}`);
    }
    assert.ok(result.stdout.includes('--help'), `${command} --help omits the global flag`);
  }

  const refused = cli(['plan', 'demo', '--help', '--bogus']);
  assert.equal(refused.status, 0, '--help short-circuits before the unknown flag');
},
  "a global flag is accepted before the command": () => {
  const result = cli(['--json', '--version']);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, `${manifest.version}\n`);
},
});

// `--help` is a global flag, so every verb accepts it and prints its own usage line and flags at exit
// 0, before the Node gate, the profile gate or any command module. `--help` short-circuits the flag
// check: a later unknown flag is never reached, which is the last assertion below (without `--help`
// the same flag is still a usage error, the test above).


cases("the Node gate refuses a command with E_NODE_VERSION on stderr and nothing on stdout (+2)", {
  "the Node gate refuses a command with E_NODE_VERSION on stderr and nothing on stdout": async () => {
  const captured = sink();
  const code = await main(['check'], { nodeVersion: OLD_NODE, io: captured.io });
  assert.equal(code, 2);
  assert.equal(captured.out(), '');
  assert.match(captured.err(), /^E_NODE_VERSION:/);
},
  "--version runs ahead of the Node gate": async () => {
  const captured = sink();
  const code = await main(['--version'], { nodeVersion: OLD_NODE, io: captured.io });
  assert.equal(code, 0);
  assert.equal(captured.err(), '');
  assert.equal(captured.out(), `${manifest.version}\n`);
},
  "--help runs ahead of the Node gate": async () => {
  const captured = sink();
  const code = await main(['--help'], { nodeVersion: OLD_NODE, io: captured.io });
  assert.equal(code, 0);
  assert.equal(captured.err(), '');
  assert.match(captured.out(), /^speclevel\n/);
},
});



cases("an unknown command is rejected ahead of the Node gate (+2)", {
  "an unknown command is rejected ahead of the Node gate": async () => {
  const captured = sink();
  const code = await main(['nope'], { nodeVersion: OLD_NODE, io: captured.io });
  assert.equal(code, 2);
  assert.equal(captured.out(), '');
  assert.match(captured.err(), /^E_USAGE: unknown command 'nope'/);
},
  "--version after a global flag is still the version form": async () => {
  const captured = sink();
  const code = await main(['--json', '--version'], { nodeVersion: OLD_NODE, io: captured.io });
  assert.equal(code, 0);
  assert.equal(captured.err(), '');
  assert.equal(captured.out(), `${manifest.version}\n`);
},
  "an unknown flag before --version stays a usage error": async () => {
  const captured = sink();
  const code = await main(['--bogus', '--version'], { nodeVersion: OLD_NODE, io: captured.io });
  assert.equal(code, 2);
  assert.equal(captured.out(), '');
  assert.match(captured.err(), /^E_USAGE: unknown flag '--bogus'/);
},
});



// A throwaway project with one specification, so the bare call has a state to report.
function tmpProject() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-cli-'));
  const spec = path.join(dir, 'specs', 'demo');
  mkdirSync(spec, { recursive: true });
  writeFileSync(
    path.join(spec, 'intent.md'),
    '---\nkind: heavy\nstatus: approved\nupdated: 2026-12-08\nrevision: 1\n---\n\n# Intent: demo\n',
  );
  return dir;
}

// The project's own profile set, written where the boundary reads it.
function writeProfile(dir, name, verbs) {
  const profiles = path.join(dir, '.speclevel', 'profiles');
  mkdirSync(profiles, { recursive: true });
  writeFileSync(path.join(profiles, `${name}.json`), `${JSON.stringify({ version: 1, name, verbs })}\n`);
}

// The `profile` configuration key, without the rest of the config file's optional values.
function writeConfig(dir, profile) {
  mkdirSync(path.join(dir, '.speclevel'), { recursive: true });
  writeFileSync(path.join(dir, '.speclevel', 'config.json'), `${JSON.stringify({ version: 1, profile })}\n`);
}

cases("a bare call prints the usage and one summary line per specification, and exits 0 (+2)", {
  "a bare call prints the usage and one summary line per specification, and exits 0": async () => {
  const dir = tmpProject();
  try {
    const captured = sink();
    const code = await main(['--dir', dir], { io: captured.io });
    assert.equal(code, 0);
    assert.equal(captured.err(), '');
    assert.match(captured.out(), /^speclevel <verb> <argument>\n/);
    for (const name of COMMANDS) {
      assert.ok(captured.out().includes(name), `the bare call omits ${name}`);
    }
    assert.match(captured.out(), /1 specification \u00b7 0 in progress \u00b7 1 approved/);
    assert.match(captured.out(), /^specs\/demo {2}heavy {2}approved$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a bare call lists the injected table's verbs, so the usage line cannot disagree with the dispatch": async () => {
  const { verbTable } = await import('../src/verbs.js');
  const table = verbTable();
  const withoutPlan = { ...table, verbs: table.verbs.filter((row) => row.command !== 'plan') };
  const dir = tmpProject();
  try {
    const captured = sink();
    const code = await main(['--dir', dir], { table: withoutPlan, io: captured.io });
    assert.equal(code, 0);
    assert.equal(captured.err(), '');
    const usage = captured.out().split(/\r?\n/)[1];
    assert.equal(usage, `  ${withoutPlan.verbs.map((row) => row.command).join('  ')}`);
    assert.equal(usage.includes('plan'), false, 'the usage line listed a verb the table dropped');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a bare call in a project with no specification root reports zero and exits 0": async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-cli-empty-'));
  try {
    const captured = sink();
    const code = await main(['--dir', dir], { io: captured.io });
    assert.equal(code, 0);
    assert.equal(captured.err(), '');
    assert.match(captured.out(), /0 specifications \u00b7 0 in progress \u00b7 0 approved/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a missing argument is E_USAGE and exit 2, never a question (+2)", {
  "a missing argument is E_USAGE and exit 2, never a question": async () => {
  const dir = tmpProject();
  try {
    const captured = sink();
    const code = await main(['new'], { dir, io: captured.io });
    assert.equal(code, 2);
    assert.equal(captured.out(), '');
    assert.match(captured.err(), /^E_USAGE: /);
    assert.equal(captured.err().includes('?'), false, 'a usage error must not ask');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an unknown verb answers with the table's own verb list and exit 2": async () => {
  const captured = sink();
  const code = await main(['frobnicate'], { io: captured.io });
  assert.equal(code, 2);
  assert.equal(captured.out(), '');
  assert.match(captured.err(), /^E_USAGE: unknown command 'frobnicate'; expected one of /);
  for (const name of COMMANDS) {
    assert.ok(captured.err().includes(name), `the verb list omits ${name}`);
  }
},
  "the dispatch follows an injected table: a row added is accepted, a row removed is unknown": async () => {
  const { verbTable } = await import('../src/verbs.js');
  const table = verbTable();
  const withoutPlan = { ...table, verbs: table.verbs.filter((row) => row.command !== 'plan') };
  const removed = sink();
  const removedCode = await main(['plan', 'demo'], { table: withoutPlan, io: removed.io });
  assert.equal(removedCode, 2);
  assert.match(removed.err(), /unknown command 'plan'/);

  const probe = {
    verb: 'probe',
    command: 'plan',
    aliases: ['probe'],
    argument: 'slug',
    preconditions: 'none',
    artifact: 'the plan object',
    skill: null,
    exit: [0, 2],
    usage: 'probe <spec>',
    summary: 'A row added to the table',
    flags: ['--specs-dir'],
    module: './commands/plan.js',
    door: null,
  };
  const withProbe = { ...table, verbs: [...table.verbs, probe] };
  const dir = tmpProject();
  try {
    const added = sink();
    const addedCode = await main(['probe', 'ghost', '--dir', dir], { table: withProbe, io: added.io });
    assert.equal(added.err().includes("unknown command 'probe'"), false, 'an added row must be accepted');
    assert.equal(added.err().includes('E_VERB_HIDDEN'), false, 'the alias must reach its module, not the gate');
    // The module answered in its own shape: plan's own refusal of a specification it cannot find.
    assert.equal(addedCode, 2);
    assert.match(added.err(), /^E_SPEC_NOT_FOUND: /);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});


// The synthetic row rides an exposed command with `probe` as its alias: the profile gates the
// command token, and a verb no bundled profile lists is refused before its module is imported, so a
// row of its own name would prove the gate and never the dispatch.

// The archive row names the transition module, which answers for the verb: the installed binary runs
// the transition and prints its answer (here, the guard's own refusal or the moved line), never
// `E_INTERNAL` for a module that does not exist. No profile flag: the fallback `expanded` must expose
// a verb the human surface hides.
cases("archive runs the transition module rather than a missing one (+2)", {
  "archive runs the transition module rather than a missing one": () => {
  const dir = tmpProject();
  try {
    const result = cli(['archive', 'demo', '--dir', dir]);
    assert.equal(result.stderr.includes('E_INTERNAL'), false, `archive answered ${result.stderr.trim()}`);
    assert.ok(result.status === 0 || result.status === 1, `archive exited ${result.status}`);
    if (result.status === 0) {
      assert.match(result.stdout, /^demo: approved -> archived\n$/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the flag beats the configuration profile, which beats the expanded fallback": () => {
  const dir = tmpProject();
  try {
    const byFallback = cli(['schema', '--dir', dir]);
    assert.equal(byFallback.status, 0, `the fallback did not reach schema: ${byFallback.stderr}`);
    assert.match(byFallback.stdout, /^heavy /m);

    writeProfile(dir, 'wide', ['schema']);
    writeConfig(dir, 'wide');
    const byConfig = cli(['schema', '--dir', dir]);
    assert.equal(byConfig.status, 0, `the config profile did not reach the command: ${byConfig.stderr}`);

    const byFlag = cli(['--profile', 'default', 'schema', '--dir', dir]);
    assert.equal(byFlag.status, 2, 'the flag must win over the config profile');
    assert.match(byFlag.stderr, /^E_VERB_HIDDEN: verb 'schema' is hidden by profile 'default'/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an unknown profile name is E_PROFILE_NOT_FOUND and exit 2": async () => {
  const dir = tmpProject();
  try {
    const captured = sink();
    const code = await main(['--profile', 'nope', 'check', '--dir', dir], { io: captured.io });
    assert.equal(code, 2);
    assert.equal(captured.out(), '');
    assert.match(captured.err(), /^E_PROFILE_NOT_FOUND: /);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The profile in force: the flag, then the `profile` key, then the bundled `expanded`. `schema` is the
// observation at each level, because `expanded` exposes it and `default` hides it.


// A chosen name that maps to a file which exists but cannot be read or parsed is E_DATA_FILE naming
// the file; only a name no file declares is E_PROFILE_NOT_FOUND (`contracts/data-files.md`, Errors).
// A directory in the file's place is the unreadable case the platform raises for every reader.
cases("a chosen profile file that cannot be read is E_DATA_FILE naming it (+2)", {
  "a chosen profile file that cannot be read is E_DATA_FILE naming it": async () => {
  const dir = tmpProject();
  try {
    mkdirSync(path.join(dir, '.speclevel', 'profiles', 'wide.json'), { recursive: true });
    const captured = sink();
    const code = await main(['--profile', 'wide', 'schema', '--dir', dir], { io: captured.io });
    assert.equal(code, 2);
    assert.equal(captured.out(), '');
    assert.match(captured.err(), /^E_DATA_FILE: /);
    assert.ok(captured.err().includes('wide.json'), `the message omits the file: ${captured.err()}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a configuration-named profile file that does not parse is E_DATA_FILE naming it": async () => {
  const dir = tmpProject();
  try {
    writeProfile(dir, 'wide', ['schema']);
    writeFileSync(path.join(dir, '.speclevel', 'profiles', 'wide.json'), '{ not json');
    writeConfig(dir, 'wide');
    const captured = sink();
    const code = await main(['check', '--dir', dir], { io: captured.io });
    assert.equal(code, 2);
    assert.equal(captured.out(), '');
    assert.match(captured.err(), /^E_DATA_FILE: /);
    assert.ok(captured.err().includes('wide.json'), `the message omits the file: ${captured.err()}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a broken profile file is E_DATA_FILE only when the resolution picks it": () => {
  const dir = tmpProject();
  try {
    const profiles = path.join(dir, '.speclevel', 'profiles');
    mkdirSync(profiles, { recursive: true });
    writeFileSync(path.join(profiles, 'stray.json'), '{ not json');
    const unaffected = cli(['schema', '--dir', dir]);
    assert.equal(unaffected.status, 0, `a broken file nobody selects failed the run: ${unaffected.stderr}`);

    writeFileSync(path.join(profiles, 'expanded.json'), '{"version":1,"name":"expanded"}');
    const picked = cli(['schema', '--dir', dir]);
    assert.equal(picked.status, 2);
    assert.equal(picked.stdout, '');
    assert.match(picked.stderr, /^E_DATA_FILE: /);
    assert.ok(picked.stderr.includes('expanded.json'), `the message omits the file: ${picked.stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});


// The fallback name is resolved the same way: a broken file it picks is E_DATA_FILE, while a broken
// file nobody selects stays the `check` run's finding and never fails the boundary.

// Requirement 10.2: the command surface exposes no exploration verb in either profile, so neither
// bundled profile lists one and `--help` - which prints the whole table - lists one nowhere.
cases("neither bundled profile and no --help line exposes an exploration verb (+2)", {
  "neither bundled profile and no --help line exposes an exploration verb": () => {
  const dir = new URL('../assets/profiles/', import.meta.url);
  const names = readdirSync(dir).filter((entry) => entry.endsWith('.json'));
  assert.ok(names.length > 0, 'no bundled profile was read');
  for (const name of names) {
    const profile = JSON.parse(readFileSync(new URL(name, dir), 'utf8'));
    for (const verb of profile.verbs) {
      assert.equal(verb.includes('explore'), false, `${name} exposes ${verb}`);
    }
  }
  const help = cli(['--help']);
  assert.equal(help.status, 0);
  assert.equal(help.stdout.includes('explore'), false, '--help lists an exploration verb');
},
  "a hidden verb under --json prints the refusal object and nothing on stdout": async () => {
  const dir = tmpProject();
  try {
    const captured = sink();
    const code = await main(['--json', '--profile', 'default', 'schema', '--dir', dir], { io: captured.io });
    assert.equal(code, 2);
    assert.equal(captured.out(), '');
    assert.equal(
      captured.err(),
      `${JSON.stringify({ event: 'error', code: 'E_VERB_HIDDEN', verb: 'schema', profile: 'default' })}\n`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "schema is hidden under default and reachable under expanded": () => {
  const dir = tmpProject();
  try {
    const hidden = cli(['--profile', 'default', 'schema', '--dir', dir]);
    assert.equal(hidden.status, 2);
    assert.match(hidden.stderr, /verb 'schema' is hidden by profile 'default'; --profile expanded exposes it/);

    const shown = cli(['--profile', 'expanded', 'schema', '--dir', dir]);
    assert.equal(shown.status, 0, `expanded did not reach schema: ${shown.stderr}`);
    assert.match(shown.stdout, /^heavy /m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



test('--help prints the same full table with and without --profile', () => {
  const plain = cli(['--help']);
  const profile = cli(['--profile', 'expanded', '--help']);
  assert.equal(plain.status, 0);
  assert.equal(profile.status, 0);
  assert.equal(profile.stderr, '');
  assert.equal(profile.stdout, plain.stdout, '--profile changed the help text');
  assert.match(plain.stdout, /^  speclevel schema /m, '--help must list the verb default hides');
});
