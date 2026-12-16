// Text-only proof of the compact heavy-lane authoring skill: one authoring pass from one block file,
// one check --all, fixes only in the owning block, the stage walk as CLI bookkeeping, and the Fact
// Register opt-in anchored by file and symbol. The skill is an asset, so this test reads it as text.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL = path.join(ROOT, 'assets', 'skills', 'internal', 'speclevel-author', 'SKILL.md');
const RETIRED = path.join(ROOT, 'assets', 'skills', 'author-spec.md');

function read(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function flat(text) {
  return text.replace(/\s+/g, ' ');
}

const skill = (() => {
  assert.ok(existsSync(SKILL), 'assets/skills/internal/speclevel-author/SKILL.md must exist');
  return read(SKILL);
})();

const text = flat(skill);

test('the skill is compact, internal and holds the closed-set rule paragraph', () => {
  assert.match(skill, /^---\nname: speclevel-author\ndescription: .+\ninvocation: internal\n---\n/);
  assert.match(skill, /^# Author a specification or a brief$/m);
  assert.equal(/[\u0400-\u04FF]/u.test(skill), false, 'the skill carries no Cyrillic');
  assert.equal(existsSync(RETIRED), false, 'the bare-named copy stays retired');
  const bytes = statSync(SKILL).size;
  assert.ok(bytes <= 9216, `the compact skill stays at or below 9 KB, got ${bytes} bytes`);
  assert.ok(skill.split('\n').length <= 260, 'the compact skill stays at or below 260 lines');
  for (const phrase of ['internal reference', 'reached only through a verb', 'never an entry', 'never loads itself']) {
    assert.ok(text.includes(phrase), `the skill says "${phrase}"`);
  }
  const rule = 'A task that changes a closed set updates every place that enumerates it in the same diff, and a task that names a count names the values.';
  assert.ok(text.includes(rule), 'the closed-set rule sentence is carried verbatim');
  assert.match(text, /the project's own binding suite/i);
  assert.ok(text.includes('SET_UNVALUED'));
});

test('one authoring pass: one block file, one check --all, fixes only in the owning block', () => {
  assert.ok(skill.includes('speclevel new <slug> --source-file <req>'));
  assert.ok(skill.includes('speclevel spec <slug>'));
  assert.ok(skill.includes('speclevel author <slug> --file <path>'));
  assert.ok(skill.includes('speclevel check specs/<slug> --all'));
  for (const marker of ['@@intent', '@@architecture', '@@contracts/<name>', '@@tasks', '@@grill']) {
    assert.ok(skill.includes(marker), `the skill names the ${marker} marker`);
  }
  assert.match(text, /In one response write one block file/);
  assert.match(text, /run one whole-specification check/);
  assert.match(text, /Fix only the critical findings it reports, each in the block that owns it/);
  assert.match(text, /re-run only while a critical remains/);
  assert.match(text, /isolates one finding and is never a loop step/);
  assert.match(text, /stage walk is CLI bookkeeping only/);
  assert.match(text, /no model turn per stage/);
  assert.match(text, /speclevel-format/, 'the detailed format reference is named');
  assert.match(text, /loaded only when a `check` finding names a rule/, 'the format reference is loadable on demand');
  assert.ok(skill.includes('Never read speclevel source or templates'));
  assert.match(text, /Edit only TODO markers/);
  assert.ok(skill.includes('speclevel review <slug> --scope --agreed-by <id>'));
  assert.match(skill, /````text\n@@intent/);
  assert.ok(skill.includes('@@contracts/core'));
  assert.ok(skill.includes('## Round 1 — <date> — `speclevel-review` on deepseek-v4.1-flash'));
  assert.ok(skill.includes('**Verdict: APPROVED** · mode heavy · 0 blockers'));
  assert.ok(skill.includes('speclevel review <slug> --scope --agreed-by speclevel-review'));
  assert.ok(skill.includes('speclevel stage <slug> requirements --human --note "autonomous clean round"'));
  assert.match(text, /at or below 2200 words \(target 1500-2200\)/);
  assert.match(text, /stop when `check --all` passes/);
  assert.ok(skill.includes('After status approved, STOP; never run author/check/review/stage again'));
});

test('the compact checklist keeps the first-draft rules without multi-step narration', () => {
  for (const form of [
    '(check: <file> > <test name fragment>)',
    '(check: cmd: <command>)',
    '(observable: <text>)',
  ]) {
    assert.ok(skill.includes(form), `the proof form ${form} is named`);
  }
  assert.ok(skill.includes('PROSE_PATH'));
  assert.match(text, /Each file has one writing block/);
  assert.match(text, /at most five paths/);
  assert.match(text, /enabled or disabled`, never `enabled\/disabled/);
  assert.match(text, /No placeholder/);
  assert.match(text, /never self-approves/);
  assert.match(text, /Never runs a subset as a loop step/);
  assert.doesNotMatch(skill, /^## The loop, as commands$/m, 'the multi-step loop narration is gone');
});

test('the Fact Register is opt-in for high-risk specs, anchored by symbol and not line numbers', () => {
  assert.match(text, /`## Fact Register` is opt-in, off by default for ordinary feature specs/);
  assert.match(text, /high-risk or contract-heavy spec/);
  for (const trigger of ['public API/DTO/events', 'database schema or migrations', 'money', 'auth/permissions', 'concurrency', 'data deletion']) {
    assert.ok(text.includes(trigger), `the opt-in trigger "${trigger}" is named`);
  }
  assert.ok(skill.includes('| fact | source |'));
  assert.ok(skill.includes('path#<symbol>'));
  assert.ok(skill.includes('src/cli.js#parseArgs'));
  assert.match(text, /by file and symbol or token, not by line number/);
  assert.ok(skill.includes('cmd: <command>') && skill.includes('grill: Q<n>') && skill.includes('unknown: <reason>'));
  assert.match(text, /legacy\s+`path:line` still resolves/);
  assert.match(text, /never guessed|never guess/);
  assert.match(text, /checked fact with a\s+citation/);
  assert.match(text, /nothing is invented/);
});
