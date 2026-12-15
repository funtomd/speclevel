// `init` lays out the workspace config and the agent integration — the entry and the five internal
// skills, the command file, the reviewing agent, the managed block in both instruction files and the
// project's first `principles.md` — and maintains the project's `.gitignore` block for run state.
// The template set stays in the package; `--templates` also writes the project copy (Requirements
// 2.1-2.6, 5.1-5.6, 9.5, 11.5, 12.4, 13.5). Every test spawns the real binary in a fresh project
// directory, so the exit code and both streams are judged exactly as a user would see them.

import test, { after } from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { readAssetText, run, withLf } from '../../src/commands/init.js';
import { AGENTS } from '../../src/agents/conventions.js';
import { parseFrontmatter } from '../../src/frontmatter.js';
import { chatCommandFile, chatCommandRows, verbRows } from '../../src/verbs.js';

const CLI = fileURLToPath(new URL('../../bin/speclevel.js', import.meta.url));
const ASSET = (relativePath) => readFileSync(new URL(`../../assets/${relativePath}`, import.meta.url));
const MANAGED_START = '<!-- speclevel:entry:start -->';
const MANAGED_END = '<!-- speclevel:entry:end -->';
const LEGACY_START = '<!-- speclevel:start -->';
const LEGACY_END = '<!-- speclevel:end -->';

// Requirement 2.2's list in full, plus the light lane's brief that the light-lane template set
// adds. `init --templates` reads the bundled template directory at run time and plans its files
// sorted, so this is the order the plan prints and the exact set the directory must hold. The
// default run writes none of them: the package keeps the set. `principles.md` lives in that
// directory too and is not part of it: it is the project's rule file, written at the root.
const TEMPLATES = [
  'specs/_template/amendment.md',
  'specs/_template/architecture.md',
  'specs/_template/brief.md',
  'specs/_template/contracts/example.md',
  'specs/_template/deviations.md',
  'specs/_template/grill.md',
  'specs/_template/intent.md',
  'specs/_template/rejected.md',
  'specs/_template/retro.md',
  'specs/_template/tasks.md',
];

const OPENCODE_INTEGRATION = [
  '.opencode/skills/speclevel/SKILL.md',
  '.opencode/skills/speclevel-format/SKILL.md',
  '.opencode/skills/speclevel-author/SKILL.md',
  '.opencode/skills/speclevel-light/SKILL.md',
  '.opencode/skills/speclevel-grill/SKILL.md',
  '.opencode/skills/speclevel-execute/SKILL.md',
  '.opencode/skills/speclevel-review/SKILL.md',
  '.opencode/skills/explore-spec/SKILL.md',
  '.opencode/agents/speclevel-review.md',
  '.opencode/commands/speclevel.md',
  '.opencode/commands/speclevel-review.md',
  ...chatCommandRows().map((row) => `.opencode/commands/${chatCommandFile(row)}`),
];

// The four project data files, in the order the plan prints them: the two lanes and the two profiles,
// copied from the bundle on the first run and the project's own afterwards.
const DATA_FILES = [
  '.speclevel/schema/light.yaml',
  '.speclevel/schema/heavy.yaml',
  '.speclevel/profiles/default.json',
  '.speclevel/profiles/expanded.json',
];

// The files `init` writes before the integration, in the order it prints them: the config, the
// record of the install, the ignore block, the project's first rule file and the four data files.
const WORKSPACE = [
  '.speclevel/config.json',
  '.speclevel/install.json',
  '.gitignore',
  'principles.md',
  ...DATA_FILES,
];

// The block is written into both instruction files, whatever convention was installed.
const INSTRUCTIONS = ['AGENTS.md', 'CLAUDE.md'];

// The managed block `init` keeps in the project's ignore file, byte for byte.
const IGNORE_BLOCK = [
  '# speclevel: start',
  'specs/*/.run.json',
  'specs/*/.run.jsonl',
  '.speclevel/history.jsonl',
  '.speclevel/runs/',
  '.speclevel/orchestration.json',
  '# speclevel: end',
].join('\n');

// The block's last line is about the machine, so every run in this file is given the same machine:
// a directory holding a `speclevel` executable, first on PATH, and an empty home directory. The
// detection reads both the home directory and the execution path, so a test that inherited either
// would depend on the machine that runs it. The tests about a found convention build their own home.
const BIN = mkdtempSync(path.join(tmpdir(), 'speclevel-bin-'));
writeFileSync(path.join(BIN, 'speclevel'), '#!/bin/sh\n');
const HOME = mkdtempSync(path.join(tmpdir(), 'speclevel-home-'));
after(() => {
  rmSync(BIN, { recursive: true, force: true });
  rmSync(HOME, { recursive: true, force: true });
});

// A machine with the given directories on PATH and the given home directory. `HOME` and
// `USERPROFILE` are both set, because a platform may read either of them for the home root.
function environment(directories, home = HOME) {
  const value = directories.join(path.delimiter);
  const env = { ...process.env };
  delete env.Path;
  env.PATH = value;
  env.Path = value;
  env.HOME = home;
  env.USERPROFILE = home;
  return env;
}

// A fake `speclevel` command beside the fixture bin directory: PATH holds that and nothing else, so
// no real agent binary on the host can be detected.
function envWith(directories) {
  return environment([...directories, BIN]);
}

// PATH and nothing else: the machine a project without the command runs on. The directory holding
// the fake command is prepended rather than appended, so this host's own install cannot answer.
function envOnly(directories) {
  return environment(directories);
}

// A home directory carrying the given directories, for a test about the home source.
function homeWith(...directories) {
  const home = mkdtempSync(path.join(tmpdir(), 'speclevel-home-'));
  for (const directory of directories) {
    mkdirSync(path.join(home, ...directory.split('/')), { recursive: true });
  }
  return home;
}

const DEFAULT_ENV = envWith([]);

function project() {
  return mkdtempSync(path.join(tmpdir(), 'speclevel-init-'));
}

function runInit(dir, args = [], env = DEFAULT_ENV) {
  return runCli(['init', ...args], { cwd: dir, env });
}

function lines(result) {
  return result.stdout.split('\n').filter((line) => line !== '');
}

// The one line the automatic choice prints when the detection found nothing, so a plan assertion is
// never also an assertion about the machine.
const NOTHING_FOUND = 'nothing found · the opencode kit is installed';

function isReport(line) {
  return line.startsWith('found ') || line.startsWith('forced ') || line === NOTHING_FOUND;
}

// The plan's own lines: the report lines and the machine's notes are not part of it.
function planned(result) {
  return lines(result)
    .filter((line) => !isReport(line) && !line.startsWith('note: '))
    .map((line) => line.replace(/^plan: /, '').split(' ').slice(1).join(' '));
}

// Every file under `dir`, keyed by a forward-slash relative path, with its bytes and its mtime.
function snapshot(dir) {
  const files = new Map();
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      const relative = path.relative(dir, full).split(path.sep).join('/');
      files.set(relative, { bytes: readFileSync(full), mtimeMs: statSync(full).mtimeMs });
    }
  };
  walk(dir);
  return files;
}

// A fixed past time, so any rewrite is visible as a new mtime rather than as a lucky fast rerun.
const PAST = new Date('2001-01-01T00:00:00Z');

function age(dir) {
  for (const relative of snapshot(dir).keys()) {
    utimesSync(path.join(dir, ...relative.split('/')), PAST, PAST);
  }
  return snapshot(dir);
}

function config(dir) {
  return JSON.parse(readFileSync(path.join(dir, '.speclevel', 'config.json'), 'utf8'));
}

cases("the first run creates the config, the record, the ignore block, the rules, both instruction files and the opencode integration (+2)", {
  "the first run creates the config, the record, the ignore block, the rules, both instruction files and the opencode integration": () => {
  const dir = project();
  try {
    const result = runInit(dir);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '', 'a clean first run warns about nothing');

    assert.deepEqual(
      lines(result),
      [
        NOTHING_FOUND,
        ...WORKSPACE.map((relative) => `created ${relative}`),
        ...INSTRUCTIONS.map((relative) => `created ${relative}`),
        ...OPENCODE_INTEGRATION.map((relative) => `created ${relative}`),
      ],
      'the report line, then one line per planned file in the order the plan holds them',
    );

    assert.deepEqual(config(dir), { version: 1, specsDir: 'specs', agents: ['opencode'] });
    assert.equal(
      existsSync(path.join(dir, 'specs')),
      false,
      'the package keeps the template set, so a default run writes nothing under specs/',
    );
    assert.equal(readFileSync(path.join(dir, '.gitignore'), 'utf8'), `${IGNORE_BLOCK}\n`);
    assert.deepEqual(
      [...snapshot(path.join(dir, '.opencode')).keys()].sort(),
      OPENCODE_INTEGRATION.map((relative) => relative.replace('.opencode/', '')).sort(),
      'an agent directory receives agent configuration and no specification artifact',
    );
    // The contract names the executor `speclevel-execute`; the retired directory name must not be
    // installed beside it, or two directories would carry one skill.
    assert.equal(
      existsSync(path.join(dir, '.opencode', 'skills', 'execute-spec')),
      false,
      'no execute-spec directory is installed',
    );

    const record = JSON.parse(readFileSync(path.join(dir, '.speclevel', 'install.json'), 'utf8'));
    assert.equal(typeof record.version, 'string', 'the record names the version that wrote it');
    assert.deepEqual(
      Object.keys(record.files).sort(),
      [...OPENCODE_INTEGRATION].sort(),
      'the record holds the hash of every file this tool owns',
    );

    for (const file of INSTRUCTIONS) {
      const instructions = readFileSync(path.join(dir, file), 'utf8');
      assert.ok(instructions.startsWith(`${MANAGED_START}\n`), `${file} opens with the managed block`);
      assert.ok(instructions.endsWith(`${MANAGED_END}\n`), `${file} closes on the managed block`);
      assert.ok(instructions.includes('.opencode/skills/speclevel/SKILL.md'), `${file} names the skill`);
      assert.ok(instructions.includes('speclevel check'), `${file} names the check command`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the block carries the install line only while the command is missing": () => {
  const dir = project();
  const empty = mkdtempSync(path.join(tmpdir(), 'speclevel-empty-path-'));
  try {
    const missing = runInit(dir, [], envOnly([empty]));
    assert.equal(missing.status, 0, missing.stderr);
    const block = () => readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
    assert.ok(block().includes('npm i -g speclevel'), 'the block names the missing command');
    assert.match(
      lines(missing).join('\n'),
      /^note: the speclevel command is not installed/m,
      'the report names the missing command too, on the result stream',
    );
    assert.equal(missing.stderr, '', 'a note about the machine is not a fault on stderr');

    // The line follows the fact: the same project, run with the command on PATH, loses it.
    const present = runInit(dir);
    assert.equal(present.status, 0, present.stderr);
    assert.ok(planned(present).includes('AGENTS.md'), 'the block is rewritten');
    assert.equal(block().includes('npm i -g speclevel'), false, 'an installed command needs no advice');
    assert.equal(present.stderr, '', 'nothing is left to warn about');
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(empty, { recursive: true, force: true });
  }
},
  "a hit inside a temporary npx tree or the project node_modules does not count": () => {
  const npxRoot = mkdtempSync(path.join(tmpdir(), 'speclevel-npx-'));
  try {
    const npx = fakeCommand(path.join(npxRoot, '_npx', 'abc123', 'node_modules', '.bin'));
    {
      const dir = project();
      try {
        const result = runInit(dir, [], envOnly([npx]));
        assert.equal(result.status, 0, result.stderr);
        assert.ok(
          readFileSync(path.join(dir, 'AGENTS.md'), 'utf8').includes('npm i -g speclevel'),
          'an npx hit leaves the install line in the block',
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
    {
      const dir = project();
      try {
        const own = fakeCommand(path.join(dir, 'node_modules', '.bin'));
        const result = runInit(dir, [], envOnly([own]));
        assert.equal(result.status, 0, result.stderr);
        assert.ok(
          readFileSync(path.join(dir, 'AGENTS.md'), 'utf8').includes('npm i -g speclevel'),
          'the project own node_modules/.bin is not the person shell',
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  } finally {
    rmSync(npxRoot, { recursive: true, force: true });
  }
},
});

// A candidate command is a file of that name: `init` reads PATH and nothing else.
function fakeCommand(directory) {
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'speclevel'), '#!/bin/sh\n');
  return directory;
}



cases("--templates writes the project copy of the ten artifacts, byte for byte (+2)", {
  "--templates writes the project copy of the ten artifacts, byte for byte": () => {
  const dir = project();
  try {
    const result = runInit(dir, ['--templates']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');

    assert.deepEqual(
      planned(result),
      [
        ...WORKSPACE,
        ...TEMPLATES,
        ...INSTRUCTIONS,
        ...OPENCODE_INTEGRATION,
      ],
      'the opt-in plans the project copy between the rules and the integration',
    );

    for (const relative of TEMPLATES) {
      const file = path.join(dir, ...relative.split('/'));
      assert.ok(existsSync(file), `${relative} exists`);
      assert.deepEqual(
        readFileSync(file),
        ASSET(relative.replace('specs/_template/', 'templates/')),
        `${relative} is the bundled template`,
      );
    }
    assert.deepEqual(
      [...snapshot(path.join(dir, 'specs', '_template')).keys()].sort(),
      TEMPLATES.map((relative) => relative.replace('specs/_template/', '')).sort(),
      'the template directory holds exactly the ten artifacts: the base seven, the light brief and its two registers',
    );
    assert.equal(
      existsSync(path.join(dir, 'specs', '_template', 'principles.md')),
      false,
      'the rules file is the project root, not a specification template',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a second run reports every file unchanged and rewrites none": () => {
  const dir = project();
  try {
    assert.equal(runInit(dir).status, 0);
    const ignore = readFileSync(path.join(dir, '.gitignore'));
    const before = age(dir);

    const second = runInit(dir);
    assert.equal(second.status, 0);
    assert.equal(second.stderr, '');
    const reported = lines(second).filter((line) => !isReport(line));
    assert.equal(reported.length, before.size, 'one line per file');
    assert.equal(lines(second).length, before.size + 1, 'the report line comes first');
    for (const line of reported) {
      assert.match(line, /^unchanged \S+$/, `a stable tree reports ${line}`);
    }
    assert.deepEqual(snapshot(dir), before, 'every file keeps its bytes and its modification time');
    assert.deepEqual(readFileSync(path.join(dir, '.gitignore')), ignore, 'the ignore file is byte-identical');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a skill this tool did not write is a collision, and --force replaces it": () => {
  const dir = project();
  try {
    const skill = path.join(dir, '.opencode', 'skills', 'speclevel-review', 'SKILL.md');
    mkdirSync(path.dirname(skill), { recursive: true });
    writeFileSync(skill, '---\nname: someone-else\ndescription: their skill\n---\n');

    const refused = runInit(dir);
    assert.equal(refused.status, 1, 'a collision is a refusal');
    assert.equal(refused.stdout, '', 'a refusal writes nothing to standard output');
    assert.match(
      refused.stderr,
      /^E_SKILL_COLLISION: \.opencode\/skills\/speclevel-review\/SKILL\.md was not written by speclevel; rerun with --force/,
    );
    assert.equal(existsSync(path.join(dir, '.speclevel')), false, 'the refusal comes before every write');
    assert.equal(readFileSync(skill, 'utf8').includes('someone-else'), true, 'their skill keeps its bytes');

    const forced = runInit(dir, ['--force']);
    assert.equal(forced.status, 0, forced.stderr);
    assert.ok(planned(forced).includes('.opencode/skills/speclevel-review/SKILL.md'));
    assert.ok(lines(forced).includes('replaced .opencode/skills/speclevel-review/SKILL.md'));
    assert.deepEqual(
      readFileSync(skill),
      ASSET('skills/internal/speclevel-review/SKILL.md'),
      'the bundled skill is back, byte for byte',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a skill directory holding another library files is a collision too (+2)", {
  "a skill directory holding another library files is a collision too": () => {
  const dir = project();
  try {
    const directory = path.join(dir, '.opencode', 'skills', 'speclevel-format');
    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, 'notes.md'), 'theirs\n');

    const refused = runInit(dir);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /^E_SKILL_COLLISION: .*speclevel-format\/SKILL\.md was not written/);
    assert.equal(readFileSync(path.join(directory, 'notes.md'), 'utf8'), 'theirs\n', 'their file survives');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--dry-run lists a collision as a planned action and writes nothing": () => {
  const dir = project();
  try {
    const skill = path.join(dir, '.opencode', 'skills', 'speclevel-review', 'SKILL.md');
    mkdirSync(path.dirname(skill), { recursive: true });
    writeFileSync(skill, '---\nname: someone-else\ndescription: their skill\n---\n');

    const dry = runInit(dir, ['--dry-run']);
    assert.equal(dry.status, 0, 'a plan is a report, not a refusal');
    const printed = lines(dry);
    assert.ok(
      printed.includes('plan: collision .opencode/skills/speclevel-review/SKILL.md'),
      'the collision is one of the planned actions',
    );
    assert.ok(printed.includes('plan: created AGENTS.md'), 'the block is part of the plan too');
    assert.deepEqual(readdirSync(dir), ['.opencode'], 'a dry run writes nothing');
    assert.equal(readFileSync(skill, 'utf8').includes('someone-else'), true, 'their skill keeps its bytes');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a speclevel binary another package declares is refused, and --force never replaces it": () => {
  const dir = project();
  try {
    writeFileSync(
      path.join(dir, 'package.json'),
      `${JSON.stringify({ name: 'their-package', bin: { speclevel: './their-cli.js' } }, null, 2)}\n`,
    );
    const refused = runInit(dir, ['--force']);
    assert.equal(refused.status, 1, 'a binary entry is another package');
    assert.equal(refused.stdout, '');
    assert.match(refused.stderr, /^E_SKILL_COLLISION: package\.json declares a 'speclevel' binary at '\.\/their-cli\.js'/);
    assert.equal(existsSync(path.join(dir, '.speclevel')), false, 'nothing is written');

    // This tool's own entry is not a collision: it is the package that owns the binary.
    writeFileSync(
      path.join(dir, 'package.json'),
      `${JSON.stringify({ name: 'speclevel', bin: { speclevel: 'bin/speclevel.js' } }, null, 2)}\n`,
    );
    assert.equal(runInit(dir).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("the project rules file is written once and never touched again, --force included (+2)", {
  "the project rules file is written once and never touched again, --force included": () => {
  const dir = project();
  try {
    const target = path.join(dir, 'principles.md');
    assert.equal(runInit(dir).status, 0);
    assert.deepEqual(
      readFileSync(target),
      ASSET('templates/principles.md'),
      'the first copy is the bundled skeleton',
    );

    writeFileSync(target, '# Principles\n\n1. **Ours** — our own rule.\n   Check: review Does it hold?\n');
    const ours = readFileSync(target);

    const second = runInit(dir);
    assert.equal(second.status, 0, second.stderr);
    assert.ok(planned(second).includes('principles.md'), 'the file is part of the plan');
    assert.ok(lines(second).includes('unchanged principles.md'), 'and it is reported as untouched');
    assert.deepEqual(readFileSync(target), ours, 'a rule set is the project own');

    const forced = runInit(dir, ['--force']);
    assert.equal(forced.status, 0, forced.stderr);
    assert.deepEqual(readFileSync(target), ours, '--force does not reach the rules file');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a project initialised this way reports no PRINCIPLES_MISSING": () => {
  const dir = project();
  try {
    assert.equal(runInit(dir).status, 0);
    mkdirSync(path.join(dir, 'specs'));

    const checked = runCli(['--dir', dir, 'check', 'specs', '--json'], { cwd: dir, env: DEFAULT_ENV });
    assert.equal(checked.status, 0, checked.stderr);
    const report = JSON.parse(checked.stdout).report;
    assert.deepEqual(
      [...new Set(report.global.map((finding) => finding.code))],
      [],
      'a project with no approved specification reads clean, because the register warning waits for approval',
    );

    // The same run reports the finding when the file is gone, so the assertion above has a subject.
    rmSync(path.join(dir, 'principles.md'));
    const without = runCli(['--dir', dir, 'check', 'specs', '--json'], { cwd: dir, env: DEFAULT_ENV });
    const missing = JSON.parse(without.stdout).report;
    assert.ok(
      missing.global.some((finding) => finding.code === 'PRINCIPLES_MISSING'),
      'a project without the file still receives the finding',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a block the base release wrote is replaced in place, its markers rewritten": () => {
  const dir = project();
  try {
    const house = '# House rules\n\nBe brief.\n\n';
    const after = '\n## Later section\n\nKept.\n';
    writeFileSync(
      path.join(dir, 'AGENTS.md'),
      [house, `${LEGACY_START}\n`, '## Specifications with speclevel\n', '\nold advice\n', `${LEGACY_END}\n`, after].join(''),
    );

    const result = runInit(dir);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(lines(result).includes('replaced AGENTS.md'), 'the file is rewritten in place');

    const text = readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
    assert.ok(text.startsWith(house), 'every byte before the block survives');
    assert.ok(text.endsWith(after), 'every byte after the block survives');
    assert.equal(text.includes(LEGACY_START), false, 'the old marker is gone');
    assert.equal(text.includes('old advice'), false, 'the old body is gone');
    assert.equal(text.split(MANAGED_START).length - 1, 1, 'exactly one block remains');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});


// The base release delimited its block with `speclevel:start` and `speclevel:end`. A project it set
// up ends this run with one block, this tool's markers, and its own bytes around the block.

cases("the ignore block preserves foreign entries and is replaced in place, never appended twice (+2)", {
  "the ignore block preserves foreign entries and is replaced in place, never appended twice": () => {
  const dir = project();
  try {
    const foreign = 'node_modules/\n*.log\n';
    writeFileSync(path.join(dir, '.gitignore'), foreign);

    const first = runInit(dir);
    assert.equal(first.status, 0);
    assert.equal(first.stderr, '');
    assert.ok(lines(first).includes('replaced .gitignore'), 'an appended block replaces the file content');
    const appended = readFileSync(path.join(dir, '.gitignore'), 'utf8');
    assert.ok(appended.startsWith(foreign), 'every foreign entry survives, in place');
    assert.equal(appended.split(IGNORE_BLOCK).length - 1, 1, 'exactly one block is appended');

    // A stale block — the markers with a different body — is rewritten between its markers, and the
    // entries around it keep their bytes.
    const stale = `*.tmp\n${IGNORE_BLOCK.replace('specs/*/.run.jsonl', 'stale/path')}\nnotes.md\n`;
    writeFileSync(path.join(dir, '.gitignore'), stale);
    const second = runInit(dir);
    assert.equal(second.status, 0);
    const repaired = readFileSync(path.join(dir, '.gitignore'), 'utf8');
    assert.ok(repaired.startsWith('*.tmp\n'), 'the foreign entry before the block survives');
    assert.ok(repaired.endsWith('\nnotes.md\n'), 'the foreign entry after the block survives');
    assert.equal(repaired.split(IGNORE_BLOCK).length - 1, 1, 'the block appears once');
    assert.equal(repaired.includes('stale/path'), false, 'the stale body is gone');

    const stable = readFileSync(path.join(dir, '.gitignore'));
    assert.ok(lines(runInit(dir)).includes('unchanged .gitignore'), 'a third run changes nothing');
    assert.deepEqual(readFileSync(path.join(dir, '.gitignore')), stable, 'the block is idempotent');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an unpaired start marker is refused and the ignore file keeps its bytes": () => {
  const dir = project();
  try {
    // The shape the deep gate found: a start marker the user left behind and no end marker. A later
    // run must not treat the end of some other block as its partner and delete the lines between.
    const orphan = 'a\n# speclevel: start\nuser\n';
    writeFileSync(path.join(dir, '.gitignore'), orphan);

    const result = runInit(dir);
    assert.equal(result.status, 2, 'an ambiguous marker is a fault');
    assert.equal(result.stdout, '');
    assert.match(
      result.stderr,
      /^E_GITIGNORE: cannot update \.gitignore: a `# speclevel: start` line without its `# speclevel: end`;/,
    );
    assert.equal(readFileSync(path.join(dir, '.gitignore'), 'utf8'), orphan, 'no byte is written');
    assert.equal(existsSync(path.join(dir, '.speclevel')), false, 'the refusal comes before every write');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an end marker alone is refused and nothing is written": () => {
  const dir = project();
  try {
    const orphan = '# speclevel: end\nafter\n';
    writeFileSync(path.join(dir, '.gitignore'), orphan);

    const result = runInit(dir);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(
      result.stderr,
      /^E_GITIGNORE: cannot update \.gitignore: a `# speclevel: end` line without its `# speclevel: start`;/,
    );
    assert.equal(readFileSync(path.join(dir, '.gitignore'), 'utf8'), orphan, 'no byte is written');
    assert.deepEqual(readdirSync(dir), ['.gitignore'], 'only the ignore file the user wrote exists');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("two complete blocks are refused rather than silently merged (+2)", {
  "two complete blocks are refused rather than silently merged": () => {
  const dir = project();
  try {
    const twice = `${IGNORE_BLOCK}\n\n${IGNORE_BLOCK}\n`;
    writeFileSync(path.join(dir, '.gitignore'), twice);

    const result = runInit(dir);
    assert.equal(result.status, 2, 'more than one pair is ambiguous');
    assert.match(result.stderr, /^E_GITIGNORE: cannot update \.gitignore: more than one /);
    assert.equal(readFileSync(path.join(dir, '.gitignore'), 'utf8'), twice, 'the blocks are not merged');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a CRLF ignore file receives a CRLF block and a second run is byte-identical": () => {
  const dir = project();
  try {
    const foreign = 'node_modules/\r\n*.log\r\n';
    writeFileSync(path.join(dir, '.gitignore'), foreign);

    const first = runInit(dir);
    assert.equal(first.status, 0);
    const crlfBlock = IGNORE_BLOCK.replace(/\n/g, '\r\n');
    const appended = readFileSync(path.join(dir, '.gitignore'), 'utf8');
    assert.equal(appended, `${foreign}\r\n${crlfBlock}\r\n`, 'the block carries the file own line ending');
    assert.equal(appended.replaceAll('\r\n', '').includes('\n'), false, 'no bare LF anywhere');

    const second = runInit(dir);
    assert.equal(second.status, 0);
    assert.ok(lines(second).includes('unchanged .gitignore'));
    assert.equal(readFileSync(path.join(dir, '.gitignore'), 'utf8'), appended, 'the block is idempotent');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an ignore file without a trailing newline receives a blank-line-separated block, once": () => {
  const dir = project();
  try {
    const foreign = 'dist/';
    writeFileSync(path.join(dir, '.gitignore'), foreign);

    const first = runInit(dir);
    assert.equal(first.status, 0);
    const appended = readFileSync(path.join(dir, '.gitignore'), 'utf8');
    assert.equal(appended, `dist/\n\n${IGNORE_BLOCK}\n`, 'the last user line keeps its bytes and a blank line separates the block');

    const second = runInit(dir);
    assert.equal(second.status, 0);
    assert.ok(lines(second).includes('unchanged .gitignore'));
    assert.equal(readFileSync(path.join(dir, '.gitignore'), 'utf8'), appended, 'the second run changes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("a line that only mentions the marker text is not a marker (+2)", {
  "a line that only mentions the marker text is not a marker": () => {
  const dir = project();
  try {
    const foreign = 'keep/\n# note: `# speclevel: start` is documented in the readme\n';
    writeFileSync(path.join(dir, '.gitignore'), foreign);

    const result = runInit(dir);
    assert.equal(result.status, 0, 'a whole-line marker is required, so this file has no block');
    const appended = readFileSync(path.join(dir, '.gitignore'), 'utf8');
    assert.ok(appended.startsWith(foreign), 'the mentioning line survives');
    assert.equal(appended.split(IGNORE_BLOCK).length - 1, 1, 'the block is appended after the user lines');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a hand-edited template is skipped without --force and replaced with it": () => {
  const dir = project();
  try {
    assert.equal(runInit(dir, ['--templates']).status, 0);
    const target = path.join(dir, 'specs', '_template', 'intent.md');
    appendFileSync(target, 'hand edit\n');
    const edited = readFileSync(target);

    const skipped = runInit(dir, ['--templates']);
    assert.equal(skipped.status, 0, 'a skipped file is a warning, not a fault');
    assert.ok(lines(skipped).includes('skipped specs/_template/intent.md'));
    assert.match(skipped.stderr, /^warn: specs\/_template\/intent\.md differs; /);
    assert.deepEqual(readFileSync(target), edited, 'the hand edit survives without --force');

    const forced = runInit(dir, ['--templates', '--force']);
    assert.equal(forced.status, 0);
    assert.ok(lines(forced).includes('replaced specs/_template/intent.md'));
    assert.equal(forced.stderr, '', 'a replacement is not a warning');
    assert.deepEqual(readFileSync(target), ASSET('templates/intent.md'), 'the bundled template is back');
    for (const line of lines(forced)) {
      if (line !== 'replaced specs/_template/intent.md' && !isReport(line)) {
        assert.match(line, /^unchanged \S+$/, `${line} is untouched`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--dry-run prints the plan, including the ignore block, and leaves the project empty": () => {
  const dir = project();
  try {
    const dry = runInit(dir, ['--dry-run']);
    assert.equal(dry.status, 0);
    assert.equal(dry.stderr, '');
    const printed = lines(dry).filter((line) => !isReport(line));
    assert.ok(printed.length > 0);
    for (const line of printed) {
      assert.match(line, /^plan: created \S+$/, `the plan line is ${line}`);
    }
    assert.ok(printed.includes('plan: created .gitignore'), 'the ignore block is part of the plan');
    assert.ok(printed.includes('plan: created principles.md'), 'the rules file is part of the plan');
    assert.deepEqual(readdirSync(dir), [], 'a dry run writes nothing at all');

    assert.equal(runInit(dir).status, 0, 'the planned run still finds every target absent');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("--dry-run leaves an existing ignore file byte-identical (+2)", {
  "--dry-run leaves an existing ignore file byte-identical": () => {
  const dir = project();
  try {
    const foreign = 'dist/\n';
    writeFileSync(path.join(dir, '.gitignore'), foreign);

    const dry = runInit(dir, ['--dry-run']);
    assert.equal(dry.status, 0);
    assert.ok(lines(dry).includes('plan: replaced .gitignore'));
    assert.equal(readFileSync(path.join(dir, '.gitignore'), 'utf8'), foreign, 'nothing is written');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--agent=claude installs the claude convention and writes both instruction files": () => {
  const dir = project();
  try {
    const result = runInit(dir, ['--agent=claude']);
    assert.equal(result.status, 0, result.stderr);

    assert.deepEqual(config(dir), { version: 1, specsDir: 'specs', agents: ['claude'] });
    assert.deepEqual(planned(result), [
      ...WORKSPACE,
      ...INSTRUCTIONS,
      '.claude/skills/speclevel/SKILL.md',
      '.claude/skills/speclevel-format/SKILL.md',
      '.claude/skills/speclevel-author/SKILL.md',
      '.claude/skills/speclevel-light/SKILL.md',
      '.claude/skills/speclevel-grill/SKILL.md',
      '.claude/skills/speclevel-execute/SKILL.md',
      '.claude/skills/speclevel-review/SKILL.md',
      '.claude/skills/explore-spec/SKILL.md',
      '.claude/agents/speclevel-review.md',
      '.claude/commands/speclevel.md',
      '.claude/commands/speclevel-review.md',
      ...chatCommandRows().map((row) => `.claude/commands/${chatCommandFile(row)}`),
    ]);
    // The rule is one per project, so the block names the installed convention's skill in both files.
    for (const file of INSTRUCTIONS) {
      assert.ok(
        readFileSync(path.join(dir, file), 'utf8').includes('.claude/skills/speclevel/SKILL.md'),
        `${file} names the installed convention's skill`,
      );
    }
    assert.equal(existsSync(path.join(dir, '.opencode')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--agent=none writes the workspace and no agent file at all": () => {
  const dir = project();
  try {
    const result = runInit(dir, ['--agent=none']);
    assert.equal(result.status, 0);

    assert.deepEqual(config(dir), { version: 1, specsDir: 'specs', agents: [] });
    assert.equal(existsSync(path.join(dir, 'specs')), false, 'the template set is not copied');
    assert.equal(readFileSync(path.join(dir, '.gitignore'), 'utf8'), `${IGNORE_BLOCK}\n`);
    for (const file of INSTRUCTIONS) {
      assert.equal(existsSync(path.join(dir, file)), false, `${file} holds no rule without a convention`);
    }
    assert.equal(existsSync(path.join(dir, '.opencode')), false);
    for (const line of lines(result)) {
      assert.equal(line.includes('.opencode'), false, `${line} installs no agent file`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



cases("auto follows the one agent directory that exists (+2)", {
  "auto follows the one agent directory that exists": () => {
  const dir = project();
  try {
    mkdirSync(path.join(dir, '.claude'));
    const result = runInit(dir);
    assert.equal(result.status, 0);

    assert.deepEqual(config(dir).agents, ['claude']);
    assert.ok(existsSync(path.join(dir, '.claude', 'skills', 'speclevel', 'SKILL.md')));
    assert.equal(existsSync(path.join(dir, '.opencode')), false, 'opencode is not added beside claude');
    assert.equal(lines(result)[0], 'found claude · project · kit .claude', 'the report names the discovery');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the automatic choice finds a project directory, a home directory and a binary, and installs each kit": () => {
  const dir = project();
  const home = homeWith('.codex');
  const bin = mkdtempSync(path.join(tmpdir(), 'speclevel-agent-bin-'));
  writeFileSync(path.join(bin, 'opencode'), '#!/bin/sh\n');
  try {
    mkdirSync(path.join(dir, '.claude', 'commands'), { recursive: true });
    const result = runInit(dir, [], environment([bin, BIN], home));
    assert.equal(result.status, 0, result.stderr);

    assert.deepEqual(
      lines(result).filter(isReport),
      [
        'found opencode · path · kit .opencode',
        'found claude · project · kit .claude',
        'found codex · home · kit .codex',
      ],
      'the report follows the table, names every source and the kit each one gets',
    );
    assert.deepEqual(config(dir).agents, ['opencode', 'claude', 'codex']);
    for (const relative of [
      '.opencode/skills/speclevel/SKILL.md',
      '.claude/skills/speclevel/SKILL.md',
      '.codex/skills/speclevel/SKILL.md',
    ]) {
      assert.ok(existsSync(path.join(dir, ...relative.split('/'))), `${relative} is installed inside the project`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  }
},
  "nothing found under the automatic choice states both facts and installs the opencode kit": () => {
  const dir = project();
  try {
    const result = runInit(dir);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(lines(result).filter(isReport), [NOTHING_FOUND]);
    assert.deepEqual(config(dir).agents, ['opencode']);
    assert.ok(existsSync(path.join(dir, '.opencode', 'skills', 'speclevel', 'SKILL.md')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The report is the point of the unit: what the machine carries, where it was found, and which kit
// each line decides. The two sources that are not the project are made for the run and for nothing
// else.


// A forced run still reports the machine and still records it; only the kit is the person's choice.
cases("a named convention runs the detection, prints it and marks the choice forced (+2)", {
  "a named convention runs the detection, prints it and marks the choice forced": () => {
  const dir = project();
  const home = homeWith('.opencode');
  try {
    const result = runInit(dir, ['--agent=claude'], environment([BIN], home));
    assert.equal(result.status, 0, result.stderr);

    assert.deepEqual(lines(result).filter(isReport), [
      'found opencode · home',
      'forced claude · kit .claude',
    ]);
    assert.deepEqual(config(dir).agents, ['claude']);
    assert.equal(existsSync(path.join(dir, '.opencode')), false, 'the discovered kit is not installed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
},
  "all marks every kit forced, and none prints the detection and decides nothing": () => {
  const dir = project();
  try {
    const result = runInit(dir, ['--agent=all']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(lines(result).filter(isReport), [
      'forced opencode · kit .opencode',
      'forced claude · kit .claude',
      'forced codex · kit .codex',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const other = project();
  const home = homeWith('.claude');
  try {
    const result = runInit(other, ['--agent=none'], environment([BIN], home));
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(lines(result).filter(isReport), ['found claude · home']);
    assert.equal(existsSync(path.join(other, '.claude')), false, 'a forced none installs no kit');
  } finally {
    rmSync(other, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
},
  "the record carries every detected convention with its sources, on a forced run and on an empty one": () => {
  const dir = project();
  const home = homeWith('.claude/skills');
  try {
    assert.equal(runInit(dir, ['--agent=opencode'], environment([BIN], home)).status, 0);
    const record = JSON.parse(readFileSync(path.join(dir, '.speclevel', 'install.json'), 'utf8'));
    assert.deepEqual(record.detected, [{ id: 'claude', sources: ['home'] }], 'a forced run records the machine');
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }

  const empty = project();
  try {
    assert.equal(runInit(empty).status, 0);
    const record = JSON.parse(readFileSync(path.join(empty, '.speclevel', 'install.json'), 'utf8'));
    assert.deepEqual(record.detected, [], 'the run that found nothing writes an empty list');
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
},
});



// The record names the machine, not the kit this tool just wrote: a second run finds those
// directories, and a source that only its own install supports would change the record while every
// other file stayed. A directory the project itself made keeps its source across the run that
// installs into it, because the install fills that directory and the record is the only witness.
cases("a second run keeps the record byte-identical, and the project source it names survives it (+2)", {
  "a second run keeps the record byte-identical, and the project source it names survives it": () => {
  const bare = project();
  try {
    assert.equal(runInit(bare).status, 0);
    const before = readFileSync(path.join(bare, '.speclevel', 'install.json'));
    assert.deepEqual(JSON.parse(before).detected, [], 'the run that found nothing writes an empty list');

    const second = runInit(bare);
    assert.equal(second.status, 0, second.stderr);
    assert.ok(lines(second).includes('unchanged .speclevel/install.json'), 'the record stays unchanged');
    assert.deepEqual(
      readFileSync(path.join(bare, '.speclevel', 'install.json')),
      before,
      'the kit this run installed is not recorded as a discovery',
    );
  } finally {
    rmSync(bare, { recursive: true, force: true });
  }

  const own = project();
  try {
    mkdirSync(path.join(own, '.claude'));
    assert.equal(runInit(own).status, 0);
    assert.deepEqual(
      JSON.parse(readFileSync(path.join(own, '.speclevel', 'install.json'), 'utf8')).detected,
      [{ id: 'claude', sources: ['project'] }],
      'a directory the user made is a discovery',
    );

    const second = runInit(own);
    assert.equal(second.status, 0, second.stderr);
    assert.ok(lines(second).includes('unchanged .speclevel/install.json'), 'the discovery keeps its bytes');
  } finally {
    rmSync(own, { recursive: true, force: true });
  }
},
  "no flag value writes a byte into the home directory": () => {
  const home = mkdtempSync(path.join(tmpdir(), 'speclevel-home-'));
  writeFileSync(path.join(home, 'notes.md'), 'my own file\n');
  mkdirSync(path.join(home, '.codex'), { recursive: true });
  writeFileSync(path.join(home, '.codex', 'config.json'), '{}\n');
  try {
    const before = snapshot(home);
    for (const args of [[], ['--agent=all'], ['--agent=claude'], ['--agent=none'], ['--dry-run']]) {
      const dir = project();
      try {
        const result = runInit(dir, args, environment([BIN], home));
        assert.equal(result.status, 0, result.stderr);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
    assert.deepEqual(snapshot(home), before, 'the home fixture keeps every byte and modification time');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
},
  "--agent=all plans each shared path once, and one convention owns the block": () => {
  const dir = project();
  try {
    const result = runInit(dir, ['--agent=all']);
    assert.equal(result.status, 0, result.stderr);

    assert.deepEqual(config(dir).agents, ['opencode', 'claude', 'codex']);
    const paths = planned(result);
    assert.equal(new Set(paths).size, paths.length, 'no path is planned twice');
    for (const file of INSTRUCTIONS) {
      assert.equal(paths.filter((relative) => relative === file).length, 1, `${file} is planned once`);
      const text = readFileSync(path.join(dir, file), 'utf8');
      assert.equal(text.split(MANAGED_START).length - 1, 1, `${file} holds one managed block`);
      assert.ok(text.includes('.opencode/skills/speclevel/SKILL.md'), 'the first convention owns the block');
    }
    assert.ok(existsSync(path.join(dir, '.claude', 'skills', 'speclevel-review', 'SKILL.md')));
    assert.ok(existsSync(path.join(dir, '.codex', 'skills', 'speclevel-review', 'SKILL.md')));
    assert.equal(existsSync(path.join(dir, '.codex', 'commands')), false, 'codex owns no command directory');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The home directory is read for detection and never written: the content of the fixture, bytes
// included, survives the run of every flag value.


cases("--json prints one result object carrying the same plan (+2)", {
  "--json prints one result object carrying the same plan": () => {
  const dir = project();
  try {
    const json = runInit(dir, ['--json']);
    assert.equal(json.status, 0);
    const printed = lines(json);
    assert.equal(printed.length, 1, 'the payload is the last and only line');

    const payload = JSON.parse(printed[0]);
    assert.equal(payload.event, 'result');
    assert.equal(payload.command, 'init');
    assert.deepEqual(
      payload.actions.map((action) => action.path),
      [...WORKSPACE, ...INSTRUCTIONS, ...OPENCODE_INTEGRATION],
    );
    for (const action of payload.actions) {
      assert.equal(action.status, 'created');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--json prints the payload alone and leaves the machine note off both streams for a host without commands": () => {
  const dir = project();
  try {
    const result = runInit(dir, ['--agent=codex', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    const printed = lines(result);
    assert.equal(printed.length, 1, 'the payload is the only line');
    assert.equal(JSON.parse(printed[0]).event, 'result');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an invalid existing config is E_CONFIG and nothing is written": () => {
  const dir = project();
  try {
    mkdirSync(path.join(dir, '.speclevel'));
    writeFileSync(path.join(dir, '.speclevel', 'config.json'), '{ not json');

    const result = runInit(dir);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_CONFIG: /);
    assert.equal(existsSync(path.join(dir, 'specs')), false, 'nothing under specs/ is written');
    assert.equal(readFileSync(path.join(dir, '.speclevel', 'config.json'), 'utf8'), '{ not json');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The result stream is the payload alone, so a machine note is left out of both streams rather than
// written where a shell would report it as a failure.


cases("an unknown --agent value and a stray positional are usage errors (+2)", {
  "an unknown --agent value and a stray positional are usage errors": () => {
  const dir = project();
  try {
    for (const args of [['--agent=bogus'], ['extra']]) {
      const result = runInit(dir, args);
      assert.equal(result.status, 2, `init ${args.join(' ')} exits 2`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^E_USAGE: /);
    }
    assert.deepEqual(readdirSync(dir), [], 'a usage refusal writes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "withLf turns CRLF into LF and leaves an LF text unchanged": () => {
  assert.equal(withLf('a\r\nb\r\n'), 'a\nb\n');
  assert.equal(withLf('a\nb\n'), 'a\nb\n');
},
  "an asset read from a CRLF file yields LF content": () => {
  const dir = project();
  try {
    const asset = path.join(dir, 'execute-spec.md');
    writeFileSync(
      asset,
      '---\r\nname: execute-spec\r\ndescription: Run a spec.\r\n---\r\n\r\n# Execute a spec\r\n',
    );
    assert.equal(
      readAssetText(asset),
      '---\nname: execute-spec\ndescription: Run a spec.\n---\n\n# Execute a spec\n',
      'the read drops the carriage returns before any plan sees the text',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The normalisation is the fix itself, so it is asserted on its own: the sweep left every asset of
// this repository LF, and a suite that only read the working tree stayed green with the
// normalisation deleted. These two never trust the tree's bytes — a literal and a temp CRLF file.


// Every convention receives the same two guarantees for the files `init` installs from the package:
// no skill file carries a carriage return, and every skill opens with a closed frontmatter block
// that names it. The project's own files are not normalised — the CRLF case below covers that.
cases("init writes LF skill files that name themselves for every convention (+2)", {
  "init writes LF skill files that name themselves for every convention": () => {
  for (const id of ['opencode', 'claude', 'codex']) {
    const dir = project();
    try {
      const result = runInit(dir, [`--agent=${id}`]);
      assert.equal(result.status, 0, result.stderr);
      const written = planned(result);
      assert.ok(written.length > 0, `${id} writes files`);

      const skills = written.filter((relative) => relative.endsWith('/SKILL.md'));
      assert.equal(skills.length, 8, `${id} installs the entry, the six internal skills and the exploration skill`);
      for (const relative of skills) {
        const text = readFileSync(path.join(dir, ...relative.split('/')), 'utf8');
        assert.equal(text.includes('\r'), false, `${id}: ${relative} carries a carriage return`);
        assert.match(text, /^---\n(?:[^\n]*\n)*?---\n\n# /, `${id}: ${relative} opens with a closed block`);
        assert.match(text, /^name: \S+$/m, `${id}: ${relative} names the skill`);
        assert.match(text, /^description: \S+/m, `${id}: ${relative} describes the skill`);
      }
      assert.equal(
        readFileSync(path.join(dir, ...skills[0].split('/')), 'utf8'),
        readFileSync(new URL('../../assets/skills/entry/SKILL.md', import.meta.url), 'utf8'),
        `${id} installs the one entry asset as its skill`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
},
  "the installed execute and review skills are the namespaced internal assets, byte for byte": () => {
  const dir = project();
  try {
    const result = runInit(dir);
    assert.equal(result.status, 0, result.stderr);
    for (const [installed, asset] of [
      ['.opencode/skills/speclevel-execute/SKILL.md', 'skills/internal/speclevel-execute/SKILL.md'],
      ['.opencode/skills/speclevel-review/SKILL.md', 'skills/internal/speclevel-review/SKILL.md'],
    ]) {
      const source = readAssetText(fileURLToPath(new URL(`../../assets/${asset}`, import.meta.url)));
      assert.equal(
        readFileSync(path.join(dir, ...installed.split('/')), 'utf8'),
        source,
        `${installed} carries the text of ${asset}`,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "the first run writes the four data files, and a later run never overwrites an edited lane": () => {
  const dir = project();
  try {
    const first = runInit(dir);
    assert.equal(first.status, 0, first.stderr);
    for (const relative of DATA_FILES) {
      assert.deepEqual(
        readFileSync(path.join(dir, ...relative.split('/'))),
        ASSET(relative.replace('.speclevel/', '')),
        `${relative} is the bundled file, byte for byte`,
      );
    }

    const lane = path.join(dir, '.speclevel', 'schema', 'heavy.yaml');
    writeFileSync(lane, `${readFileSync(lane, 'utf8')}# a project rule of ours\n`);
    const ours = readFileSync(lane);
    for (const args of [[], ['--force']]) {
      const later = runInit(dir, args);
      assert.equal(later.status, 0, later.stderr);
      assert.ok(lines(later).includes('unchanged .speclevel/schema/heavy.yaml'), 'the edited lane is untouched');
    }
    assert.deepEqual(readFileSync(lane), ours, '--force does not reach a data file either');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The bare-named copies left the tree, so the two installed skills are read from the namespaced
// internal assets. Equality of the bytes is what proves the source: a read that still pointed at a
// removed path would throw, and a read of a second copy would drift from the asset the tests own.

// The four data files are the project's copy of the bundled lanes and profiles, so the run that
// writes them is checked byte for byte, and the run after it must not reach an edited lane.

// The exploration skill is not a row of the verb table, so it is installed beside the internal
// skills of every convention rather than reached through a verb, and its text is the shipped asset.
cases("every convention installs explore-spec beside the execution and reviewing skills (+2)", {
  "every convention installs explore-spec beside the execution and reviewing skills": () => {
  for (const [id, root] of [['opencode', '.opencode'], ['claude', '.claude'], ['codex', '.codex']]) {
    const dir = project();
    try {
      const result = runInit(dir, [`--agent=${id}`]);
      assert.equal(result.status, 0, result.stderr);
      assert.ok(
        lines(result).includes(`created ${root}/skills/explore-spec/SKILL.md`),
        `${id}: the skill is part of the plan`,
      );
      const installed = path.join(dir, root, 'skills', 'explore-spec', 'SKILL.md');
      assert.deepEqual(readFileSync(installed), ASSET('skills/explore-spec.md'), `${id}: the shipped text`);
      assert.equal(readFileSync(installed, 'utf8').includes('\r'), false, `${id}: the skill is LF`);
      for (const beside of ['speclevel-execute', 'speclevel-review']) {
        assert.ok(existsSync(path.join(dir, root, 'skills', beside, 'SKILL.md')), `${id}: ${beside} is there too`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
},
  "every installed authoring skill carries the two exploration literals": () => {
  for (const [id, root] of [['opencode', '.opencode'], ['claude', '.claude'], ['codex', '.codex']]) {
    const dir = project();
    try {
      assert.equal(runInit(dir, [`--agent=${id}`]).status, 0);
      const text = readFileSync(path.join(dir, root, 'skills', 'speclevel-author', 'SKILL.md'), 'utf8');
      assert.ok(text.includes('explore-spec'), `${id}: the authoring skill names explore-spec`);
      assert.ok(text.includes('.speclevel/explore/'), `${id}: the authoring skill names the directory`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
},
  "--dry-run lists the data files and the exploration skill and writes nothing": () => {
  const dir = project();
  try {
    const dry = runInit(dir, ['--dry-run']);
    assert.equal(dry.status, 0, dry.stderr);
    const printed = lines(dry);
    for (const relative of [...DATA_FILES, '.opencode/skills/explore-spec/SKILL.md']) {
      assert.ok(printed.includes(`plan: created ${relative}`), `${relative} is in the plan`);
    }
    assert.deepEqual(readdirSync(dir), [], 'a dry run writes nothing at all');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The two literals the exploration contract quotes verbatim, asserted on every installed authoring
// skill: the single asset is copied per convention, and a copy is what the agent reads.


// The instruction file belongs to the project, not to the package: an existing `AGENTS.md` written
// in CRLF keeps every byte outside the managed block — carriage returns included — and only the
// block region may change. Normalising the whole file would rewrite bytes the user owns, and the
// repair branch must not mistake "the same text in CRLF" for the defect it repairs.
cases("an existing CRLF instruction file keeps its own bytes outside the managed block (+2)", {
  "an existing CRLF instruction file keeps its own bytes outside the managed block": () => {
  const dir = project();
  try {
    assert.equal(runInit(dir, ['--agent=opencode']).status, 0);
    const file = path.join(dir, 'AGENTS.md');
    const plannedText = readFileSync(file, 'utf8');
    const userText = '# House rules\r\n\r\nBe brief.\r\n\r\n';
    const crlf = () => `${userText}${plannedText.replaceAll('\n', '\r\n')}`;

    // A CRLF copy of exactly the planned text: the block is already right, so nothing may be
    // rewritten — and in particular the file must not be "repaired" into LF bytes.
    writeFileSync(file, crlf());
    const unchanged = runInit(dir, ['--agent=opencode']);
    assert.equal(unchanged.status, 0, unchanged.stderr);
    assert.ok(lines(unchanged).includes('unchanged AGENTS.md'), 'CRLF text with the right block is left alone');
    assert.equal(readFileSync(file, 'utf8'), crlf());

    // A stale block inside a CRLF file: the block region is replaced and every byte around it — and
    // every CRLF outside it — survives.
    writeFileSync(file, crlf().replace('.opencode/skills/speclevel/SKILL.md', '.opencode/skills/spec-level/SKILL.md'));
    const repaired = runInit(dir, ['--agent=opencode']);
    assert.equal(repaired.status, 0, repaired.stderr);
    assert.ok(lines(repaired).includes('replaced AGENTS.md'), 'the block is replaced in place');
    assert.equal(readFileSync(file, 'utf8'), crlf(), 'only the block region changed');
    assert.equal(readFileSync(file, 'utf8').replaceAll('\r\n', '').includes('\n'), false, 'the file stays CRLF');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a skill that differs only in line endings is repaired, and a hand edit is a collision": () => {
  const dir = project();
  try {
    assert.equal(runInit(dir).status, 0);
    const skill = path.join(dir, '.opencode', 'skills', 'speclevel-execute', 'SKILL.md');
    const plannedSkill = readFileSync(skill, 'utf8');
    writeFileSync(skill, plannedSkill.replace(/\n/g, '\r\n'));

    const repaired = runInit(dir);
    assert.equal(repaired.status, 0);
    assert.equal(repaired.stderr, '', 'a repair is not a warning');
    assert.ok(lines(repaired).includes('replaced .opencode/skills/speclevel-execute/SKILL.md'));
    assert.equal(readFileSync(skill, 'utf8'), plannedSkill, 'the file is back to the planned LF text');

    appendFileSync(skill, 'hand edit\n');
    const refused = runInit(dir);
    assert.equal(refused.status, 1, 'a skill holding other content is not this tool and is a collision');
    assert.match(refused.stderr, /^E_SKILL_COLLISION: \.opencode\/skills\/speclevel-execute\/SKILL\.md /);
    assert.equal(readFileSync(skill, 'utf8').endsWith('hand edit\n'), true, 'the hand edit is untouched');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a fresh init writes the opencode command asset, LF, pointing at the entry": () => {
  const dir = project();
  try {
    const result = runInit(dir);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(
      lines(result).includes('created .opencode/commands/speclevel.md'),
      'the command file is part of the plan',
    );

    const bytes = readFileSync(path.join(dir, '.opencode', 'commands', 'speclevel.md'));
    assert.equal(bytes.includes(0x0d), false, 'the command file carries no carriage return');
    assert.deepEqual(bytes, ASSET('commands/opencode/speclevel.md'), 'the installed text is the shipped asset');

    const text = bytes.toString('utf8');
    assert.ok(text.startsWith('---\n'), 'the file opens with a frontmatter block');
    assert.match(text, /^description: \S/m, 'the palette shows a description');
    assert.ok(text.includes('$ARGUMENTS'), 'the body names the argument placeholder');
    const body = commandBody(text);
    for (const line of body.split('\n')) {
      const named = (line.match(/\bspeclevel\s+([a-z][a-z0-9-]*)/g) ?? []).length;
      assert.ok(named <= 1, `the body line carries one command: ${line}`);
    }
    assert.equal(body.includes('|'), false, 'the body carries no table');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// The release that shipped carriage returns left projects whose installed skill holds the planned
// text with CRLF and nothing else: a plain run repairs that, while every other difference is a
// collision the plain run refuses.

// One generated command per verb row: the summary is the palette description, Claude carries the
// argument hint with the verb stripped, the body runs the spelling the person typed and loads only
// the skill the row names. The two fixed assets keep their roles.
cases("each verb row gets one generated command whose frontmatter and body come from its row (+2)", {
  "each verb row gets one generated command whose frontmatter and body come from its row": () => {
  const scalar = (value) => (value.startsWith('"') ? JSON.parse(value) : value);
  for (const [id, root] of [['opencode', '.opencode'], ['claude', '.claude']]) {
    const dir = project();
    try {
      const result = runInit(dir, [`--agent=${id}`]);
      assert.equal(result.status, 0, result.stderr);
      for (const row of verbRows()) {
        const file = chatCommandFile(row);
        if (row.verb === 'review') {
          assert.equal(
            lines(result).includes(`created ${root}/commands/speclevel-review.md`),
            true,
            `${id}: the review row keeps the dedicated gate asset`,
          );
          continue;
        }
        const relative = `${root}/commands/${file}`;
        assert.notEqual(file, 'speclevel.md', 'no generated file takes the entry command name');
        assert.notEqual(file, 'speclevel-review.md', 'no generated file takes the gate command name');
        assert.ok(lines(result).includes(`created ${relative}`), `${id}: ${relative} is planned`);

        const text = readFileSync(path.join(dir, ...relative.split('/')), 'utf8');
        assert.equal(text.includes('\r'), false, `${id}: ${relative} is LF`);
        const front = parseFrontmatter(text);
        assert.equal(front.ok, true, `${id}: ${relative} opens with a frontmatter block`);
        assert.equal(scalar(front.fields.description), row.summary, `${id}: ${file} describes the verb by its summary`);
        if (id === 'opencode') {
          assert.deepEqual(Object.keys(front.fields).sort(), ['description'], 'opencode carries description only');
        } else {
          assert.deepEqual(
            Object.keys(front.fields).sort(),
            ['argument-hint', 'description'],
            'claude carries the description and the argument hint',
          );
          assert.equal(
            scalar(front.fields['argument-hint']),
            row.usage.slice(row.verb.length + 1),
            `${id}: ${file} strips the verb from the usage`,
          );
        }
        const body = text.slice(front.bodyStart);
        const slug = file.replace(/^speclevel-/, '').replace(/\.md$/, '');
        assert.ok(body.includes(`# /speclevel-${slug}`), `${id}: ${file} has its own heading`);
        assert.ok(body.includes(`\`speclevel ${row.verb} $ARGUMENTS\``), `${id}: ${file} runs the real verb spelling`);
        assert.equal(body.includes('If the `speclevel` table carries it'), false, `${id}: ${file} has no resolve branch`);
        if (row.skill === null) {
          assert.equal(body.includes('Load the skill'), false, `${id}: ${file} names no skill`);
          assert.ok(body.includes('The command does the work itself'), `${id}: ${file} says the command does the work`);
        } else {
          assert.ok(
            body.includes(`(\`${row.skill}\`)`),
            `${id}: ${file} loads the skill the row names and no other`,
          );
        }
      }

      if (id === 'opencode') {
        const gate = readFileSync(path.join(dir, '.opencode', 'commands', 'speclevel-review.md'), 'utf8');
        assert.match(gate, /^agent: speclevel-review$/m, 'the gate command keeps its reviewing agent');
        assert.match(gate, /^subagent: true$/m, 'the gate command keeps its child-session request');
        assert.deepEqual(
          readFileSync(path.join(dir, '.opencode', 'commands', 'speclevel-review.md')),
          ASSET('commands/opencode/speclevel-review.md'),
          'the gate command is not overwritten',
        );
      } else {
        const gate = readFileSync(path.join(dir, '.claude', 'commands', 'speclevel-review.md'), 'utf8');
        assert.ok(gate.includes('Dispatch this review to the speclevel-review agent'), 'the claude gate body survives');
        assert.deepEqual(
          readFileSync(path.join(dir, '.claude', 'commands', 'speclevel-review.md')),
          ASSET('commands/claude/speclevel-review.md'),
          'the gate command is not overwritten',
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
},
  "the named examples are written for both conventions and listed by --dry-run": () => {
  for (const [id, root] of [['opencode', '.opencode'], ['claude', '.claude']]) {
    const dir = project();
    try {
      const dry = runInit(dir, [`--agent=${id}`, '--dry-run']);
      assert.equal(dry.status, 0, dry.stderr);
      for (const name of ['speclevel-status.md', 'speclevel-amend-apply.md']) {
        assert.ok(
          lines(dry).includes(`plan: created ${root}/commands/${name}`),
          `${id}: --dry-run lists ${name}`,
        );
      }
      assert.deepEqual(readdirSync(dir), [], 'a dry run writes nothing');

      assert.equal(runInit(dir, [`--agent=${id}`]).status, 0);
      const record = JSON.parse(readFileSync(path.join(dir, '.speclevel', 'install.json'), 'utf8'));
      for (const name of ['speclevel-status.md', 'speclevel-amend-apply.md']) {
        assert.ok(
          Object.hasOwn(record.files, `${root}/commands/${name}`),
          `${id}: ${name} enters the install record with its hash`,
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
},
});

// The TUI lists only `.opencode/commands/*.md` in its slash palette, so `init` writes the command
// asset there: the entry's typed form in the convention's own shape, never a second verb table.
function commandBody(text) {
  const close = text.indexOf('\n---', 4);
  assert.ok(close > 4, 'the command file closes its frontmatter block');
  return text.slice(close + 4);
}


cases("--agent=claude writes the claude command asset and no opencode one (+2)", {
  "--agent=claude writes the claude command asset and no opencode one": () => {
  const dir = project();
  try {
    const result = runInit(dir, ['--agent=claude']);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(lines(result).includes('created .claude/commands/speclevel.md'));

    const target = path.join(dir, '.claude', 'commands', 'speclevel.md');
    assert.deepEqual(readFileSync(target), ASSET('commands/claude/speclevel.md'), 'the shipped text');
    assert.equal(readFileSync(target, 'utf8').includes('\r'), false, 'the command file is LF');
    assert.equal(existsSync(path.join(dir, '.opencode')), false, 'no other convention is installed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a hand-edited command file is a collision, and --force replaces it": () => {
  const dir = project();
  try {
    assert.equal(runInit(dir).status, 0);
    const target = path.join(dir, '.opencode', 'commands', 'speclevel.md');
    const plannedCommand = readFileSync(target);
    writeFileSync(target, 'hand edit\n');

    const refused = runInit(dir);
    assert.equal(refused.status, 1, 'the command file obeys the skill collision rule');
    assert.match(refused.stderr, /^E_SKILL_COLLISION: \.opencode\/commands\/speclevel\.md /);
    assert.equal(readFileSync(target, 'utf8'), 'hand edit\n', 'the hand edit survives without --force');

    const forced = runInit(dir, ['--force']);
    assert.equal(forced.status, 0, forced.stderr);
    assert.ok(lines(forced).includes('replaced .opencode/commands/speclevel.md'));
    assert.deepEqual(readFileSync(target), plannedCommand, 'the bundled command is back, byte for byte');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--agent=codex writes no command file and prints the $speclevel form": () => {
  const dir = project();
  try {
    const result = runInit(dir, ['--agent=codex']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      lines(result).some((line) => line.includes('/commands/')),
      false,
      'codex has no command directory, so the plan names no command file',
    );
    assert.equal(existsSync(path.join(dir, '.codex', 'commands')), false);
    assert.match(
      lines(result).join('\n'),
      /^note: codex has no slash commands; invoke the entry skill as `\$speclevel`/m,
      'the invocation form is explained instead',
    );
    assert.equal(result.stderr, '', 'the explanation is a result line, not a fault');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



// A host without a command directory is a fact about that host, not a failed run: the note travels on
// stdout once, because a shell reports a native command's stderr write as a failure even at exit 0.
cases("init exits 0 and explains the invocation once for every host with no command directory (+2)", {
  "init exits 0 and explains the invocation once for every host with no command directory": () => {
  const hosts = AGENTS.filter((row) => row.commandsDir === null);
  assert.ok(hosts.length > 0, 'the table carries at least one host without a command directory');
  for (const row of hosts) {
    const dir = project();
    try {
      const result = runInit(dir, [`--agent=${row.id}`]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stderr, '', `${row.id}: the note is not a fault on stderr`);
      assert.equal(
        lines(result).filter((line) => line.startsWith(`note: ${row.id} has no slash commands`)).length,
        1,
        `${row.id}: the note appears once, on the result stream`,
      );
      assert.ok(
        existsSync(path.join(dir, row.skillsDir, 'speclevel', 'SKILL.md')),
        `${row.id}: the entry skill it points at is written`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
},
  "a genuine I/O fault still exits non-zero and writes nothing": () => {
  const dir = project();
  try {
    mkdirSync(path.join(dir, '.gitignore'));
    const result = runInit(dir);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^E_IO: /);
    assert.equal(result.stdout, '');
    assert.equal(existsSync(path.join(dir, 'AGENTS.md')), false, 'the run wrote nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "every convention with a command directory receives the gate command, and codex receives none": () => {
  for (const [id, root] of [['opencode', '.opencode'], ['claude', '.claude']]) {
    const dir = project();
    try {
      const result = runInit(dir, [`--agent=${id}`]);
      assert.equal(result.status, 0, result.stderr);
      for (const [installed, asset] of [
        ['commands/speclevel.md', 'commands/' + id + '/speclevel.md'],
        ['commands/speclevel-review.md', 'commands/' + id + '/speclevel-review.md'],
      ]) {
        const target = path.join(dir, root, ...installed.split('/'));
        assert.ok(lines(result).includes(`created ${root}/${installed}`), `${id}: ${installed} is in the plan`);
        assert.deepEqual(readFileSync(target), ASSET(asset), `${id}: ${installed} is the shipped text`);
        assert.equal(readFileSync(target, 'utf8').includes('\r'), false, `${id}: ${installed} is LF`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const dir = project();
  try {
    assert.equal(runInit(dir, ['--agent=codex']).status, 0);
    assert.equal(existsSync(path.join(dir, '.codex', 'commands')), false, 'codex receives neither command');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

// A real fault keeps exiting non-zero: a directory where a planned file belongs cannot be read or
// replaced, so the run stops with E_IO before writing anything.

// Requirement 14.1: the gate command is installed beside the entry command for every convention whose
// row carries a command directory, and for no other. Requirement 14.6's promise - "a project installed
// before it existed reports nothing new" - is kept by the checker, which reads what is on disk.

// The gate command is an owned file, so the install record holds its hash and `update` reads exactly
// that path when it reinstalls the integration (`test/commands/update.test.js` proves the run).
cases("the install record carries the gate command the update verb reinstalls (+2)", {
  "the install record carries the gate command the update verb reinstalls": () => {
  const dir = project();
  try {
    assert.equal(runInit(dir, ['--agent=all']).status, 0);
    const record = JSON.parse(readFileSync(path.join(dir, '.speclevel', 'install.json'), 'utf8'));
    for (const root of ['.opencode', '.claude']) {
      assert.ok(
        Object.hasOwn(record.files, `${root}/commands/speclevel-review.md`),
        `${root}: the gate command is a file this tool owns`,
      );
    }
    assert.equal(
      Object.keys(record.files).some((relative) => relative.startsWith('.codex/commands/')),
      false,
      'codex owns no command file, so the record names none',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--dry-run lists the gate command and writes nothing": () => {
  const dir = project();
  try {
    const dry = runInit(dir, ['--dry-run']);
    assert.equal(dry.status, 0, dry.stderr);
    assert.ok(
      lines(dry).includes('plan: created .opencode/commands/speclevel-review.md'),
      'the gate command is one of the planned files',
    );
    assert.deepEqual(readdirSync(dir), [], 'a dry run writes nothing at all');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a terminal run opens the session, installs the marks and prints the per-agent lines first": async () => {
  const dir = project();
  try {
    mkdirSync(path.join(dir, '.claude'));
    const result = await inProcess(dir, { keys: '\r' });

    assert.equal(result.code, 0, result.err);
    assert.ok(
      result.out.includes('found claude · project · kit .claude\n'),
      'the per-agent line of the detection comes first',
    );
    assert.ok(result.out.includes('kit .claude\n'), 'the directory the mark produced follows it');
    assert.ok(
      result.out.indexOf('kit .claude\n') < result.out.indexOf('created .speclevel/config.json'),
      'the plan is printed after the report',
    );
    assert.deepEqual(config(dir).agents, ['claude']);
    assert.ok(existsSync(path.join(dir, '.claude', 'skills', 'speclevel', 'SKILL.md')));
    assert.equal(existsSync(path.join(dir, '.opencode')), false, 'an unmarked convention gets no kit');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});


// The session needs a terminal, which a spawned process never has here, so the run is driven
// in-process with its streams injected. The environment is swapped for the same pinned machine the
// spawned runs receive, because the detection reads the home root and the execution path.
async function inProcess(dir, { keys, terminal = true } = {}) {
  const printed = [];
  const notes = [];
  const input = new PassThrough();
  if (terminal) {
    input.isTTY = true;
  }
  const output = new PassThrough();
  const keysOfMachine = ['PATH', 'Path', 'HOME', 'USERPROFILE'];
  const saved = new Map(keysOfMachine.map((key) => [key, process.env[key]]));
  for (const key of keysOfMachine) {
    if (DEFAULT_ENV[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = DEFAULT_ENV[key];
    }
  }
  try {
    const result = run('init', [], { dir }, {
      out: (text) => printed.push(text),
      err: (text) => notes.push(text),
      input,
      output,
    });
    if (keys !== undefined) {
      input.write(keys);
    }
    input.end();
    const code = await result;
    return { code, out: printed.join(''), err: notes.join('') };
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}


cases("a mark removed in the session leaves that kit out and writes the rest (+2)", {
  "a mark removed in the session leaves that kit out and writes the rest": async () => {
  const dir = project();
  try {
    mkdirSync(path.join(dir, '.claude'));
    mkdirSync(path.join(dir, '.codex'));
    const result = await inProcess(dir, { keys: '\x1b[B \r' });

    assert.equal(result.code, 0, result.err);
    assert.deepEqual(config(dir).agents, ['claude'], 'the second mark was removed before the writes');
    assert.ok(result.out.includes('found codex · project\n'), 'the removed convention is still reported');
    assert.equal(result.out.includes('found codex · project · kit'), false, 'but no kit is claimed for it');
    assert.equal(existsSync(path.join(dir, '.codex', 'skills')), false, 'no kit was installed for it');
    assert.ok(existsSync(path.join(dir, '.claude', 'skills', 'speclevel', 'SKILL.md')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "an interrupted session writes nothing and exits 1 with one line": async () => {
  const dir = project();
  try {
    mkdirSync(path.join(dir, '.claude'));
    const result = await inProcess(dir, { keys: '\x03' });

    assert.equal(result.code, 1, 'a cancellation is a refusal, not a fault');
    assert.match(result.err, /^abandoned: .*nothing was written\n$/);
    assert.deepEqual(readdirSync(dir), ['.claude'], 'not one byte was added to the project');
    assert.equal(existsSync(path.join(dir, '.speclevel')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a confirmed empty selection installs no kit, writes the data files and exits 0": async () => {
  const dir = project();
  try {
    mkdirSync(path.join(dir, '.claude'));
    const result = await inProcess(dir, { keys: ' \r' });

    assert.equal(result.code, 0, result.err);
    assert.ok(result.out.includes('nothing chosen · no kit was installed\n'));
    assert.deepEqual(config(dir).agents, []);
    assert.equal(existsSync(path.join(dir, '.claude', 'skills')), false, 'no kit is installed');
    for (const relative of DATA_FILES) {
      assert.ok(existsSync(path.join(dir, ...relative.split('/'))), `${relative} is written anyway`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});



test('a run whose input is not a terminal asks nothing and takes the automatic choice', async () => {
  const dir = project();
  try {
    mkdirSync(path.join(dir, '.claude'));
    const result = await inProcess(dir, { terminal: false });

    assert.equal(result.code, 0, result.err);
    assert.equal(result.err, '');
    assert.ok(result.out.includes('found claude · project · kit .claude\n'), 'the same report is printed');
    assert.deepEqual(config(dir).agents, ['claude']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
