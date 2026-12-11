// Agent conventions, the managed instruction block and the agent-facing assets the installer ships:
// the last group judges the package's own files, so it moves between the two suites only as one
// block and never through the CRLF normaliser above.
//
// The body assertions the three per-convention copies used to carry - the artifact set, the marker
// rows, the wave graph and the fourteen command forms - moved with the text into
// `test/skills-internal.test.js` over the one internal format skill. This file keeps what is left to
// the installer: the convention rows, the block, and the agent asset it installs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AGENTS,
  LEGACY_END,
  LEGACY_START,
  MANAGED_END,
  MANAGED_START,
  MISSING_COMMAND_LINE,
  byId,
  conventionsOf,
  managedBlock,
  resolveConventions,
  upsertManagedBlock,
} from '../src/agents/conventions.js';
import { CliError } from '../src/exit.js';

const ROOT = new URL('../', import.meta.url);

// core.autocrlf=true on Windows: the index keeps LF and the checkout keeps CRLF, so a checked-out
// asset must be normalised before its lines are asserted.
function readAsset(relativePath) {
  return readFileSync(new URL(relativePath, ROOT), 'utf8').replace(/\r\n/g, '\n');
}

const CONVENTION_IDS = ['opencode', 'claude', 'codex'];

// A fake existence probe: the module never touches the disk, so the caller decides what exists.
const nothing = () => false;
const onlyClaude = (relativePath) => relativePath === '.claude';
const everyDirectory = (relativePath) => CONVENTION_IDS.some((id) => relativePath === `.${id}`);

test('AGENTS holds one row per convention, in order, with every path and both instruction files', () => {
  assert.equal(Object.isFrozen(AGENTS), true);
  assert.deepEqual(
    AGENTS.map((row) => row.id),
    CONVENTION_IDS,
  );
  assert.deepEqual(byId('opencode'), {
    id: 'opencode',
    instructionsFiles: ['AGENTS.md', 'CLAUDE.md'],
    skillsDir: '.opencode/skills',
    agentsDir: '.opencode/agents',
    commandsDir: '.opencode/commands',
  });
  assert.deepEqual(byId('claude'), {
    id: 'claude',
    instructionsFiles: ['AGENTS.md', 'CLAUDE.md'],
    skillsDir: '.claude/skills',
    agentsDir: '.claude/agents',
    commandsDir: '.claude/commands',
  });
  assert.deepEqual(byId('codex'), {
    id: 'codex',
    instructionsFiles: ['AGENTS.md', 'CLAUDE.md'],
    skillsDir: '.codex/skills',
    agentsDir: '.codex/agents',
    commandsDir: null,
  });
  assert.equal(byId('emacs'), null);
});

// The block is one per project, so every convention writes the same two files: the agent may be any
// of the three, and a rule that depended on a detected directory would be lost with the directory.
test('every convention writes both instruction files', () => {
  for (const row of AGENTS) {
    assert.deepEqual(row.instructionsFiles, ['AGENTS.md', 'CLAUDE.md'], `${row.id} writes both files`);
  }
});

test('auto with no agent directory installs only the opencode convention', () => {
  const rows = resolveConventions({ requested: 'auto', rootExists: nothing });
  assert.deepEqual(
    rows.map((row) => row.id),
    ['opencode'],
  );
});

test('auto with only .claude installs the claude convention', () => {
  const asked = [];
  const rootExists = (relativePath) => {
    asked.push(relativePath);
    return onlyClaude(relativePath);
  };
  const rows = resolveConventions({ requested: 'auto', rootExists });
  assert.deepEqual(
    rows.map((row) => row.id),
    ['claude'],
  );
  assert.deepEqual(asked, ['.opencode', '.claude', '.codex']);
});

test('auto with every agent directory installs all three', () => {
  const rows = resolveConventions({ requested: 'auto', rootExists: everyDirectory });
  assert.deepEqual(
    rows.map((row) => row.id),
    CONVENTION_IDS,
  );
});

test('an explicit id and all are the only other non-empty answers, and none is empty', () => {
  assert.deepEqual(
    resolveConventions({ requested: 'codex', rootExists: nothing }).map((row) => row.id),
    ['codex'],
  );
  assert.deepEqual(
    resolveConventions({ requested: 'all', rootExists: nothing }).map((row) => row.id),
    CONVENTION_IDS,
  );
  assert.deepEqual(resolveConventions({ requested: 'none' }), []);
});

// The config records which conventions were installed, and `update` reinstalls exactly those: an id
// this release does not know is dropped rather than guessed at.
test('the conventions a config names are read back by id, unknown ids dropped', () => {
  assert.deepEqual(
    conventionsOf(['claude', 'emacs', 'claude']).map((row) => row.id),
    ['claude'],
  );
  assert.deepEqual(conventionsOf([]), []);
  assert.deepEqual(conventionsOf(undefined), []);
});

test('an unknown convention id is a usage error', () => {
  const isUsageError = (error) => {
    assert.ok(error instanceof CliError, 'a usage fault is a CliError');
    assert.equal(error.code, 'E_USAGE');
    assert.equal(error.exit, 2);
    return true;
  };
  assert.throws(() => resolveConventions({ requested: 'emacs', rootExists: nothing }), isUsageError);
  assert.throws(() => managedBlock('emacs'), isUsageError);
});

test('the managed block points at that convention skill, at check and at the verbs', () => {
  for (const id of CONVENTION_IDS) {
    const block = managedBlock(id);
    assert.ok(block.includes(`${byId(id).skillsDir}/speclevel/SKILL.md`), `${id} names its skill path`);
    assert.ok(block.includes('speclevel check'), `${id} names the check command`);
    assert.ok(block.includes('[M]'), `${id} names the manual marker`);
    assert.ok(block.includes('never loaded without a verb naming them'), `${id} hides the internal skills`);
    assert.ok(block.includes('by hand is not allowed'), `${id} refuses hand-written specification files`);
    assert.equal(block.includes(MANAGED_START), false, 'the block carries no markers of its own');
    assert.equal(block.includes(MANAGED_END), false, 'the block carries no markers of its own');
  }
  const opencode = managedBlock('opencode');
  const codex = managedBlock('codex');
  assert.equal(
    opencode.replaceAll('.opencode', ''),
    codex.replaceAll('.codex', ''),
    'the three blocks differ only by the skill path',
  );
});

// The last line is a fact about the machine, so it appears and disappears with the fact rather than
// being written once.
test('the install line is the block\'s last line, and only while the command is missing', () => {
  const present = managedBlock('opencode', { commandMissing: false });
  const missing = managedBlock('opencode', { commandMissing: true });
  assert.equal(present.includes('npm i -g speclevel'), false, 'an installed command needs no advice');
  assert.ok(missing.endsWith(MISSING_COMMAND_LINE), 'the missing command adds the last line');
});

test('a text without a managed block receives one after a blank line', () => {
  const block = '## Specifications\n\nRun `speclevel check`.';
  const source = '# Project\n\nKeep every byte of this line.';
  const result = upsertManagedBlock(source, block);

  assert.ok(result.startsWith(`${source}\n\n${MANAGED_START}\n`), 'the source is preserved and separated');
  assert.ok(result.includes(block), 'the block body is written verbatim');
  assert.ok(result.endsWith(`${MANAGED_END}\n`), 'the closing marker stands on its own line and ends the text');
});

test('upserting the same block twice leaves the text unchanged', () => {
  const block = managedBlock('opencode');
  const once = upsertManagedBlock('Intro line.\n', block);
  const twice = upsertManagedBlock(once, block);
  assert.equal(twice, once);
});

test('a stale block is replaced and every byte outside it is preserved', () => {
  const before = 'Leading paragraph.\n';
  const after = '\nTrailing paragraph, untouched.\n';
  const stale = [before, MANAGED_START, 'stale instruction', MANAGED_END, after].join('');
  const result = upsertManagedBlock(stale, '## Fresh');
  assert.equal(result, [before, MANAGED_START, '\n## Fresh\n', MANAGED_END, after].join(''));
  assert.equal(result.includes('stale instruction'), false);
});

test('an empty text becomes the block alone', () => {
  const result = upsertManagedBlock('', 'body');
  assert.equal(result, `${MANAGED_START}\nbody\n${MANAGED_END}\n`);
});

// A project the base release set up carries its own pair. It ends the run with one block and this
// tool's markers, and nothing outside the old region changes.
test('a block the base release wrote is replaced in place and its markers rewritten', () => {
  const before = '# House rules\n\nBe brief.\n\n';
  const after = '\n## Later section\n\nKept.\n';
  const legacy = [before, LEGACY_START, '## Specifications with speclevel', '', 'old advice', LEGACY_END, after].join('\n');
  const result = upsertManagedBlock(legacy, managedBlock('opencode'));

  assert.equal(result.startsWith(before), true, 'every byte before the block survives');
  assert.equal(result.endsWith(after), true, 'every byte after the block survives');
  assert.equal(result.includes(LEGACY_START), false, 'the old marker is gone');
  assert.equal(result.includes(LEGACY_END), false, 'the old end marker is gone');
  assert.equal(result.split(MANAGED_START).length - 1, 1, 'exactly one block remains');
  assert.equal(result.includes('old advice'), false, 'the old body is gone');
});

// A file that carries both pairs - a block written by this tool and a stale one it did not touch -
// is the same edit applied twice: the second run leaves one block.
test('a file carrying both pairs ends with exactly one block', () => {
  const block = managedBlock('opencode');
  const twice = [
    LEGACY_START,
    'old advice',
    LEGACY_END,
    '',
    MANAGED_START,
    block,
    MANAGED_END,
    '',
  ].join('\n');
  const result = upsertManagedBlock(twice, block);
  assert.equal(result.split(MANAGED_START).length - 1, 1, 'one block of this tool remains');
  assert.equal(result.includes(LEGACY_START), false, 'the stale pair is gone');
  assert.equal(result.includes('old advice'), false, 'the stale body is gone');
});

test('the reviewing agent declares itself and stays read-only', () => {
  const text = readAsset('assets/agents/review.md');
  const lines = text.split('\n');

  assert.equal(lines[0], '---', 'the asset opens on a frontmatter fence');
  const close = lines.indexOf('---', 1);
  assert.ok(close > 1, 'the block closes on its own line');
  const fields = new Map(
    lines
      .slice(1, close)
      .map((line) => /^([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(line))
      .filter((match) => match !== null)
      .map((match) => [match[1], match[2].trim()]),
  );
  assert.equal(fields.get('name'), 'speclevel-review', 'the agent names itself');
  assert.ok((fields.get('description') ?? '').length > 0, 'the agent describes itself');
  assert.equal(fields.get('mode'), 'subagent', 'the profile is a subagent and never a session primary');
  assert.match(text, /^# /m, 'the instruction carries a heading');

  assert.doesNotMatch(text, /\bwrite\b/i, 'the instruction never asks for a writing step');
  assert.ok(text.includes('may not edit any file'), 'the first paragraph refuses every edit');
  assert.ok(text.includes('speclevel check --json'), 'the first step is the mechanical check');
  assert.ok(text.includes('check: <n> tasks, <c> critical'), 'the counter line is spelled out');
  assert.ok(text.includes('pass per artifact'), 'there is one pass per artifact');
  assert.ok(text.includes('file:line'), 'every blocker is cited by line');
  for (const verdict of ['APPROVED', 'CHANGES REQUESTED', 'BLOCKED']) {
    assert.ok(text.includes(verdict), `the instruction names the ${verdict} verdict`);
  }
  assert.equal(/[\u0400-\u04FF]/.test(text), false, 'the instruction is English');
});

// The entry is one asset, installed for every convention: three shipped copies were three sources of
// one text, so they leave the tree in the commit that installs the entry in their place.
test('the per-convention copies of the entry are gone', () => {
  const root = fileURLToPath(new URL('../assets/skills/', import.meta.url));
  for (const id of CONVENTION_IDS) {
    assert.equal(
      existsSync(path.join(root, id, 'speclevel')),
      false,
      `assets/skills/${id}/speclevel must not survive as a second entry`,
    );
  }
  assert.ok(existsSync(path.join(root, 'entry', 'SKILL.md')), 'the one entry it is installed from exists');
});

// The shipped text assets, judged against the bytes the package carries. These read the file bytes
// raw — never through the normaliser above — because a carriage return in the tree is exactly the
// defect they must report, and a normalised read would hide it.
const PACKAGE_ROOT = fileURLToPath(ROOT);
const ASSETS = path.join(PACKAGE_ROOT, 'assets');
const SKILL_ROOT = path.join(ASSETS, 'skills');

function readBytes(filePath) {
  return readFileSync(filePath);
}

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(full));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files.sort();
}

function relativeToPackage(file) {
  return path.relative(PACKAGE_ROOT, file).split(path.sep).join('/');
}

// `.md` is the text set of the package: the logos are vector assets, not text a command writes.
function textAssets() {
  return walk(ASSETS).filter((file) => file.endsWith('.md'));
}

// Every skill source the package installs: the one-file entry and one directory per internal skill.
// A skill is identified by its frontmatter block, so a missing or unclosed block is a skill the
// runtime ignores whatever its text says.
function skillAssets() {
  return walk(SKILL_ROOT).filter((file) => {
    const inside = path.relative(SKILL_ROOT, file).split(path.sep).join('/');
    return path.basename(file) === 'SKILL.md' || !inside.includes('/');
  });
}

function frontmatterOf(text) {
  const lines = text.split('\n');
  assert.equal(lines[0], '---', 'the block must open on the first line');
  const close = lines.indexOf('---', 1);
  assert.ok(close > 1, 'the block must close on its own line');
  const fields = new Map();
  for (const line of lines.slice(1, close)) {
    const match = line.match(/^([A-Za-z][\w-]*):[ \t]*(.*)$/);
    if (match) {
      fields.set(match[1], match[2].trim());
    }
  }
  return { close, fields };
}

test('every shipped text asset carries no carriage return', () => {
  const files = textAssets();
  assert.ok(files.length > 20, `the walk read ${files.length} text assets`);
  const offenders = files.filter((file) => readBytes(file).includes(0x0d));
  assert.deepEqual(offenders.map(relativeToPackage), [], 'every asset is LF');
});

test('every skill asset opens with a named, described and closed frontmatter block', () => {
  const files = skillAssets();
  assert.ok(files.length >= 6, `the walk read ${files.length} skill assets`);
  for (const file of files) {
    const text = readBytes(file).toString('utf8');
    const { close, fields } = frontmatterOf(text);
    assert.ok((fields.get('name') ?? '').length > 0, `${relativeToPackage(file)} names the skill`);
    assert.ok((fields.get('description') ?? '').length > 0, `${relativeToPackage(file)} describes the skill`);
    const heading = text
      .split('\n')
      .findIndex((line, index) => index > close && /^#{1,6} /.test(line));
    assert.ok(heading !== -1, `${relativeToPackage(file)} carries a heading`);
    assert.ok(close < heading, `${relativeToPackage(file)} closes the block before its first heading`);
  }
});
