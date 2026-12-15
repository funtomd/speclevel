// The orchestrator: one specification in, a report out (Requirements 1.5, 11.1,
// 19.1 and 19.2). The fixtures are in-memory trees, so nothing here touches the
// disk and the whole pipeline is proven without a temporary directory.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { checkTree, CHECK_ORDER, LANE_CHECKS, SUBSET_ARTIFACTS } from '../../src/checker/index.js';
import { primaryArtifact, readSpecFiles } from '../../src/checker/discover.js';
import { EXEMPT, SINCE } from '../../src/checker/normform.js';
import { parseFrontmatter } from '../../src/frontmatter.js';
import { createMemoryTree, createTree } from '../../src/tree.js';

const PRINCIPLES = `# Principles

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

const INTENT = `---
status: grilled
updated: 2026-12-07
revision: 1
---

# Intent: demo

## Scope

One visible behaviour behind one command.

## Non-Goals

Nothing beyond that behaviour.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/demo.test.js > the answer).
2. IF the input is empty THEN THE TOOL SHALL print E_EMPTY (check: test/demo.test.js > E_EMPTY).

#### Boundaries

| input | normalize | refusals (in order) | after |
| --- | --- | --- | --- |
| input | trim | E_EMPTY | unchanged |
`;

const ARCHITECTURE = `# Architecture: demo

## Components

One command module.

## Data Model

No stored data.

## Error Model

One error code.

## Verification

npm test proves the answer is printed.

## CLI Surface

One command.

## Testing

The demo test.

The command is specified in \`contracts/core.md\`.
`;

const CONTRACT = `# Contract: core

## Interface

One command that prints an answer.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| \`input\` | string | The text to answer |

## Outputs

The answer as one line.

## Errors

| Code | Condition |
| --- | --- |
| \`E_EMPTY\` | The input is empty |
`;

const TASKS = `# Tasks: demo

- [ ] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - The command prints the answer or the empty-input error.
  - _Type: backend_
  - _Requirements: 1.1, 1.2_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":1,"tasks":[1]}]}
\`\`\`

## Constitution Check

- 1. pass
- 2. pass
- 3. pass
- 4. pass
- 5. pass
`;

const DUPLICATE_TASKS = `${TASKS}
- [ ] 1. Print the answer again
  - Files: \`src/second.js\`
  - Outputs: \`src/second.js\`
  - Inputs: none
  - A second block reuses the identity.
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_
`;

const GRILL = `# Grill: demo

### Q1. What is printed?

**Answer.** The answer line.
**Change.** Requirement 1 names the one line.

### Q2. What happens on empty input?

**Answer.** The empty-input code is printed.
**Change.** Requirement 1 gained the error code.

### Q3. Where does the contract live?

**Answer.** Under the contracts directory.
**Change.** The architecture names \`contracts/core.md\`.
`;

const CLEAN = {
  'principles.md': PRINCIPLES,
  'specs/demo/intent.md': INTENT,
  'specs/demo/architecture.md': ARCHITECTURE,
  'specs/demo/contracts/core.md': CONTRACT,
  'specs/demo/tasks.md': TASKS,
  'specs/demo/grill.md': GRILL,
  'test/demo.test.js': "test('the answer', () => {});\ntest('E_EMPTY', () => {});\n",
};

const CRITICAL = {
  ...CLEAN,
  'specs/demo/tasks.md': DUPLICATE_TASKS,
};

const DRAFT = {
  ...CRITICAL,
  'specs/demo/intent.md': INTENT.replace('status: grilled', 'status: draft'),
};

function check(files, options = {}) {
  return checkTree({
    rootDir: '.',
    specsDir: 'specs',
    options: { tree: createMemoryTree(files), ...options },
  });
}

function entryOf(report, spec) {
  return report.checked.find((entry) => entry.spec === spec);
}

cases("CHECK_ORDER fixes the pipeline order and the subset names the contract allows (+2)", {
  "CHECK_ORDER fixes the pipeline order and the subset names the contract allows": () => {
  assert.equal(CHECK_ORDER[0], 'lifecycle');
  assert.equal(CHECK_ORDER[CHECK_ORDER.length - 1], 'refs');
  assert.equal(CHECK_ORDER[CHECK_ORDER.indexOf('prose') + 1], 'normform', 'the normal form runs after prose');
  assert.equal(CHECK_ORDER[CHECK_ORDER.indexOf('grill') + 1], 'facts', 'the fact checker runs after grill');
  assert.equal(CHECK_ORDER[CHECK_ORDER.indexOf('facts') + 1], 'closure', 'the closure checker runs after facts');
  assert.ok(Object.isFrozen(CHECK_ORDER));
  assert.deepEqual([...SUBSET_ARTIFACTS], [
    'intent',
    'architecture',
    'contracts',
    'tasks',
    'graph',
    'grill',
    'principles',
    'amendments',
    'deviations',
    'brief',
    'kind',
    'prose',
    'seams',
    'retro',
  ]);
},
  "the lane tables are the closed set of the lanes contract": () => {
  assert.deepEqual([...LANE_CHECKS.light], [
    'lifecycle',
    'tasks',
    'graph',
    'blockedby',
    'deps',
    'review',
    'principles',
    'derived',
    'kind',
    'brief',
    'prose',
    'normform',
    'forward',
    'evidence',
  ]);
  assert.deepEqual(
    [...LANE_CHECKS.heavy].filter((name) => !LANE_CHECKS.light.includes(name)),
    ['intent', 'architecture', 'seams', 'contracts', 'grill', 'facts', 'closure', 'structure', 'amendment', 'deviations', 'retro'],
  );
  // The checkers a light plan needs run in both lanes; the ones that stay behind read the
  // heavy suite alone.
  for (const name of ['tasks', 'graph', 'blockedby', 'deps', 'forward', 'evidence']) {
    assert.ok(LANE_CHECKS.light.includes(name), `${name} runs in the light lane`);
    assert.ok(LANE_CHECKS.heavy.includes(name), `${name} runs in the heavy lane`);
  }
  // The normal form is a lane checker in both lanes, in run-order position after prose.
  for (const lane of [LANE_CHECKS.light, LANE_CHECKS.heavy]) {
    assert.equal(lane[lane.indexOf('prose') + 1], 'normform');
  }
  // A checker outside both tables would never run; only `refs` may sit outside,
  // because it is the project-level scan `--refs` asks for.
  for (const name of CHECK_ORDER) {
    if (name === 'refs') {
      continue;
    }
    assert.ok(
      LANE_CHECKS.light.includes(name) || LANE_CHECKS.heavy.includes(name),
      `${name} runs in no lane`,
    );
  }
},
  "a wired report carries the declared-blocker and specification-order findings": () => {
  const blocked = TASKS.replace('  - _Type: backend_', '  - _BlockedBy: 9_\n  - _Type: backend_');
  const declared = entryOf(check({ ...CLEAN, 'specs/demo/tasks.md': blocked }).report, 'specs/demo');
  const unknown = declared.findings.filter((finding) => finding.code === 'TASK_BLOCKED_BY_UNKNOWN');

  assert.equal(unknown.length, 1, JSON.stringify(declared.findings));
  assert.equal(unknown[0].severity, 'critical');

  const ordered = TASKS.replace(
    '{"waves":[{"id":1,"tasks":[1]}]}',
    '{"dependsOn":["ghost"],"waves":[{"id":1,"tasks":[1]}]}',
  );
  const deps = entryOf(check({ ...CLEAN, 'specs/demo/tasks.md': ordered }).report, 'specs/demo')
    .findings.filter((finding) => finding.code === 'SPEC_DEP_UNKNOWN');

  assert.equal(deps.length, 1, 'the dispatcher runs the specification order');
  assert.equal(deps[0].severity, 'critical');
},
});



cases("a clean specification produces no warn and no critical finding (+2)", {
  "a clean specification produces no warn and no critical finding": () => {
  const { report, checked } = check(CLEAN);
  const entry = entryOf(report, 'specs/demo');

  assert.ok(entry, 'the specification appears in checked[]');
  assert.equal(entry.status, 'grilled');
  assert.equal(entry.lane, 'heavy');
  assert.deepEqual(Object.keys(entry), ['spec', 'status', 'findings', 'lane']);
  assert.deepEqual(entry.findings.filter((finding) => finding.severity !== 'info'), []);
  assert.equal(report.summary.specs, 1);
  assert.equal(report.summary.critical, 0);
  assert.equal(report.ok, true);
  assert.equal(checked[0].validated, true);
},
  "a leading byte-order mark is read exactly like a clean artifact": () => {
  const plain = entryOf(check(CLEAN).report, 'specs/demo');
  const bom = entryOf(check({ ...CLEAN, 'specs/demo/intent.md': `\uFEFF${INTENT}` }).report, 'specs/demo');

  assert.deepEqual(bom.findings, plain.findings);
  assert.equal(bom.findings.some((finding) => finding.code === 'LIFECYCLE_NO_FRONTMATTER'), false);
},
  "a manual task declaring a check file does not defer it once the spec is done": () => {
  const constitution = ['- 1. pass', '- 2. pass', '- 3. pass', '- 4. pass', '- 5. pass'].join('\n');
  const tasks = [
    '# Tasks: demo',
    '',
    '- [ ] 1. [M] Add the future test',
    '  - Files: `test/future.test.js`',
    '  - Outputs: `test/future.test.js`',
    '  - Inputs: none',
    '  - A human writes the test.',
    '  - _Type: backend_',
    '  - _Requirements: 1.1_',
    '  - _Tests: yes_',
    '',
    '## Task Dependency Graph',
    '',
    '```json',
    '{"waves":[{"id":1,"tasks":[1]}]}',
    '```',
    '',
    '## Constitution Check',
    '',
    constitution,
    '',
  ].join('\n');
  const intentFor = (status) => `---
status: ${status}
branch: work/demo
agreed_by: alex
agreed_at: 2026-12-07
updated: 2026-12-07
revision: 1
---

# Intent: demo

## Scope

One visible behaviour.

## Non-Goals

Nothing.

### Requirement 1: A visible answer

#### Acceptance Criteria

1. WHEN the command runs THE TOOL SHALL print the answer (check: test/future.test.js > the future test).
`;
  const filesFor = (status) => ({
    'principles.md': PRINCIPLES,
    'specs/demo/intent.md': intentFor(status),
    'specs/demo/architecture.md': ARCHITECTURE,
    'specs/demo/contracts/core.md': CONTRACT,
    'specs/demo/tasks.md': tasks,
    'specs/demo/grill.md': GRILL,
  });

  const open = entryOf(check(filesFor('in-progress')).report, 'specs/demo');
  assert.equal(
    open.findings.some((finding) => finding.code === 'INTENT_CHECK_FILE_MISSING'),
    false,
    'an open manual task defers the criterion',
  );

  const done = entryOf(check(filesFor('done')).report, 'specs/demo');
  assert.ok(
    done.findings.some((finding) => finding.code === 'INTENT_CHECK_FILE_MISSING'),
    'a done specification judges the criterion, whichever task declares it',
  );
},
});



// The declaration selects the section set: a specification that declares `kind: heavy` is asked for
// `## Seams`, and every other declaration keeps the base five sections. The lane a run resolves is
// never the input — the frozen base specification and the end-to-end demo declare no `kind`.
const HEAVY_INTENT = INTENT.replace('status: grilled', 'kind: heavy\nevidence: required\nstatus: grilled');
const HEAVY = { ...CLEAN, 'specs/demo/intent.md': HEAVY_INTENT };
const SEAM_SECTION = `

## Seams

### Seam 1: the command

- **Interface.** \`specs/demo\`.
- **Catches.** the one answer the command prints.
- **Misses.** a caller that needs a second line.
- **Status.** confirmed
`;

cases("the seam section is demanded of a heavy declaration and withheld from every other (+2)", {
  "the seam section is demanded of a heavy declaration and withheld from every other": () => {
  const heavy = entryOf(check(HEAVY).report, 'specs/demo');
  assert.deepEqual(
    heavy.findings
      .filter((finding) => finding.code === 'ARCH_MISSING_SECTION')
      .map((finding) => finding.message),
    ['architecture.md has no "Seams" section'],
  );

  const withSection = entryOf(
    check({ ...HEAVY, 'specs/demo/architecture.md': `${ARCHITECTURE}${SEAM_SECTION}` }).report,
    'specs/demo',
  );
  assert.deepEqual(
    withSection.findings.filter((finding) => finding.code === 'ARCH_MISSING_SECTION'),
    [],
  );

  const invalid = entryOf(
    check({ ...CLEAN, 'specs/demo/intent.md': INTENT.replace('status: grilled', 'kind: medieval\nstatus: grilled') }).report,
    'specs/demo',
  );
  assert.ok(invalid.findings.some((finding) => finding.code === 'KIND_UNKNOWN'), 'the declaration is judged');
  assert.equal(
    invalid.findings.some((finding) => finding.code === 'ARCH_MISSING_SECTION'),
    false,
  );

  // A specification that declares no `kind`, and a light one, are exempt by the rule.
  for (const files of [CLEAN, LIGHT]) {
    const entry = entryOf(check(files).report, 'specs/demo');
    assert.equal(
      entry.findings.some((finding) => finding.code === 'ARCH_MISSING_SECTION'),
      false,
      `${entry.lane}: ${JSON.stringify(entry.findings)}`,
    );
  }
},
  "a duplicate task number is a critical finding with the task line": () => {
  const { report } = check(CRITICAL);
  const entry = entryOf(report, 'specs/demo');
  const critical = entry.findings.filter((finding) => finding.code === 'TASK_DUP_NUMBER');

  assert.equal(critical.length, 1);
  assert.equal(critical[0].severity, 'critical');
  assert.equal(critical[0].file, 'tasks.md');
  assert.equal(report.summary.critical, 1);
  assert.equal(report.ok, false);
},
  "a draft is skipped without --all and validated with it": () => {
  const skipped = check(DRAFT);
  const skippedEntry = entryOf(skipped.report, 'specs/demo');

  assert.ok(skippedEntry, 'a skipped specification still appears in checked[]');
  assert.equal(skippedEntry.status, 'draft');
  assert.deepEqual(skippedEntry.findings, []);
  assert.equal(skippedEntry.validated, false);
  assert.equal(skipped.report.summary.specs, 0);
  assert.equal(skipped.checked[0].validated, false);

  const validated = check(DRAFT, { all: true });
  const validatedEntry = entryOf(validated.report, 'specs/demo');

  assert.equal(validatedEntry.validated, true);
  assert.equal(validatedEntry.findings.filter((finding) => finding.code === 'TASK_DUP_NUMBER').length, 1);
  assert.equal(validated.report.summary.specs, 1);
},
});



function specFiles(dir, overrides = {}) {
  return {
    [`${dir}/intent.md`]: INTENT,
    [`${dir}/architecture.md`]: ARCHITECTURE,
    [`${dir}/contracts/core.md`]: CONTRACT,
    [`${dir}/tasks.md`]: TASKS,
    [`${dir}/grill.md`]: GRILL,
    ...overrides,
  };
}

cases("summary.specs counts only the validated specifications (+2)", {
  "summary.specs counts only the validated specifications": () => {
  const files = {
    'principles.md': PRINCIPLES,
    ...specFiles('specs/live'),
    ...specFiles('specs/wip', {
      'specs/wip/intent.md': INTENT.replace('status: grilled', 'status: draft'),
    }),
  };

  const { report } = check(files);

  assert.deepEqual(report.checked.map((entry) => entry.spec), ['specs/live', 'specs/wip']);
  assert.equal(report.checked.length, 2);
  assert.equal(report.summary.specs, 1);
  assert.equal(entryOf(report, 'specs/wip').findings.length, 0);
},
  "the incremental mode runs one checker and reports nothing else": () => {
  const { report } = check(CRITICAL, { artifact: 'tasks' });
  const codes = report.checked[0].findings.map((finding) => finding.code);

  assert.equal(report.subset, 'tasks');
  assert.ok(codes.includes('TASK_DUP_NUMBER'));
  assert.equal(codes.some((code) => code.startsWith('GRAPH_')), false);
},
  "the Constitution Check is judged on the full run, never in a --only=tasks subset": () => {
  const withoutSection = TASKS.replace(/\n## Constitution Check[\s\S]*$/, '\n');
  const files = { ...CLEAN, 'specs/demo/tasks.md': withoutSection };

  const full = entryOf(check(files).report, 'specs/demo');
  assert.ok(
    full.findings.some((finding) => finding.code === 'CONSTITUTION_UNANSWERED'),
    'the full run reports the missing section',
  );

  const subset = entryOf(check(files, { artifact: 'tasks' }).report, 'specs/demo');
  assert.equal(
    subset.findings.some((finding) => finding.code === 'CONSTITUTION_UNANSWERED'),
    false,
    'the incremental tasks run leaves the Constitution Check to the full run',
  );
},
});



// The lane the primary artifact declares decides how many rules the plan must answer: a light unit
// answers the rules marked `(light)` only, and a heavy unit answers the whole register.
cases("the Constitution Check follows the lane the kind declares (+2)", {
  "the Constitution Check follows the lane the kind declares": () => {
  const register = `# Principles

1. **One** (light) — the first rule.
   Check: review Is the first rule kept?

2. **Two** — the second rule.
   Check: review Is the second rule kept?
`;
  const tasks = `# Tasks: demo

- [ ] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - The command prints the answer.
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Constitution Check

- 1. pass
`;
  const brief = `---
kind: light
status: draft
---

# Brief: demo

## Behaviour

A request to a moved page keeps its query string.

## Acceptance

1. WHEN a request reaches a moved page THE REDIRECT SHALL carry the query string (check: \`src/demo.js\`).

## Out of Scope

- Redirects between hosts.

## Verification

\`\`\`bash
npm test
\`\`\`
`;
  const files = (text) => ({ 'principles.md': register, 'specs/demo/brief.md': text, 'specs/demo/tasks.md': tasks });

  const light = entryOf(check(files(brief), { all: true }).report, 'specs/demo');
  assert.equal(light.lane, 'light');
  assert.equal(
    light.findings.some((finding) => finding.code === 'CONSTITUTION_UNANSWERED'),
    false,
    'a light plan answering the marked rule is complete',
  );

  const heavy = entryOf(check(files(brief.replace('kind: light\n', '')), { all: true }).report, 'specs/demo');
  assert.equal(heavy.lane, 'heavy');
  const unanswered = heavy.findings.filter((finding) => finding.code === 'CONSTITUTION_UNANSWERED');
  assert.equal(unanswered.length, 1);
  assert.match(unanswered[0].message, /rule 2 is not answered in the Constitution Check, which a heavy specification requires/);
},
  "a specification named as the target is the only one checked": () => {
  const files = {
    'principles.md': PRINCIPLES,
    ...specFiles('specs/demo'),
    ...specFiles('specs/other'),
  };
  const { report } = check(files, { target: 'specs/demo' });

  assert.deepEqual(report.checked.map((entry) => entry.spec), ['specs/demo']);
},
  "a superseded specification resolves superseded_by against the discovered names": () => {
  const files = {
    'principles.md': PRINCIPLES,
    ...specFiles('specs/a', { 'specs/a/intent.md': SUPERSEDED }),
    ...specFiles('specs/b'),
  };

  const { report } = check(files);
  const codes = entryOf(report, 'specs/a').findings.map((finding) => finding.code);

  assert.equal(codes.includes('LIFECYCLE_NO_SUPERSEDED_BY'), false);
},
});


const SUPERSEDED = INTENT.replace('status: grilled', 'status: superseded\nsuperseded_by: b');
const SUPERSEDED_MISSING = INTENT.replace('status: grilled', 'status: superseded\nsuperseded_by: missing');


cases("a single-specification run resolves superseded_by against the whole root (+2)", {
  "a single-specification run resolves superseded_by against the whole root": () => {
  const files = {
    'principles.md': PRINCIPLES,
    ...specFiles('specs/a', { 'specs/a/intent.md': SUPERSEDED }),
    ...specFiles('specs/b'),
  };

  const { report } = check(files, { target: 'specs/a' });
  const codes = entryOf(report, 'specs/a').findings.map((finding) => finding.code);

  assert.equal(codes.includes('LIFECYCLE_NO_SUPERSEDED_BY'), false);
  assert.deepEqual(report.checked.map((entry) => entry.spec), ['specs/a']);
  assert.equal(report.summary.specs, 1);
},
  "a single-specification run still reports a superseded_by that resolves to nothing": () => {
  const files = {
    'principles.md': PRINCIPLES,
    ...specFiles('specs/a', { 'specs/a/intent.md': SUPERSEDED_MISSING }),
    ...specFiles('specs/b'),
  };

  const { report } = check(files, { target: 'specs/a' });
  const codes = entryOf(report, 'specs/a').findings.map((finding) => finding.code);

  assert.equal(codes.includes('LIFECYCLE_NO_SUPERSEDED_BY'), true);
},
  "superseded_by naming no specification is reported once, in its own specification": () => {
  const files = {
    'principles.md': PRINCIPLES,
    ...specFiles('specs/a', { 'specs/a/intent.md': SUPERSEDED_MISSING }),
    ...specFiles('specs/b'),
  };

  const { report } = check(files);
  const found = entryOf(report, 'specs/a').findings
    .filter((finding) => finding.code === 'LIFECYCLE_NO_SUPERSEDED_BY');

  assert.equal(found.length, 1);
  assert.equal(found[0].file, 'intent.md');
  assert.equal(found[0].severity, 'critical');
  assert.match(found[0].message, /missing/);
  assert.deepEqual(
    entryOf(report, 'specs/b').findings
      .filter((finding) => finding.code === 'LIFECYCLE_NO_SUPERSEDED_BY'),
    [],
  );
},
});



const BRIEF = `---
kind: light
status: in-progress
branch: work/demo
agreed_by: alex
agreed_at: 2026-12-07
updated: 2026-12-07
---

# Brief: demo

State: open

## Behaviour

The command prints the answer to the caller.

## Acceptance

1. The command prints the answer (check: test/demo.test.js).

## Out of Scope

Nothing beyond the answer.

## Verification

- node --test test/demo.test.js
`;

const LIGHT_TASKS = `# Tasks: demo

- [ ] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]}]}
\`\`\`

## Constitution Check

- 1. pass
- 2. pass
- 3. pass
- 4. pass
- 5. pass
`;

const LIGHT_GRILL = `# Grill: demo

### Q1. What is printed?

**Answer.** The answer line.
**Change.** The task writes it.
`;

const LIGHT = {
  'principles.md': PRINCIPLES,
  'specs/demo/brief.md': BRIEF,
  'specs/demo/tasks.md': LIGHT_TASKS,
  'specs/demo/grill.md': LIGHT_GRILL,
};

const HEAVY_MISSING_INTENT = {
  'principles.md': PRINCIPLES,
  'specs/demo/architecture.md': ARCHITECTURE,
  'specs/demo/contracts/core.md': CONTRACT,
  'specs/demo/tasks.md': TASKS,
  'specs/demo/grill.md': GRILL,
};

cases("a light specification produces none of the heavy absence findings (+2)", {
  "a light specification produces none of the heavy absence findings": () => {
  const { report, checked } = check(LIGHT);
  const entry = entryOf(report, 'specs/demo');
  const codes = entry.findings.map((finding) => finding.code);

  for (const code of ['INTENT_MISSING', 'ARCH_MISSING', 'CONTRACTS_EMPTY', 'TASK_NO_TASKS', 'GRILL_MISSING']) {
    assert.equal(codes.includes(code), false, `${code} must not fire on a light specification`);
  }
  // The plan is expected in the light lane, so the only informational finding is its own status.
  assert.deepEqual(entry.findings.filter((finding) => finding.severity !== 'info'), []);
  assert.deepEqual(codes, ['TASK_STATUS']);
  assert.equal(entry.lane, 'light');
  assert.equal(entry.status, 'in-progress');
  assert.equal(checked[0].lane, 'light');
},
  "an intent beside a light brief is read through the brief alone": () => {
  const { report, checked } = check({
    'principles.md': PRINCIPLES,
    'specs/demo/intent.md': INTENT,
    'specs/demo/brief.md': BRIEF,
    'specs/demo/tasks.md': LIGHT_TASKS,
    'specs/demo/grill.md': LIGHT_GRILL,
  });
  const entry = entryOf(report, 'specs/demo');
  const codes = entry.findings.map((finding) => finding.code);

  assert.equal(entry.status, 'in-progress', "the brief's lifecycle block is the one read");
  assert.equal(entry.lane, 'light', 'the lane follows the artifact whose status was read');
  assert.equal(checked[0].lane, 'light');
  for (const code of ['INTENT_MISSING', 'ARCH_MISSING', 'CONTRACTS_EMPTY', 'TASK_NO_TASKS', 'GRILL_MISSING']) {
    assert.equal(codes.includes(code), false, `${code} must not fire when the brief decides the lane`);
  }
  assert.deepEqual(
    entry.findings.filter((finding) => finding.severity !== 'info'),
    [],
    "the light lane's checker set and no other judged the directory",
  );
  assert.deepEqual(codes, ['TASK_STATUS']);
},
  "a light brief naming a hyphenated trigger is understated in the check": () => {
  const brief = BRIEF.replace(
    'The command prints the answer to the caller.',
    'The sign-in page keeps the query string.',
  );
  const { report } = check({
    'principles.md': PRINCIPLES,
    'specs/demo/brief.md': brief,
    'specs/demo/tasks.md': LIGHT_TASKS,
    'specs/demo/grill.md': LIGHT_GRILL,
  });
  const codes = entryOf(report, 'specs/demo').findings
    .filter((finding) => finding.severity !== 'info')
    .map((finding) => finding.code);

  assert.deepEqual(codes, ['KIND_UNDERSTATED']);
},
  "a light brief refactoring remove() stays light with no KIND_UNDERSTATED": () => {
  const brief = BRIEF.replace(
    'The command prints the answer to the caller.',
    'Remove the `remove()` method, same API unchanged.',
  );
  const { report } = check({
    'principles.md': PRINCIPLES,
    'specs/demo/brief.md': brief,
    'specs/demo/tasks.md': LIGHT_TASKS,
    'specs/demo/grill.md': LIGHT_GRILL,
  });
  const codes = entryOf(report, 'specs/demo').findings.map((finding) => finding.code);

  assert.equal(codes.includes('KIND_UNDERSTATED'), false);
  assert.deepEqual(codes, ['TASK_STATUS']);
},
  "a light brief naming a delete action stays light": () => {
  const brief = BRIEF.replace(
    'The command prints the answer to the caller.',
    'a delete action names an unknown id and leaves the items unchanged',
  );
  const { report } = check({
    'principles.md': PRINCIPLES,
    'specs/demo/brief.md': brief,
    'specs/demo/tasks.md': LIGHT_TASKS,
    'specs/demo/grill.md': LIGHT_GRILL,
  });
  const codes = entryOf(report, 'specs/demo').findings.map((finding) => finding.code);

  assert.equal(codes.includes('KIND_UNDERSTATED'), false);
  assert.deepEqual(codes, ['TASK_STATUS']);
},
  "a light brief deleting completed tasks or an item record is understated": () => {
  for (const behaviour of [
    'The clearCompleted action deletes the completed tasks from stored data.',
    'Delete the item record when asked.',
    'Delete completed tasks when asked.',
    'Purge all records when asked.',
  ]) {
    const brief = BRIEF.replace('The command prints the answer to the caller.', behaviour);
    const { report } = check({
      'principles.md': PRINCIPLES,
      'specs/demo/brief.md': brief,
      'specs/demo/tasks.md': LIGHT_TASKS,
      'specs/demo/grill.md': LIGHT_GRILL,
    });
    const codes = entryOf(report, 'specs/demo').findings
      .filter((finding) => finding.severity !== 'info')
      .map((finding) => finding.code);

    assert.deepEqual(codes, ['KIND_UNDERSTATED'], behaviour);
  }
},
});

// The defect the post-merge gate named: two functions read the primary artifact
// with opposite priority, so a directory holding both an intent and a light brief
// was gated by one file's lifecycle block while the report named the other's lane.
// One reader decides both, so the status, the lane and the finding set agree.

// The second defect: two tokenizations split a hyphen, so `sign-in` raised a
// trigger in the gate and none in the lane checker. Both read the brief grammar's
// one tokenizer, which keeps `sign-in` whole.

// The light lane runs the task-family checkers over its plan exactly as the heavy lane does: a
// malformed checkbox and a graph cycle are found in a light unit too.
const BROKEN_LIGHT_TASKS = `# Tasks: demo

- [ ] 1. Print the answer
  - Files: \`src/demo.js\`
  - Outputs: \`src/demo.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [ ] 2. Keep the answer
  - Files: \`src/keep.js\`
  - Outputs: \`src/keep.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

- [oops] 3. A broken checkbox

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1","2"]}],"after":{"1":["2"],"2":["1"]}}
\`\`\`
`;

cases("the light lane runs the tasks and graph checkers over its plan (+2)", {
  "the light lane runs the tasks and graph checkers over its plan": () => {
  const { report } = check({
    'principles.md': PRINCIPLES,
    'specs/demo/brief.md': BRIEF,
    'specs/demo/tasks.md': BROKEN_LIGHT_TASKS,
    'specs/demo/grill.md': LIGHT_GRILL,
  });
  const codes = entryOf(report, 'specs/demo').findings.map((finding) => finding.code);

  assert.ok(codes.includes('TASK_MALFORMED_CHECKBOX'), JSON.stringify(codes));
  assert.ok(codes.includes('GRAPH_AFTER_CYCLE'), JSON.stringify(codes));
},
  "a heavy specification produces no BRIEF_MISSING and names the heavy lane": () => {
  const { report } = check(CLEAN);
  const entry = entryOf(report, 'specs/demo');
  const codes = entry.findings.map((finding) => finding.code);

  assert.equal(codes.includes('BRIEF_MISSING'), false);
  assert.equal(entry.lane, 'heavy');
},
  "the kind checker is the only owner of an absent heavy artifact": () => {
  const { report } = check(HEAVY_MISSING_INTENT);
  const entry = entryOf(report, 'specs/demo');
  const missing = entry.findings.filter((finding) => finding.code === 'INTENT_MISSING');

  assert.equal(missing.length, 1, 'the absence is reported once');
  assert.equal(missing[0].file, 'intent.md');
  assert.equal(entry.lane, 'heavy');
},
});



cases("the prose checker reads the lane's own text (+2)", {
  "the prose checker reads the lane's own text": () => {
  const lightPath = check(LIGHT, { artifact: 'prose' });
  assert.deepEqual(lightPath.report.checked[0].findings, []);

  const dirty = check(
    {
      'principles.md': PRINCIPLES,
      'specs/demo/brief.md': BRIEF.replace(
        'prints the answer to the caller',
        'prints the answer from \u0060src/demo.js\u0060',
      ),
    },
    { artifact: 'prose' },
  );
  const codes = dirty.report.checked[0].findings.map((finding) => finding.code);
  assert.deepEqual(codes, ['PROSE_PATH']);
},
  "the heavy lane reads a retro and the rejected register": () => {
  const entry = entryOf(check(WITH_RECORDS).report, 'specs/demo');
  const retro = entry.findings.filter((finding) => finding.code === 'RETRO_BAD_KIND');
  const register = entry.findings.filter((finding) => finding.code === 'AMENDMENT_NO_REASON');

  assert.equal(retro.length, 1, JSON.stringify(entry.findings));
  assert.equal(retro[0].file, 'retro.md');
  assert.equal(register.length, 1);
  assert.equal(register[0].file, 'amendments/rejected/three-lanes.md');
  // The record names no author and no reopen condition, which is a second code, not a second reason.
  assert.equal(
    entry.findings.filter((finding) => finding.code === 'AMENDMENT_NO_REOPEN').length,
    1,
  );
},
  "a specification with no retro and no rejected directory reports neither family": () => {
  const codes = entryOf(check(CLEAN).report, 'specs/demo').findings.map((finding) => finding.code);

  assert.equal(
    codes.some((code) => code.startsWith('RETRO_') || code.startsWith('AMENDMENT_NO_')),
    false,
    JSON.stringify(codes),
  );
},
});

// The retro and the rejected register are the heavy lane's two newest grammars.
// The register lives in a subdirectory the amendment family's reader never enters,
// so the family's check reads it through the directory reader beside the amendments.
const RETRO = `# Retro: demo

## Finding 1

- **Kind.** opinion
- **Evidence.** \`tasks.md:41\` \u2014 two task blocks declared the same output path.
- **Proposal.** checker rule TASK_DUPLICATE_OUTPUT
`;

const REJECTED = `# Rejected: three-lanes

- **Requested.** A third lane for defects.
- **Refused.** 2026-12-07.
- **Reason.** A third lane needs a third rule for choosing it.
`;

const WITH_RECORDS = {
  ...CLEAN,
  'specs/demo/retro.md': RETRO,
  'specs/demo/amendments/rejected/three-lanes.md': REJECTED,
};



// The closure checkers are opt-in through the `## Fact Register` heading: one unresolved citation
// proves the facts checker ran, one stale criterion reference in architecture proves the closure
// checker ran, and the same spec without the section receives none of their codes.
const CLOSURE_FACT_CODES = Object.freeze([
  'FACT_CITATION_UNRESOLVED',
  'CLOSED_SET_BINDING_MISMATCH',
  'CLOSED_SET_UNCHECKED',
  'STALE_CRITERION_REFERENCE',
  'CONTRACT_SYMBOL_UNOWNED',
  'NOOP_SIDE_EFFECT_CONFLICT',
]);

const FACT_INTENT = INTENT.replace('## Non-Goals', `## Fact Register

| fact | source |
| --- | --- |
| The command prints the answer | \`src/missing.js:1\` |

## Non-Goals`);

const CLOSURE_ARCH = ARCHITECTURE.replace(
  'The command is specified in `contracts/core.md`.',
  'The command is specified in `contracts/core.md`; see criterion 1.9 and Requirement 7.',
);

cases("--only=amendments reads both grammars of the family (+2)", {
  "--only=amendments reads both grammars of the family": () => {
  const { report } = check(WITH_RECORDS, { artifact: 'amendments' });
  const codes = entryOf(report, 'specs/demo').findings.map((finding) => finding.code);

  assert.equal(report.subset, 'amendments');
  assert.ok(codes.includes('AMENDMENT_NO_REASON'), JSON.stringify(codes));
  assert.ok(codes.includes('AMENDMENT_NO_REOPEN'), JSON.stringify(codes));
},
  "the retro subset runs one checker": () => {
  const { report } = check(WITH_RECORDS, { artifact: 'retro' });
  const findings = entryOf(report, 'specs/demo').findings;

  assert.equal(report.subset, 'retro');
  assert.deepEqual(findings.map((finding) => finding.code), ['RETRO_BAD_KIND']);
},
  "a Fact Register reaches both closure checkers and its absence yields none of their codes": () => {
  const withRegister = entryOf(
    check({ ...CLEAN, 'specs/demo/intent.md': FACT_INTENT, 'specs/demo/architecture.md': CLOSURE_ARCH }).report,
    'specs/demo',
  );
  const codes = withRegister.findings.map((finding) => finding.code);

  assert.ok(codes.includes('FACT_CITATION_UNRESOLVED'), JSON.stringify(codes));
  assert.ok(codes.includes('STALE_CRITERION_REFERENCE'), JSON.stringify(codes));

  const withoutRegister = entryOf(
    check({ ...CLEAN, 'specs/demo/architecture.md': CLOSURE_ARCH }).report,
    'specs/demo',
  );
  assert.deepEqual(
    withoutRegister.findings
      .map((finding) => finding.code)
      .filter((code) => CLOSURE_FACT_CODES.includes(code)),
    [],
  );
},
  "a unit started before the constant reports none of the six, and the same text after it reports them": () => {
  const early = check({ 'specs/alpha/intent.md': judgedIntent('alpha', '2026-12-10') });
  assert.deepEqual(normformCodes(early.report, 'specs/alpha'), [], 'a unit before the cut-off owes nothing');

  const late = check({ 'specs/alpha/intent.md': judgedIntent('alpha', '2026-12-11') });
  const codes = normformCodes(late.report, 'specs/alpha');
  assert.deepEqual(codes, ['CLAIM_UNBOUND'], 'the same text on the constant day is judged in full');
  const finding = entryOf(late.report, 'specs/alpha').findings.find((item) => item.code === 'CLAIM_UNBOUND');
  assert.equal(finding.severity, 'warn', "the severity is the catalogue's");
  assert.equal(finding.file, 'intent.md');
  assert.equal(finding.line, 13, 'the finding sits at the line the paragraph starts on');
},
});


// The normal form, wired into the dispatch: the three text rules run per artifact inside the run
// that walks it, the ownership relation runs once over the project, and only the catalogue decides
// a severity. The six are the only codes this unit raises (contracts/normal-form.md, "## Errors").
const NORMAL_FORM_CODES = Object.freeze([
  'CLAIM_UNBOUND',
  'BINDING_UNRESOLVED',
  'CRITERION_ABSOLUTE',
  'ALGORITHM_IN_PROSE',
  'OWNERSHIP_UNDECLARED',
  'TERM_REDEFINED',
]);

function normformCodes(report, spec) {
  const entry = entryOf(report, spec);
  return entry === undefined
    ? []
    : entry.findings.filter((finding) => NORMAL_FORM_CODES.includes(finding.code)).map((finding) => finding.code);
}

function judgedIntent(name, started) {
  return `---
status: grilled
started: ${started}
revision: 1
---

# Intent: ${name}

## Scope

One sentence about ${name}.

The values are frozen: \`one\`, \`two\` and \`three\`.
`;
}


// Two units whose plans share one output: the pair is reported once, in the global bucket, at the
// consuming plan, and a targeted run compares only the consumer it names.
function ownershipFiles(alphaDeclaration = '') {
  const intent = (name) => `---
status: grilled
started: 2026-12-12
revision: 1
---

# Intent: ${name}
`;
  const plan = (declaration) => `# Tasks: shared

- [ ] 1. Ship the module
  - Files: \`src/shared.js\`
  - Outputs: \`src/shared.js\`
  - Inputs: none
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: yes_

## Task Dependency Graph

\`\`\`json
{"waves":[{"id":0,"tasks":["1"]}]}
\`\`\`
${declaration}`;
  return {
    'specs/alpha/intent.md': intent('alpha'),
    'specs/alpha/tasks.md': plan(alphaDeclaration),
    'specs/beta/intent.md': intent('beta'),
    'specs/beta/tasks.md': plan(''),
  };
}

cases("a target run reports the colliding pair in the global bucket at the consuming plan (+1)", {
  "a target run reports the colliding pair in the global bucket at the consuming plan": () => {
  const { report } = check(ownershipFiles(), { target: 'specs/alpha' });
  const pairs = report.global.filter((finding) => finding.code === 'OWNERSHIP_UNDECLARED');

  assert.deepEqual(report.checked.map((entry) => entry.spec), ['specs/alpha']);
  assert.equal(pairs.length, 1, JSON.stringify(report.global));
  assert.equal(pairs[0].file, 'specs/alpha/tasks.md');
  assert.equal(pairs[0].line, null, 'the pair belongs to the plan, not to a line');
  assert.equal(pairs[0].severity, 'critical');
  assert.match(pairs[0].message, /shared output/);
},
  "a declared pair is silent in its own target run while the sibling that owes its own is still reported": () => {
  const declared = check(ownershipFiles('\nSpec dependsOn: beta\n'), { target: 'specs/alpha' });
  assert.deepEqual(
    declared.report.global.filter((finding) => finding.code === 'OWNERSHIP_UNDECLARED'),
    [],
    "a unit is refused by the declarations its own plan is missing and by no sibling's",
  );

  const plain = check(ownershipFiles('\nSpec dependsOn: beta\n'));
  const pairs = plain.report.global.filter((finding) => finding.code === 'OWNERSHIP_UNDECLARED');
  assert.equal(pairs.length, 1, JSON.stringify(plain.report.global));
  assert.equal(pairs[0].file, 'specs/beta/tasks.md', 'the pair lands at the plan that owes the declaration');
},
});


// The report over the repository's own tree: this specification's own artifacts fit the normal
// form, and a unit the cut-off does not admit carries no critical of the six. A checkout cut from
// the base carries no specification directory, and a test that died there would be red for absence.
function startedOfSpec(spec) {
  const primary = primaryArtifact(readSpecFiles(createTree('.'), spec));
  if (typeof primary.text !== 'string') {
    return null;
  }
  const parsed = parseFrontmatter(primary.text);
  const started = parsed.ok && typeof parsed.fields.started === 'string' ? parsed.fields.started.trim() : '';
  return started === '' ? null : started;
}

function admittedByCutoff(spec) {
  const started = startedOfSpec(spec);
  if (started !== null) {
    return started >= SINCE;
  }
  return !EXEMPT.some((row) => row.unit === spec.split('/').pop());
}

test("the repository's own tree reports no normal-form finding this specification forbids", (t) => {
  if (!existsSync('specs')) {
    t.skip('this checkout carries no specification directory');
    return;
  }
  const { report } = checkTree({ rootDir: '.', specsDir: 'specs' });

  assert.deepEqual(normformCodes(report, 'specs/spec-normal-form'), [], 'the unit obeys its own rules');
  for (const entry of report.checked) {
    if (admittedByCutoff(entry.spec)) {
      continue;
    }
    assert.deepEqual(
      entry.findings.filter((finding) => NORMAL_FORM_CODES.includes(finding.code)).map((finding) => finding.code),
      [],
      `${entry.spec} is before the cut-off`,
    );
  }
  for (const finding of report.global) {
    if (!NORMAL_FORM_CODES.includes(finding.code)) {
      continue;
    }
    const spec = finding.file.replace(/\/tasks\.md$/, '');
    assert.ok(admittedByCutoff(spec), `${finding.code} at ${finding.file} belongs to a unit the cut-off does not admit`);
  }
});
