// Text-only proof of the review skill: the five steps in order, every printed line the contract
// fixes, the round grammar shared with the two real rounds, the verdict vocabulary, the
// rationalization table and the read-only limits. The skill is an asset, not code, so this test
// reads it as text and exercises nothing.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL = path.join(ROOT, 'assets', 'skills', 'internal', 'speclevel-review', 'SKILL.md');
const REAL_REVIEW = path.join(ROOT, 'specs', 'speclevel-mvp', 'review.md');
const PRINCIPLES = path.join(ROOT, 'specs', 'speclevel-mvp', 'contracts', 'principles.md');
const HEADING_SHAPE = '## Round <n> — <date> — <agent> on <model>';
const RETURN_SHAPE = '<VERDICT> · <n> blockers · specs/<name>/review.md';

/** Read an asset as text with one normalised line ending, so a CRLF checkout reads the same as an LF one. */
function read(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so a test that reads the living review or contract skips with the missing path instead of failing.
function liveSpec(file, label) {
  try {
    return { text: read(file), missing: null };
  } catch {
    return { text: null, missing: `the live specification is absent: ${label}` };
  }
}

const REAL_REVIEW_LIVE = liveSpec(REAL_REVIEW, 'specs/speclevel-mvp/review.md');
const PRINCIPLES_LIVE = liveSpec(PRINCIPLES, 'specs/speclevel-mvp/contracts/principles.md');

const skill = (() => {
  assert.ok(existsSync(SKILL), 'assets/skills/internal/speclevel-review/SKILL.md must exist');
  return read(SKILL);
})();

/** The body lines of one level-two section, heading excluded. */
function section(text, heading) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  assert.notEqual(start, -1, `the skill carries the section "${heading}"`);
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break;
    body.push(line);
  }
  return body;
}

function tableRows(text, heading) {
  return section(text, heading)
    .filter((line) => line.startsWith('|'))
    .slice(2)
    .filter((line) => line.trim() !== '');
}

// The shipped register's rules with the kind of check each names, parsed the way the checker reads
// them: a rule line, then the first `Check:` line before the next rule.
function templateRules() {
  const text = read(path.join(ROOT, 'assets', 'templates', 'principles.md'));
  const lines = text.split('\n');
  const rules = [];
  for (let index = 0; index < lines.length; index += 1) {
    const head = /^(\d+)\. \*\*(.+?)\*\*(?: \(light\))? — /.exec(lines[index]);
    if (head === null) continue;
    let kind = null;
    for (let next = index + 1; next < lines.length; next += 1) {
      const check = /^\s*Check:\s*(\w+)(.*)$/.exec(lines[next]);
      if (check !== null) {
        kind = check[1];
        break;
      }
      if (/^\d+\. \*\*/.test(lines[next])) break;
    }
    rules.push({ number: head[1], title: head[2].trim(), kind });
  }
  return rules;
}

function forbiddenNames() {
  const contract = PRINCIPLES_LIVE.text;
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

cases("the skill exists, carries a name, a description and the internal flag, and is long enough to be a skill (+2)", {
  "the skill exists, carries a name, a description and the internal flag, and is long enough to be a skill": () => {
  assert.ok(skill.length > 2000, `the skill is ${skill.length} characters`);
  assert.match(skill, /^---\nname: speclevel-review\ndescription: .+\ninvocation: internal\n---\n/);
  assert.match(skill, /^# Review a specification$/m);
},
  "the review instruction asks for one pass over the whole specification and no per-artifact pass": () => {
  const agent = read(path.join(ROOT, 'assets', 'agents', 'review.md'));
  for (const [name, text] of [['the skill', skill], ['the agent', agent]]) {
    assert.match(text, /one read-only pass (over|on) the whole specification/i, `${name} asks for one pass over the whole specification`);
    assert.match(text, /no pass per artifact|never one pass per artifact/i, `${name} forbids a per-artifact pass`);
    assert.doesNotMatch(text, /one pass for each artifact|start one pass per artifact|one read-only pass per artifact/i, `${name} still fans out`);
    assert.doesNotMatch(text, /run one more pass over the links|merge pass over the links/i, `${name} still runs a separate merge pass`);
    for (const artifact of ['intent.md', 'architecture.md', 'tasks.md', 'grill.md', 'contracts/']) {
      assert.ok(text.includes(artifact), `${name} names ${artifact} among the files the pass reads`);
    }
  }
},
  "the five steps appear as headings in contract order": () => {
  const positions = ['## Step 1', '## Step 2', '## Step 3', '## Step 4', '## Step 5'].map((step) =>
    skill.indexOf(step),
  );
  assert.ok(positions.every((position) => position !== -1), 'every step heading exists');
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), 'the step headings appear in order');
  for (const artifact of ['intent.md', 'architecture.md', 'tasks.md', 'grill.md', 'contracts/']) {
    assert.ok(skill.includes(artifact), `the one pass names ${artifact}`);
  }
},
});
// The one-pass rule: both lanes read the whole specification once, so no shipped instruction may send
// a reviewer to a pass per artifact, to a concurrent batch of passes, or to a separate merge pass.
cases("step 1 prints the mechanics line the checker supplies and nothing it invented (+2)", {
  "step 1 prints the mechanics line the checker supplies and nothing it invented": () => {
  assert.ok(skill.includes('speclevel check --json'));
  assert.ok(skill.includes('check: <n> tasks, <c> critical'));
  const step = section(skill, '## Step 1 — The mechanical check, first').join('\n');
  assert.match(step, /before you read anything else/i);
},
  "the review step sends a check only after a change, and the author skill says the same": () => {
  const step = section(skill, '## Step 1 — The mechanical check, first').join('\n');
  assert.match(step, /only when the specification changed since the last check/i);
  assert.match(step, /`RUN_REDUNDANT_CHECK`/, 'the qualifier names the finding that reports a redundant run');
  assert.match(step, /waste rather than\s+evidence/i, 'and says why in one clause');

  const author = read(path.join(ROOT, 'assets', 'skills', 'internal', 'speclevel-author', 'SKILL.md'));
  assert.match(author, /a second `--all` with nothing changed is the only redundant one/, 'the author skill states when a re-check is redundant');
},
  "step 2 reads the whole specification in one pass and prints start and outcome": () => {
  const step = section(skill, '## Step 2 — One read-only pass over the whole specification').join('\n');
  assert.match(step, /one read/, 'the pass reads every artifact and every contract in one read');
  assert.match(step, /no pass per artifact/i, 'a per-artifact pass is refused');
  assert.match(step, /no separate merge pass/i, 'a separate merge pass is refused');
  assert.ok(skill.includes('pass start 20:31:07'));
  assert.ok(skill.includes('pass ok 3 findings 41s'));
  assert.match(step, /`BLOCKED`/, 'an unreadable artifact still ends the run');
},
});

// The two skills answered the same question differently: the author skill calls a second `check` with
// nothing fixed in between `RUN_REDUNDANT_CHECK`, while the review skill's first step required it
// unconditionally. The review step now carries the same qualifier, and the author's sentence stands.
cases("step 2 judges the links between the artifacts in the same pass (+2)", {
  "step 2 judges the links between the artifacts in the same pass": () => {
  const step = section(skill, '## Step 2 — One read-only pass over the whole specification').join('\n');
  assert.match(step, /requirement no\s+task cites/i);
  assert.match(step, /contract no architecture section names/i);
  assert.match(step, /grill answer the intent contradicts/i);
},
  "step 3 reads the rejected register, and no pass judges the links before it": () => {
  const register = section(skill, '## Step 3 — The rejected register, before the verdict').join('\n');
  assert.match(register, /`amendments\/rejected\/`/);
  assert.match(register, /the register lifts no finding by itself/i);
},
  "step 4 documents the round heading shape the checker reads": () => {
  assert.ok(skill.includes(HEADING_SHAPE));
  assert.ok(skill.includes('**Verdict: '));
  assert.ok(skill.includes('**Verdict: <V>** · mode light · <b> blockers'), 'the sample verdict line carries the mode after the verdict, as the contract shows');
  assert.ok(skill.includes('· <b> blockers'));
  assert.ok(skill.includes('<file>:<line> — <what is wrong> — <what to do instead>'));
  const step = section(skill, '## Step 4 — Write the round').join('\n');
  assert.match(step, /never rewrite an earlier round/i);
},
});
cases("step 5 records the round through the verb and returns one line (+2)", {
  "step 5 records the round through the verb and returns one line": () => {
  assert.ok(skill.includes(RETURN_SHAPE));
  assert.ok(skill.includes('speclevel review <name> --scope --agreed-by <identity>'), 'step 5 records through the review verb without retyped paths');
  assert.ok(skill.includes('speclevel record <name> --scope <paths>'), 'record stays the explicit verb for a hand round');
  const step = section(skill, '## Step 5 — Record the round and return one line').join('\n');
  assert.match(step, /copies the verdict, the date and the blocker count out\s+of the last round/i);
  assert.match(step, /exactly one line and nothing else/i);
},
  "step 5 defines the scope as the checker does": () => {
  const step = section(skill, '## Step 5 — Record the round and return one line').join('\n');
  assert.match(step, /every file under\s+`contracts\/`/i);
  assert.match(step, /every path an amendment fragment supersedes/i);
  assert.match(step, /outputs of the\s+tasks the round read/i);
  assert.match(step, /explicit path list still\s+wins/i);
  assert.match(step, /`E_RECORD_SCOPE_NARROW`/);
},
  "an amendment is reviewed as a delta, not as a second whole-specification pass": () => {
  const delta = flatten(section(skill, '## An amendment is reviewed as a delta').join('\n'));
  assert.match(
    delta,
    /the amendment file, the fragments it names in `## Fragments`, and its `evidence`/i,
    'the delta reads the amendment, the fragments it names and its evidence, and nothing else',
  );
  assert.match(delta, /whole-specification review is never re-run/i, 'the whole-spec pass is never re-run');
  assert.match(delta, /two rounds per revision/i, 'the budget is two rounds per revision');
  assert.match(delta, /appends its verdict to the amendment file/i, 'the verdict lands in the amendment file');
  const start = skill.indexOf('## An amendment is reviewed as a delta');
  assert.ok(start > skill.indexOf('## Step 5'), 'the delta section follows the five steps');
  assert.ok(start < skill.indexOf('## The frontmatter of intent.md'), 'the delta section precedes the frontmatter');
},
});

// The definition the checker compares against, written identically in the skill: the artifacts, the
// contracts and the amendment fragments. A task's own output is never part of it, because the code a
// round approves may not exist yet.
// The amendment paragraph of the review contract: a delta is judged on three reads, two rounds per
// revision, its verdict appended to the amendment itself, and no second whole-specification pass.
test('the documented round heading parses against the two real rounds', { skip: REAL_REVIEW_LIVE.missing || false }, () => {
  assert.ok(skill.includes('on <model>'), 'the shape carries the model clause');
  const headings = REAL_REVIEW_LIVE.text
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.startsWith('## Round '));
  // The reviewing skill appends one round per review, so the count only grows: two are the baseline.
  assert.ok(headings.length >= 2, `this specification holds ${headings.length} rounds, at least the two it shipped`);
  const shape = /^## Round \d+ — \d{4}-\d{2}-\d{2}(?: ~\d{2}:\d{2})? — \S.*$/;
  for (const heading of headings) {
    assert.match(heading, shape);
  }
  assert.match(headings[0], / on `/, 'the first round names its model after "on"');
});
// The solo close has to be findable from the skill a session reads: a bench cell closed every task
// and then never learned the flag existed, because nothing it read named it.
cases("the skill names the solo close, with its reason and the strict check (+2)", {
  "the skill names the solo close, with its reason and the strict check": () => {
  assert.match(
    skill,
    /`close <name> --self-review --reason "<why>"` closes and records the\s+reason in the closing round/,
  );
  assert.match(skill, /`check --strict` fails on that record/);
},
  "the skill states the manual approval path beside the recorded one": () => {
  assert.match(skill, /`status <name> approved\s*--agreed-by <who>` remains the manual path for a review that lives outside this ledger/);
  assert.match(skill, /`review` is the\s*path a normal flow uses/);
},
  "the three verdict words, the recording verb and the status rule are stated": () => {
  for (const verdict of ['APPROVED', 'CHANGES REQUESTED', 'BLOCKED']) {
    assert.ok(skill.includes(verdict), `the skill names ${verdict}`);
  }
  for (const field of ['verdict', 'reviewed', 'blockers']) {
    assert.ok(skill.includes(`\`${field}\``), `the skill names the ${field} field`);
  }
  const frontmatter = section(skill, '## The frontmatter of intent.md').join('\n');
  assert.match(frontmatter, /`speclevel record`/, 'the verb writes the fields the gate reads');
  assert.match(frontmatter, /no field is typed by hand/i, 'the frontmatter is not rewritten by hand');
  assert.match(frontmatter, /leaves the status exactly as the review found it/);
  assert.doesNotMatch(skill, /write three fields/, 'the skill still tells a reader to type the fields');
},
});


cases("a blocker that touches a rule cites violates principle <n> (+2)", {
  "a blocker that touches a rule cites violates principle <n>": () => {
  assert.ok(skill.includes('violates principle <n>'));
  for (const rule of templateRules().filter((entry) => entry.kind === 'review')) {
    assert.ok(
      skill.includes(`violates principle ${rule.number}`),
      `the rubric carries principle ${rule.number}`,
    );
  }
},
  "the rubric answers every review rule the shipped register holds": () => {
  const rubric = section(skill, '## The review rubric').join('\n');
  const reviewNumbers = templateRules()
    .filter((rule) => rule.kind === 'review')
    .map((rule) => rule.number);
  const rubricNumbers = [...rubric.matchAll(/^\|\s*(\d+)\s*—\s*[^|]+\|/gm)].map((match) => match[1]);

  assert.deepEqual(
    [...rubricNumbers].sort(),
    [...reviewNumbers].sort(),
    'the rubric names every review rule, and no rule it does not hold',
  );
},
  "every rubric reference names the template rule whose statement matches its topic": () => {
  const rubric = section(skill, '## The review rubric').join('\n');
  const template = read(path.join(ROOT, 'assets', 'templates', 'principles.md'));
  const rules = new Map(
    [...template.matchAll(/^(\d+)\. \*\*(.+?)\*\*(?: \(light\))? — /gm)].map((match) => [match[1], match[2].trim()]),
  );
  const refs = [...rubric.matchAll(/^\|\s*(\d+)\s*—\s*([^|]+?)\s*\|/gm)];

  assert.equal(refs.length, templateRules().length, 'the rubric names every rule of the register');
  for (const [, number, topic] of refs) {
    assert.equal(rules.get(number), topic, `principle ${number} is "${topic}" in the shipped register`);
  }
},
});


// The seam rule: the one pass owns both judgements, records both answers whether they pass or fail,
// and neither judgement joins the closed principle register.
cases("the rubric asks the two seam questions in the pass and records both answers (+2)", {
  "the rubric asks the two seam questions in the pass and records both answers": () => {
  const rubric = section(skill, '## The review rubric').join('\n');
  assert.match(rubric, /pass answers two further rubric questions/i, 'the pass owns both questions');
  assert.match(rubric, /each `Misses` line[^.]*blind spot the seam can\s+actually produce/i);
  assert.match(rubric, /the single `none — <reason>` line really stand\s+beside no owning tests/i);
  assert.match(rubric, /records both answers[^.]*whether they pass or fail/i, 'a passing answer is recorded too');
  for (const citation of ["the block's heading line", 'the `none` line']) {
    assert.ok(rubric.includes(citation), `a failing answer cites ${citation}`);
  }
  assert.match(rubric, /neither question is a\s+principle/i);
  assert.match(rubric, /principle register is closed/i);
  const rows = tableRows(skill, '## The review rubric');
  assert.equal(rows.length, 6, `the principle table keeps its ${rows.length} rows`);
  assert.deepEqual(
    rows.map((row) => row.split('|')[1].trim()),
    [
      '1 — Dependencies',
      '2 — Permissions and roles',
      '3 — Error conditions',
      '4 — State transitions',
      '5 — Budgets',
      '6 — Rollout and rollback',
    ],
    'the principle table names all six review rules and no seam row',
  );
},
  "the pass reads the rejected register before it judges and names the record a repeat copies": () => {
  const register = flatten(section(skill, '## Step 3 — The rejected register, before the verdict').join('\n'));
  assert.match(register, /before the pass judges, it reads the specification's rejected register/i);
  assert.ok(register.includes('`amendments/rejected/`'), 'the pass names the register directory');
  assert.match(register, /a blocker that repeats a refused change, with no new evidence, names the record it repeats/i);
  assert.match(register, /new evidence is the only thing that lifts the ban/i);
  assert.match(register, /it is written in the specification with its own citation/i);
  assert.match(flatten(skill), /the round records the register it read — the records under `amendments\/rejected\/`/i);
},
  "the rationalization table has four or five rows and the unclear-task rule is carried": () => {
  const rows = tableRows(skill, '## Rationalization table');
  assert.ok(rows.length >= 4 && rows.length <= 5, `the table has ${rows.length} rows`);
  assert.match(skill, /An unclear task is not a task/i);
  assert.ok(skill.includes('TASK_UNCLEAR'));
  assert.match(skill, /make it work/);
},
  "the assertion-quote trace covers universal claims and cells referencing new tests": () => {
  const trace = flatten(section(skill, '### The assertion-quote trace').join('\n'));
  for (const word of ['`all`', '`every`', '`each`', '`any`', '`unchanged`', '`still`']) {
    assert.ok(trace.includes(word), `the trace names the universal word ${word}`);
  }
  assert.match(trace, /each cell that references a criterion whose test was added by this change/, 'newly added tests are traced');
  assert.match(trace, /exact assertion from the named test: `file:line` plus the `expect\(\.\.\.\)` or assert\s+expression/, 'the exact assertion is quoted with file and line');
  assert.match(trace, /A paraphrase or a tick is not accepted/, 'a paraphrase or a tick is rejected');
  assert.match(trace, /When the test exercises only one value, the claim\s+must name that value or the test must loop over the declared set; otherwise it is a blocker/, 'a single-value test must name the value or loop');
  assert.match(trace, /In the same round/, 'the trace adds no new pass or round');
},
  "the review asks the additive-API question and the two UI questions": () => {
  const questions = flatten(section(skill, '### API and UI questions').join('\n'));
  assert.match(questions, /Does the diff change the semantics, order or return shape of an existing export\?/, 'the additive API question is asked');
  assert.match(questions, /If yes, quote the source sentence that asks for it; otherwise it is a blocker/, 'a changed export needs a source sentence or is a blocker');
  assert.match(questions, /closed label set \(`Low`, `Normal`, `High`\) is declared once as one exported\s+constant or array and imported by the component, not repeated in the template or component/, 'the label set is declared once and imported');
  assert.match(questions, /repeated row control needs a unique accessible name \(`Priority for\s+<text>`\), not the same `aria-label` on every row/, 'each repeated row control has a unique accessible name');
},
});
// The retro-register rule: the pass reads the refused decisions before it judges, a repeat of one is
// a blocker that names the record, and the round says which register it read.
test('the skill stays inside the repository boundaries: no Cyrillic, no forbidden name', { skip: PRINCIPLES_LIVE.missing || false }, () => {
  assert.doesNotMatch(skill, /[\u0400-\u04FF]/u);
  const names = forbiddenNames();
  assert.ok(names.length >= 6, `the closed list read ${names.length} names`);
  for (const name of names) {
    assert.doesNotMatch(skill, wholeWord(name), `the skill names "${name}"`);
  }
});
cases("the skill may not edit any artifact and says so (+2)", {
  "the skill may not edit any artifact and says so": () => {
  assert.match(skill, /may not edit any artifact/i);
  assert.ok(skill.includes('EDIT_REFUSED'));
  assert.match(skill, /appended round/i);
},
  "the skill names the session the review starts in and the command a person may type": () => {
  assert.match(skill, /starts in a new session as the reviewing agent/);
  assert.ok(skill.includes('/speclevel-review'), 'the command name is given for a person who has one');
},
  "the rule is one paragraph: the sentence verbatim, then both mechanism names inside it": () => {
  const block = ruleBlock(skill);
  assert.ok(block, `the asset carries the paragraph that opens with the rule sentence: ${RULE_ASSET}`);
  const wrapped = skill.replace(block, block.replace('closed set updates', 'closed\nset updates'));
  const reworded = skill.replace(block, block.replace('names the values.', 'names the value.'));
  const split = skill.replace(block, `${RULE_SENTENCE}\n\n${RULE_NAMES.join(' and ')}`);
  const unnamed = skill.replace(block, RULE_SENTENCE);
  const absent = skill.replace(block, 'The rule is gone.');
  assert.equal(hasRule(skill), true, JSON.stringify(ruleMissing(skill)));
  assert.deepEqual(
    [wrapped, reworded, split, unnamed, absent].map(ruleMissing),
    [
      null,
      { asset: RULE_ASSET, missing: 'the rule sentence, verbatim' },
      { asset: RULE_ASSET, missing: 'the mechanism names in the paragraph that holds the sentence' },
      { asset: RULE_ASSET, missing: 'the mechanism names in the paragraph that holds the sentence' },
      { asset: RULE_ASSET, missing: 'the rule sentence, verbatim' },
    ],
  );
},
});
// Requirement 14.7's other half: the harness a command cannot serve is not left without an answer.

// The rule of specs/skill-rule/contracts/rule.md: one paragraph that opens with the sentence and
// names, inside that same paragraph, what fails when the sentence is broken.
const RULE_SENTENCE =
  'A task that changes a closed set updates every place that enumerates it in the same diff, and a task that names a count names the values.';
const RULE_NAMES = ["the project's own binding suite", 'SET_UNVALUED'];
const RULE_ASSET = 'assets/skills/internal/speclevel-review/SKILL.md';

/** Every run of whitespace as one space: the asset wraps at its own width and the wrapping is not the rule. */
function flatten(text) {
  return text.replace(/\s+/g, ' ');
}

/** The paragraph of the asset that opens with the rule sentence, wrapping intact, or null. */
function ruleBlock(text) {
  return text.split(/\n{2,}/).find((block) => flatten(block).trim().startsWith(RULE_SENTENCE)) ?? null;
}

/** Null when the asset carries the rule whole; otherwise the asset and the half that is missing. */
function ruleMissing(text) {
  const block = ruleBlock(text);
  if (block === null) return { asset: RULE_ASSET, missing: 'the rule sentence, verbatim' };
  if (!RULE_NAMES.every((name) => flatten(block).includes(name))) {
    return { asset: RULE_ASSET, missing: 'the mechanism names in the paragraph that holds the sentence' };
  }
  return null;
}

function hasRule(text) {
  return ruleMissing(text) === null;
}

test('the light pass, its refusal and its mode are stated verbatim', () => {
  const text = skill.replace(/\s+/g, ' ').trim();
  const clauses = [
    ['A light specification is read in one pass — `brief.md` and `tasks.md`, the diff against the `branch` the specification records (the working tree when it records none) and the previous rounds — and both artifacts are read in that single pass, never one pass per artifact.', 'the light pass reads both artifacts, the diff and the rounds in one pass'],
    ['The pass opens with the mechanical line `check: <n> tasks, <c> critical`, read from the report rather than counted by hand, and asks the four questions the mode exists for, each phrased as the defect it looks for: an acceptance criterion whose check cannot fail; a behaviour stated as an implementation rather than an observable effect; a verification block that proves something other than what its acceptance claims; a diff that leaves the boundary the brief states.', 'the four questions are asked as defects over the report the checker wrote'],
    ['In a light round the verdict is `APPROVED` or `CHANGES REQUESTED`, and `BLOCKED` stays for a brief that cannot be read at all.', 'the light round narrows the verdict vocabulary'],
    ['A delta round is refused with `LIGHT_REVIEW_STAGED`; the refusal never replaces the verdict line and never closes a round, and the whole pass runs instead, because one pass is enough.', 'a delta round is a refusal, not a verdict'],
    ['A heavy specification is read in the same single pass as a light one — every artifact and every contract in one read, with no per-artifact fan-out and no separate merge pass — and `kind` selects the mode, never the verdict.', 'a heavy specification reads the same one pass it always reads'],
  ];
  for (const [clause, what] of clauses) assert.ok(text.includes(clause), `the skill states ${what}`);
  assert.ok(skill.includes('`mode light`') && skill.includes('`mode heavy`'), 'the mode literal is written');
  assert.ok(text.includes('in a closing round alike'), 'the mode is written in a text round and a closing one');
  assert.ok(text.includes('`KIND_ABSENT` or `KIND_UNKNOWN`'), 'an absent or unknown kind reads as heavy');
  for (const line of skill.split('\n').filter((row) => row.startsWith('**Verdict:'))) {
    assert.match(line, /\*\* · mode (light|heavy) · /, `the sample verdict line carries the mode: ${line}`);
  }
});
