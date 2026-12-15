// Text-only proof of the grill skill (Requirements 8.1 and 8.2): the reading that precedes the first
// question, the bound, the refusals, the round file of each lane, the answer-to-change rule and the
// rejected register it reads first.
// The skill is an asset, not code, so this test reads it as text and executes nothing it documents.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL = path.join(ROOT, 'assets', 'skills', 'internal', 'speclevel-grill', 'SKILL.md');
const TEMPLATE = path.join(ROOT, 'assets', 'templates', 'grill.md');
const CONTRACT = path.join(ROOT, 'specs', 'speclevel-mvp', 'contracts', 'principles.md');
// The heavy lane's own files: the skill reads them before its first question, and grill.md is read as
// the earlier round's record rather than written over.
const HEAVY_ARTIFACTS = ['intent.md', 'architecture.md', 'contracts/', 'tasks.md', 'grill.md'];
// A placeholder in the skill's own text would be a stubbed step: every step it names, the register
// included, is written out instead of being marked.
const PLACEHOLDER_MARKERS = ['NEEDS CLARIFICATION', 'TBD', 'TODO', 'FIXME', '???'];

/** Read an asset as text with one normalised line ending, so a CRLF checkout reads like an LF one. */
function read(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so the boundary test skips with the missing path instead of failing the suite.
const CONTRACT_LIVE = (() => {
  try {
    return { text: read(CONTRACT), missing: null };
  } catch {
    return {
      text: null,
      missing: 'the live specification is absent: specs/speclevel-mvp/contracts/principles.md',
    };
  }
})();

const skill = (() => {
  assert.ok(existsSync(SKILL), 'assets/skills/internal/speclevel-grill/SKILL.md must exist');
  return read(SKILL);
})();

function forbiddenNames() {
  const contract = CONTRACT_LIVE.text;
  const block = contract
    .slice(contract.indexOf('### Forbidden names, as data'))
    .match(/```[a-z]*\r?\n([\s\S]*?)```/);
  assert.ok(block, 'the principles contract must carry the closed list in a fenced block');
  return block[1].split('\n').map((line) => line.trim()).filter(Boolean);
}

function wholeWord(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu');
}

cases("the skill exists, names itself, is internal and is long enough to be a skill (+2)", {
  "the skill exists, names itself, is internal and is long enough to be a skill": () => {
  assert.ok(skill.length > 2000, `the skill is ${skill.length} characters`);
  assert.match(skill, /^---\nname: speclevel-grill\ndescription: \S.*\ninvocation: internal\n---\n/);
  assert.match(skill, /^# /m);
  assert.match(skill, /reached only through a verb/);
  assert.match(skill, /never loads itself/);
},
  "it reads the specification and its brief before its first question": () => {
  assert.match(skill, /before it asks its first question/);
  for (const artifact of HEAVY_ARTIFACTS) {
    assert.ok(skill.includes(artifact), `the skill reads ${artifact} first`);
  }
  assert.ok(skill.includes('brief.md'), 'the light lane reads its brief first');
  assert.match(skill, /A fact that stands in those files is never asked/i);
  assert.match(skill, /A question whose answer is recoverable by reading one more line/i);
},
  "the round is bounded and every question carries a recommended answer": () => {
  assert.match(skill, /A round asks at most four questions/);
  assert.match(skill, /every question carries a recommended answer/);
  assert.ok(skill.includes('**Recommended.**'), 'the skill names the recommended-answer marker');
  assert.match(skill, /The recommended answer comes first/);
  assert.match(skill, /the log's own check needs\s+three answered questions/);
},
  "a recommendation preserves every source clause and an exclusion quotes the clause it limits": () => {
  assert.match(skill, /When the source names an action a user performs/);
  assert.match(skill, /name the control \(element, label,\s+default, reset\) and record it as a criterion/);
  assert.match(skill, /A recommendation must preserve every source clause; an\s+exclusion quotes the clause it limits\./);
  assert.match(skill, /A non-goal may exclude a user-visible control only with a\s+grill question that quotes the source clause/);
  assert.doesNotMatch(skill, /removes or redefines a behaviour the source sentence names is forbidden/);
  assert.doesNotMatch(skill, /`\*\*Change\.\*\*` paragraph\s+quotes the source clause it interprets or limits/);
  assert.doesNotMatch(skill, /never dropped as a "default"/);
},
});



cases("a round past the bound is G_UNBOUNDED_ROUND, naming the question (+2)", {
  "a round past the bound is G_UNBOUNDED_ROUND, naming the question": () => {
  assert.ok(skill.includes('G_UNBOUNDED_ROUND'), 'the skill names the bound refusal');
  assert.match(skill, /G_UNBOUNDED_ROUND`, naming the question that\s+exceeded the bound/);
},
  "the round is written where each lane keeps it, and never twice": () => {
  assert.match(skill, /The heavy lane writes `grill\.md`/);
  assert.match(skill, /### Q<N>\. /, 'the question heading form is spelled out');
  assert.ok(skill.includes('**Answer.**'), 'the answer paragraph is spelled out');
  assert.ok(skill.includes('**Change.**'), 'the change paragraph is spelled out');
  assert.match(skill, /The light lane writes changed brief lines/);
  assert.match(skill, /the line after `State:`/, 'the no-questions line is positional');
  assert.match(skill, /^Questions: none \u2014 \S.*\.$/m, 'the no-questions line is spelled exactly');
  assert.match(skill, /the two legal outcomes/);
  assert.match(skill, /never writes both/);
},
  "an answer that changes nothing is G_ANSWER_NO_EFFECT, naming the question": () => {
  assert.ok(skill.includes('G_ANSWER_NO_EFFECT'), 'the skill names the no-effect refusal');
  assert.match(skill, /changes no line of the brief/);
  assert.match(skill, /naming the question/);
  assert.match(skill, /an answer that changes nothing is not\s+a decision/i);
},
});



cases("the register step reads its records first and refuses a repeat, naming the record (+1)", {
  "the register step reads its records first and refuses a repeat, naming the record": () => {
  assert.match(skill, /## The rejected register/);
  assert.match(skill, /reads every record of the specification before it asks its first question/);
  assert.match(skill, /`# Rejected: <slug>`/, 'the record heading is spelled out');
  for (const field of ['Requested.', 'Refused.', 'Reason.', 'Reopen when.']) {
    assert.ok(skill.includes(field), `the record names its ${field} line`);
  }
  assert.ok(skill.includes('G_REJECTED_REPROPOSED'), 'the skill names the refusal it owns');
  assert.match(skill, /naming the record it repeats/);
  assert.match(skill, /RESOLVE_TO_<VERB>/, 'the misroute rule id template is spelled out');
  assert.match(skill, /never edits the phrase table/);
  assert.match(skill, /New evidence is the only thing that lifts the\s+ban/);
  for (const marker of PLACEHOLDER_MARKERS) {
    assert.equal(skill.includes(marker), false, `the skill leaves no ${marker} stub behind`);
  }
},
  "the grill template ships the recommended paragraph and the three-answer floor": () => {
  assert.ok(existsSync(TEMPLATE), 'assets/templates/grill.md must exist');
  const template = read(TEMPLATE);

  const headings = template.split('\n').filter((line) => /^### Q\d+\. \S/.test(line));
  assert.ok(headings.length >= 3, `the template opens ${headings.length} question(s), fewer than the floor allows`);

  const recommended = template
    .split('\n')
    .filter((line) => line.startsWith('**Recommended.**'))
    .map((line) => line.replace('**Recommended.**', '').trim());
  assert.equal(recommended.length, headings.length, 'every question carries a **Recommended.** paragraph');
  for (const paragraph of recommended) {
    assert.ok(paragraph !== '', 'the recommended paragraph carries placeholder text');
  }

  const floor = template.split('\n').find((line) => line.startsWith('<!--') && line.includes('three answered questions'));
  assert.ok(floor, 'the template names the three-answer floor in one comment line');

  // The shipped text says what the skill asks, so a copy of the template cannot fall behind the round.
  assert.match(skill, /every question carries a recommended answer/);
  assert.match(skill, /asks at least three questions/);
  assert.match(skill, /\*\*Recommended\.\*\*/);
},
});

test('the skill stays inside the repository boundaries: no Cyrillic, no forbidden name', { skip: CONTRACT_LIVE.missing || false }, () => {
  assert.doesNotMatch(skill, /[\u0400-\u04FF]/u);
  const names = forbiddenNames();
  assert.ok(names.length >= 6, `the closed list read ${names.length} names`);
  for (const name of names) {
    assert.doesNotMatch(skill, wholeWord(name), `the skill names "${name}"`);
  }
});

// The shipped template is what an author copies, so it has to carry the two things the skill demands
// of every round: a `**Recommended.**` paragraph per question, and the floor that a heavy
// specification answers three questions. The test reads both files: the skill for what it asks, the
// template for what it ships.
