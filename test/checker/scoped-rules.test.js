// The two scoped-rules findings: a principle's `Scope:` judged against the paths its specification's
// tasks name, and an amendment that must repeat a shipped requirement's heading verbatim. Both are
// text-only proofs of one checker each, plus the two wiring assertions that the orchestrator hands
// them what they need (the plan's task set, the specification's status and intent).

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { severityOf } from '../../src/findings.js';
import { checkTree } from '../../src/checker/index.js';
import { checkAmendments } from '../../src/checker/amendment.js';
import { checkPrincipleScopes, parseRules } from '../../src/checker/principles.js';
import { parseTasks } from '../../src/markers.js';
import { createMemoryTree } from '../../src/tree.js';

// One register of five rules, the shape the template ships. `SCOPED` puts the narrow grammar on rule
// 5 so every test below reads the same file and changes only the Scope: line.
const REGISTER = `# Principles

1. **Visible behaviour** — a criterion states what a caller observes.
   Check: review Does the criterion name an observable effect?

2. **Announced steps** — a blocking step announces itself.
   Check: review Does the step print its start?

3. **Stated conditions** — every code names its condition.
   Check: review Does the code carry a condition?

4. **One root** — a specification lives in the specification root.
   Check: review Does the artifact live outside the root?

5. **One language** — the repository is written in English.
   Check: review Is the artifact in English?
`;

function scoped(scope) {
  return REGISTER.replace(
    '   Check: review Is the artifact in English?\n',
    `   Check: review Is the artifact in English?\n   Scope: ${scope}\n`,
  );
}

const TASKS = `# Tasks: demo

- [ ] 1. Render the page
  - Files: \`app/src/app/page.js\`
  - Outputs: \`app/src/app/page.js\`
  - Inputs: none
  - _Type: ui_
  - _Requirements: 1.1_
  - _Tests: yes_
`;

const TASKS_WITHOUT_THE_PATH = `# Tasks: demo

- [ ] 1. Add the migration
  - Files: \`db/migrations/001.sql\`
  - Outputs: \`db/migrations/001.sql\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_
`;

function plan(text) {
  return parseTasks(text).items;
}

function scopedFindings(principles, tasks) {
  return checkPrincipleScopes({ principles, tasks }).map((finding) => ({
    code: finding.code,
    severity: finding.severity,
    line: finding.line,
    message: finding.message,
  }));
}

function lineOf(text, needle) {
  const index = text.split('\n').findIndex((line) => line.includes(needle));
  assert.notEqual(index, -1, `fixture is missing "${needle}"`);
  return index + 1;
}

cases("a rule scoped to a path a task names produces nothing (+2)", {
  "a rule scoped to a path a task names produces nothing": () => {
  const text = scoped('app/src/app/**');
  assert.deepEqual(scopedFindings(text, plan(TASKS)), []);
},
  "a rule scoped to a path no task names is PRINCIPLE_SCOPE_UNUSED at its Scope: line": () => {
  const text = scoped('app/src/app/**');
  const findings = scopedFindings(text, plan(TASKS_WITHOUT_THE_PATH));

  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'PRINCIPLE_SCOPE_UNUSED');
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].severity, severityOf('PRINCIPLE_SCOPE_UNUSED'));
  assert.equal(findings[0].line, lineOf(text, 'Scope: app/src/app/**'));
  assert.match(findings[0].message, /^principle 5 \(One language\)/);
  assert.match(findings[0].message, /app\/src\/app\/\*\*/);
},
  "a rule with no Scope: line is project-wide and produces nothing": () => {
  assert.deepEqual(scopedFindings(REGISTER, plan(TASKS_WITHOUT_THE_PATH)), []);
  assert.deepEqual(scopedFindings(REGISTER, plan(TASKS)), []);
},
});



cases("a scope list passes when any one of its globs matches (+2)", {
  "a scope list passes when any one of its globs matches": () => {
  assert.deepEqual(scopedFindings(scoped('db/**/*.sql, app/src/app/**'), plan(TASKS)), []);
  assert.deepEqual(scopedFindings(scoped('app/src/app/page.js'), plan(TASKS)), []);
  assert.deepEqual(scopedFindings(scoped('app/src/**'), plan(TASKS)), []);
},
  "a ** inside a path matches zero or more directories": () => {
  assert.deepEqual(scopedFindings(scoped('app/**/page.js'), plan(TASKS)), []);
  assert.deepEqual(scopedFindings(scoped('app/src/app/**'), plan(TASKS)), []);
  assert.equal(scopedFindings(scoped('app/**/other.js'), plan(TASKS)).length, 1);
},
  "a malformed glob is a finding, not a crash": () => {
  for (const glob of ['app**/src/app.js', '/app/src/**', 'app/src/app/', 'app\\src\\**']) {
    const text = scoped(glob);
    let findings;
    assert.doesNotThrow(() => {
      findings = scopedFindings(text, plan(TASKS));
    }, glob);
    assert.equal(findings.length, 1, glob);
    assert.equal(findings[0].code, 'PRINCIPLE_SCOPE_UNUSED', glob);
    assert.equal(findings[0].line, lineOf(text, `Scope: ${glob}`), glob);
    assert.match(findings[0].message, /not a usable pattern/, glob);
  }

  const empty = scoped('');
  const [finding] = scopedFindings(empty, plan(TASKS));
  assert.equal(finding.code, 'PRINCIPLE_SCOPE_UNUSED');
  assert.match(finding.message, /names no glob/);
},
});



cases("a specification with no tasks reports nothing (+2)", {
  "a specification with no tasks reports nothing": () => {
  const text = scoped('app/src/app/**');
  assert.deepEqual(checkPrincipleScopes({ principles: text, tasks: new Map() }), []);
  assert.deepEqual(checkPrincipleScopes({ principles: text, tasks: undefined }), []);
  assert.deepEqual(checkPrincipleScopes({ principles: null, tasks: plan(TASKS) }), []);
},
  "parseRules reads the Scope: line and keeps it out of the statement": () => {
  const text = scoped('app/src/app/**, docs/*.md');
  const rule = parseRules(text).find((entry) => entry.number === 5);

  assert.deepEqual(rule.scope, ['app/src/app/**', 'docs/*.md']);
  assert.equal(rule.scopeLine, lineOf(text, 'Scope: app/src/app/**'));
  assert.equal(rule.statement, 'the repository is written in English.');
  assert.deepEqual(rule.check, { kind: 'review', value: 'Is the artifact in English?' });
  assert.deepEqual(parseRules(REGISTER)[4].scope, null);
},
  "an amendment that repeats a shipped heading verbatim passes": () => {
  const heading = '### Requirement 1: A visible answer';
  const text = amendment(...fragment(
    `${heading}\n\n#### Acceptance Criteria\n\n1. WHEN the command runs THE TOOL SHALL print the answer.`,
    `${heading}\n\n#### Acceptance Criteria\n\n1. WHEN the command runs THE TOOL SHALL print the answer.\n2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY.`,
  ));
  assert.deepEqual(drift(text), []);
},
});


// ---------------------------------------------------------------------------------------------
// AMEND_HEADER_DRIFT
// ---------------------------------------------------------------------------------------------

const INTENT = `---
status: shipped
revision: 2
---

# Intent: demo

## Scope

One visible behaviour behind one command.

## Non-Goals

Nothing beyond that behaviour.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer.
`;

function amendment(...body) {
  return [
    '---',
    'status: draft',
    'revision: 2',
    'affects: 12',
    'evidence: specs/demo/intent.md:15 — the criterion names no exit',
    '---',
    '',
    '# Amendment 001: the answer criterion',
    '',
    '## Fragments',
    '',
    '### `intent.md`',
    '',
    ...body,
  ].join('\n');
}

function fragment(before, after) {
  return ['before:', '```md', before, '```', '', 'after:', '```md', after, '```', ''];
}

function drift(text, { status = 'shipped', intent = INTENT } = {}) {
  return checkAmendments({
    files: [{ file: 'amendments/001-answer-criterion.md', text }],
    currentRevision: 2,
    taskNumbers: new Set(['12']),
    status,
    intent,
  });
}


cases("a paraphrased heading of a shipped requirement is AMEND_HEADER_DRIFT naming both headings (+2)", {
  "a paraphrased heading of a shipped requirement is AMEND_HEADER_DRIFT naming both headings": () => {
  const text = amendment(...fragment(
    '### Requirement 1: A visible answer\n\n#### Acceptance Criteria\n\n1. WHEN the command runs THE TOOL SHALL print the answer.',
    '### Requirement 1: The answer is visible\n\n#### Acceptance Criteria\n\n1. WHEN the command runs THE TOOL SHALL print the answer.',
  ));
  const findings = drift(text);

  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'AMEND_HEADER_DRIFT');
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findings[0].severity, severityOf('AMEND_HEADER_DRIFT'));
  assert.equal(findings[0].line, lineOf(text, '### Requirement 1: The answer is visible'));
  assert.match(findings[0].message, /"### Requirement 1: The answer is visible"/);
  assert.match(findings[0].message, /"### Requirement 1: A visible answer"/);
},
  "an amendment to a requirement that has not shipped passes either way": () => {
  const text = amendment(...fragment(
    '### Requirement 1: A visible answer',
    '### Requirement 1: The answer is visible',
  ));
  assert.deepEqual(drift(text, { status: 'grilled' }), []);
  assert.deepEqual(drift(text, { status: 'draft' }), []);
},
  "a new requirement an amendment adds passes": () => {
  const text = amendment(...fragment(
    '### Requirement 1: A visible answer',
    '### Requirement 1: A visible answer\n\n### Requirement 2: The command exits cleanly',
  ));
  assert.deepEqual(drift(text), []);
},
});



// ---------------------------------------------------------------------------------------------
// The orchestrator hands each checker what it needs.
// ---------------------------------------------------------------------------------------------

cases("a full check reports the scope no task names (+1)", {
  "a full check reports the scope no task names": () => {
  const principles = scoped('app/src/app/**');
  const tree = createMemoryTree({
    'principles.md': principles,
    'specs/demo/tasks.md': TASKS_WITHOUT_THE_PATH,
  });
  const { report } = checkTree({ rootDir: '.', specsDir: 'specs', options: { tree, all: true } });
  const findings = report.checked.flatMap((entry) => entry.findings)
    .filter((finding) => finding.code === 'PRINCIPLE_SCOPE_UNUSED');

  assert.equal(findings.length, 1);
  assert.equal(findings[0].file, 'principles.md');
  assert.equal(findings[0].line, lineOf(principles, 'Scope: app/src/app/**'));
},
  "a full check reports a paraphrased shipped heading": () => {
  const text = amendment(...fragment(
    '### Requirement 1: A visible answer',
    '### Requirement 1: The answer is visible',
  ));
  const tree = createMemoryTree({
    'principles.md': REGISTER,
    'specs/demo/intent.md': INTENT,
    'specs/demo/amendments/001-answer-criterion.md': text,
    'specs/demo/tasks.md': TASKS,
  });
  const { report } = checkTree({ rootDir: '.', specsDir: 'specs', options: { tree, all: true } });
  const findings = report.checked.flatMap((entry) => entry.findings)
    .filter((finding) => finding.code === 'AMEND_HEADER_DRIFT');

  assert.equal(findings.length, 1);
  assert.equal(findings[0].file, 'amendments/001-answer-criterion.md');
  assert.equal(findings[0].line, lineOf(text, '### Requirement 1: The answer is visible'));
},
});
