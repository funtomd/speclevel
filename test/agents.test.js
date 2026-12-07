// Agent conventions, the managed instruction block and the three agent-facing assets.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  AGENTS,
  MANAGED_END,
  MANAGED_START,
  byId,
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

test('AGENTS holds one row per convention, in order, with all three paths', () => {
  assert.equal(Object.isFrozen(AGENTS), true);
  assert.deepEqual(
    AGENTS.map((row) => row.id),
    CONVENTION_IDS,
  );
  assert.deepEqual(byId('opencode'), {
    id: 'opencode',
    instructionsFile: 'AGENTS.md',
    skillsDir: '.opencode/skills',
    agentsDir: '.opencode/agents',
  });
  assert.deepEqual(byId('claude'), {
    id: 'claude',
    instructionsFile: 'CLAUDE.md',
    skillsDir: '.claude/skills',
    agentsDir: '.claude/agents',
  });
  assert.deepEqual(byId('codex'), {
    id: 'codex',
    instructionsFile: 'AGENTS.md',
    skillsDir: '.codex/skills',
    agentsDir: '.codex/agents',
  });
  assert.equal(byId('emacs'), null);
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

test('the managed block points at that convention skill and at check', () => {
  for (const id of CONVENTION_IDS) {
    const block = managedBlock(id);
    assert.ok(block.includes(`${byId(id).skillsDir}/speclevel/SKILL.md`), `${id} names its skill path`);
    assert.ok(block.includes('speclevel check'), `${id} names the check command`);
    assert.ok(block.includes('[M]'), `${id} names the manual marker`);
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

const COMMAND_FORMS = [
  'speclevel --version',
  'speclevel --help',
  'speclevel init',
  'speclevel new',
  'speclevel check',
  'speclevel status',
  'speclevel start',
  'speclevel ship',
  'speclevel context',
  'speclevel plan',
  'speclevel baseline',
  'speclevel claim',
  'speclevel done',
  'speclevel release',
];

const SKILLS = CONVENTION_IDS.map((id) => `assets/skills/${id}/speclevel/SKILL.md`);

test('each SKILL.md exists and is not empty', () => {
  for (const path of SKILLS) {
    const text = readAsset(path);
    assert.ok(text.trim().length > 0, `${path} is not empty`);
    assert.ok(text.startsWith('---\n'), `${path} opens with frontmatter`);
    assert.match(text, /^name: speclevel$/m);
  }
});

test('each SKILL.md carries the artifact set, the markers, the wave graph and the verification section', () => {
  for (const path of SKILLS) {
    const text = readAsset(path);
    for (const artifact of [
      'intent.md',
      'architecture.md',
      'contracts/<domain>.md',
      'tasks.md',
      'grill.md',
      'review.md',
    ]) {
      assert.ok(text.includes(artifact), `${path} names ${artifact}`);
    }
    for (const marker of ['`[ ]`', '`[~]`', '`[x]`']) {
      assert.ok(text.includes(marker), `${path} names the ${marker} marker`);
    }
    assert.match(
      text,
      /written only by `claim`,\s+`done` and `release`/,
      `${path} names every writer of the evidence file`,
    );
    assert.ok(text.includes('## Task Dependency Graph'), `${path} names the wave graph heading`);
    assert.ok(text.includes('dependsOn') && text.includes('after'), `${path} explains the graph edges`);
    assert.ok(text.includes('## Verification'), `${path} carries the verification section`);
  }
});

test('each SKILL.md keeps the manual marker a title prefix, never a checkbox', () => {
  for (const path of SKILLS) {
    const text = readAsset(path);
    assert.equal(/\|\s*`\[M\]`\s*\|/.test(text), false, `${path} lists no [M] marker row`);
    assert.ok(text.includes('- [ ] 7. [M] Title'), `${path} shows the manual task line literally`);
    assert.ok(
      text.includes('`[M]` starts the title, never the checkbox'),
      `${path} says [M] starts the title`,
    );
  }
});

test('each SKILL.md names every command form and stays English', () => {
  for (const path of SKILLS) {
    const text = readAsset(path);
    for (const form of COMMAND_FORMS) {
      assert.ok(text.includes(form), `${path} must name ${form}`);
    }
    assert.ok(text.includes('--json'), `${path} names the machine-readable flag`);
    assert.equal(/[\u0400-\u04FF]/.test(text), false, `${path} carries no Cyrillic`);
  }
});

test('the three skill bodies are the same content', () => {
  const bodies = SKILLS.map((path) => {
    const text = readAsset(path);
    const end = text.indexOf('\n---', 3);
    return text.slice(end + 4);
  });
  assert.equal(bodies[1], bodies[0]);
  assert.equal(bodies[2], bodies[0]);
});

test('the reviewing instruction is read-only and ends with one verdict line', () => {
  const text = readAsset('assets/agents/review.md');

  assert.ok(text.startsWith('#'), 'the instruction opens with a heading');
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
