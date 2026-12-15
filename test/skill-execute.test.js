// Text-only proof for the internal execution skill. The commands it documents are exercised end to end
// by the base unit, so this file reads the asset and never runs one. The repository-wide forbidden-name
// scan belongs to the packaging test; here the closed list is only read from the contract, to prove
// this asset names none of it.
//
// The asset moved into the internal namespace in this unit: the file this test reads is
// `assets/skills/internal/speclevel-execute/SKILL.md`, the skill the `go` verb names, and it is internal
// like every other skill of the library. Requirements 12.9 to 12.12 are the four fields of the report a
// task returns, which this unit's amendment 004 moves into section 6 of the same asset.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL = path.join(ROOT, 'assets', 'skills', 'internal', 'speclevel-execute', 'SKILL.md');
const CONTRACT = path.join(ROOT, 'specs', 'speclevel-mvp', 'contracts', 'principles.md');

function normalizeEol(source) {
  return source.replace(/\r\n/g, '\n');
}

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so the forbidden-name test skips with the missing path instead of failing the suite.
const CONTRACT_LIVE = (() => {
  try {
    return { text: normalizeEol(readFileSync(CONTRACT, 'utf8')), missing: null };
  } catch {
    return {
      text: null,
      missing: 'the live specification is absent: specs/speclevel-mvp/contracts/principles.md',
    };
  }
})();

function skill() {
  return normalizeEol(readFileSync(SKILL, 'utf8'));
}

cases("the skill asset exists as prose, with a title and its one argument (+2)", {
  "the skill asset exists as prose, with a title and its one argument": () => {
  assert.ok(existsSync(SKILL), 'assets/skills/internal/speclevel-execute/SKILL.md must exist');
  const source = skill();
  assert.ok(source.length > 1500, `the skill read ${source.length} characters`);
  assert.match(source, /^# Execute a specification$/m);
  assert.match(source, /takes one\s+argument, the specification name/i);
},
  "the skill spells out the five commands in their exact forms": () => {
  const source = skill();
  for (const form of [
    'speclevel plan <spec> --json',
    'speclevel context <spec> <task>',
    'speclevel claim <spec> <task> --owner <id>',
    'speclevel done <spec> <task>',
    'speclevel release <spec> <task>',
  ]) {
    assert.ok(source.includes(form), `the skill must carry "${form}"`);
  }
  assert.ok(source.includes('--json'), 'the plan is asked for with --json');
},
  "the skill names the solo close, with its reason and the strict check": () => {
  const source = skill();
  assert.match(source, /`close <spec> --self-review --reason "<why>"`\s+closes the specification and records the reason/);
  assert.match(source, /`check --strict` fails on that record/);
},
});


// The solo close has to be findable from the skill a session reads: a bench cell closed every task
// and then never learned the flag existed, because nothing it read named it.

cases("the plan chooses the task and the skill says it never chooses one itself (+2)", {
  "the plan chooses the task and the skill says it never chooses one itself": () => {
  const source = skill();
  assert.match(source, /never chooses a task itself/);
  assert.match(source, /The plan's `next`, claimed by\s+`claim --next`, is the only source of work/);
  assert.match(source, /next: null/i);
},
  "the execute loop names claim --next and no bare next": () => {
  const source = skill();
  const loop = source.slice(source.indexOf('## The loop, as commands'), source.indexOf('## The rule that outranks'));
  assert.ok(loop.includes('speclevel claim <slug> --next --owner <id>'), 'the loop claims with --next');
  assert.doesNotMatch(loop, /speclevel next\b/, 'the loop calls no bare next verb');
  assert.match(source, /`plan` is read once at the start/);
  assert.match(source, /`status` is not called in the loop/);
  assert.equal(source.includes('speclevel next '), false, 'the skill calls no bare next verb anywhere');
  assert.equal(source.includes('speclevel status '), false, 'the skill calls no status verb in the loop');
},
  "a light unit is walked task by task and its brief is never one task": () => {
  const source = skill();
  assert.match(source, /a light specification is planned the same way/i);
  assert.match(source, /walks that plan one task at a time/i);
  assert.match(source, /names that\s+task's number in its report/);
  assert.match(source, /The brief is never treated as a\s+single task/);
},
  "the manual marker is never claimed, completed or released, and it stops the run": () => {
  const source = skill();
  assert.ok(source.includes('[M]'), 'the manual marker is written literally');
  assert.match(source, /never claims a\s+`\[M\]` task, never marks it done and never releases it/);
  assert.match(source, /reports the blocking task number/);
},
});



cases("preflight stops on a missing file and warns on a stale review (+2)", {
  "preflight stops on a missing file and warns on a stale review": () => {
  const source = skill();
  assert.match(source, /missing file stops the run/i);
  assert.match(source, /older than 14 days warns/i);
  assert.match(source, /stops only on a missing file/i);
  assert.match(source, /listed on `Outputs:` and not yet on\s+disk, is\s+expected not to exist yet; only read inputs must exist/);
  for (const code of [
    'D_PREFLIGHT_MISSING_FILE',
    'D_PREFLIGHT_STALE_SOURCE',
    'D_PREFLIGHT_STALE_SPEC',
  ]) {
    assert.ok(source.includes(code), `preflight must report ${code}`);
  }
},
  "a bug brief without a failing diagnosis stops the run before the first claim": () => {
  const source = skill();
  assert.ok(source.includes('`## Diagnosis`'), 'the stop names the `## Diagnosis` block');
  assert.match(source, /Before the first claim of a bug task/);
  assert.match(source, /recorded `Exit: 0`/);
  assert.match(source, /stops the run before any claim/);
  assert.ok(source.includes('E_DIAGNOSIS_MISSING'), 'the stop reports E_DIAGNOSIS_MISSING');
  assert.match(source, /records a command that already fails/);
},
  "claim prints the bundle and context is the later re-read": () => {
  const source = skill();
  assert.match(
    source,
    /the same call, prints the bundle `context` prints for the\s+task/,
    'the skill says claim prints the bundle',
  );
  assert.match(source, /To read the bundle again later/, 'context is the re-read, not the first read');
},
});



cases("the numbered steps keep their order (+2)", {
  "the numbered steps keep their order": () => {
  const source = skill();
  const headings = [
    '## 1. Ask the plan',
    '## 2. Preflight, before the first claim',
    '## 3. Claim before reading code',
    '## 4. Build the bundle',
    '## 5. Delegate, or work in place',
    '## 6. Verify, then close or release',
    '## 7. Manual tasks',
    '## 8. When the task is unclear',
  ];
  let previous = -1;
  for (const heading of headings) {
    const at = source.indexOf(heading);
    assert.ok(at > previous, `${heading} must follow the previous step`);
    previous = at;
  }
},
  "an open declared blocker stops the run with its own code and releases the task": () => {
  const source = skill();
  assert.ok(source.includes('D_NOT_READY'), 'the refusal reports D_NOT_READY');
  assert.ok(source.includes('D_MANUAL_BLOCKED'), 'an open manual blocker reports the more specific code');
  assert.match(source, /name the open ids/);
  assert.match(source, /release the task/);
},
  "the rationalization table carries four or five excuse rows and a replacement per row": () => {
  const source = skill();
  assert.match(source, /^## Rationalization table$/m);
  const rows = source.split('\n').filter((line) => line.startsWith('| "'));
  assert.ok(rows.length >= 4 && rows.length <= 5, `the table read ${rows.length} excuse rows`);
  for (const row of rows) {
    assert.equal(row.split('|').length - 2, 3, `the row has three cells: ${row}`);
  }
},
});



cases("verification closes the task, and a failure releases it with the output quoted (+2)", {
  "verification closes the task, and a failure releases it with the output quoted": () => {
  const source = skill();
  assert.match(source, /only when every command exited zero/i);
  assert.match(source, /Report the failing command verbatim/);
},
  "the report opens with the task number and nothing else on that line": () => {
  const source = skill();
  assert.ok(source.includes(REPORT), 'the skill carries the four-line report of the contract');
  assert.match(source, /the first line is the task number, and nothing else on it/);
},
  "the report names what changed as the files the diff touched": () => {
  const source = skill();
  assert.match(source, /the second is what changed, as the files the diff touched/);
  assert.ok(source.includes('changed: src/store/admin.js, test/store/admin.test.js'));
},
});

// Requirements 12.9 to 12.12: the report is four lines, and each line carries one fact. The example
// block is the contract's own, so the asset and the contract state one shape.
const REPORT = 'task: 4\nchanged: src/store/admin.js, test/store/admin.test.js\n'
  + 'verification: npm test -- test/store/admin.test.js \u00b7 exit 0\n'
  + 'review: conforms \u2014 the diff touches only the files the block declares';



cases("the report carries the verification command and its exit code (+2)", {
  "the report carries the verification command and its exit code": () => {
  const source = skill();
  assert.match(source, /the verification command the run executed and that command's exit code/);
  assert.ok(source.includes('exit 0'), 'the third line carries the exit code');
},
  "the review line is answered against Files and Outputs, and a gap is never closed with done": () => {
  const source = skill();
  assert.match(source, /answered by reading the task's own diff against the block's/);
  assert.ok(source.includes('`Files:`') && source.includes('`Outputs:`'), 'the review reads both lines');
  assert.match(source, /A task whose\s+review line names a gap is reported as a gap/);
  assert.match(source, /does not close it with `done` and does not\s+rewrite the task to fit the diff/);
},
  "a bug task reports the diagnosis command and its exit code": () => {
  const source = skill();
  assert.ok(
    source.includes('Diagnosis: <command> (exit <code>)'),
    'the report carries the diagnosis line',
  );
  assert.match(source, /the diagnosis it started from/);
},
});



// Requirements 2.1 and 2.2 of the seams specification: a test is never written on a boundary nobody
// stated, and a heavy task's report states the one seam line the contract adds.
cases("before writing a test the skill reads the seam the behaviour sits on (+2)", {
  "before writing a test the skill reads the seam the behaviour sits on": () => {
  const source = skill();
  assert.match(source, /Before writing a test, read the seam the behaviour sits on/);
  assert.match(source, /its `Status` read\s+as written/, 'the status is read as written');
  assert.ok(source.includes('D_SEAM_UNCONFIRMED'), 'an unconfirmed seam stops with its own code');
  assert.match(source, /names the seam \(`### Seam <N>: <name>`, with its status\)/);
  assert.match(source, /releases\s+the task rather than marking it done/);
},
  "a heavy task report carries the seams line after the four base lines": () => {
  const source = skill();
  assert.ok(source.includes('seams: 1 confirmed, 3 unconfirmed'), 'the line has the contract shape');
  assert.match(source, /one `<n> <status>` pair per seam its tests rely on/);
  assert.match(source, /in the order the seams appear in the section/);
  assert.match(source, /never a fifth line inside it/, 'the line is a paragraph, not a fifth line');
  assert.match(source, /with no\s+seam section carries no such line/, 'no seam section, no line');
  assert.match(source, /a `kind: light` task's report and one that declares no `kind`/);
},
  "both report sentences call the four lines the base and the paragraph the one heavy addition": () => {
  const source = skill();
  assert.doesNotMatch(source, /in this shape and no other/, 'the absolute shape sentence is corrected');
  assert.doesNotMatch(source, /Four lines, one fact each:/, 'the closed four-line sentence is corrected');
  assert.match(source, /The four lines below are the base/);
  assert.match(source, /Four lines, one fact each, is the base/);
  assert.equal(
    (source.match(/one\s+addition a specification that declares `kind: heavy`/g) || []).length,
    2,
    'both sentences name the one addition a heavy specification may make',
  );
  assert.ok(source.includes(REPORT), 'the four-line example is still the contract report');
},
});


// Both sentences had to move together: one corrected and the other left is the contradiction this
// test catches, and the four-line example stays the contract's own, verbatim.

cases("with no binding the skill works in place and notes the code instead of failing (+2)", {
  "with no binding the skill works in place and notes the code instead of failing": () => {
  const source = skill();
  assert.ok(source.includes('D_NO_BINDING'));
  assert.match(source, /not as a failure/i);
  assert.match(source, /does the work itself, in\s+the current session/);
  assert.match(source, /names no runtime, imports no binding and requires none/);
},
  "an unclear task releases the claim and reports file:line instead of guessing": () => {
  const source = skill();
  assert.match(source, /releases the claim/);
  assert.match(source, /file\.md:line/);
  assert.match(source, /make it work/i);
},
  "the skill holds no Cyrillic character": () => {
  assert.doesNotMatch(skill(), /[\u0400-\u04FF]/);
},
});


function wholeWordPattern(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu');
}

function forbiddenNames() {
  const contract = CONTRACT_LIVE.text;
  const section = contract.slice(contract.indexOf('### Forbidden names, as data'));
  const block = section.match(/```[a-z]*\n([\s\S]*?)```/);
  assert.ok(block, 'the contract must carry the closed list in a fenced block');
  return block[1].split('\n').map((line) => line.trim()).filter(Boolean);
}

test('the skill names no member of the closed forbidden-name list', { skip: CONTRACT_LIVE.missing || false }, () => {
  const names = forbiddenNames();
  assert.ok(names.length >= 6, `the closed list read ${names.length} names`);
  const source = skill();
  for (const name of names) {
    assert.doesNotMatch(source, wholeWordPattern(name), `the skill names ${name}`);
  }
});
