// Text-only proof of the compact light-lane skill: the short loop, one-pass authoring with the stage
// walk as CLI bookkeeping, the brief and task grammar it names, the opt-in symbol-anchored Fact
// Register, and the absence of heavy section names and reading verbs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { findVerb } from '../src/verbs.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL = path.join(ROOT, 'assets', 'skills', 'internal', 'speclevel-light', 'SKILL.md');

function read(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function flat(text) {
  return text.replace(/\s+/g, ' ');
}

const skill = (() => {
  assert.ok(existsSync(SKILL), 'assets/skills/internal/speclevel-light/SKILL.md must exist');
  return read(SKILL);
})();
const text = flat(skill);

test('the light skill is compact, internal and names the light loop', () => {
  assert.ok(skill.startsWith('---\nname: speclevel-light\n'));
  assert.match(skill, /\ninvocation: internal\n---\n/);
  assert.match(skill, /internal reference/i);
  assert.match(skill, /reached only through/i);
  assert.equal(/[\u0400-\u04FF]/u.test(skill), false, 'the skill carries no Cyrillic');
  const bytes = statSync(SKILL).size;
  assert.ok(bytes >= 3500, `the skill is ${bytes} bytes`);
  assert.ok(bytes <= 9216, `the skill stays at or below 9 KB, got ${bytes} bytes`);
  assert.ok(skill.includes('Never read speclevel source or templates'));
  assert.match(text, /Edit only TODO markers/);
  assert.ok(skill.includes('speclevel finalize <slug> --agreed-by <id> --reviewer <name> --notes "<why>"'));
  assert.ok(skill.includes('speclevel new <slug> --kind bug --source-file <req>'));
  assert.ok(skill.includes('After status approved, STOP; never run author/check/finalize/stage again'));
  assert.match(text, /appends one mechanical APPROVED text round \(`- mechanical: true`\) and records the agent stage and approval fields in one call/);
  assert.match(text, /human approves the required stage with `speclevel stage <slug> requirements --human --note "<why>"`/);
  assert.match(text, /independent review is required before `exec`/);
  assert.match(text, /behaviour criteria name a real executable behavioural proof/);
  assert.match(text, /it refuses a red tree/);
  assert.match(text, /<=600 words/);
  assert.match(text, /stop once `check --all` passes/);
  assert.match(skill, /````text\n@@brief/);
});

test('the bug flow carries a compact diagnosis example with file:line citations', () => {
  assert.ok(skill.includes('type: bug'));
  assert.ok(skill.includes('## Diagnosis'));
  assert.ok(skill.includes('- Command:'));
  assert.ok(skill.includes('- Exit: 1'));
  assert.ok(skill.includes('- Observed:'));
  assert.ok(skill.includes('file:line'));
  assert.match(text, /never guess a path or a line/);
});

test('the loop runs task or fix through one authoring pass, check --all, finalize, start, claim, done and close', () => {
  for (const step of [
    'speclevel task <slug>',
    'speclevel fix <slug>',
    'speclevel new <slug> --kind light --source-file <req>',
    'speclevel author <slug> --file <path>',
    'speclevel check specs/<slug> --all',
    'speclevel finalize <slug> --agreed-by <id> --reviewer <name> --notes "<why>"',
    'speclevel start <slug> --branch <branch>',
    'speclevel claim <slug> --next',
    'speclevel done <slug> <task>',
    'speclevel close <slug>',
  ]) {
    assert.ok(skill.includes(step), `the light skill names ${step}`);
  }
  assert.match(text, /only a critical reopens an edit round/i);
  assert.match(text, /no trailing check/i);
  assert.match(text, /ten model turns/i);
});

test('one pass: fill the scaffold once, check once, fix only the named criticals, stage walk is CLI bookkeeping', () => {
  assert.ok(skill.includes('@@brief') && skill.includes('@@tasks') && skill.includes('@@grill'));
  assert.match(text, /fill the scaffolded block file once in one response/);
  assert.match(text, /`author` writes all blocks once/);
  assert.match(text, /`check` runs once/);
  assert.match(text, /fix only the critical findings it reports in the block that owns each one/);
  assert.match(text, /re-running only while a critical remains/);
  assert.match(text, /stage walk is CLI bookkeeping, not a model turn per stage/);
  assert.match(text, /speclevel-format/);
  assert.match(text, /load that reference only when a `check` finding names a rule/);
  assert.match(text, /no redesign, no repository tour/);
  assert.match(text, /Keep reasoning concise/);
  assert.match(text, /no repeated loops/);
});

test('a small coherent feature is one task with tests in the same task', () => {
  assert.match(text, /Tests live in the implementation task/);
  assert.match(text, /a small coherent feature \(at most five files across two modules\) is one task/);
  assert.match(text, /list the app and test files with `_Tests: yes`/);
  assert.match(text, /add a test-only task only when tests cover an independently delivered behaviour/);
});

test('the brief format, proofs, boundaries, source clauses and task grammar are named', () => {
  for (const heading of ['## Behaviour', '## Acceptance', '## Boundaries', '## Out of Scope', '## Verification', '## Diagnosis']) {
    assert.ok(skill.includes(heading), `the skill names ${heading}`);
  }
  assert.ok(skill.includes('| input | normalize | refusals (in order) | after |'));
  assert.match(text, /\(check: <file> > <test fragment>\)/);
  assert.match(text, /\(check: cmd: <command>\)/);
  assert.match(text, /\(observable: <text>\)/);
  assert.match(text, /Every clause of `source:`/);
  for (const field of ['Files:', 'Outputs:', 'Inputs:', 'Modifies:', '_Type:', '_Requirements:', '_Tests:']) {
    assert.ok(skill.includes(field), `the task grammar names ${field}`);
  }
  assert.match(text, /`State: open`/);
  assert.match(text, /`enabled or disabled`, never `enabled\/disabled`/);
  assert.match(text, /slash token reads as a path and fires `PROSE_PATH`/);
  assert.match(text, /`- 1\. pass`, `- 3\. pass`,\s+`- 4\. pass`/);
  assert.match(text, /bare `## Acceptance` item numbers from the brief \(`1, 2, 3`\), never `1\.1`/);
  assert.ok(skill.includes('- _Requirements: 1, 2_'));
  assert.ok(skill.includes('COVERAGE_UNCOVERED_REQUIREMENT'));
});

test('the light skill leaves heavy artifacts and reading verbs out and dispatches its own lane', () => {
  for (const forbidden of ['speclevel schema', 'speclevel list', 'speclevel plan', 'speclevel status']) {
    assert.equal(skill.includes(forbidden), false, `the light skill leaves ${forbidden} out`);
  }
  for (const heading of ['## Architecture', '## Contracts', '## Design']) {
    assert.equal(skill.includes(heading), false, `the light skill carries no heavy section ${heading}`);
  }
  assert.equal(skill.includes('requirements.md'), false);
  assert.match(text, /opens this skill only\s+and creates no directory/);
  assert.equal(findVerb('task').skill, 'speclevel-light');
  assert.equal(findVerb('fix').skill, 'speclevel-light');
  assert.equal(findVerb('spec').skill, 'speclevel-author');
});

test('the Fact Register is opt-in for light briefs and anchored by file and symbol', () => {
  assert.match(text, /`## Fact Register` section is opt-in and off by default for light briefs/);
  assert.match(text, /high-risk or contract-heavy change/);
  assert.match(text, /anchoring each fact by file and symbol or token \(for example `src\/cli\.js#parseArgs`\), never by line number/);
  assert.match(text, /no heavy artifact or new\s+required section/);
  assert.match(text, /never guess/);
  assert.match(text, /checked fact with a\s+citation/);
  assert.match(text, /nothing is invented/);
});
