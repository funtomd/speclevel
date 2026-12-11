// Text-only proof of the review skill: the five steps in order, every printed line the contract
// fixes, the round grammar shared with the two real rounds, the verdict vocabulary, the
// rationalization table and the read-only limits. The skill is an asset, not code, so this test
// reads it as text and exercises nothing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL = path.join(ROOT, 'assets', 'skills', 'internal', 'speclevel-review', 'SKILL.md');
const REAL_REVIEW = path.join(ROOT, 'specs', 'speclevel-mvp', 'review.md');
const PRINCIPLES = path.join(ROOT, 'specs', 'speclevel-mvp', 'contracts', 'principles.md');
const HEADING_SHAPE = '## Round <n> — <date> — <agent> on <model>';
const RETURN_SHAPE = '<VERDICT> · <n> blockers · specs/<name>/review.md';

/** Read an asset as text with one normalised line ending, so a CRLF checkout reads the same as an LF one. */
function read(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so a test that reads the living review or contract skips with the missing path instead of failing.
function liveSpec(file, label) {
  try {
    return { text: read(file), missing: null };
  } catch {
    return { text: null, missing: `the live specification is absent: ${label}` };
  }
}

const REAL_REVIEW_LIVE = liveSpec(REAL_REVIEW, 'specs/speclevel-mvp/review.md');
const PRINCIPLES_LIVE = liveSpec(PRINCIPLES, 'specs/speclevel-mvp/contracts/principles.md');

const skill = (() => {
  assert.ok(existsSync(SKILL), 'assets/skills/internal/speclevel-review/SKILL.md must exist');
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

function forbiddenNames() {
  const contract = PRINCIPLES_LIVE.text;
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

test('the skill exists, carries a name, a description and the internal flag, and is long enough to be a skill', () => {
  assert.ok(skill.length > 2000, `the skill is ${skill.length} characters`);
  assert.match(skill, /^---\nname: speclevel-review\ndescription: .+\ninvocation: internal\n---\n/);
  assert.match(skill, /^# Review a specification$/m);
});
test('the five steps appear as headings in contract order', () => {
  const positions = ['## Step 1', '## Step 2', '## Step 3', '## Step 4', '## Step 5'].map((step) =>
    skill.indexOf(step),
  );
  assert.ok(positions.every((position) => position !== -1), 'every step heading exists');
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), 'the step headings appear in order');
  for (const artifact of ['intent.md', 'architecture.md', 'tasks.md', 'grill.md', 'contracts/']) {
    assert.ok(skill.includes(artifact), `the fan-out names ${artifact}`);
  }
});
test('step 1 prints the mechanics line the checker supplies and nothing it invented', () => {
  assert.ok(skill.includes('speclevel check --json'));
  assert.ok(skill.includes('check: <n> tasks, <c> critical'));
  const step = section(skill, '## Step 1 — The mechanical check, first').join('\n');
  assert.match(step, /before you read anything else/i);
});
test('step 2 runs the per-artifact passes concurrently and prints start and outcome', () => {
  assert.match(skill, /concurrently|in parallel/i);
  assert.ok(skill.includes('pass contracts/cli.md start 20:31:07'));
  assert.ok(skill.includes('pass contracts/cli.md ok 3 findings 41s'));
  assert.match(skill, /only its own file plus the contract files that file references/i);
});
test('step 3 gives the link judgement to the merge pass and to no other pass', () => {
  const merge = section(skill, '## Step 3 — Merge: the links between artifacts').join('\n');
  assert.match(merge, /requirement no\s+task cites/i);
  assert.match(merge, /contract no architecture section names/i);
  assert.match(merge, /grill answer the intent contradicts/i);
  assert.match(merge, /Only\s+this pass judges the links/i);
});
test('step 4 documents the round heading shape the checker reads', () => {
  assert.ok(skill.includes(HEADING_SHAPE));
  assert.ok(skill.includes('**Verdict: '));
  assert.ok(skill.includes('**Verdict: <V>** · mode light · <b> blockers'), 'the sample verdict line carries the mode after the verdict, as the contract shows');
  assert.ok(skill.includes('· <b> blockers'));
  assert.ok(skill.includes('<file>:<line> — <what is wrong> — <what to do instead>'));
  const step = section(skill, '## Step 4 — Write the round').join('\n');
  assert.match(step, /never rewrite an earlier round/i);
});
test('step 5 documents the single-line return and says it is the whole answer', () => {
  assert.ok(skill.includes(RETURN_SHAPE));
  const step = section(skill, '## Step 5 — Return one line').join('\n');
  assert.match(step, /exactly one line and nothing else/i);
});
test('the documented round heading parses against the two real rounds', { skip: REAL_REVIEW_LIVE.missing || false }, () => {
  assert.ok(skill.includes('on <model>'), 'the shape carries the model clause');
  const headings = REAL_REVIEW_LIVE.text
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.startsWith('## Round '));
  // The reviewing skill appends one round per review, so the count only grows: two are the baseline.
  assert.ok(headings.length >= 2, `this specification holds ${headings.length} rounds, at least the two it shipped`);
  const shape = /^## Round \d+ — \d{4}-\d{2}-\d{2}(?: ~\d{2}:\d{2})? — \S.*$/;
  for (const heading of headings) {
    assert.match(heading, shape);
  }
  assert.match(headings[0], / on `/, 'the first round names its model after "on"');
});
test('the three verdict words, the frontmatter write and the status rule are stated', () => {
  for (const verdict of ['APPROVED', 'CHANGES REQUESTED', 'BLOCKED']) {
    assert.ok(skill.includes(verdict), `the skill names ${verdict}`);
  }
  for (const field of ['verdict', 'reviewed', 'blockers']) {
    assert.ok(skill.includes(`\`${field}\``), `the skill writes the ${field} field`);
  }
  const frontmatter = section(skill, '## The frontmatter of intent.md').join('\n');
  assert.match(frontmatter, /the approval itself is the command/);
  assert.match(frontmatter, /status the review found is restored/);
});
test('a blocker that touches a rule cites violates principle <n>', () => {
  assert.ok(skill.includes('violates principle <n>'));
  for (const number of ['4', '5', '8']) {
    assert.ok(skill.includes(`violates principle ${number}`), `the rubric carries principle ${number}`);
  }
});
test('the rationalization table has four or five rows and the unclear-task rule is carried', () => {
  const rows = tableRows(skill, '## Rationalization table');
  assert.ok(rows.length >= 4 && rows.length <= 5, `the table has ${rows.length} rows`);
  assert.match(skill, /An unclear task is not a task/i);
  assert.ok(skill.includes('TASK_UNCLEAR'));
  assert.match(skill, /make it work/);
});
test('the skill stays inside the repository boundaries: no Cyrillic, no forbidden name', { skip: PRINCIPLES_LIVE.missing || false }, () => {
  assert.doesNotMatch(skill, /[\u0400-\u04FF]/u);
  const names = forbiddenNames();
  assert.ok(names.length >= 6, `the closed list read ${names.length} names`);
  for (const name of names) {
    assert.doesNotMatch(skill, wholeWord(name), `the skill names "${name}"`);
  }
});
test('the skill may not edit any artifact and says so', () => {
  assert.match(skill, /may not edit any artifact/i);
  assert.ok(skill.includes('EDIT_REFUSED'));
  assert.match(skill, /appended round/i);
});
test('the light pass, its refusal and its mode are stated verbatim', () => {
  const text = skill.replace(/\s+/g, ' ').trim();
  const clauses = [
    ['A light specification is read in one pass — `brief.md` and `tasks.md`, the diff against the `branch` the specification records (the working tree when it records none) and the previous rounds — and both artifacts are read in that single pass, never one pass per artifact.', 'the light pass reads both artifacts, the diff and the rounds in one pass'],
    ['The pass opens with the mechanical line `check: <n> tasks, <c> critical`, read from the report rather than counted by hand, and asks the four questions the mode exists for, each phrased as the defect it looks for: an acceptance criterion whose check cannot fail; a behaviour stated as an implementation rather than an observable effect; a verification block that proves something other than what its acceptance claims; a diff that leaves the boundary the brief states.', 'the four questions are asked as defects over the report the checker wrote'],
    ['In a light round the verdict is `APPROVED` or `CHANGES REQUESTED`, and `BLOCKED` stays for a brief that cannot be read at all.', 'the light round narrows the verdict vocabulary'],
    ['A delta round is refused with `LIGHT_REVIEW_STAGED`; the refusal never replaces the verdict line and never closes a round, and the whole pass runs instead, because one pass is enough.', 'a delta round is a refusal, not a verdict'],
    ['The round carries its mode after the verdict line, as `mode light` or `mode heavy`, in a text round and in a closing round alike, and the field is optional on a round — every round written before it carries none — and always written by this skill. The mode is what the `kind` field declares, and a frontmatter that declares no `kind`, or one that is neither value, is read as `heavy` (`KIND_ABSENT` or `KIND_UNKNOWN`), so the round is written as `mode heavy`.', 'the round always carries its mode, in the contract literal'],
    ['A heavy specification keeps its per-artifact pass and its merge pass, and `kind` selects the mode, never the verdict.', 'a heavy specification keeps its fan-out and merge pass'],
  ];
  for (const [clause, what] of clauses) assert.ok(text.includes(clause), `the skill states ${what}`);
});
