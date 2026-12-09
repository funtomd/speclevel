// `init` lays out the workspace config and the agent integration — skills, reviewing instruction and
// managed block — and maintains the project's `.gitignore` block for run state. The template set
// stays in the package; `--templates` also writes the project copy (Requirements 2.1-2.6, 12.4,
// 13.5). Every test spawns the real binary in a fresh project directory, so the exit code and both
// streams are judged exactly as a user would see them.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
import { fileURLToPath } from 'node:url';

import { readAssetText, withLf } from '../../src/commands/init.js';

const CLI = fileURLToPath(new URL('../../bin/speclevel.js', import.meta.url));
const ASSET = (relativePath) => readFileSync(new URL(`../../assets/${relativePath}`, import.meta.url));
const MANAGED_START = '<!-- speclevel:start -->';
const MANAGED_END = '<!-- speclevel:end -->';

// Requirement 2.2's list in full, plus the light lane's brief that the light-lane template set
// adds. `init --templates` reads the bundled template directory at run time and plans its files
// sorted, so this is the order the plan prints and the exact set the directory must hold. The
// default run writes none of them: the package keeps the set.
const TEMPLATES = [
  'specs/_template/amendment.md',
  'specs/_template/architecture.md',
  'specs/_template/brief.md',
  'specs/_template/contracts/example.md',
  'specs/_template/deviations.md',
  'specs/_template/grill.md',
  'specs/_template/intent.md',
  'specs/_template/tasks.md',
];

const OPENCODE_INTEGRATION = [
  '.opencode/skills/speclevel/SKILL.md',
  '.opencode/skills/speclevel-format/SKILL.md',
  '.opencode/skills/speclevel-author/SKILL.md',
  '.opencode/skills/speclevel-grill/SKILL.md',
  '.opencode/skills/speclevel-execute/SKILL.md',
  '.opencode/skills/speclevel-review/SKILL.md',
  '.opencode/agents/speclevel-review.md',
  '.opencode/commands/speclevel.md',
];

// The slash command is a pointer, not a verb surface: the verb table belongs to the skill, and a
// second copy in the command file would drift from it. This list is the vocabulary a verb table
// would enumerate; the body may name at most two of the words in one line and, in practice, none.
const VERB_WORDS = [
  'author',
  'execute',
  'review',
  'check',
  'new',
  'status',
  'plan',
  'baseline',
  'claim',
  'done',
  'release',
  'ship',
  'start',
  'context',
  'amend',
];

// The managed block `init` keeps in the project's ignore file, byte for byte.
const IGNORE_BLOCK = [
  '# speclevel: start',
  'specs/*/.run.json',
  'specs/*/.run.jsonl',
  '# speclevel: end',
].join('\n');

function project() {
  return mkdtempSync(path.join(tmpdir(), 'speclevel-init-'));
}

function runInit(dir, args = []) {
  return spawnSync(process.execPath, [CLI, 'init', ...args], { cwd: dir, encoding: 'utf8' });
}

function lines(result) {
  return result.stdout.split('\n').filter((line) => line !== '');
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

test('the first run creates the config, the ignore block and the opencode integration, and no template', () => {
  const dir = project();
  try {
    const result = runInit(dir);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '', 'a clean first run warns about nothing');

    const printed = lines(result);
    assert.deepEqual(
      printed.map((line) => line.split(' ')[0]),
      printed.map(() => 'created'),
      'every planned file is created',
    );
    assert.deepEqual(
      printed.map((line) => line.split(' ').slice(1).join(' ')),
      ['.speclevel/config.json', '.gitignore', 'AGENTS.md', ...OPENCODE_INTEGRATION],
      'one line per planned file, config and ignore block first',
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

    const instructions = readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
    assert.ok(instructions.startsWith(`${MANAGED_START}\n`), 'the managed block opens the new file');
    assert.ok(instructions.endsWith(`${MANAGED_END}\n`), 'the managed block closes the file');
    assert.ok(instructions.includes('.opencode/skills/speclevel/SKILL.md'), 'the block names the skill');
    assert.ok(instructions.includes('speclevel check'), 'the block names the check command');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--templates writes the project copy of the eight artifacts, byte for byte', () => {
  const dir = project();
  try {
    const result = runInit(dir, ['--templates']);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');

    const printed = lines(result).map((line) => line.split(' ').slice(1).join(' '));
    assert.deepEqual(
      printed,
      ['.speclevel/config.json', '.gitignore', ...TEMPLATES, 'AGENTS.md', ...OPENCODE_INTEGRATION],
      'the opt-in plans the project copy between the ignore block and the integration',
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
      'the template directory holds exactly the eight artifacts: the base seven and the light brief',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a second run reports every file unchanged and rewrites none', () => {
  const dir = project();
  try {
    assert.equal(runInit(dir).status, 0);
    const ignore = readFileSync(path.join(dir, '.gitignore'));
    const before = age(dir);

    const second = runInit(dir);
    assert.equal(second.status, 0);
    assert.equal(second.stderr, '');
    const printed = lines(second);
    assert.equal(printed.length, before.size, 'one line per file');
    for (const line of printed) {
      assert.match(line, /^unchanged \S+$/, `a stable tree reports ${line}`);
    }
    assert.deepEqual(snapshot(dir), before, 'every file keeps its bytes and its modification time');
    assert.deepEqual(readFileSync(path.join(dir, '.gitignore')), ignore, 'the ignore file is byte-identical');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the ignore block preserves foreign entries and is replaced in place, never appended twice', () => {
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
});

test('an unpaired start marker is refused and the ignore file keeps its bytes', () => {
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
});

test('an end marker alone is refused and nothing is written', () => {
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
});

test('two complete blocks are refused rather than silently merged', () => {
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
});

test('a CRLF ignore file receives a CRLF block and a second run is byte-identical', () => {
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
});

test('an ignore file without a trailing newline receives a blank-line-separated block, once', () => {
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
});

test('a line that only mentions the marker text is not a marker', () => {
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
});

test('a hand-edited file is skipped without --force and replaced with it', () => {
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
      if (line !== 'replaced specs/_template/intent.md') {
        assert.match(line, /^unchanged \S+$/, `${line} is untouched`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--dry-run prints the plan, including the ignore block, and leaves the project empty', () => {
  const dir = project();
  try {
    const dry = runInit(dir, ['--dry-run']);
    assert.equal(dry.status, 0);
    assert.equal(dry.stderr, '');
    const printed = lines(dry);
    assert.ok(printed.length > 0);
    for (const line of printed) {
      assert.match(line, /^plan: created \S+$/, `the plan line is ${line}`);
    }
    assert.ok(printed.includes('plan: created .gitignore'), 'the ignore block is part of the plan');
    assert.deepEqual(readdirSync(dir), [], 'a dry run writes nothing at all');

    assert.equal(runInit(dir).status, 0, 'the planned run still finds every target absent');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--dry-run leaves an existing ignore file byte-identical', () => {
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
});

test('--agent=claude installs the claude convention and writes CLAUDE.md', () => {
  const dir = project();
  try {
    const result = runInit(dir, ['--agent=claude']);
    assert.equal(result.status, 0);

    assert.deepEqual(config(dir), { version: 1, specsDir: 'specs', agents: ['claude'] });
    for (const relative of [
      '.claude/skills/speclevel/SKILL.md',
      '.claude/skills/speclevel-format/SKILL.md',
      '.claude/skills/speclevel-author/SKILL.md',
      '.claude/skills/speclevel-grill/SKILL.md',
      '.claude/skills/speclevel-execute/SKILL.md',
      '.claude/skills/speclevel-review/SKILL.md',
      '.claude/agents/speclevel-review.md',
    ]) {
      assert.ok(existsSync(path.join(dir, ...relative.split('/'))), `${relative} exists`);
    }
    const instructions = readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');
    assert.ok(instructions.includes('.claude/skills/speclevel/SKILL.md'));
    assert.equal(existsSync(path.join(dir, 'AGENTS.md')), false, 'no other convention is installed');
    assert.equal(existsSync(path.join(dir, '.opencode')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--agent=none writes the workspace and no agent file at all', () => {
  const dir = project();
  try {
    const result = runInit(dir, ['--agent=none']);
    assert.equal(result.status, 0);

    assert.deepEqual(config(dir), { version: 1, specsDir: 'specs', agents: [] });
    assert.equal(existsSync(path.join(dir, 'specs')), false, 'the template set is not copied');
    assert.equal(readFileSync(path.join(dir, '.gitignore'), 'utf8'), `${IGNORE_BLOCK}\n`);
    assert.equal(existsSync(path.join(dir, 'AGENTS.md')), false);
    assert.equal(existsSync(path.join(dir, '.opencode')), false);
    for (const line of lines(result)) {
      assert.equal(line.includes('.opencode'), false, `${line} installs no agent file`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('auto follows the one agent directory that exists', () => {
  const dir = project();
  try {
    mkdirSync(path.join(dir, '.claude'));
    const result = runInit(dir);
    assert.equal(result.status, 0);

    assert.deepEqual(config(dir).agents, ['claude']);
    assert.ok(existsSync(path.join(dir, '.claude', 'skills', 'speclevel', 'SKILL.md')));
    assert.equal(existsSync(path.join(dir, 'AGENTS.md')), false, 'opencode is not added beside claude');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--agent=all plans the shared AGENTS.md once, for the first convention', () => {
  const dir = project();
  try {
    const result = runInit(dir, ['--agent=all']);
    assert.equal(result.status, 0);

    assert.deepEqual(config(dir).agents, ['opencode', 'claude', 'codex']);
    const paths = lines(result).map((line) => line.split(' ').slice(1).join(' '));
    assert.equal(new Set(paths).size, paths.length, 'no path is planned twice');
    assert.equal(paths.filter((relative) => relative === 'AGENTS.md').length, 1);

    const instructions = readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
    assert.equal(instructions.split(MANAGED_START).length - 1, 1, 'one managed block');
    assert.ok(instructions.includes('.opencode/skills/speclevel/SKILL.md'), 'the first convention owns the file');
    assert.ok(readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8').includes('.claude/skills/speclevel/SKILL.md'));
    assert.ok(existsSync(path.join(dir, '.codex', 'skills', 'speclevel-review', 'SKILL.md')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--json prints one result object carrying the same plan', () => {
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
      ['.speclevel/config.json', '.gitignore', 'AGENTS.md', ...OPENCODE_INTEGRATION],
    );
    for (const action of payload.actions) {
      assert.equal(action.status, 'created');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an invalid existing config is E_CONFIG and nothing is written', () => {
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
});

test('an unknown --agent value and a stray positional are usage errors', () => {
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
});

// The normalisation is the fix itself, so it is asserted on its own: the sweep left every asset of
// this repository LF, and a suite that only read the working tree stayed green with the
// normalisation deleted. These two never trust the tree's bytes — a literal and a temp CRLF file.
test('withLf turns CRLF into LF and leaves an LF text unchanged', () => {
  assert.equal(withLf('a\r\nb\r\n'), 'a\nb\n');
  assert.equal(withLf('a\nb\n'), 'a\nb\n');
});

test('an asset read from a CRLF file yields LF content', () => {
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
});

// Every convention receives the same two guarantees for the files `init` installs from the package:
// no skill file carries a carriage return, and every skill opens with a closed frontmatter block
// that names it. The project's own files are not normalised — the CRLF case below covers that.
test('init writes LF skill files that name themselves for every convention', () => {
  for (const id of ['opencode', 'claude', 'codex']) {
    const dir = project();
    try {
      const result = runInit(dir, [`--agent=${id}`]);
      assert.equal(result.status, 0, result.stderr);
      const written = lines(result).map((line) => line.split(' ').slice(1).join(' '));
      assert.ok(written.length > 0, `${id} writes files`);

      const skills = written.filter((relative) => relative.endsWith('/SKILL.md'));
      assert.equal(skills.length, 6, `${id} installs the entry and the five internal skills`);
      for (const relative of skills) {
        const text = readFileSync(path.join(dir, ...relative.split('/')), 'utf8');
        assert.equal(text.includes('\r'), false, `${id}: ${relative} carries a carriage return`);
        assert.match(text, /^---\n(?:[^\n]*\n)*?---\n\n# /, `${id}: ${relative} opens with a closed block`);
        assert.match(text, /^name: \S+$/m, `${id}: ${relative} names the skill`);
        assert.match(text, /^description: \S+/m, `${id}: ${relative} describes the skill`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

// The bare-named copies left the tree, so the two installed skills are read from the namespaced
// internal assets. Equality of the bytes is what proves the source: a read that still pointed at a
// removed path would throw, and a read of a second copy would drift from the asset the tests own.
test('the installed execute and review skills are the namespaced internal assets, byte for byte', () => {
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
});

// The instruction file belongs to the project, not to the package: an existing `AGENTS.md` written
// in CRLF keeps every byte outside the managed block — carriage returns included — and only the
// block region may change. Normalising the whole file would rewrite bytes the user owns, and the
// repair branch must not mistake "the same text in CRLF" for the defect it repairs.
test('an existing CRLF instruction file keeps its own bytes outside the managed block', () => {
  const dir = project();
  try {
    assert.equal(runInit(dir, ['--agent=opencode']).status, 0);
    const file = path.join(dir, 'AGENTS.md');
    const planned = readFileSync(file, 'utf8');
    const userText = '# House rules\r\n\r\nBe brief.\r\n\r\n';
    const crlf = () => `${userText}${planned.replaceAll('\n', '\r\n')}`;

    // A CRLF copy of exactly the planned text: the block is already right, so nothing may be
    // rewritten — and in particular the file must not be "repaired" into LF bytes.
    writeFileSync(file, crlf());
    const unchanged = runInit(dir, ['--agent=opencode']);
    assert.equal(unchanged.status, 0, unchanged.stderr);
    assert.ok(lines(unchanged).includes('unchanged AGENTS.md'), 'CRLF text with the right block is left alone');
    assert.equal(readFileSync(file, 'utf8'), crlf());

    // A stale block inside a CRLF file: without --force the user's file is skipped, with --force
    // only the block region is replaced and every byte around it — and every CRLF — survives.
    writeFileSync(file, crlf().replace('.opencode/skills/speclevel/SKILL.md', '.opencode/skills/spec-level/SKILL.md'));
    const forced = runInit(dir, ['--agent=opencode', '--force']);
    assert.equal(forced.status, 0, forced.stderr);
    assert.ok(lines(forced).includes('replaced AGENTS.md'), 'the block is replaced in place');
    assert.equal(readFileSync(file, 'utf8'), crlf(), 'only the block region changed');
    assert.equal(readFileSync(file, 'utf8').replaceAll('\r\n', '').includes('\n'), false, 'the file stays CRLF');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The release that shipped carriage returns left projects whose installed skill holds the planned
// text with CRLF and nothing else: a plain run repairs that, while every other difference still
// waits for --force.
test('a skill that differs only in line endings is repaired without --force', () => {
  const dir = project();
  try {
    assert.equal(runInit(dir).status, 0);
    const skill = path.join(dir, '.opencode', 'skills', 'speclevel-execute', 'SKILL.md');
    const planned = readFileSync(skill, 'utf8');
    writeFileSync(skill, planned.replace(/\n/g, '\r\n'));

    const repaired = runInit(dir);
    assert.equal(repaired.status, 0);
    assert.equal(repaired.stderr, '', 'a repair is not a warning');
    assert.ok(lines(repaired).includes('replaced .opencode/skills/speclevel-execute/SKILL.md'));
    assert.equal(readFileSync(skill, 'utf8'), planned, 'the file is back to the planned LF text');

    appendFileSync(skill, 'hand edit\n');
    const skipped = runInit(dir);
    assert.equal(skipped.status, 0, 'a skipped file is a warning, not a fault');
    assert.ok(lines(skipped).includes('skipped .opencode/skills/speclevel-execute/SKILL.md'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The TUI lists only `.opencode/commands/*.md` in its slash palette, so `init` writes one thin
// pointer there. The body is a pointer to the skill, never a second verb table: the data-driven
// command of the later unit replaces this file, and two copies of the verbs would drift apart.
function commandBody(text) {
  const close = text.indexOf('\n---', 4);
  assert.ok(close > 4, 'the command file closes its frontmatter block');
  return text.slice(close + 4);
}

test('a fresh init writes the opencode slash command pointer, LF, pointing at the skill', () => {
  const dir = project();
  try {
    const result = runInit(dir);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(
      lines(result).includes('created .opencode/commands/speclevel.md'),
      'the pointer is part of the plan',
    );

    const bytes = readFileSync(path.join(dir, '.opencode', 'commands', 'speclevel.md'));
    assert.equal(bytes.includes(0x0d), false, 'the command file carries no carriage return');
    const text = bytes.toString('utf8');
    assert.ok(text.startsWith('---\n'), 'the file opens with a frontmatter block');
    assert.match(text, /^description: Use a speclevel verb/m, 'the palette shows a description');
    assert.ok(text.includes('$ARGUMENTS'), 'the body names the argument placeholder');
    assert.ok(text.includes('`speclevel`'), 'the body names the skill');

    const body = commandBody(text);
    assert.ok(body.includes('skill tool'), 'the body tells the agent to load the skill');
    for (const line of body.split('\n')) {
      const named = VERB_WORDS.filter((verb) => line.includes(verb));
      assert.ok(named.length <= 2, `the body line enumerates verbs: ${line}`);
    }
    assert.equal(body.includes('|'), false, 'the body carries no table');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--agent=claude writes the claude slash command and no opencode one', () => {
  const dir = project();
  try {
    const result = runInit(dir, ['--agent=claude']);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(lines(result).includes('created .claude/commands/speclevel.md'));

    const text = readFileSync(path.join(dir, '.claude', 'commands', 'speclevel.md'), 'utf8');
    assert.equal(text.includes('\r'), false, 'the command file is LF');
    assert.match(text, /^description: Use a speclevel verb/m);
    assert.ok(commandBody(text).includes('`speclevel`'), 'the body names the skill');
    assert.equal(existsSync(path.join(dir, '.opencode')), false, 'no other convention is installed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a hand-edited command file is skipped without --force and replaced with it', () => {
  const dir = project();
  try {
    assert.equal(runInit(dir).status, 0);
    const target = path.join(dir, '.opencode', 'commands', 'speclevel.md');
    const planned = readFileSync(target);
    writeFileSync(target, 'hand edit\n');

    const skipped = runInit(dir);
    assert.equal(skipped.status, 0, 'a skipped file is a warning, not a fault');
    assert.ok(lines(skipped).includes('skipped .opencode/commands/speclevel.md'));
    assert.match(skipped.stderr, /^warn: \.opencode\/commands\/speclevel\.md differs; /);
    assert.equal(readFileSync(target, 'utf8'), 'hand edit\n', 'the hand edit survives without --force');

    const forced = runInit(dir, ['--force']);
    assert.equal(forced.status, 0, forced.stderr);
    assert.ok(lines(forced).includes('replaced .opencode/commands/speclevel.md'));
    assert.deepEqual(readFileSync(target), planned, 'the bundled pointer is back, byte for byte');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--agent=codex writes no command file and prints the invocation form', () => {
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
      result.stderr,
      /^note: codex has no slash commands; ask the agent to use the `speclevel` skill, e\.g\. "use the speclevel skill to author a specification"\.$/m,
      'the invocation form is explained instead',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
