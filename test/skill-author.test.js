// Text-only proof of the authoring skill: the loop as a rule, the block-to-subset table, the red
// subset that stops the next block, the template and placeholder starting point, the derived-count
// rule, one worked sequence and the rationalization table. The skill is an asset, not code, so this
// test reads it as text and executes nothing it documents.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL = path.join(ROOT, 'assets', 'skills', 'author-spec.md');
const CONTRACT = path.join(ROOT, 'specs', 'speclevel-mvp', 'contracts', 'principles.md');
const SUBSETS = ['intent', 'contracts', 'tasks', 'graph', 'grill'];
const MARKERS = ['NEEDS CLARIFICATION', 'TBD', 'TODO', 'FIXME', '???'];
// A typed count of a list is exactly what the derived-count rule forbids; the skill states the rule
// and must not break it in its own prose.
const COUNT_OF_LIST =
  /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(tasks?|waves?|contracts?|principles?)\b/i;

/** Read an asset as text with one normalised line ending, so a CRLF checkout reads like an LF one. */
function read(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so the boundary test skips with the missing path instead of failing the suite.
const CONTRACT_LIVE = (() => {
  try {
    return { text: read(CONTRACT), missing: null };
  } catch {
    return {
      text: null,
      missing: 'the live specification is absent: specs/speclevel-mvp/contracts/principles.md',
    };
  }
})();

const skill = (() => {
  assert.ok(existsSync(SKILL), 'assets/skills/author-spec.md must exist');
  return read(SKILL);
})();

/** The body lines of one level-two section, heading excluded. */
function section(text, heading) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  assert.notEqual(start, -1, `the skill carries the section "${heading}"`);
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break;
    body.push(line);
  }
  return body;
}

function tableRows(text, heading) {
  return section(text, heading)
    .filter((line) => line.startsWith('|'))
    .slice(2)
    .filter((line) => line.trim() !== '');
}

/** The contents of every fenced block, fence excluded. */
function fencedBlocks(text) {
  return [...text.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map((match) => match[1]);
}

function forbiddenNames() {
  const contract = CONTRACT_LIVE.text;
  const block = contract
    .slice(contract.indexOf('### Forbidden names, as data'))
    .match(/```[a-z]*\r?\n([\s\S]*?)```/);
  assert.ok(block, 'the principles contract must carry the closed list in a fenced block');
  return block[1].split('\n').map((line) => line.trim()).filter(Boolean);
}

function wholeWord(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu');
}

test('the skill exists, names itself and is long enough to be a skill', () => {
  assert.ok(skill.length > 1800, `the skill is ${skill.length} characters`);
  assert.match(skill, /^---\nname: speclevel-author\ndescription: .+\n---\n/);
  assert.match(skill, /^# Author a specification$/m);
});

test('the loop is stated as a rule: one block, its subset, a fix, the next block', () => {
  assert.match(skill, /Write a block, run its `check --only`, fix, then the next block/);
  assert.match(skill, /never drafts a whole\s+specification and validates afterwards/);
});

test('the block-to-subset table matches every block with its own checker', () => {
  const rows = tableRows(skill, '## The block-to-subset table');
  for (const subset of SUBSETS) {
    assert.ok(skill.includes(`--only=${subset}`), `the skill names --only=${subset}`);
    assert.ok(
      rows.some((row) => row.includes(`--only=${subset}`)),
      `the table maps a block to --only=${subset}`,
    );
  }
  assert.ok(skill.includes('--file <path>'), 'a single artifact is checked with --file <path>');
  assert.ok(
    rows.some((row) => row.includes('--file <path>')),
    'the table carries the --file row',
  );
});

test('a red subset stops the next block and a gate finding is a skipped loop', () => {
  assert.match(skill, /A block may not start while the previous subset is red/);
  assert.match(skill, /mechanical finding at the\s+whole-spec gate means the loop was skipped/);
});

test('the starting point is the template set and every placeholder marker must be replaced', () => {
  assert.ok(skill.includes('specs/_template/'), 'the skill starts from the template set');
  for (const marker of MARKERS) {
    assert.ok(skill.includes(marker), `the placeholder list carries ${marker}`);
  }
  assert.match(skill, /Every field the author must decide carries a placeholder marker/);
});

test('the derived-count rule is stated and a disagreement is DERIVED_MISMATCH', () => {
  assert.ok(skill.includes('DERIVED_MISMATCH'), 'the skill names the code');
  assert.match(skill, /A number that describes a list is never typed by hand/);
  assert.match(skill, /stated total that disagrees with the counted one/);
});

test('one worked sequence shows the loop in five to eight commands', () => {
  const block = fencedBlocks(skill).find((fence) => fence.includes('store-admin'));
  assert.ok(block, 'the skill carries a fenced example for store-admin');
  const commands = block
    .split('\n')
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter((line) => line.startsWith('speclevel '));
  assert.ok(
    commands.length >= 5 && commands.length <= 8,
    `the sequence has ${commands.length} commands`,
  );
  assert.equal(commands[0], 'speclevel new store-admin');
  assert.ok(
    commands.some((command) => command.includes('--only=intent')),
    'the sequence runs a subset, not only the whole spec',
  );
  assert.ok(
    commands.some((command) => command.trim() === 'speclevel check specs/store-admin --all'),
    'the sequence ends with one whole-spec run',
  );
});

test('the rationalization table has four or five rows and the unclear-task rule is carried', () => {
  const rows = tableRows(skill, '## Rationalization table');
  assert.ok(rows.length >= 4 && rows.length <= 5, `the table has ${rows.length} rows`);
  assert.match(skill, /An unclear task is not a task/);
  assert.match(skill, /make it work/);
});

test('the skill keeps its own derived-count rule: no count of tasks, waves or contracts', () => {
  assert.doesNotMatch(skill, COUNT_OF_LIST);
});

test('the skill stays inside the repository boundaries: no Cyrillic, no forbidden name', { skip: CONTRACT_LIVE.missing || false }, () => {
  assert.doesNotMatch(skill, /[\u0400-\u04FF]/u);
  const names = forbiddenNames();
  assert.ok(names.length >= 6, `the closed list read ${names.length} names`);
  for (const name of names) {
    assert.doesNotMatch(skill, wholeWord(name), `the skill names "${name}"`);
  }
});
