// Text-only proof of the entry skill: the resolved-line rule, the one-question rule, the typed-command
// rule, the batch printed verbatim and the claim-line rule (Requirements 3.2, 3.3, 3.4, 3.7, 3.8,
// 12.13).
//
// The entry is one asset, so this test reads exactly one skill file and names no other skill's file:
// the invocation axis over the whole set belongs to the reference task (test/skills-internal.test.js),
// which reads this file as its input. Nothing here executes what the skill documents.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseFrontmatter } from '../src/frontmatter.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL = path.join(ROOT, 'assets', 'skills', 'entry', 'SKILL.md');

/** Read the asset as text with one normalised line ending, so a CRLF checkout reads like an LF one. */
function read(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

const skill = (() => {
  assert.ok(existsSync(SKILL), 'assets/skills/entry/SKILL.md must exist');
  return read(SKILL);
})();

const front = parseFrontmatter(skill);

/** The body lines of one level-two section, heading excluded. */
function section(text, heading) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  assert.notEqual(start, -1, `the entry carries the section "${heading}"`);
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break;
    body.push(line);
  }
  return body.join('\n');
}

cases("the entry declares itself as the user-invocable skill named speclevel (+2)", {
  "the entry declares itself as the user-invocable skill named speclevel": () => {
  assert.ok(front.ok, 'the entry opens with a frontmatter block');
  assert.equal(front.fields.name, 'speclevel');
  assert.ok((front.fields.description ?? '').trim().length > 0, 'the description is non-empty');
  assert.equal(front.fields.invocation, 'user', 'the entry carries the user invocation value');
  assert.ok(skill.length > 1200, `the entry is ${skill.length} characters`);
  assert.match(skill, /^# speclevel$/m);
},
  "free text is routed by an explicit general decision table and resolve is a helper": () => {
  const request = section(skill, '## The request');
  assert.ok(request.includes('speclevel resolve'), 'the entry names the resolve helper');
  assert.doesNotMatch(
    skill,
    /the only mapping|the resolution is the only|classify nothing yourself/i,
    'the stale "resolve is the only mapping" rule is gone',
  );
  for (const category of ['bug', 'broken', 'regression', 'crash', 'bugfix', 'new feature', 'endpoint', 'schema', 'auth', 'money', 'migration', 'deletion', 'bounded change']) {
    assert.ok(request.toLowerCase().includes(category), `the decision table names the "${category}" category`);
  }
  for (const verb of ['`fix`', '`task`', '`spec`', '`status`', '`review`', '`go`', '`close`', '`check`']) {
    assert.ok(request.includes(verb), `the decision table names the ${verb} verb`);
  }
  assert.match(request, /bugfix.*defect request.*take `fix`/s, 'a bugfix request takes fix, not the heavy spec');
  assert.match(request, /falls back to `new` or the heavy `spec` route merely because no stored\s+phrase matched/, 'no fallback to new/heavy on a phrase miss');
  assert.match(request, /ONE bounded question/, 'conflicting signals ask one bounded question');
  assert.match(request, /with no default to the heavy route/, 'the bounded question has no heavy default');
  assert.match(request, /Derive a short slug from the subject/, 'the agent derives the slug from the subject');
  assert.match(request, /prints one resolved line/, 'the resolution prints the one line');
  assert.match(request, /print that line/, 'the entry prints the resolved line');
},
  "the inferred command is confirmed by exactly one question and nothing is created first": () => {
  const request = section(skill, '## The request');
  assert.match(request, /asks? exactly one question/, 'one question, not a conversation');
  assert.match(request, /carries both/, 'the question carries the verb and the slug');
  assert.ok(
    request.includes('ok? (or name another verb)'),
    'the question offers the resolved command and another verb',
  );
  assert.ok(
    request.includes('creates nothing until the question is answered'),
    'nothing is created before the answer',
  );
},
});



cases("a typed command runs at once and asks nothing (+2)", {
  "a typed command runs at once and asks nothing": () => {
  const request = section(skill, '## The request');
  assert.ok(request.includes('speclevel <verb> <argument>'), 'the entry reads the typed form');
  assert.match(request, /run that command and print the line it printed/);
  assert.match(request, /Ask nothing/);
  assert.match(request, /he already chose the verb/, 'the typed path asks no classification question');
  const never = section(skill, '## What it never does');
  assert.match(never, /never falls back to `new` or the heavy route/, 'the never list keeps the free-text fallback ban');
  assert.doesNotMatch(never, /only mapping/, 'the never list drops the old only-mapping rule');
},
  "the batch is printed exactly as the command printed it, and the first row is claimed": () => {
  const dispatch = section(skill, '## Dispatch, and the batch');
  assert.match(dispatch, /exactly\s+as the command\s+printed it/, 'the batch is printed verbatim');
  assert.match(dispatch, /claim line of the first row/, 'the first row is the one that is claimed');
  assert.match(dispatch, /read the bundle that line\s+carries/, "the claimed row's bundle is read");
  assert.match(dispatch, /never (choose|pick) a task/i, 'the entry picks no task of its own');
  assert.match(dispatch, /never reorder the rows/i, 'the entry reorders no row');
},
  "reading verbs and moving verbs are named, and the two sets never swap": () => {
  const reading = section(skill, '## Reading is not moving');
  for (const verb of ['`list`', '`show`', '`status <slug>`']) {
    assert.ok(reading.includes(verb), `the read-only set names ${verb}`);
  }
  for (const verb of ['`start`', '`claim`', '`done`', '`release`', '`close`']) {
    assert.ok(reading.includes(verb), `the moving set names ${verb}`);
  }
  assert.match(reading, /write[s]? nothing/, 'the read-only verbs write nothing');
  assert.match(reading, /never\s+(interchanged|swapped)/, 'the two sets are never interchanged');
},
});



cases("the two sentences gate the approval and the start (+2)", {
  "the two sentences gate the approval and the start": () => {
  const sentences = section(skill, '## The two sentences');
  assert.ok(sentences.includes('I agree with the specification'), 'the approval sentence is quoted');
  assert.match(sentences, /without it the entry does not approve/i);
  assert.ok(sentences.includes('"begin"'), 'the start sentence is quoted');
  assert.match(sentences, /without it the entry does not\s+start/i);
  assert.match(sentences, /never invents his decision/);
},
  "the entry dispatches through the verb row and names no internal skill by hand": () => {
  const dispatch = section(skill, '## Dispatch, and the batch');
  assert.match(dispatch, /skill the verb's row names/, 'the row names the skill to load');
  assert.match(dispatch, /and no other/);
  assert.doesNotMatch(
    skill,
    /speclevel-(format|author|grill|execute|review)/,
    'a hand-written list of internal skills would be a second list of the set',
  );
},
  "the entry stays inside the repository boundaries: no Cyrillic": () => {
  // The closed forbidden-name list is asserted over every tracked file by test/packaging.test.js,
  // which scans this asset with the rest of the tree.
  assert.doesNotMatch(skill, /[\u0400-\u04FF]/u);
  assert.doesNotMatch(skill, /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u, 'no control characters');
},
});
