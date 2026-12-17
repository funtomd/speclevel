// Text-only proof of the compact grill skill: the reading before the first question, the bounded
// round with the recommended answer first, the where-written rule of each lane, the rejected
// register and the no-invention rule. The skill is an asset, so this test reads it as text.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL = path.join(ROOT, 'assets', 'skills', 'internal', 'speclevel-grill', 'SKILL.md');
const TEMPLATE = path.join(ROOT, 'assets', 'templates', 'grill.md');
const HEAVY_ARTIFACTS = ['intent.md', 'architecture.md', 'contracts/', 'tasks.md', 'grill.md'];
const PLACEHOLDER_MARKERS = ['NEEDS CLARIFICATION', 'TBD', 'TODO', 'FIXME', '???'];

function read(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function flat(text) {
  return text.replace(/\s+/g, ' ');
}

const skill = (() => {
  assert.ok(existsSync(SKILL), 'assets/skills/internal/speclevel-grill/SKILL.md must exist');
  return read(SKILL);
})();
const text = flat(skill);

test('the skill is compact, internal and reads the specification before its first question', () => {
  const bytes = statSync(SKILL).size;
  assert.ok(bytes >= 2500 && bytes <= 6000, `the compact grill skill is ${bytes} bytes`);
  assert.match(skill, /^---\nname: speclevel-grill\ndescription: \S.*\ninvocation: internal\n---\n/);
  assert.match(skill, /^# Grill a specification$/m);
  assert.match(text, /reached only through a verb/);
  assert.match(text, /never loads itself/);
  assert.equal(/[\u0400-\u04FF]/u.test(skill), false, 'the skill carries no Cyrillic');
  assert.match(text, /Read the specification's own files once before asking/);
  for (const artifact of HEAVY_ARTIFACTS) {
    assert.ok(skill.includes(artifact), `the skill reads ${artifact} first`);
  }
  assert.ok(skill.includes('brief.md'), 'the light lane reads its brief first');
  assert.match(text, /A fact that stands in those files is never asked/);
  assert.match(text, /recoverable\s+by reading one more line is a reading defect/);
});

test('the round is bounded and every question carries a recommended answer first', () => {
  assert.match(text, /at most four questions in a round/);
  assert.match(text, /\*\*Recommended\.\*\*/);
  assert.match(text, /recommended answer|recommendation/);
  assert.match(text, /at least three\s+answered questions in its first round/);
  assert.match(text, /G_UNBOUNDED_ROUND/);
  assert.match(text, /preserves every\s+source clause; an exclusion quotes the clause it limits/);
  assert.match(text, /name the control\s+\(element, label, default, reset\)/);
  assert.match(text, /GRILL_ANSWER_IS_RECOMMENDATION/);
  assert.match(text, /G_ANSWER_NO_EFFECT/);
});

test('the round is written where each lane keeps it and never twice', () => {
  assert.match(text, /One block per question: `### Q<N>\. <text>`/);
  assert.ok(skill.includes('**Answer.**'));
  assert.ok(skill.includes('**Change.**'));
  assert.match(text, /GRILL_CHANGE_UNLINKED/);
  assert.match(text, /changed brief lines/);
  assert.match(skill, /^Questions: none \u2014 .+\.$/m, 'the no-questions line is spelled exactly');
  assert.match(text, /never write both/);
});

test('the rejected register is read first and refuses a repeated proposal', () => {
  assert.ok(skill.includes('# Rejected: <slug>'));
  for (const field of ['Requested.', 'Refused.', 'Reason.', 'Reopen when.']) {
    assert.ok(skill.includes(field), `the record names its ${field} line`);
  }
  assert.ok(skill.includes('G_REJECTED_REPROPOSED'));
  assert.match(text, /only new evidence lifts the ban/);
  assert.match(text, /RESOLVE_TO_<VERB>/);
  assert.match(text, /never edits the phrase table/);
  for (const marker of PLACEHOLDER_MARKERS) {
    assert.equal(skill.includes(marker), false, `the skill leaves no ${marker} stub behind`);
  }
});

test('code facts are looked up with a cited fallback and decisions are copied into the artifact', () => {
  assert.match(text, /codebase indexing tool/);
  assert.match(text, /file:line/);
  assert.match(text, /\btests\b/);
  assert.match(text, /CLI help/);
  assert.match(text, /checked fact with a citation/);
  assert.match(text, /nothing is invented/);
  assert.match(text, /never guess/);
  assert.match(text, /grill asks it and records it as a decision/);
  assert.match(text, /answer is copied into the criterion or contract/);
  assert.match(text, /no rule is invented by the author/);
  assert.match(text, /never only in `grill\.md`/);
});

test('the grill template ships the recommended paragraph and the three-answer floor', () => {
  assert.ok(existsSync(TEMPLATE), 'assets/templates/grill.md must exist');
  const template = read(TEMPLATE);
  const headings = template.split('\n').filter((line) => /^### Q\d+\. \S/.test(line));
  assert.ok(headings.length >= 3, `the template opens ${headings.length} questions, below the floor`);
  const recommended = template
    .split('\n')
    .filter((line) => line.startsWith('**Recommended.**'))
    .map((line) => line.replace('**Recommended.**', '').trim());
  assert.equal(recommended.length, headings.length, 'every question carries a **Recommended.** paragraph');
  assert.ok(template.split('\n').some((line) => line.startsWith('<!--') && line.includes('three answered questions')));
  assert.match(skill, /\*\*Recommended\.\*\*/);
  assert.match(text, /at least three\s+answered questions/);
});
