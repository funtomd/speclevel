// Proofs for `add` (Requirements 43.2-43.6): every kind at its placement, the number it owns, the
// task's two-place write, and the refusals.
//
// Every case builds a throwaway project in an OS temp directory from the bundled templates and spawns
// the real binary against it; the checker is read in-process to prove a fresh block is red until an
// author fills it. No case ever points the command at the repository's own specification.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runCli } from '../../test-support/cli.js';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseAmendment } from '../../src/amend.js';
import { checkTree } from '../../src/checker/index.js';
import { parseGraph } from '../../src/checker/graph.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'speclevel.js');
const TEMPLATES = path.join(ROOT, 'assets', 'templates');
const SPEC = path.join('specs', 'store-admin');

const SPEC_FILES = Object.freeze([
  'intent.md',
  'architecture.md',
  'tasks.md',
  'grill.md',
  'deviations.md',
  path.join('contracts', 'example.md'),
]);

// Two waves, the first written one item per line and the second on one line, plus prose after the
// graph: the shape that proves the mutation keeps both formats and every byte around them.
const TWO_WAVES = [
  'Mode: stabilize',
  '',
  '# Tasks: store-admin',
  '',
  '- [ ] 1. First',
  '  - Files: `a.js`',
  '  - Outputs: `a.js`',
  '  - Inputs: none',
  '  - _Type: backend_',
  '  - _Requirements: 1.1_',
  '  - _Tests: yes_',
  '',
  '- [ ] 2. Second',
  '  - Files: `b.js`',
  '  - Outputs: `b.js`',
  '  - Inputs: `a.js`',
  '  - _Type: backend_',
  '  - _Requirements: 1.1_',
  '  - _Tests: yes_',
  '',
  '- [ ] 3. Third',
  '  - Files: `c.js`',
  '  - Outputs: `c.js`',
  '  - Inputs: `b.js`',
  '  - _Type: backend_',
  '  - _Requirements: 1.1_',
  '  - _Tests: yes_',
  '',
  '## Task Dependency Graph',
  '',
  '```json',
  '{',
  '  "waves": [',
  '    {',
  '      "id": 0,',
  '      "tasks": [',
  '        "1",',
  '        "2"',
  '      ],',
  '      "dependsOn": []',
  '    },',
  '    {',
  '      "id": 1,',
  '      "tasks": ["3"],',
  '      "dependsOn": [0]',
  '    }',
  '  ],',
  '  "after": {}',
  '}',
  '```',
  '',
  'The waves above are read in order.',
  '',
].join('\n');

function project() {
  return mkdtempSync(path.join(tmpdir(), 'speclevel-add-'));
}

function spec(dir, name = 'store-admin') {
  for (const relative of SPEC_FILES) {
    cpSync(path.join(TEMPLATES, relative), path.join(dir, 'specs', name, relative));
  }
}

function cli(cwd, args) {
  return runCli([...args, '--dir', cwd], { cwd });
}

function read(dir, ...parts) {
  return readFileSync(path.join(dir, ...parts), 'utf8');
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function inProject(body) {
  const dir = project();
  try {
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

cases("add task places the next number at the end of the wave and writes both places at once (+2)", {
  "add task places the next number at the end of the wave and writes both places at once": () => {
  inProject((dir) => {
    spec(dir);

    const result = cli(dir, ['add', 'store-admin', 'task', '--wave', '0']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, 'specs/store-admin/tasks.md 3\n');

    const tasks = read(dir, SPEC, 'tasks.md');
    const graph = parseGraph(tasks);
    assert.equal(graph.error, null);
    assert.deepEqual(graph.waves[0].tasks, ['1', '2', '3']);

    const blockAt = tasks.indexOf('- [ ] 3.');
    assert.ok(tasks.indexOf('- [ ] 2.') < blockAt, 'the block follows the last task of the wave');
    assert.ok(blockAt < tasks.indexOf('## Task Dependency Graph'), 'the block precedes the graph');
    assert.match(tasks, /- \[ \] 3\. NEEDS CLARIFICATION/);

    const second = cli(dir, ['add', 'store-admin', 'task', '--wave', '0']);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(second.stdout, 'specs/store-admin/tasks.md 4\n');
    assert.deepEqual(parseGraph(read(dir, SPEC, 'tasks.md')).waves[0].tasks, ['1', '2', '3', '4']);
  });
},
  "add task respects the wave order and the graph keeps its own formatting": () => {
  inProject((dir) => {
    spec(dir);
    const tasksFile = path.join(dir, SPEC, 'tasks.md');
    writeFileSync(tasksFile, TWO_WAVES);

    assert.equal(cli(dir, ['add', 'store-admin', 'task', '--wave', '0']).status, 0);
    const afterWaveZero = readFileSync(tasksFile, 'utf8');
    // The multi-line array gained one item on its own line, at the same indent.
    assert.ok(
      afterWaveZero.includes('      "tasks": [\n        "1",\n        "2",\n        "4"\n      ],'),
      afterWaveZero,
    );
    // The second wave is untouched, and so is the prose after the graph.
    assert.ok(afterWaveZero.includes('      "tasks": ["3"],'));
    assert.ok(afterWaveZero.endsWith('The waves above are read in order.\n'));

    assert.equal(cli(dir, ['add', 'store-admin', 'task', '--wave', '1']).status, 0);
    const afterWaveOne = readFileSync(tasksFile, 'utf8');
    assert.ok(afterWaveOne.includes('      "tasks": ["3", "5"],'), afterWaveOne);
    // The new block of wave 1 follows task 3 and precedes the graph.
    const third = afterWaveOne.indexOf('- [ ] 3.');
    const fifth = afterWaveOne.indexOf('- [ ] 5.');
    assert.ok(third < fifth && fifth < afterWaveOne.indexOf('## Task Dependency Graph'));
    // Wave 0's block stays where the first call put it.
    assert.ok(afterWaveOne.indexOf('- [ ] 4.') < third);
    assert.deepEqual(parseGraph(afterWaveOne).waves.map((wave) => wave.tasks), [['1', '2', '4'], ['3', '5']]);
  });
},
  "add task reports the number and the wave in its JSON result": () => {
  inProject((dir) => {
    spec(dir);

    const result = cli(dir, ['add', 'store-admin', 'task', '--wave', '0', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trimEnd().split('\n').length, 1, 'the result is one line');
    assert.deepEqual(JSON.parse(result.stdout), {
      event: 'result',
      command: 'add',
      kind: 'task',
      path: 'specs/store-admin/tasks.md',
      number: '3',
      wave: 0,
    });
  });
},
});



cases("add requirement appends the next requirement at the end of the requirement run (+2)", {
  "add requirement appends the next requirement at the end of the requirement run": () => {
  inProject((dir) => {
    spec(dir);

    const result = cli(dir, ['add', 'store-admin', 'requirement', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      event: 'result',
      command: 'add',
      kind: 'requirement',
      path: 'specs/store-admin/intent.md',
      number: '3',
    });

    const intent = read(dir, SPEC, 'intent.md');
    assert.match(intent, /^### Requirement 3: NEEDS CLARIFICATION$/m);
    assert.ok(intent.indexOf('### Requirement 2:') < intent.indexOf('### Requirement 3:'));
    assert.match(intent, /^#### Acceptance Criteria$/m);
  });
},
  "add question and add round take the next number of their own sequence": () => {
  inProject((dir) => {
    spec(dir);

    const question = cli(dir, ['add', 'store-admin', 'question']);
    assert.equal(question.status, 0, question.stderr);
    assert.equal(question.stdout, 'specs/store-admin/grill.md 4\n');
    const grill = read(dir, SPEC, 'grill.md');
    assert.match(grill, /^### Q4\. NEEDS CLARIFICATION/m);
    assert.ok(grill.indexOf('### Q3.') < grill.indexOf('### Q4.'));

    // A specification without review.md gains one holding the first round.
    const round = cli(dir, ['add', 'store-admin', 'round']);
    assert.equal(round.status, 0, round.stderr);
    assert.equal(round.stdout, 'specs/store-admin/review.md 1\n');
    const review = read(dir, SPEC, 'review.md');
    assert.match(review, new RegExp(`^## Round 1 \u2014 ${today()} \u2014 <agent> on <model>$`, 'm'));
    assert.match(review, /^\*\*Verdict: <V>\*\* /m);
  });
},
  "add deviation takes the next deviation number and fills only the task it was given": () => {
  inProject((dir) => {
    spec(dir);

    const result = cli(dir, ['add', 'store-admin', 'deviation', '--task', '5']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'specs/store-admin/deviations.md 2\n');

    const deviations = read(dir, SPEC, 'deviations.md');
    assert.match(deviations, new RegExp(`^## D2 \u2014 ${today()}$`, 'm'));
    assert.match(deviations, /^- task: 5$/m);
    assert.match(deviations, /^- status: TBD$/m);
    assert.match(deviations, /^- evidence: NEEDS CLARIFICATION/m);
    assert.match(deviations, /^## D1 /m, 'the template entry survives');
  });
},
});



cases("add contract writes the interface skeleton and refuses a domain that already exists (+2)", {
  "add contract writes the interface skeleton and refuses a domain that already exists": () => {
  inProject((dir) => {
    spec(dir);

    const result = cli(dir, ['add', 'store-admin', 'contract', '--domain', 'billing', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      event: 'result',
      command: 'add',
      kind: 'contract',
      path: 'specs/store-admin/contracts/billing.md',
    });

    const contract = read(dir, SPEC, 'contracts', 'billing.md');
    assert.match(contract, /^# Contract: billing$/m);
    for (const heading of ['## Interface', '## Inputs', '## Outputs', '## Errors']) {
      assert.ok(contract.includes(heading), `the skeleton carries ${heading}`);
    }
    assert.match(contract, /^\| Code \| Condition \| Exit \|$/m);

    const again = cli(dir, ['add', 'store-admin', 'contract', '--domain', 'billing']);
    assert.equal(again.status, 1);
    assert.equal(again.stdout, '');
    assert.match(again.stderr, /^E_DOMAIN_EXISTS: /);
  });
},
  "add error-code appends one row with a placeholder condition after the last row": () => {
  inProject((dir) => {
    spec(dir);

    const result = cli(dir, ['add', 'store-admin', 'error-code', '--domain', 'example', '--code', 'E_NOPE', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      event: 'result',
      command: 'add',
      kind: 'error-code',
      path: 'specs/store-admin/contracts/example.md',
      number: 'E_NOPE',
    });

    const contract = read(dir, SPEC, 'contracts', 'example.md');
    assert.match(contract, /^\| `E_NOPE` \| NEEDS CLARIFICATION: .+ \| .+ \|$/m);
    const errors = contract.slice(contract.indexOf('## Errors'));
    assert.ok(errors.indexOf('E_NOPE') > errors.indexOf('E_EMPTY_VALUE'), 'the row lands after the existing one');

    const missing = cli(dir, ['add', 'store-admin', 'error-code', '--domain', 'ghost', '--code', 'E_X']);
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /^E_DOMAIN_NOT_FOUND: /);
  });
},
  "add fragment appends a before-and-after pair under the amendment Fragments": () => {
  inProject((dir) => {
    spec(dir);
    cpSync(
      path.join(TEMPLATES, 'amendment.md'),
      path.join(dir, SPEC, 'amendments', '001-widen-the-scope.md'),
    );

    const result = cli(dir, ['add', 'store-admin', 'fragment', '--amendment', '001']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'specs/store-admin/amendments/001-widen-the-scope.md\n');

    const amendment = read(dir, SPEC, 'amendments', '001-widen-the-scope.md');
    assert.equal(amendment.match(/^### `.+`$/gm).length, 2, 'the template fragment and the new one');
    assert.match(amendment, /^before:$/m);
    assert.match(amendment, /^after:$/m);
  });
},
});



// The text a reader actually sees: every `<!-- ... -->` region is an example, not document structure.
function withoutComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, '');
}

function amendmentProject(dir) {
  spec(dir);
  cpSync(path.join(TEMPLATES, 'amendment.md'), path.join(dir, SPEC, 'amendments', '001-widen-the-scope.md'));
}

cases("add fragment lands in the live Fragments body, never inside the commented New tasks example (+2)", {
  "add fragment lands in the live Fragments body, never inside the commented New tasks example": () => {
  inProject((dir) => {
    amendmentProject(dir);

    const result = cli(dir, ['add', 'store-admin', 'fragment', '--amendment', '001']);
    assert.equal(result.status, 0, result.stderr);

    const amendment = read(dir, SPEC, 'amendments', '001-widen-the-scope.md');
    const live = withoutComments(amendment);
    const lines = live.split(/\r?\n/);
    const fragmentsAt = lines.indexOf('## Fragments');
    const headingAt = lines.indexOf('### `<file>`');
    assert.ok(fragmentsAt !== -1, 'the Fragments section is live');
    assert.ok(headingAt > fragmentsAt, 'the new fragment heading sits under ## Fragments');
    const nextLive = lines.findIndex((line, index) => index > fragmentsAt && /^##[ \t]/.test(line));
    assert.ok(nextLive === -1 || headingAt < nextLive, 'no live heading stands between the two');

    // The shipped example keeps its own section commented; the bug made it live by closing the comment early.
    assert.ok(!live.includes('## New tasks'), 'the commented example stays commented');
    assert.ok(!live.includes('- [ ] <N>.'), 'the example task line stays commented');
    assert.ok(
      lines.indexOf('### `contracts/example.md`') < headingAt,
      'the new fragment follows the template one',
    );
  });
},
  "the amendment with an added fragment still parses and lists it under Fragments": () => {
  inProject((dir) => {
    amendmentProject(dir);
    assert.equal(cli(dir, ['add', 'store-admin', 'fragment', '--amendment', '001']).status, 0);

    const file = '001-widen-the-scope.md';
    const baseline = parseAmendment(readFileSync(path.join(TEMPLATES, 'amendment.md'), 'utf8'), file)
      .errors.filter((error) => error.code === 'BLOCK_MALFORMED').length;

    const parsed = parseAmendment(read(dir, SPEC, 'amendments', file), file);
    assert.deepEqual(
      parsed.errors.filter((error) => error.code === 'STRUCTURE_UNDECLARED'),
      [],
      JSON.stringify(parsed.errors),
    );
    // Only the fresh fragment's own two placeholder bodies are malformed; nothing else grew a finding.
    const malformed = parsed.errors.filter((error) => error.code === 'BLOCK_MALFORMED');
    assert.equal(malformed.length, baseline + 2, JSON.stringify(malformed));
    assert.ok(malformed.every((error) => /still carries a placeholder marker/.test(error.message)));

    assert.equal(parsed.fragments.length, 2, 'the template fragment and the added one');
    assert.match(parsed.fragments[1].before, /NEEDS CLARIFICATION/);
    assert.match(parsed.fragments[1].after, /NEEDS CLARIFICATION/);
    assert.deepEqual(parsed.newTasks, [], 'the commented example declares no task');
  });
},
  "a fresh task block carries a finding until it is filled": () => {
  inProject((dir) => {
    spec(dir);
    assert.equal(cli(dir, ['add', 'store-admin', 'task', '--wave', '0']).status, 0);
    const tasksFile = path.join(dir, SPEC, 'tasks.md');

    const blockFindings = (text) => {
      writeFileSync(tasksFile, text);
      const report = checkTree({ rootDir: dir, options: { all: true, target: SPEC } }).report;
      const entry = report.checked.find((checked) => checked.spec === SPEC);
      const start = text.split('\n').findIndex((line) => line.startsWith('- [ ] 3.')) + 1;
      return entry.findings.filter(
        (finding) => finding.file === 'tasks.md' && typeof finding.line === 'number' && finding.line >= start,
      );
    };

    const fresh = read(dir, SPEC, 'tasks.md');
    assert.deepEqual(
      blockFindings(fresh).map((finding) => finding.code).sort(),
      ['CLARIFY_OPEN', 'CLARIFY_OPEN', 'TASK_NO_REQUIREMENTS_REF'],
      JSON.stringify(blockFindings(fresh)),
    );

    const filled = fresh
      .replace('- [ ] 3. NEEDS CLARIFICATION', '- [ ] 3. Write the third module')
      .replace('  - Files: `TBD`', '  - Files: `src/third.js`')
      .replace('  - Outputs: `TBD`', '  - Outputs: `src/third.js`')
      .replace('  - Modifies: `TBD`', '  - Modifies: none')
      .replace('  - Inputs: `TBD`', '  - Inputs: none')
      .replace(
        '  - NEEDS CLARIFICATION: state what one worker finishes and how the result is proved.',
        '  - The module returns a result object and the owning test covers it.',
      )
      .replace('  - _Type: TBD', '  - _Type: backend')
      .replace('  - _Requirements: TBD', '  - _Requirements: 1.1')
      .replace('  - _Tests: TBD', '  - _Tests: yes');
    assert.equal(blockFindings(filled).length, 0, JSON.stringify(blockFindings(filled)));
  });
},
});



cases("an unknown wave, an unknown kind and a missing required flag are refused (+1)", {
  "an unknown wave, an unknown kind and a missing required flag are refused": () => {
  inProject((dir) => {
    spec(dir);

    const unknownWave = cli(dir, ['add', 'store-admin', 'task', '--wave', '9']);
    assert.equal(unknownWave.status, 2);
    assert.equal(unknownWave.stdout, '');
    assert.match(unknownWave.stderr, /^E_WAVE_UNKNOWN: /);

    const unknownKind = cli(dir, ['add', 'store-admin', 'sprint']);
    assert.equal(unknownKind.status, 2);
    assert.match(unknownKind.stderr, /^E_BLOCK_KIND: /);

    const cases = [
      ['add', 'store-admin', 'task'],
      ['add', 'store-admin', 'contract'],
      ['add', 'store-admin', 'error-code', '--domain', 'example'],
      ['add', 'store-admin', 'fragment'],
      ['add', 'store-admin', 'deviation'],
      ['add', 'store-admin'],
    ];
    for (const args of cases) {
      const result = cli(dir, args);
      assert.equal(result.status, 2, `${args.join(' ')} exited ${result.status}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^E_USAGE: /, args.join(' '));
    }
  });
},
  "add never touches a specification that does not exist": () => {
  inProject((dir) => {
    spec(dir);

    const result = cli(dir, ['add', 'ghost', 'task', '--wave', '0']);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^E_SPEC_NOT_FOUND: /);
    assert.equal(existsSync(path.join(dir, 'specs', 'ghost')), false);
  });
},
});
