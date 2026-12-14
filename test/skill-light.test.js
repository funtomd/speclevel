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
    assert.ok(bytes <= 6144, `the skill stays at or below 6 KB, got ${bytes} bytes`);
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
