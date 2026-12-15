// Text-only proof of the compact light-lane skill: the short loop, the brief pieces it names, the
// light dispatch, and the absence of the heavy section names and the CLI reading verbs the light
// loop leaves out.

import test from 'node:test';
import { cases } from '../test-support/table.js';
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

const skill = (() => {
  assert.ok(existsSync(SKILL), 'assets/skills/internal/speclevel-light/SKILL.md must exist');
  return read(SKILL);
})();

cases("the light skill is compact, internal and names the light loop (+2)", {
  "the light skill is compact, internal and names the light loop": () => {
    assert.ok(skill.startsWith('---\nname: speclevel-light\n'));
    assert.match(skill, /\ninvocation: internal\n---\n/);
    assert.match(skill, /internal reference/i);
    assert.match(skill, /reached only through/i);
    assert.equal(/[\u0400-\u04FF]/u.test(skill), false, 'the skill carries no Cyrillic');

    const bytes = statSync(SKILL).size;
    assert.ok(bytes >= 4000, `the skill is ${bytes} bytes`);
    assert.ok(bytes <= 7168, `the skill stays at or below 7 KB, got ${bytes} bytes`);
  },
  "the loop runs task or fix through author, check, review, stage, start, claim, done and close": () => {
    for (const step of [
      'speclevel task <slug>',
      'speclevel fix <slug>',
      'speclevel author <slug> --file <path>',
      'speclevel check specs/<slug> --all',
      'speclevel review <slug>',
      'speclevel stage <slug> requirements --human',
      'speclevel start <slug> --branch <branch>',
      'speclevel claim <slug> --next',
      'speclevel done <slug> <task>',
      'speclevel close <slug>',
    ]) {
      assert.ok(skill.includes(step), `the light skill names ${step}`);
    }
    assert.match(skill, /only a critical reopens an edit round/i);
    assert.match(skill, /no trailing check/i);
    assert.match(skill, /ten model turns/i);
  },
});

cases("the light skill names the brief format and leaves the heavy and reading verbs out (+2)", {
  "the light skill names the brief format, proofs, boundaries, source clauses and task grammar": () => {
    assert.ok(skill.includes('## Boundaries'), 'the boundaries section is named literally');
    assert.ok(skill.includes('| input | normalize | refusals (in order) | after |'));
    assert.match(skill, /\(check: /);
    assert.match(skill, /\(observable: /);
    assert.match(skill, /source:/i);
    assert.match(skill, /Source clauses/i);
    for (const field of ['Files:', 'Outputs:', 'Inputs:', 'Modifies:', '_Type:', '_Requirements:', '_Tests:']) {
      assert.ok(skill.includes(field), `the task grammar names ${field}`);
    }
  },
  "the light skill carries no heavy section or reading-verb instruction": () => {
    for (const forbidden of [
      'speclevel schema',
      'speclevel list',
      'speclevel plan',
      'speclevel status',
    ]) {
      assert.equal(skill.includes(forbidden), false, `the light skill leaves ${forbidden} out`);
    }
    for (const heading of ['## Architecture', '## Contracts', '## Design']) {
      assert.equal(skill.includes(heading), false, `the light skill carries no heavy section ${heading}`);
    }
    assert.equal(skill.includes('requirements.md'), false);
  },
  "task and fix dispatch to the light skill and spec keeps the author skill": () => {
    assert.equal(findVerb('task').skill, 'speclevel-light');
    assert.equal(findVerb('fix').skill, 'speclevel-light');
    assert.equal(findVerb('spec').skill, 'speclevel-author');
  },
});

cases("the light skill opens with new, ends tasks.md with the Constitution Check and ties _Requirements to the brief (+3)", {
  "the task grammar carries the light Constitution Check lines": () => {
    assert.ok(skill.includes('## Constitution Check'), 'the task grammar names the Constitution Check');
    for (const line of ['- 1. pass', '- 3. pass', '- 4. pass']) {
      assert.ok(skill.includes(line), `the Constitution Check example carries ${line}`);
    }
    assert.match(skill, /Each answer is `pass` or `waived: <reason>`/);
    assert.match(skill, /only when that rule truly does not\s+apply/i);
  },
  "the loop starts with new and task/fix only open the skill": () => {
    assert.ok(skill.includes('speclevel new <slug> --kind light'), 'the skill names the new command');
    assert.ok(skill.includes('speclevel new <slug> --kind light --source-file <req>'));
    assert.ok(skill.includes('--source "<text>"'));
    assert.equal(skill.includes('rely on `task`/`fix` to open the directory'), false);
    assert.equal(skill.includes('open the directory'), false);
    assert.match(skill, /opens this skill only and creates no\s+directory/i);
    assert.match(skill, /`task`\/`fix` only open this skill and create\s+nothing/i);
  },
  "_Requirements names the bare acceptance item numbers and lists every implemented item": () => {
    assert.match(skill, /bare `## Acceptance` item numbers from the brief \(`1, 2, 3`\)/);
    assert.match(skill, /never `1\.1`/);
    assert.ok(skill.includes('- _Requirements: 1, 2_'));
    assert.match(skill, /list every item the block implements/);
    assert.ok(skill.includes('COVERAGE_UNCOVERED_REQUIREMENT'));
    assert.equal(skill.includes('`1.1` names criterion 1 of'), false, 'the dotted criterion form is gone');
  },
  "the light skill states the brief state values, prose slash rule and command proof form": () => {
    assert.match(skill, /`State:` one of `open \| claimed \| done`/);
    assert.match(skill, /`enabled or disabled`, never `enabled\/disabled`/);
    assert.match(skill, /slash token reads as a path and fires `PROSE_PATH`/);
    assert.ok(skill.includes('(check: cmd: <command>)'));
  },
});
