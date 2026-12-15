// Text-only proof of the authoring-closure rules in the author, grill and light skills and the intent
// template: fact lookup with a cited fallback, the Fact Register, no invention, grill decisions as
// facts, the pre-review closure audit, the unchanged review gate and the light-lane form of the rules.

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
    assert.match(text, /when (such a tool or index )?(is )?available/, `${name} states the tool is used when available`);
  }
  assert.match(flatAuthor, /when no index or tool is present, use the fallback of direct file:line reads, tests or CLI help, and cite the source/);
  assert.match(flatGrill, /Code facts are looked up before they are asked/i);
});

test('Fact Register: the two-column table and its four source shapes', () => {
  for (const [name, text] of [['author', flatAuthor], ['template', flatTemplate]]) {
    assert.ok(text.includes('`## Fact Register`') || text.includes('## Fact Register'), `${name} names the heading`);
    assert.ok(text.includes('| fact | source |'), `${name} names the two-column header`);
    for (const shape of ['path:line', 'cmd: <command>', 'grill: Q<n>', 'unknown: <reason>']) {
      assert.ok(text.includes(shape), `${name} names the source shape ${shape}`);
    }
  }
});

test('no invention: checked facts with citations, unknown or asked, never guessed', () => {
  for (const [name, text] of [['author', flatAuthor], ['grill', flatGrill], ['light', flatLight]]) {
    assert.match(text, /every claim is a checked fact with a citation/i, `${name} requires a checked citation`);
    assert.match(text, /nothing is invented/i, `${name} forbids invention`);
    assert.match(text, /never\s+guess(ed)?/, `${name} forbids guessing`);
  }
  assert.match(flatAuthor, /asked of the owner or marked unknown with a reason/);
  assert.match(flatGrill, /asked of the owner or marked unknown with a reason/);
  assert.match(flatLight, /Ask the owner or write an inline `unknown` note in the brief/);
});

test('grill decisions as facts: the answer lives in the criterion or contract, not only the log', () => {
  assert.match(flatGrill, /new-behaviour answer is copied into the criterion or contract it changes as well as into the log/);
  assert.match(flatGrill, /never only in `grill\.md`/);
  assert.match(flatAuthor, /A grill decision lives in the criterion or contract it changes as well as in `grill\.md`, never only in the log/);
  assert.match(flatAuthor, /audit finding that a decision is missing from the normative artifact is fixed/);
});

test('closure audit: closed sets, no-op conflict, ownership, citations and stale references before review', () => {
  for (const [name, text] of [['author', flatAuthor], ['light', flatLight]]) {
    assert.match(text, /closure audit/i, `${name} names the closure audit`);
    if (name === 'author') {
      for (const word of ['guards', 'check ids', 'events', 'statuses']) {
        assert.ok(text.includes(word), `the author audit names ${word}`);
      }
    }
    assert.match(text, /closed-set cross references between contracts and code/i);
    assert.match(text, /no-op promise against a side.?effecting? statement|no-op promise against a side effect/i);
    assert.match(text, /ownership of (every )?new parsers?, fields? or entit(y|ies)/i);
    assert.match(text, /citations/);
    assert.match(text, /stale references after edits/);
    assert.match(text, /`check --all`/);
  }
  assert.match(flatAuthor, /After every block and before `review`, run a pre-review closure audit/);
  assert.match(flatAuthor, /fixed in the block that owns it/);
});

test('second closure audit: six additional pre-review audit questions in the author skill', () => {
  assert.match(flatAuthor, /A second closure audit asks six further questions before review is called/);
  assert.match(flatAuthor, /read each Fact Register `path:line` citation and verify the cited line says what the fact claims/i);
  assert.match(flatAuthor, /check every JSON key set names all keys and binds to its owning object or array/i);
  assert.match(flatAuthor, /check every input placeholder states its resolution rule/i);
  assert.match(flatAuthor, /check every CLI behaviour claim cites the deciding code or test line/i);
  assert.match(flatAuthor, /check every new verb-table row names its neighbour position and every row field/i);
  assert.match(flatAuthor, /check task requirement references and acceptance criteria cover each other both ways/i);
});

test('resolution and key sets: open input resolution rules and JSON key sets are grilled decisions', () => {
  assert.match(flatGrill, /When the source leaves an input resolution rule or an exact JSON key set open/);
  assert.match(flatGrill, /the grill asks it and records it as a decision before the text is written/);
  assert.match(flatGrill, /the answer is copied into the criterion or contract/);
  assert.match(flatGrill, /no rule is invented by the author/);
});

test('review unchanged: the second closure audit keeps review as the independent protective gate', () => {
  assert.ok(review.includes('## The four read-only clauses'), 'the review read-only clauses remain');
  assert.match(review, /The skill edits no specification file; it may only append to `review\.md`/);
  assert.match(flatAuthor, /`review` remains an independent read-only protective gate/);
  assert.match(flatAuthor, /the author never self-approves, never waives a finding/);
  assert.match(flatAuthor, /adds no second review step or review loop/);
  assert.match(flatAuthor, /An open finding is fixed in the block that owns it, and `check --all` is run again/);
});

test('review unchanged: the independent read-only protective gate and its verdict grammar', () => {
  assert.ok(review.includes('## The four read-only clauses'), 'the review read-only clauses remain');
  assert.match(review, /may not edit any artifact/i, 'the review never edits an artifact');
  assert.match(review, /The skill edits no specification file; it may only append to `review\.md`/);
  assert.match(review, /`APPROVED`/, 'the review verdict grammar keeps APPROVED');
  assert.match(review, /`CHANGES REQUESTED`/, 'the review verdict grammar keeps CHANGES REQUESTED');
  assert.match(review, /`BLOCKED`/, 'the review verdict grammar keeps BLOCKED');
  assert.match(review, /`EDIT_REFUSED`/, 'the review refusal stays in its grammar');
  assert.match(flatAuthor, /`review` remains an independent read-only protective gate/);
  assert.match(flatAuthor, /the author never self-approves, never waives a finding/);
  assert.match(flatAuthor, /adds no second review step or review loop/);
});

test('light lane facts: the rules apply to a brief without a heavy artifact or required section', () => {
  assert.match(flatLight, /inline `unknown` note in the brief/);
  assert.match(flatLight, /no `## Fact Register` section, no heavy artifact or new required section/);
  assert.equal(light.includes('## Architecture'), false);
  assert.equal(light.includes('## Contracts'), false);
  assert.equal(light.includes('## Design'), false);
  assert.match(flatLight, /`review` stays an independent read-only protective gate/);
  assert.match(flatAuthor, /adds no second review step or review loop/);
  assert.equal(/^## .*(second review|review loop)/im.test(author), false, 'the author adds no second review loop heading');
});
