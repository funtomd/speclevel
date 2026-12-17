// Text-only proof of the V8 authoring quality bump: the compact edge/acceptance matrix categories,
// real boundary rows, evidence-bearing Constitution Check, bug/regression categories, compact
// budgets, and filled worked examples that pass the strict checker on the first pass.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = path.join(ROOT, 'bin', 'speclevel.js');
const TICK = String.fromCharCode(96);

const read = (relative) => readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8').replace(/\r\n/g, '\n');
const flat = (text) => text.replace(/\s+/g, ' ');
const authorSkill = read('assets/skills/internal/speclevel-author/SKILL.md');
const lightSkill = read('assets/skills/internal/speclevel-light/SKILL.md');
const formatSkill = read('assets/skills/internal/speclevel-format/SKILL.md');
const authoringDoc = read('docs/business/03-authoring.md');

function exampleOf(skill) {
  const fence = TICK.repeat(4);
  const start = skill.indexOf(`${fence}text`);
  assert.notEqual(start, -1, 'the skill carries a text example fence');
  const bodyStart = start + `${fence}text`.length;
  const end = skill.indexOf(fence, bodyStart + fence.length);
  assert.notEqual(end, -1, 'the skill closes its example fence');
  return skill.slice(bodyStart, end).trim();
}

function cli(dir, args) {
  return spawnSync(process.execPath, [BIN, ...args, '--dir', dir], { encoding: 'utf8' });
}

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-quality-'));
  writeFileSync(
    path.join(dir, 'principles.md'),
    readFileSync(path.join(ROOT, 'assets', 'templates', 'principles.md')),
  );
  mkdirSync(path.join(dir, 'test'), { recursive: true });
  writeFileSync(path.join(dir, 'test', 'link.test.js'), "test('keeps query', () => {});\n");
  return dir;
}

test('author and light skills carry the compact edge/acceptance matrix categories and conditional UI rule', () => {
  for (const [lane, skill] of [['heavy', authorSkill], ['light', lightSkill]]) {
    const text = flat(skill);
    for (const phrase of [
      'Acceptance Matrix',
      'concrete assertion/test',
      'validation precedence',
      'which rule wins on conflict',
      'invalid input',
      'empty, blank, whitespace, case, padding, wrong type',
      'failed operation',
      'state unchanged',
      'ordering',
      'add, toggle, becomes empty / returns to zero / after the last item',
      'all-done',
      'UI flow only when UI is touched',
      'never a UI row in a non-UI spec',
      'real behavioral rows',
      'normalize, refusal, after-state',
      'never filler none/none',
      'one-line evidence or N/A with reason',
      'not bare numbers/pass',
      'normalize exactly none',
      'trim+lower',
      'number',
      'exact: <values>',
      'resets <target>',
      'keeps <target>',
      'navigates <target>',
      'unchanged',
      'defaults to <value>',
      'input/refusals concrete',
      'ONCE',
      'never duplicated',
      'referenced from the task',
      'replaces',
    ]) {
      assert.ok(text.includes(phrase), `${lane} skill names "${phrase}"`);
    }
    assert.match(text, /Each row names one concrete observable\s+assertion\/test/i, `${lane} skill requires one concrete assertion/test per row`);
  }
});

test('bug flow and scaffold carry the general regression categories', () => {
  const text = flat(lightSkill);
  for (const phrase of [
    'reported repro',
    'boundary variants (trim, blank, duplicates)',
    'invalid-input state unchanged',
    'repeated/ordered transitions',
    'UI flow when affected',
  ]) {
    assert.ok(text.includes(phrase), `the bug guidance names "${phrase}"`);
  }
});

test('the format reference and authoring doc keep the strict matrix, boundary and evidence rules', () => {
  const format = flat(formatSkill);
  assert.ok(format.includes('Acceptance matrix'));
  assert.ok(format.includes('Rows are real behavioral rows (normalize, refusal, after-state), never filler none/none'));
  assert.ok(format.includes('one-line evidence after `pass:`'));
  const doc = flat(authoringDoc);
  assert.ok(doc.includes('never filler none/none'));
  assert.ok(doc.includes('validation precedence'));
  assert.ok(doc.includes('invalid-input state unchanged'));
  assert.match(doc, /never bare numbers or bare `pass`/);
  assert.match(doc, /at most 600/);
});

test('worked examples show meaningful matrix rows, real boundary rows and evidence-bearing Constitution Check', () => {
  for (const [lane, skill] of [['heavy', authorSkill], ['light', lightSkill]]) {
    const example = exampleOf(skill);
    assert.equal((example.match(/^## Acceptance Matrix$/gm) ?? []).length, 1, `${lane} example carries one acceptance matrix`);
    assert.equal((example.match(/^\| category \| concrete assertion\/test \| proof \(observable\/check\) \|$/gm) ?? []).length, 1, `${lane} example carries one matrix header`);
    assert.match(example, /acceptance matrix/, `${lane} example task references the matrix`);
    assert.equal(example.includes('| category | concrete assertion/test | proof (observable/check) |\n| --- | --- | --- |\n| category |'), false);
    const boundaryRows = [...example.matchAll(/^\| ([^|]+) \| (trim(?:\+lower)?|none|number|exact:[^|]+) \| ([^|]+) \| ([^|]+) \|$/gm)];
    assert.ok(boundaryRows.length >= 2, `${lane} example demonstrates real boundary rows`);
    for (const [, input, normalize, refusals, after] of boundaryRows) {
      assert.notEqual(input.trim(), '', `${lane} boundary input is named`);
      assert.equal(/^(?:none)$/.test(normalize.trim()) && /^(?:none)$/.test(refusals.trim()), false, `${lane} boundary row is not filler none/none`);
      assert.match(after.trim(), /^(?:resets|keeps|navigates|unchanged|defaults)\b/, `${lane} boundary after-state is canonical`);
    }
    const evidence = example.split('\n').filter((line) => /^- \d+\. pass/.test(line));
    assert.ok(evidence.length >= 3, `${lane} example answers its Constitution rules`);
    for (const line of evidence) {
      assert.match(line, /^- \d+\. pass: \S/, `${lane} Constituion line carries evidence, not a bare number: ${line}`);
      assert.equal(/pass\s*$/.test(line), false, `${lane} line is not bare pass`);
    }
  }
});

test('scaffolds put the matrix once, keep tasks referencing it, and use valid boundaries and evidence placeholders', () => {
  for (const kind of ['heavy', 'light', 'bug']) {
    const dir = project();
    try {
      const args = kind === 'heavy'
        ? ['new', 'demo', '--source', 'Keep the query string across a redirect.']
        : ['new', 'demo', '--kind', kind, '--source', 'Keep the query string across a redirect.'];
      assert.equal(cli(dir, args).status, 0);
      const blocks = readFileSync(path.join(dir, 'specs', 'demo', 'blocks.txt'), 'utf8');
      assert.equal((blocks.match(/^## Acceptance Matrix$/gm) ?? []).length, 1, `${kind} scaffold has one matrix`);
      assert.equal((blocks.match(/^\| category \| concrete assertion\/test \| proof \(observable\/check\) \|$/gm) ?? []).length, 1, `${kind} scaffold has one matrix header`);
      assert.match(blocks, /covers acceptance matrix/, `${kind} tasks reference the matrix`);
      assert.match(blocks, /^\| (?:TODO input|TODO blank or padded input|TODO mixed-case input) \| trim(?:\+lower)? \|/m, `${kind} scaffold boundaries carry normalize values`);
      assert.equal(/^\| none \| none \|/m.test(blocks), false, `${kind} scaffold boundaries are not filler`);
      for (const term of [
        'normalize none',
        'trim+lower',
        'number',
        'exact: <values>',
        'resets <target>',
        'keeps <target>',
        'navigates <target>',
        'unchanged',
        'defaults to <value>',
      ]) {
        assert.ok(blocks.includes(term), `${kind} scaffold carries the boundary grammar hint "${term}"`);
      }
      assert.match(blocks, /NO colon after keyword/);
      assert.match(blocks, /\| blank submit \| none \| none \| unchanged p\.empty \|/);
      assert.equal(/^- \d+\. pass$/m.test(blocks), false, `${kind} scaffold has no bare Constitution pass`);
      assert.match(blocks, /^- 1\. pass: TODO evidence or N\/A with reason$/m);
      assert.equal(/^\| UI flow \|/m.test(blocks), false, `${kind} non-UI scaffold carries no UI row`);
      if (kind === 'bug') {
        for (const category of ['reported reproduction', 'boundary variants', 'invalid input', 'repeated or ordered transitions']) {
          assert.ok(blocks.includes(`| ${category} |`), `bug scaffold names ${category}`);
        }
      }
      assert.ok(blocks.includes(kind === 'heavy'
        ? '2200 advisory only, not enforced; no word counting, no trim edits'
        : '600 advisory only, not enforced; no word counting, no trim edits'));
      assert.equal(/<=\d+ words/.test(blocks), false, `${kind} scaffold word guidance is advisory`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('compact budgets stay bounded and skills keep the one-pass STOP workflow', () => {
  assert.ok(authorSkill.includes('at or below 2200 words (target 1500-2200)'));
  assert.ok(lightSkill.includes('<=600 words'));
  assert.ok(authoringDoc.includes('at most 600'));
  assert.equal(lightSkill.includes('<=550 words'), false);
  assert.equal(authoringDoc.includes('at most 550'), false);
  for (const skill of [authorSkill, lightSkill]) {
    assert.ok(flat(skill).includes('After status approved, STOP; never run author/check/finalize/stage again'));
    assert.match(flat(skill), /no redesign, no repository tour/);
    assert.match(flat(skill), /no repeated loops/);
  }
  assert.ok(authorSkill.split('\n').length <= 260);
  assert.ok(lightSkill.split('\n').length <= 200);
});
