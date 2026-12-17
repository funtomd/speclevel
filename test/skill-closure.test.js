// Text-only proof of the closure rules in the compact author, grill and light skills and the intent
// template: fact lookup with a cited fallback, the opt-in symbol-anchored Fact Register, no
// invention, grill decisions copied into the normative artifact, one check --all and the unchanged
// read-only review gate.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function read(relative) {
  return readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8').replace(/\r\n/g, '\n');
}

function flat(text) {
  return text.replace(/\s+/g, ' ');
}

const author = read('assets/skills/internal/speclevel-author/SKILL.md');
const grill = read('assets/skills/internal/speclevel-grill/SKILL.md');
const light = read('assets/skills/internal/speclevel-light/SKILL.md');
const review = read('assets/skills/internal/speclevel-review/SKILL.md');
const template = read('assets/templates/intent.md');

const flatAuthor = flat(author);
const flatGrill = flat(grill);
const flatLight = flat(light);
const flatTemplate = flat(template);

test('fact lookup: an indexing tool when available, otherwise cited file:line reads, tests or CLI help', () => {
  for (const [name, text] of [['author', flatAuthor], ['grill', flatGrill], ['light', flatLight]]) {
    assert.match(text, /codebase indexing tool/, `${name} names a codebase indexing tool`);
    assert.match(text, /file:line/, `${name} names the direct file:line fallback`);
    assert.match(text, /\btests\b/, `${name} names tests as a fallback source`);
    assert.match(text, /CLI help/, `${name} names CLI help as a fallback source`);
    assert.match(text, /when one is available|when one is\s+available/, `${name} states the tool is used when available`);
    assert.match(text, /citing the source|cite the source|with the source cited/, `${name} requires a citation`);
  }
});

test('Fact Register: opt-in, off by default, anchored by file and symbol or token', () => {
  for (const [name, text] of [['author', flatAuthor], ['template', flatTemplate]]) {
    assert.ok(text.includes('## Fact Register'), `${name} names the heading`);
    assert.ok(text.includes('| fact | source |'), `${name} names the two-column header`);
    assert.match(text, /opt-in/i, `${name} says the section is opt-in`);
    assert.match(text, /off by default|not by line number|symbol\/token|symbol or token/, `${name} anchors facts by symbol`);
  }
  assert.match(flatAuthor, /off by default for ordinary feature specs/);
  assert.match(flatAuthor, /high-risk or contract-heavy spec/);
  assert.ok(flatAuthor.includes('path#<symbol>'));
  assert.ok(flatAuthor.includes('src/cli.js#parseArgs'));
  assert.ok(flatAuthor.includes('cmd: <command>') && flatAuthor.includes('grill: Q<n>') && flatAuthor.includes('unknown: <reason>'));
  assert.ok(flatTemplate.includes('src/cli.js#parseArgs'));
  assert.match(flatTemplate, /off by default for ordinary features and light briefs/);
  assert.match(flatTemplate, /not by line number/);
  assert.match(flatTemplate, /path#<symbol>/);
  assert.match(flatAuthor, /legacy\s+`path:line` still resolves/);
});

test('no invention: checked facts with citations, unknown or asked, never guessed', () => {
  for (const [name, text] of [['author', flatAuthor], ['grill', flatGrill], ['light', flatLight]]) {
    assert.match(text, /checked fact with a citation/i, `${name} requires a checked citation`);
    assert.match(text, /nothing is invented/i, `${name} forbids invention`);
    assert.match(text, /never\s+guess(ed)?/, `${name} forbids guessing`);
  }
  assert.match(flatAuthor, /ask the owner or mark it `unknown` with a reason/);
  assert.match(flatLight, /ask the owner or write an inline `unknown` note in the brief/);
});

test('grill decisions as facts: the answer lives in the criterion or contract, not only the log', () => {
  assert.match(flatGrill, /answer is copied into the criterion or contract it changes as well as into the log/);
  assert.match(flatGrill, /never only in `grill\.md`/);
  assert.match(flatAuthor, /A grill decision lives in the criterion or contract it changes, never only in `grill\.md`/);
});

test('one check and the independent read-only review gate stay in the compact skills', () => {
  for (const [name, text] of [['author', flatAuthor], ['light', flatLight]]) {
    assert.match(text, /check --all/, `${name} names the one whole-specification check`);
    assert.match(text, /independent read-only protective gate|review <slug>` opens the read-only text gate/i, `${name} keeps the review gate`);
    assert.match(text, /fix only the critical findings|fix only the critical findings it reports/i, `${name} fixes only named criticals`);
  }
  assert.match(flatAuthor, /never\s+self-approves/);
  assert.match(flatLight, /in the block that owns each one/);
});

test('review skill records the Fact Register as opt-in and keeps its read-only clauses', () => {
  assert.ok(review.includes('## The four read-only clauses'), 'the review read-only clauses remain');
  assert.match(review, /The skill edits no specification file; it may only append to `review\.md`/);
  assert.match(review, /Fact Register` is opt-in and absent by default/);
  assert.match(review, /symbol or token rather than by line number/);
  assert.ok(review.includes('APPROVED') && review.includes('CHANGES REQUESTED') && review.includes('BLOCKED'));
});

test('light lane facts: no heavy artifact or required section, Fact Register opt-in only', () => {
  assert.match(flatLight, /inline `unknown` note in the brief/);
  assert.match(flatLight, /no heavy artifact or new required section/);
  assert.match(flatLight, /`## Fact Register` section is opt-in and off by default for light briefs/);
  assert.match(flatLight, /never by line number/);
  assert.equal(light.includes('## Architecture'), false);
  assert.equal(light.includes('## Contracts'), false);
  assert.equal(light.includes('## Design'), false);
  assert.match(flatLight, /`review` stays an independent read-only protective gate/);
  assert.equal(/^## .*(second review|review loop)/im.test(author), false, 'the author adds no second review loop heading');
});
