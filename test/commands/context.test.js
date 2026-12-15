// Proofs for `context` (Requirements 21.1-21.7, 30.5): the five sections, their
// selection rules, the JSON payload, `--out` and the refusals.
//
// Every case spawns the real binary against a fresh temporary project, so the
// proof covers the command boundary as well as the builder behind it.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validate } from '../../src/schema.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');

// Four numbered requirements so a `4.1` reference can be told apart from a bare
// `3`: requirement 1 carries two criteria, the rest one each.
const INTENT = [
  '# Intent: demo',
  '',
  '## Requirements',
  '',
  '### Requirement 1: First behaviour',
  '',
  '#### Acceptance Criteria',
  '',
  '1. WHEN the first command runs THE CLI SHALL print the first bundle (check: `test/a.test.js`).',
  '2. WHEN the first command finishes THE CLI SHALL exit zero (check: `test/b.test.js`).',
  '',
  '### Requirement 2: Second behaviour',
  '',
  '#### Acceptance Criteria',
  '',
  '1. WHEN the second command runs THE CLI SHALL print the second bundle (check: `test/second.test.js`).',
  '',
  '### Requirement 3: Third behaviour',
  '',
  '#### Acceptance Criteria',
  '',
  '1. WHEN the third command runs THE CLI SHALL print the third bundle (check: `test/c.test.js`).',
  '',
  '### Requirement 4: Fourth behaviour',
  '',
  '#### Acceptance Criteria',
  '',
  '1. WHEN the fourth command runs THE CLI SHALL print the fourth bundle (check: `test/fourth.test.js`).',
  '',
].join('\n');

// `Components` mentions one task file, `Unrelated` mentions none, and the
// `Verification` block carries a comment and a blank line to be dropped.
const ARCHITECTURE = [
  '# Architecture: demo',
  '',
  '## Overview',
  '',
  'The demo specification exists to prove the context command.',
  '',
  '## Components',
  '',
  'The `src/one.js` module holds the first behaviour.',
  '',
  '## Unrelated',
  '',
  'This section names no file that a task owns.',
  '',
  '## Verification',
  '',
  'Run these from the project root:',
  '',
  '```bash',
  'node --test test/a.test.js',
  '# this comment is dropped',
  '',
  'echo done',
  '```',
  '',
].join('\n');

// Task 35 names one contract, two source files and `_Requirements: 1.2, 3`;
// task 4 names `4.1` and no contract, so the empty section and the bare number
// are both exercised.
const TASKS = [
  '# Tasks: demo',
  '',
  '## Tasks',
  '',
  '- [ ] 35. Fixture task',
  '  - Files: `contracts/cli.md`, `src/one.js`, `src/two.js`',
  '  - Outputs: `src/one.js`, `src/two.js`',
  '  - Inputs: none',
  '  - _Type: backend_',
  '  - _Requirements: 1.2, 3_',
  '  - _Tests: yes_',
  '',
  '- [ ] 4. Second fixture task',
  '  - Files: `src/one.js`',
  '  - Outputs: `src/one.js`',
  '  - Inputs: none',
  '  - _Type: backend_',
  '  - _Requirements: 4.1_',
  '  - _Tests: yes_',
  '',
].join('\n');

const NAMED_CONTRACT = [
  '# Contract: cli',
  '',
  '## Errors',
  '',
  '| Code | Condition |',
  '| --- | --- |',
  '| `E_ONE` | The first command failed |',
  '',
].join('\n');

const OTHER_CONTRACT = [
  '# Contract: other',
  '',
  'This contract is unrelated and must not appear in the bundle.',
  '',
].join('\n');

function project() {
  return mkdtempSync(path.join(tmpdir(), 'speclevel-context-'));
}

function inProject(body) {
  const dir = project();
  try {
    const spec = path.join(dir, 'specs', 'demo');
    mkdirSync(path.join(spec, 'contracts'), { recursive: true });
    writeFileSync(path.join(spec, 'intent.md'), INTENT);
    writeFileSync(path.join(spec, 'architecture.md'), ARCHITECTURE);
    writeFileSync(path.join(spec, 'tasks.md'), TASKS);
    writeFileSync(path.join(spec, 'contracts', 'cli.md'), NAMED_CONTRACT);
    writeFileSync(path.join(spec, 'contracts', 'other.md'), OTHER_CONTRACT);
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function cli(dir, args) {
  return runCli([...args, '--dir', dir], { cwd: dir });
}

// `specs/demo/evidence/<task>.json` as `claim` and `done` write it.
function writeEvidence(dir, task, record) {
  const evidenceDir = path.join(dir, 'specs', 'demo', 'evidence');
  mkdirSync(evidenceDir, { recursive: true });
  writeFileSync(path.join(evidenceDir, `${task}.json`), record);
}

function evidenceRecord(files) {
  return JSON.stringify({
    task: '35',
    owner: 'tester',
    claimedAt: '2026-01-01T00:00:00.000Z',
    claimCommit: 'abc1234',
    doneAt: '2026-01-02T00:00:00.000Z',
    files,
  }, null, 2);
}

cases("the five sections appear in order and each heading names its source file (+2)", {
  "the five sections appear in order and each heading names its source file": () => {
  inProject((dir) => {
    const result = cli(dir, ['context', 'demo', '35']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');

    const headings = [
      '## Requirements - specs/demo/intent.md',
      '## Architecture - specs/demo/architecture.md',
      '## Contracts - specs/demo/contracts/cli.md',
      '## Task - specs/demo/tasks.md',
      '## Verification - specs/demo/architecture.md',
    ];
    let cursor = 0;
    for (const heading of headings) {
      const at = result.stdout.indexOf(heading);
      assert.notEqual(at, -1, `missing heading '${heading}'\n${result.stdout}`);
      assert.ok(at >= cursor, `heading out of order '${heading}'\n${result.stdout}`);
      cursor = at + heading.length;
    }
  });
},
  "the whole requirement is cut, and 1.2 marks the criterion the task owns": () => {
  inProject((dir) => {
    const out = cli(dir, ['context', 'demo', '35']).stdout;
    assert.match(out, /### Requirement 1: First behaviour \(this task owns 1\.2\)/);
    assert.match(out, /### Requirement 3: Third behaviour/);
    assert.doesNotMatch(out, /### Requirement 2: Second behaviour/);
    assert.doesNotMatch(out, /### Requirement 4: Fourth behaviour/);
    assert.match(out, /1\. WHEN the first command runs THE CLI SHALL print the first bundle/);
    assert.match(out, /2\. WHEN the first command finishes THE CLI SHALL exit zero/);
  });
},
  "architecture is Overview plus only the section that mentions a task file": () => {
  inProject((dir) => {
    const out = cli(dir, ['context', 'demo', '35']).stdout;
    assert.match(out, /## Overview/);
    assert.match(out, /## Components/);
    assert.doesNotMatch(out, /## Unrelated/);
  });
},
});



cases("only the named contract is included and the unrelated one is not (+2)", {
  "only the named contract is included and the unrelated one is not": () => {
  inProject((dir) => {
    const out = cli(dir, ['context', 'demo', '35']).stdout;
    assert.match(out, /# Contract: cli/);
    assert.doesNotMatch(out, /# Contract: other/);
    assert.doesNotMatch(out, /unrelated and must not appear/);
  });
},
  "verification lists the fenced commands and only the criteria the task names": () => {
  inProject((dir) => {
    const out = cli(dir, ['context', 'demo', '35']).stdout;
    assert.match(out, /node --test test\/a\.test\.js/);
    assert.match(out, /echo done/);
    assert.doesNotMatch(out, /this comment is dropped/);
    assert.match(out, /test\/b\.test\.js/);
    assert.match(out, /test\/c\.test\.js/);
    assert.doesNotMatch(out, /test\/second\.test\.js/);
    const verification = out.slice(out.indexOf('## Verification'));
    assert.doesNotMatch(verification, /`test\/a\.test\.js`/, 'criterion 1.1 is not one of the task\'s checks');
  });
},
  "one task's bundle never carries another task's check or file": () => {
  inProject((dir) => {
    const mine = cli(dir, ['context', 'demo', '35']).stdout;
    const other = cli(dir, ['context', 'demo', '4']).stdout;
    assert.match(mine, /`test\/b\.test\.js`/);
    assert.match(other, /`test\/fourth\.test\.js`/);
    assert.doesNotMatch(mine, /test\/fourth\.test\.js/, 'task 35 must not name task 4\'s check');
    assert.doesNotMatch(other, /test\/b\.test\.js/, 'task 4 must not name task 35\'s check');
  });
},
});


// The defect this case exists for: a task that names one criterion of a requirement printed the
// checks of its sibling criteria too, so `claim` handed the worker another task's verification.

// The defect the cell measured: `start` printed `## Contracts - specs/<spec>/contracts/` and, immediately
// under it, "no contract is named by this task". A task that names none now names what the
// specification holds, and a specification that holds none prints no heading at all.
const HELD_NOTE = 'no contract is named by this task; the specification holds contracts/cli.md, contracts/other.md';

cases("a task with no contract names what the specification holds, and 4.1 selects requirement 4 (+2)", {
  "a task with no contract names what the specification holds, and 4.1 selects requirement 4": () => {
  inProject((dir) => {
    const result = cli(dir, ['context', 'demo', '4']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /### Requirement 4: Fourth behaviour/);
    assert.doesNotMatch(result.stdout, /### Requirement 1: First behaviour/);
    assert.match(result.stdout, /^## Contracts - specs\/demo\/contracts\/$/m);
    assert.ok(result.stdout.includes(HELD_NOTE), 'the note names every contract the specification holds');
  });
},
  "a specification that holds no contract prints no contract heading": () => {
  inProject((dir) => {
    rmSync(path.join(dir, 'specs', 'demo', 'contracts'), { recursive: true, force: true });
    const out = cli(dir, ['context', 'demo', '4']).stdout;
    assert.doesNotMatch(out, /## Contracts/, 'a heading over nothing is what the cell measured as a contradiction');
    assert.match(out, /## Task - specs\/demo\/tasks.md/, 'the other sections still print');
  });
},
  "a contract named on the Inputs line is printed in the contract section": () => {
  inProject((dir) => {
    const tasks = TASKS.replace(
      '- [ ] 4. Second fixture task\n  - Files: `src/one.js`\n  - Outputs: `src/one.js`\n  - Inputs: none',
      '- [ ] 4. Second fixture task\n  - Files: `src/one.js`\n  - Outputs: `src/one.js`\n  - Inputs: `contracts/other.md`',
    );
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), tasks);

    const result = cli(dir, ['context', 'demo', '4']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /# Contract: other/);
    assert.doesNotMatch(result.stdout, /no contract is named by this task/);
    assert.doesNotMatch(result.stdout, /# Contract: cli/, 'only the contract the task names is printed');

    const json = cli(dir, ['context', 'demo', '4', '--json']);
    const lines = json.stdout.trimEnd().split('\n');
    assert.deepEqual(JSON.parse(lines[lines.length - 1]).contracts, ['contracts/other.md']);
  });
},
});


// The bench read "no contract is named" while the task's `Inputs:` line named one that exists: the
// contract is a file the task reads, so the bundle prints it whichever line names it.

// The defect this case exists for: the verification list was headed by the architecture, so the
// command that proves the task and the heading that claimed where it came from both disagreed with
// `tasks.md`, which is where a task's own verification commands live.
cases("the task's own verification commands come first, and the heading names tasks.md (+2)", {
  "the task's own verification commands come first, and the heading names tasks.md": () => {
  inProject((dir) => {
    const tasks = `${TASKS}\n## Verification\n\n\`\`\`bash\nnode --test test/own.test.js\n\`\`\`\n`;
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), tasks);

    const result = cli(dir, ['context', 'demo', '35']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /## Verification - specs\/demo\/tasks\.md/);
    const own = result.stdout.indexOf('node --test test/own.test.js');
    const shared = result.stdout.indexOf('node --test test/a.test.js');
    assert.notEqual(own, -1, 'the task\'s own command is missing');
    assert.ok(own < shared, 'the task\'s own command comes before the architecture\'s');

    const json = cli(dir, ['context', 'demo', '35', '--json']);
    const lines = json.stdout.trimEnd().split('\n');
    assert.deepEqual(JSON.parse(lines[lines.length - 1]).verification.commands, [
      'node --test test/own.test.js',
      'node --test test/a.test.js',
      'echo done',
    ]);
  });
},
  "--json prints one payload that validates against the bundle schema": () => {
  inProject((dir) => {
    const result = cli(dir, ['context', 'demo', '35', '--json']);
    assert.equal(result.status, 0, result.stderr);
    const lines = result.stdout.trimEnd().split('\n');
    const payload = JSON.parse(lines[lines.length - 1]);

    assert.equal(payload.event, 'result');
    assert.equal(payload.command, 'context');
    assert.equal(payload.spec, 'demo');
    assert.equal(payload.task, '35');
    const verdict = validate('bundle', payload);
    assert.ok(verdict.ok, JSON.stringify(verdict));

    assert.deepEqual(payload.requirements, [
      'Requirement 1: First behaviour (this task owns 1.2)',
      'Requirement 3: Third behaviour',
    ]);
    assert.deepEqual(payload.architecture, ['Overview', 'Components']);
    assert.deepEqual(payload.contracts, ['contracts/cli.md']);
    assert.deepEqual(payload.files, ['contracts/cli.md', 'src/one.js', 'src/two.js']);
    assert.deepEqual(payload.verification.commands, ['node --test test/a.test.js', 'echo done']);
    assert.deepEqual(payload.verification.checks, [
      '`test/b.test.js`',
      '`test/c.test.js`',
    ]);
  });
},
  "an evidence record replaces the task Files line in the bundle and the JSON": () => {
  inProject((dir) => {
    writeEvidence(dir, '35', evidenceRecord(['src/recorded.js', 'src/other.js']));

    const json = cli(dir, ['context', 'demo', '35', '--json']);
    assert.equal(json.status, 0, json.stderr);
    const lines = json.stdout.trimEnd().split('\n');
    const payload = JSON.parse(lines[lines.length - 1]);
    const verdict = validate('bundle', payload);
    assert.ok(verdict.ok, JSON.stringify(verdict));
    assert.deepEqual(payload.files, ['src/recorded.js', 'src/other.js']);

    const markdown = cli(dir, ['context', 'demo', '35']);
    assert.equal(markdown.status, 0, markdown.stderr);
    assert.match(markdown.stdout, /- Files: `src\/recorded\.js`, `src\/other\.js`/);
    assert.match(markdown.stdout, /files from evidence\/35\.json/);
    assert.doesNotMatch(markdown.stdout, /- Files: `contracts\/cli\.md`/);
  });
},
});



// The owner's invariant: the bundle never narrows a requirement block. A task that names some criteria
// gets the whole requirement verbatim and a marker naming the ones it owns, so a criterion the parser
// failed to match can never silently disappear from the worker's facts.

function criteriaIntent(number, title, count, prefix) {
  const lines = [`### Requirement ${number}: ${title}`, '', '#### Acceptance Criteria', ''];
  for (let index = 1; index <= count; index += 1) {
    lines.push(`${index}. WHEN ${prefix}-${index} runs THE CLI SHALL print ${prefix}-${index} (check: \`test/${prefix}-${index}.test.js\`).`);
  }
  lines.push('');
  return lines;
}

function oneTask(requirements) {
  return [
    '# Tasks: demo',
    '',
    '## Tasks',
    '',
    '- [ ] 1. Fixture task',
    '  - Files: `src/one.js`',
    '  - Outputs: `src/one.js`',
    '  - Inputs: none',
    '  - _Type: backend_',
    `  - _Requirements: ${requirements}_`,
    '  - _Tests: yes_',
    '',
  ].join('\n');
}

cases("a requirement never loses a criterion: the whole block prints with the owned marker (+3)", {
  "a requirement with four criteria prints all four with the marker": () => {
  inProject((dir) => {
    const intent = ['# Intent: demo', '', '## Requirements', '', ...criteriaIntent(7, 'Four criteria', 4, 'four')].join('\n');
    writeFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), intent);
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), oneTask('7.2, 7.4'));

    const result = cli(dir, ['context', 'demo', '1']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /### Requirement 7: Four criteria \(this task owns 7\.2, 7\.4\)/);
    for (let index = 1; index <= 4; index += 1) {
      assert.match(result.stdout, new RegExp(`^${index}\\. WHEN four-${index} runs`, 'm'), `criterion 7.${index} is printed`);
    }
  });
},
  "a sixteen-criterion specification prints every criterion of every referenced requirement": () => {
  inProject((dir) => {
    const intent = [
      '# Intent: demo',
      '',
      '## Requirements',
      '',
      ...criteriaIntent(9, 'Sixteen criteria', 16, 'wide'),
      ...criteriaIntent(10, 'Second sixteen', 16, 'second'),
    ].join('\n');
    writeFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), intent);
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), oneTask('9.16, 10.1'));

    const result = cli(dir, ['context', 'demo', '1']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /### Requirement 9: Sixteen criteria \(this task owns 9\.16\)/);
    assert.match(result.stdout, /### Requirement 10: Second sixteen \(this task owns 10\.1\)/);
    for (let index = 1; index <= 16; index += 1) {
      assert.match(result.stdout, new RegExp(`^${index}\\. WHEN wide-${index} runs`, 'm'), `criterion 9.${index} is printed`);
      assert.match(result.stdout, new RegExp(`^${index}\\. WHEN second-${index} runs`, 'm'), `criterion 10.${index} is printed`);
    }
  });
},
  "a task that names no criterion prints the block with no marker": () => {
  inProject((dir) => {
    const intent = ['# Intent: demo', '', '## Requirements', '', ...criteriaIntent(7, 'Four criteria', 4, 'four')].join('\n');
    writeFileSync(path.join(dir, 'specs', 'demo', 'intent.md'), intent);
    writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), oneTask('7'));

    const result = cli(dir, ['context', 'demo', '1']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^### Requirement 7: Four criteria$/m);
    assert.doesNotMatch(result.stdout, /this task owns/);
  });
},
});


cases("an evidence record with an empty file list falls back to the task block (+2)", {
  "an evidence record with an empty file list falls back to the task block": () => {
  inProject((dir) => {
    writeEvidence(dir, '35', evidenceRecord([]));

    const result = cli(dir, ['context', 'demo', '35', '--json']);
    assert.equal(result.status, 0, result.stderr);
    const lines = result.stdout.trimEnd().split('\n');
    const payload = JSON.parse(lines[lines.length - 1]);
    assert.deepEqual(payload.files, ['contracts/cli.md', 'src/one.js', 'src/two.js']);
    assert.doesNotMatch(result.stdout, /files from evidence/);
  });
},
  "a malformed evidence record falls back to the task block without failing": () => {
  inProject((dir) => {
    writeEvidence(dir, '35', '{"task":"35","owner":"tester","files":"not-an-array"}\n');

    const result = cli(dir, ['context', 'demo', '35']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /- Files: `contracts\/cli\.md`, `src\/one\.js`, `src\/two\.js`/);
    assert.doesNotMatch(result.stdout, /files from evidence/);
  });
},
  "--out writes the bundle to the file and prints nothing on stdout": () => {
  inProject((dir) => {
    const expected = cli(dir, ['context', 'demo', '35']);
    assert.equal(expected.status, 0, expected.stderr);

    const target = path.join(dir, 'bundle.md');
    const result = cli(dir, ['context', 'demo', '35', '--out', target]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '');
    assert.ok(existsSync(target), '--out did not write the file');
    assert.equal(readFileSync(target, 'utf8'), expected.stdout);
  });
},
});



const GRILL = [
  '# Grill: demo',
  '',
  '### Q1. What does the first command print?',
  '',
  '**Answer.** The first bundle line.',
  '',
  '**Change.** Requirement 1 now names the first bundle.',
  '',
  '### Q2. What does the contract refuse?',
  '',
  '**Answer.** The contract refuses E_ONE.',
  '',
  '**Change.** The contract `contracts/cli.md` gained E_ONE.',
  '',
  '### Q3. What does the fourth command print?',
  '',
  '**Answer.** The fourth bundle line.',
  '',
  '**Change.** Requirement 4 now names the fourth bundle.',
  '',
].join('\n');

cases("the task bundle carries a Decisions block for the answers that name its requirement or contract (+2)", {
  "the task bundle carries a Decisions block for the answers that name its requirement or contract": () => {
  inProject((dir) => {
    writeFileSync(path.join(dir, 'specs', 'demo', 'grill.md'), GRILL);

    const out = cli(dir, ['context', 'demo', '35']).stdout;
    assert.match(out, /^## Decisions - specs\/demo\/grill\.md$/m);
    assert.match(out, /### Q1\. What does the first command print\?/);
    assert.match(out, /The first bundle line\./);
    assert.match(out, /### Q2\. What does the contract refuse\?/);
    assert.match(out, /The contract refuses E_ONE\./);
    assert.doesNotMatch(out, /The fourth bundle line\./, "another task's answer is not printed");
    const at = out.indexOf('## Decisions');
    assert.ok(at > out.indexOf('## Requirements'), 'Decisions follows Requirements');
    assert.ok(at < out.indexOf('## Architecture'), 'Decisions precedes Architecture');
  });
},
  "a task with no matching grill answer prints no Decisions heading": () => {
  inProject((dir) => {
    writeFileSync(
      path.join(dir, 'specs', 'demo', 'grill.md'),
      GRILL.split('### Q2.')[0],
    );
    const out = cli(dir, ['context', 'demo', '4']).stdout;
    assert.doesNotMatch(out, /## Decisions/, 'nothing extra is printed');
  });
},
});

cases("task bundle verification includes the task's `_Verify:` command (+1)", {
  "task bundle verification includes the task's `_Verify:` command first": () => {
    inProject((dir) => {
      const tasks = TASKS.replace(
        '  - _Tests: yes_\n\n- [ ] 4.',
        '  - _Tests: yes_\n  - _Verify: `node --test test/verify.test.js`_\n\n- [ ] 4.',
      );
      writeFileSync(path.join(dir, 'specs', 'demo', 'tasks.md'), tasks);

      const json = cli(dir, ['context', 'demo', '35', '--json']);
      assert.equal(json.status, 0, json.stderr);
      const lines = json.stdout.trimEnd().split('\n');
      const payload = JSON.parse(lines[lines.length - 1]);
      assert.deepEqual(payload.verification.commands, [
        'node --test test/verify.test.js',
        'node --test test/a.test.js',
        'echo done',
      ]);

      const out = cli(dir, ['context', 'demo', '35']);
      assert.equal(out.status, 0, out.stderr);
      assert.match(out.stdout, /## Verification - specs\/demo\/tasks\.md/);
      const verify = out.stdout.indexOf('node --test test/verify.test.js');
      assert.notEqual(verify, -1, 'the _Verify command is missing from the bundle');
      assert.ok(verify < out.stdout.indexOf('node --test test/a.test.js'), 'the _Verify command renders first');
    });
  },
});

cases("an unknown task and an unknown spec are exit 2 and write nothing (+1)", {
  "an unknown task and an unknown spec are exit 2 and write nothing": () => {
  inProject((dir) => {
    const missingTask = cli(dir, ['context', 'demo', '999']);
    assert.equal(missingTask.status, 2);
    assert.equal(missingTask.stdout, '');
    assert.match(missingTask.stderr, /^E_TASK_NOT_FOUND: /);

    const missingSpec = cli(dir, ['context', 'nope', '35']);
    assert.equal(missingSpec.status, 2);
    assert.equal(missingSpec.stdout, '');
    assert.match(missingSpec.stderr, /^E_SPEC_NOT_FOUND: /);
  });
},
  "a missing positional argument is E_USAGE": () => {
  inProject((dir) => {
    const result = cli(dir, ['context', 'demo']);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_USAGE: /);
  });
},
});
