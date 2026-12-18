// V11 focused quality rules as text and prompt proof: the light/author UI/DOM + data-model contract
// and edge terms (count/remaining text format invariant, normalized/trimmed comparison, view-state
// and rounding edges, empty vs all-done vs zero items), test helper reuse and proportionality (reuse
// an existing render/TestBed/DOM harness helper, append focused tests, keep baseline lines
// untouched), bugfix DOM-layer guidance, and the equivalent worker/reviewer prompt rules.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { roleSystemPrompt } from '../src/execution/contracts.js';
import { implementationRoleText } from '../src/execution/implementation-context.js';
import { buildTaskBrief } from '../src/execution/context.js';
import { taskReviewPrompt } from '../src/orchestration/flow-prompts.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = path.join(ROOT, 'bin', 'speclevel.js');

const read = (relative) => readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8').replace(/\r\n/g, '\n');
const flat = (text) => text.replace(/\s+/g, ' ');

const lightSkill = read('assets/skills/internal/speclevel-light/SKILL.md');
const authorSkill = read('assets/skills/internal/speclevel-author/SKILL.md');
const reviewSkill = read('assets/skills/internal/speclevel-review/SKILL.md');
const executeSkill = read('assets/skills/internal/speclevel-execute/SKILL.md');
const briefTemplate = read('assets/templates/brief.md');
const tasksTemplate = read('assets/templates/tasks.md');
const intentTemplate = read('assets/templates/intent.md');
const authoringDoc = read('docs/business/03-authoring.md');

const UI_TERMS = [
  'UI/DOM + data-model contract',
  'actual behaviour',
  'element/placement/classes/attributes',
  'state-to-view mapping',
  'count/remaining text format invariant',
  'normalized/trimmed',
  'view-state/rounding edges',
  'empty vs all-done vs zero items',
  'items.length==0',
  'blank/whitespace submit',
  'last-item transition',
  'unchanged existing behaviour',
];

const TEST_TERMS = [
  'reuse render/TestBed/DOM harness helper',
  'never duplicate an equivalent',
  'append focused tests at end of the existing test file',
  'no hard cap cutting coverage',
  'cut setup duplication, keep assertions',
  'normalized/trimmed text or DOM structure',
  'failing pre-fix',
  'removing one duplicate leaves the other',
  'id preserved',
  'rendered DOM',
  'store calls',
];

test('the light skill requires the compact UI/DOM and data-model contract, helper reuse and DOM-layer bugfix guidance within its byte cap', () => {
  const text = flat(lightSkill);
  for (const phrase of [
    ...UI_TERMS.map((item) => (item === 'empty vs all-done vs zero items' ? `${item} (items.length==0)` : item)),
    ...TEST_TERMS,
    'proportionate and helper-based',
    'ticks/removes the duplicate in rendered DOM',
  ]) {
    assert.ok(text.includes(phrase), `the light skill states "${phrase}"`);
  }
  assert.ok(Buffer.byteLength(lightSkill) <= 9216, `the light skill stays at or below 9 KB, got ${Buffer.byteLength(lightSkill)} bytes`);
  assert.ok(lightSkill.split('\n').length <= 200, 'the light skill stays at or below 200 lines');
});

test('the heavy author skill carries the same UI/data-model, helper reuse and bugfix guidance within its byte cap', () => {
  const text = flat(authorSkill);
  for (const phrase of [
    'UI/DOM + data-model contract',
    'element/placement/classes/attributes',
    'state-to-view mapping',
    'count/remaining text format invariant',
    'normalized/trimmed',
    'view-state/rounding edges',
    'empty vs all-done vs zero items.length==0',
    'blank/whitespace submit',
    'last-item transition',
    'unchanged existing behaviour',
    'Reuse test helpers/harness, never duplicate',
    'compact proportional diff (cut setup duplication, keep assertions)',
    'normalized/trimmed text or DOM',
    'repro failing pre-fix',
    'removing one leaves the other',
    'id preserved',
    'UI-flow in rendered DOM not store calls',
  ]) {
    assert.ok(text.includes(phrase), `the author skill states "${phrase}"`);
  }
  assert.ok(Buffer.byteLength(authorSkill) <= 10240, `the author skill stays at or below 10 KB, got ${Buffer.byteLength(authorSkill)} bytes`);
});

test('templates and the authoring doc carry the UI contract, helper reuse and proportionate trimmed assertions', () => {
  for (const [name, raw] of [
    ['brief template', briefTemplate],
    ['tasks template', tasksTemplate],
    ['intent template', intentTemplate],
  ]) {
    const text = flat(raw);
    for (const phrase of [
      'TestBed/DOM',
      'never duplicate',
      'focused tests',
      'normalized/trimmed',
    ]) {
      assert.ok(text.includes(phrase), `${name} states "${phrase}"`);
    }
  }
  for (const [name, raw] of [
    ['brief template', briefTemplate],
    ['intent template', intentTemplate],
  ]) {
    const text = flat(raw);
    for (const phrase of ['UI/DOM', 'data-model']) {
      assert.ok(text.includes(phrase), `${name} states "${phrase}"`);
    }
  }
  const brief = flat(briefTemplate);
  for (const phrase of [
    'count/remaining text formatting invariant',
    'state-to-view mapping',
    'element/placement/classes/attributes',
    'view-state/rounding edge rules',
    'empty vs all-done vs zero items (items.length==0)',
    'blank/whitespace submit',
    'last-item transition',
    'unchanged existing behaviour',
    'removing one duplicate leaves the other',
    'id preserved',
    'tick/remove the duplicate through the rendered DOM, not only store calls',
    'no hard line cap cutting coverage',
  ]) {
    assert.ok(brief.includes(phrase), `the brief template states "${phrase}"`);
  }
  const doc = flat(authoringDoc);
  for (const phrase of [
    'UI/DOM contract',
    'data-model contract',
    'element/placement/classes/attributes',
    'state-to-view mapping',
    'count/remaining text formatting invariant',
    'normalized/trimmed',
    'view-state/rounding edge rules',
    'empty, all-done and zero items',
    'items.length==0',
    'blank/whitespace submit',
    'last-item transition',
    'unchanged existing behaviour',
    'render/TestBed/DOM harness helper',
    'never duplicate an equivalent',
    'append focused tests at the end of the existing test file',
    'cut setup duplication, keep assertions',
    'normalized/trimmed text or DOM structure',
    'tick/remove the duplicate through the rendered DOM, not only store calls',
    'reviewer flags duplicate helper/harness setup',
    'miss exercising the UI at the layer where the bug',
  ]) {
    assert.ok(doc.includes(phrase), `the authoring doc states "${phrase}"`);
  }
});

test('the light and bug scaffolds carry the compact hint inside the 2560-byte cap', () => {
  for (const kind of ['light', 'bug']) {
    const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-v11-scaffold-'));
    try {
      writeFileSync(path.join(dir, 'principles.md'), readFileSync(path.join(ROOT, 'assets', 'templates', 'principles.md')));
      mkdirSync(path.join(dir, 'test'), { recursive: true });
      writeFileSync(path.join(dir, 'test', 'link.test.js'), "test('keeps query', () => {});\n");
      const created = spawnSync(process.execPath, [BIN, 'new', 'demo', '--kind', kind, '--source', 'Keep the query string across a redirect.', '--dir', dir], { encoding: 'utf8' });
      assert.equal(created.status, 0, created.stderr);
      const blocks = readFileSync(path.join(dir, 'specs', 'demo', 'blocks.txt'), 'utf8');
      assert.ok(Buffer.byteLength(blocks) <= 2560, `${kind} blocks.txt is ${Buffer.byteLength(blocks)} bytes`);
      const text = flat(blocks);
      assert.ok(text.includes('reuse helpers'), `${kind} scaffold hints helper reuse`);
      assert.ok(text.includes('UI DOM+data-model, format'), `${kind} scaffold hints the UI data-model contract and text format`);
      assert.ok(text.includes('DOM bug'), `${kind} scaffold hints the DOM-layer bugfix test`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('worker prompts carry helper reuse, proportionality, trimmed assertions and DOM-layer bugfix tests', () => {
  const worker = roleSystemPrompt('worker');
  for (const phrase of [
    'Inspect existing tests and helpers first',
    'render/TestBed/DOM harness helper',
    'never duplicate an equivalent',
    'append focused tests at the end of the existing test file or add a new file only when clearly needed',
    'compact and roughly proportional to the behaviour change',
    'cut setup duplication, keep assertions',
    'no arbitrary hard line cap that cuts coverage',
    'normalized/trimmed text or DOM structure where markup may pad whitespace',
    'prove the reported repro fails pre-fix',
    'removing one duplicate leaves the other',
    'id preserved',
    'tick/remove the duplicate through the rendered DOM, not only store calls',
  ]) {
    assert.ok(worker.includes(phrase), `the worker prompt states "${phrase}"`);
  }
  const role = implementationRoleText({ taskNumber: 1, writeSet: ['src/a.js', 'test/a.test.js'], baselineTestFiles: ['test/a.test.js'] });
  for (const phrase of [
    'reuse an existing render/TestBed/DOM harness helper',
    'compact and roughly proportional to the behaviour change',
    'cut setup duplication, keep assertions',
    'normalized/trimmed text or DOM structure',
    'tick/remove the duplicate through the rendered DOM, not only store calls',
  ]) {
    assert.ok(role.includes(phrase), `the implementation role text states "${phrase}"`);
  }
  const brief = buildTaskBrief({
    guide: {},
    slug: 'demo',
    task: { number: '1', title: 'Keep query' },
    refs: ['1'],
    writeSet: ['src/a.js', 'test/a.test.js'],
    verify: 'npm test',
    baselineTestFiles: ['test/a.test.js'],
  });
  const body = brief.blocks.map((block) => block.body).join('\n');
  for (const phrase of [
    'reuse an existing render/TestBed/DOM harness helper',
    'normalized/trimmed text or DOM structure where markup may pad whitespace',
    'compact and roughly proportional to the behaviour change',
  ]) {
    assert.ok(body.includes(phrase), `the task brief states "${phrase}"`);
  }
});

test('reviewer prompts and review/execute skills flag duplicate helpers and UI-layer test gaps', () => {
  for (const role of ['reviewer', 'focused-reviewer', 'final-reviewer']) {
    const prompt = roleSystemPrompt(role);
    for (const phrase of [
      'Test hygiene and proportionality',
      'flag duplicate render/TestBed/DOM harness or helper setup when an existing equivalent exists',
      'flag tests that miss exercising the UI at the layer where the bug or feature manifests',
      'compact and proportional to the behaviour change',
      'normalized/trimmed text or DOM structure where markup may pad whitespace',
    ]) {
      assert.ok(prompt.includes(phrase), `the ${role} prompt states "${phrase}"`);
    }
  }
  const reviewPrompt = taskReviewPrompt({ slug: 'demo', task: 2, taskBlock: '- [ ] 2. Build', diff: 'DIFF' });
  for (const phrase of [
    '## Test review rules',
    'flag duplicate render/TestBed/DOM harness or helper setup when an existing equivalent exists',
    'miss exercising the UI at the layer where the bug or feature manifests',
    'cut setup duplication and keep assertions',
    'normalized/trimmed text or DOM structure',
  ]) {
    assert.ok(reviewPrompt.includes(phrase), `the task review prompt states "${phrase}"`);
  }
  const review = flat(reviewSkill);
  for (const phrase of [
    'Test hygiene and proportionality',
    'flag duplicate render/TestBed/DOM harness or helper setup when an existing equivalent exists',
    'miss exercising the UI at the layer where the bug or feature manifests',
    'normalized/trimmed text or DOM structure',
    'compact and roughly proportional to the behaviour change',
    'cut setup duplication, keep assertions',
    'removing one duplicate leaves the other',
    'id preserved',
  ]) {
    assert.ok(review.includes(phrase), `the review skill states "${phrase}"`);
  }
  const execute = flat(executeSkill);
  for (const phrase of [
    'reuse an existing render/TestBed/DOM harness helper',
    'never duplicate an equivalent',
    'focused tests at the end of the existing test file',
    'compact and roughly proportional to the behaviour change',
    'normalized/trimmed text or DOM structure',
    'removing one duplicate leaves the other',
    'id preserved',
    'tick or remove the duplicate through the rendered DOM, not only store calls',
  ]) {
    assert.ok(execute.includes(phrase), `the execute skill states "${phrase}"`);
  }
});
