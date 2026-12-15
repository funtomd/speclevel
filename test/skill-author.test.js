// Text-only proof of the authoring skill at its namespaced path: one procedure behind two modes, the
// loop that runs each block's own subset before the next block, and the prose rule that keeps every
// path in the file and output lines. The skill is an asset, not code, so this test reads it as text
// and executes nothing it documents.
//
// The bare-named `assets/skills/author-spec.md` this file read before is removed in the same commit:
// the skill moves into the namespace as an internal reference, and a second copy would be a second
// door to the same text.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL = path.join(ROOT, 'assets', 'skills', 'internal', 'speclevel-author', 'SKILL.md');
const RETIRED = path.join(ROOT, 'assets', 'skills', 'author-spec.md');
const CONTRACT = path.join(ROOT, 'specs', 'speclevel-mvp', 'contracts', 'principles.md');

// The subsets the loop runs for each block, read from the checker's own list: the heavy suite's
// artifacts and the light lane's brief. A subset the checker does not carry would be a command the
// skill invents, so the names are the ones `check --only` accepts.
const HEAVY_SUBSETS = ['intent', 'architecture', 'contracts', 'tasks', 'graph', 'grill'];
const LIGHT_SUBSETS = ['brief', 'tasks', 'graph'];

// A typed count of a list is exactly what the derived-count rule forbids; the skill states the rule
// and must not break it in its own prose.
const COUNT_OF_LIST =
  /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(tasks?|waves?|contracts?|principles?)\b/i;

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
  assert.ok(existsSync(SKILL), 'assets/skills/internal/speclevel-author/SKILL.md must exist');
  return read(SKILL);
})();

/** The contents of every fenced block, fence excluded. */
function fencedBlocks(text) {
  return [...text.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map((match) => match[1]);
}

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

cases("the skill exists at its namespaced path and the bare-named copy is gone (+2)", {
  "the skill exists at its namespaced path and the bare-named copy is gone": () => {
  assert.ok(existsSync(SKILL), 'the author skill is installed from the namespace');
  assert.equal(existsSync(RETIRED), false, 'assets/skills/author-spec.md must not survive as a second copy');
},
  "the skill declares its name, its description and the internal axis": () => {
  assert.match(skill, /^---\nname: speclevel-author\ndescription: .+\ninvocation: internal\n---\n/);
  assert.match(skill, /^# Author a specification or a brief$/m);
  assert.ok(skill.length > 1800, `the skill is ${skill.length} characters`);
},
  "one procedure, two modes: spec writes the heavy suite and task or fix writes the brief": () => {
  for (const door of ['spec', 'task', 'fix']) {
    assert.ok(skill.includes(`\`${door} `), `the skill names the door \`${door} <argument>\``);
  }
  assert.match(skill, /One procedure, two modes/);
  for (const artifact of ['intent', 'architecture', 'contracts']) {
    assert.ok(skill.includes(artifact), `the heavy mode names the ${artifact} block`);
  }
  assert.ok(skill.includes('brief'), 'the light mode names the brief');
  assert.ok(skill.includes('## Diagnosis'), 'the fix mode names the diagnosis block');
  assert.match(skill, /brief names no\s+task of its own/, 'the brief owns no task of its own');
},
});



cases("the subsets are documented as a narrowing tool, and each mode shows one whole-specification check (+2)", {
  "the subsets are documented as a narrowing tool, and each mode shows one whole-specification check": () => {
  for (const subset of [...HEAVY_SUBSETS, ...LIGHT_SUBSETS]) {
    assert.ok(skill.includes(`--only=${subset}`), `the skill names --only=${subset}`);
  }
  const loop = fencedBlocks(skill).find((fence) => fence.includes('store-admin'));
  assert.ok(loop, 'the skill carries a worked loop for the heavy mode');
  const light = fencedBlocks(skill).find((fence) => fence.includes('fix-redirect'));
  assert.ok(light, 'the skill carries a worked loop for the light mode');
  for (const [name, block] of [['heavy', loop], ['light', light]]) {
    const commands = block.split('\n').map((line) => line.replace(/#.*$/, '').trim()).filter(Boolean);
    const checks = commands.filter((command) => command.startsWith('speclevel check'));
    assert.equal(checks.length, 1, `the ${name} loop runs one check, not a turn per block`);
    assert.ok(checks[0].endsWith('--all'), `the ${name} loop runs the whole specification with --all`);
    assert.equal(checks[0], commands.at(-1), `the one check closes the ${name} loop`);
    assert.equal(commands.some((command) => command.includes('--only')), false, `the ${name} loop runs no subset`);
  }
  const heavyCommands = loop.split('\n').map((line) => line.replace(/#.*$/, '').trim()).filter(Boolean);
  assert.equal(heavyCommands[0], 'speclevel new store-admin', 'the loop opens on the skeleton');
},
  "the loop is a rule: a stage and its check, then one whole-specification check, then a fix in the block": () => {
  assert.match(skill, /Write a stage, run its stage check, and fix what that check reports/);
  assert.match(skill, /the same check runs again/);
  assert.match(skill, /A finding a single block owns is fixed in that block/);
  assert.match(skill, /a subset re-runs just that check and nothing else/);
  assert.match(skill, /a tool for\s+reading a single finding, never a step of the loop/);
},
  "the loop block authors one block file and leaves status to the verbs": () => {
  const loop = fencedBlocks(skill).find((fence) => fence.includes('speclevel new <slug>'));
  assert.ok(loop, 'the heavy loop is the one the procedure opens with');
  assert.match(loop, /^speclevel spec <slug>/m);
  assert.ok(loop.includes('speclevel author <slug> --file <path>'), 'the loop authors every artifact from one file');
  assert.doesNotMatch(loop, /^speclevel status/m, 'the loop calls no status verb');
  assert.doesNotMatch(skill, /stage <slug> [a-z]+ --agent/, 'the author skill drops the separate --agent call');
  assert.match(flatten(skill), /`review <slug>` opens the text gate itself/, 'the loop says review opens it too');
  assert.match(flatten(skill), /already grilled/, 'a repeated step says already grilled');
},
  "the author skill carries the one-file authoring step and its markers": () => {
  const text = flatten(skill);
  assert.match(text, /one block file with a marker line per block/);
  for (const marker of [
    '@@intent', '@@architecture', '@@contracts/<name>', '@@tasks', '@@grill', '@@brief',
  ]) {
    assert.ok(skill.includes(marker), `the skill names the ${marker} marker`);
  }
  assert.match(text, /speclevel author <slug> --file <path>/);
  assert.match(text, /check --stage <name> .* records the stage at `agent` in the same call|check --stage <name>` run that reports no critical records the stage at `agent` in the same\s+call/);
  assert.match(text, /repeat only if a critical remains/);
  assert.match(text, /The table answers every\s+clause with the criteria that cover it, never with a silent default/);
},
});



cases("the prose rule keeps every path to the file and output lines (+2)", {
  "the prose rule keeps every path to the file and output lines": () => {
  assert.match(skill, /`Files:`, `Outputs:` and `Inputs:`/, 'the carriers of a path are named');
  assert.ok(skill.includes('`PROSE_PATH`'), 'the path rule names its finding');
  assert.ok(skill.includes('`PROSE_CODE`'), 'the fenced-block rule names its finding');
  assert.ok(skill.includes('(check: <file> > <test name fragment>)'), 'an acceptance item carries its own reference and a test name');
  assert.match(skill, /names no file of\s+its own/, 'a task block describes behaviour, not files');
},
  "the derived-count rule is stated and a disagreement is DERIVED_MISMATCH": () => {
  assert.ok(skill.includes('DERIVED_MISMATCH'), 'the skill names the code');
  assert.match(skill, /A number that describes a list is never typed by hand/);
  assert.match(skill, /stated total that\s+disagrees\s+with the counted one/);
},
  "the skill keeps its own derived-count rule: no count of tasks, waves or contracts": () => {
  assert.doesNotMatch(skill, COUNT_OF_LIST);
  assert.match(skill, /is referenced and never\s+counted/);
},
});



cases("the skill is an internal reference reached only through a verb, never an entry (+2)", {
  "the skill is an internal reference reached only through a verb, never an entry": () => {
  assert.match(skill, /internal reference/);
  assert.match(skill, /reached only through a verb/);
  assert.match(skill, /never\s+an\s+entry/);
  assert.match(skill, /never loads itself/);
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
  "a ceiling is named once: the rule paragraph is its only statement in the asset": () => {
  for (const ceiling of ['five', 'eight']) {
    const named = skill.match(new RegExp(`\\b${ceiling}\\b`, 'g')) ?? [];
    assert.equal(named.length, 1, `the asset states the ceiling "${ceiling}" ${named.length} times`);
  }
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

// The rule of specs/skill-rule/contracts/rule.md: one paragraph that opens with the sentence and
// names, inside that same paragraph, what fails when the sentence is broken.
const RULE_SENTENCE =
  'A task that changes a closed set updates every place that enumerates it in the same diff, and a task that names a count names the values.';
const RULE_NAMES = ["the project's own binding suite", 'SET_UNVALUED'];
const RULE_ASSET = 'assets/skills/internal/speclevel-author/SKILL.md';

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


// The rule of specs/task-width/contracts/width.md: one paragraph that opens with the contract's sentence
// and names, inside that same paragraph, the counted set and the two findings standing alone leans on.
// The contract is a planning artefact, so its read skips where the directory is absent.
const WIDTH_CONTRACT = path.join(ROOT, 'specs', 'task-width', 'contracts', 'width.md');
const WIDTH_ASSET = 'assets/skills/internal/speclevel-author/SKILL.md';

const WIDTH_LIVE = (() => {
  try {
    return { text: read(WIDTH_CONTRACT), missing: null };
  } catch {
    return { text: null, missing: 'the live specification is absent: specs/task-width/contracts/width.md' };
  }
})();

/** The contract's rule quotation, `>` markers stripped, with every run of whitespace collapsed to one space. */
function widthSentence(contract) {
  const anchor = contract.indexOf('carries it verbatim:');
  assert.ok(anchor !== -1, 'the width contract must state the rule as a quotation');
  const quoted = contract.slice(anchor).match(/^(>[^\n]*\n?)+/m);
  assert.ok(quoted, 'the width contract must carry the rule in a quotation');
  return flatten(quoted[0].replace(/^> ?/gm, '').trim());
}

/** The paragraph of the asset that opens with a sentence once whitespace is collapsed, or null. */
function paragraphStarting(text, sentence) {
  return text.split(/\n{2,}/).find((block) => flatten(block).trim().startsWith(sentence)) ?? null;
}

const WIDTH_NAMES = [
  'TASK_TOO_WIDE',
  'TASK_IS_A_WAVE',
  'counted set',
  'one verification run',
  'A block stands alone',
  'TASK_NO_IO',
  'GRAPH_UNOWNED_INPUT',
];

test("the width rule is the contract sentence, verbatim in one paragraph (+1)", { skip: WIDTH_LIVE.missing || false }, async () => {
  // the width rule is the contract sentence, verbatim in one paragraph
  await (() => {
  const sentence = widthSentence(WIDTH_LIVE.text);
  assert.ok(paragraphStarting(skill, sentence), `the asset carries the width rule verbatim: ${WIDTH_ASSET}`);
})();
  // the width paragraph names both codes, the counted set and the findings of standing alone
  await (() => {
  const block = paragraphStarting(skill, widthSentence(WIDTH_LIVE.text));
  assert.ok(block, `the asset carries the width rule paragraph: ${WIDTH_ASSET}`);
  for (const name of WIDTH_NAMES) {
    assert.ok(flatten(block).includes(name), `the width paragraph names "${name}"`);
  }
})();
});



cases("the never list refuses to leave a block at a width that is a wave (+1)", {
  "the never list refuses to leave a block at a width that is a wave": () => {
  const never = skill.slice(skill.indexOf('## What it never does'));
  assert.match(never, /never leaves a block wider than the critical ceiling/, 'the bullet forbids the width');
  assert.match(flatten(never), /at that width the block is a wave, not a task/, 'the bullet says what that width is');
},
  "the skill states that a file has one writing block, sequenced instead of shared": () => {
  const text = flatten(skill);
  assert.match(text, /Each file has one writing block\./, 'the sentence a plan is shaped by');
  assert.match(text, /the same path never appears on the `Outputs:` lines of two blocks/, 'the shared-outputs refusal');
  assert.match(text, /sequenced with `after`/, 'sequencing is the alternative the skill names');
},
});

// The plan is sliced by file: two blocks writing one file cannot each be verified alone, so the shape
// of the plan moves, never the demand that each behaviour has a block.

cases("the skill states the additive API rule, control table scope and refusal precedence (+1)", {
  "the skill states the additive API rule, control table scope and refusal precedence": () => {
  const text = flatten(skill);
  assert.match(text, /New behaviour is additive: an existing exported signal, method, function or field keeps its semantics, order and return shape unless the source sentence explicitly asks to change it/, 'existing exports stay additive');
  assert.match(text, /prefer a new field,\s*method or computed \(for example `orderedItems`\) over redefining the existing collection/, 'a new field is preferred over redefining a collection');
  assert.match(text, /carry one\s+preservation criterion: existing callers keep working unchanged — cite the existing test that\s+already guards it; add one regression assertion only where none exists; never a duplicate copy test/, 'each touched export gets a preservation criterion citing the existing test');
  assert.match(text, /The `control \| label \| states \| placement \| default` table is required only when the source names a\s+user-visible control, not for every UI line or cosmetic detail/, 'the control table is required only for a source-named control');
  assert.match(text, /Refusal precedence is stated in the\s+acceptance criterion text \(and\/or the contract's Order column\), not only in a boundary matrix or\s+grill log/, 'refusal precedence belongs in the criterion text');
  assert.doesNotMatch(text, /universal word/i, 'the universal-word rule is gone');
  assert.doesNotMatch(text, /names its values in backticks/, 'the backtick rule is gone');
},
});

cases("the author skill names the first-draft fixes: Constitution, none row, claim carrier, command proof, grill link, slash prose, edge cell and source file (+3)", {
  "the author skill names the Constitution answers, the none row and the claim carriers": () => {
    const text = flatten(skill);
    assert.match(text, /answers every rule of `principles\.md` in `## Constitution Check` with `pass` or `waived: <reason>` per rule/);
    assert.match(text, /the shipped six start as `pass` in the template, and a custom register requires all its own rule ids/);
    assert.match(text, /A contract with no error condition keeps the `## Errors` table with one `none` row, `\| none \| no error condition; always succeeds \| 0 \|`/);
    assert.match(text, /An enumeration or closed-set paragraph names the values in backticks or carries `\(bound: <path>\)` or `\(check: \.\.\.\)` beside it, otherwise `CLAIM_UNBOUND`/);
  },
  "the author skill names the command proof, grill link, slash prose, edge-cell citation and source file": () => {
    const text = flatten(skill);
    assert.ok(text.includes('(check: cmd: <command>)'));
    assert.match(text, /A `\*\*Change\.\*\*` line names the requirement, criterion or contract line it changed, otherwise `GRILL_CHANGE_UNLINKED`/);
    assert.match(text, /Task prose writes `enabled or disabled`, never `enabled\/disabled`: a slash token reads as a path and fires `PROSE_PATH`/);
    assert.match(text, /An edge-matrix cell cites the criterion whose test actually exercises that cell/);
    assert.match(text, /or is JSON, `--source-file <path>` reads it from a file and `--source -` reads it from stdin/);
  },
  "the author skill names heavy source-clause criterion ids, the mutating verb list and the bound-path root": () => {
    const text = flatten(skill);
    assert.match(text, /In the heavy lane that answer is a criterion id \(`1\.1`, `2\.1`, `2\.2`\), never a bare requirement number \(`1`, `2`\); the out of scope and grill answers keep their forms/);
    assert.ok(text.includes('`add`, `remove`, `delete`, `update`, `change`, `set`, `toggle`, `undo`, `redo`, `restore`, `move`, `reset`, `clear`, `filter`, `sort`, `create`, `write`, `save`, `select` and their forms'));
    assert.match(text, /including a requirement about preserved existing behaviour whose criteria mention one of them; check every requirement before running `author`/);
    assert.match(text, /A bound path is relative to the repository root \(for a contract, `specs\/<slug>\/contracts\/<file>\.md`\), not relative to the spec directory/);
    assert.match(text, /In `architecture\.md` the `## Contracts` section names each file as `contracts\/<domain>\.md` relative to the specification directory, not `specs\/<slug>\/contracts\/<domain>\.md`/);
    assert.match(text, /a `\(bound: <path>\)` elsewhere is a repository-root path \(`specs\/<slug>\/contracts\/<domain>\.md`\)/);
    assert.match(text, /Every `E_` code a criterion names must appear in a contract's `## Errors` table with its order and exit, including an existing code named by a preservation criterion/);
    assert.match(text, /A criterion that names any `E_` code - including an existing code named by a preservation requirement - requires a boundaries table on that requirement \(`\| input \| normalize \| refusals \(in order\) \| after \|`\), or `BOUNDARY_UNSTATED` is reported/);
    assert.match(text, /Every requirement whose criteria change state or a control carries its edge matrix: a UI requirement that shows, opens or closes a confirmation or changes a control is not exempt, and neither is preserved behaviour/);
    assert.match(text, /Under `#### Acceptance Criteria`, each criterion is a markdown numbered list item \(`1\. WHEN \.\.\.`, `2\. \.\.\.`\): the checker derives its id \(`1\.1`, `1\.2`\) from the requirement number and list position, so a criterion line never carries its id \(`1\.1`\) as a prefix, and `## Source Clauses` answers use those derived ids/);
  },
});
