// The stage walk: the table, the three actions, the start gate, the stage subset and the light lane.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { run as stageRun } from '../../src/commands/stage.js';
import { run as addRun } from '../../src/commands/add.js';
import { run as checkRun } from '../../src/commands/check.js';
import { run as transitionRun } from '../../src/commands/transition.js';
import { run as contextRun } from '../../src/commands/context.js';
import { run as newRun } from '../../src/commands/new.js';

const CLEAN = fileURLToPath(new URL('../fixtures/clean', import.meta.url));

const HEAVY_STAGES = ['intent', 'requirements', 'clarify', 'design', 'contracts', 'tasks'];
const LIGHT_STAGES = ['requirements'];

const REVIEW = `# Review: demo

## Round 1 \u2014 2026-12-14 \u2014 speclevel-review

**Verdict: APPROVED** \u00b7 0 blockers
`;

function write(dir, file, text) {
  const full = path.join(dir, ...file.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function read(dir, file) {
  return readFileSync(path.join(dir, ...file.split('/')), 'utf8');
}

function withIntentStages(stages) {
  return Object.entries(stages)
    .map(([name, state]) => `stage-${name}: ${state}`)
    .join('\n');
}

// A clean heavy specification, lifted from the corpus fixture and given the lifecycle block an
// approved specification carries.
function heavyProject({ stages = {}, status = 'approved', extra = '' } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-stage-'));
  cpSync(CLEAN, dir, { recursive: true });
  const intentPath = path.join(dir, 'specs', 'demo', 'intent.md');
  let text = readFileSync(intentPath, 'utf8');
  const block = [
    '---',
    'kind: heavy',
    `status: ${status}`,
    'agreed_by: tester',
    'agreed_at: 2026-12-14',
    'verdict: APPROVED',
    'reviewed: 2026-12-14',
    'blockers: 0',
    'updated: 2026-12-14',
    'revision: 1',
    withIntentStages(stages),
    extra,
    '---',
  ].filter((line) => line !== '').join('\n');
  text = text.replace(/^---\n[\s\S]*?\n---/, block);
  writeFileSync(intentPath, text);
  write(dir, 'specs/demo/review.md', REVIEW);
  return dir;
}

function lightProject({ stages = {}, status = 'in-progress' } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-stage-light-'));
  const frontmatter = [
    '---',
    'kind: light',
    'type: change',
    `status: ${status}`,
    'updated: 2026-12-14',
    'revision: 1',
    withIntentStages(stages),
    '---',
  ].filter((line) => line !== '').join('\n');
  const brief = `${frontmatter}

# Brief: keep the query string

State: open

## Behaviour

A moved page keeps its query string.

## Acceptance

1. WHEN a request carries a query string THE REDIRECT SHALL keep it (check: test/link.test.js).

## Out of Scope

Nothing beyond the redirect.

## Verification

\`\`\`bash
npm test
\`\`\`
`;
  write(dir, 'specs/demo/brief.md', brief);
  write(dir, 'specs/demo/tasks.md', '# Tasks: demo\n\n- [ ] 1. Keep it\n  - Files: `src/link.js`\n  - Outputs: `src/link.js`\n  - Inputs: none\n  - _Type: backend_\n  - _Requirements: 1.1_\n  - _Tests: yes_\n');
  write(dir, 'specs/demo/review.md', REVIEW);
  return dir;
}

function capture() {
  const lines = [];
  return { lines, out: (text) => lines.push(text) };
}

async function stage(dir, argv, json = false) {
  const sink = capture();
  const code = await stageRun('stage', argv, { dir, json, out: sink.out });
  return { code, stdout: sink.lines.join('') };
}

async function rejectsStage(dir, argv, code, pattern) {
  await assert.rejects(
    () => stageRun('stage', argv, { dir, out: () => {} }),
    (error) => {
      assert.equal(error.code, code, error.description);
      assert.equal(error.exit, 1, 'a stage refusal exits 1');
      if (pattern !== undefined) {
        assert.match(error.description, pattern);
      }
      return true;
    },
  );
}

function stageRound(name, verdict = 'APPROVED', blockers = 0) {
  return `## Round 1 \u2014 2026-12-14 \u2014 speclevel-review

- kind: stage:${name}

**Verdict: ${verdict}** \u00b7 ${blockers} blockers
`;
}

cases("the table for a fresh heavy specification names all six stages in order as not started (+2)", {
  "the table for a fresh heavy specification names all six stages in order as not started": async () => {
  const dir = heavyProject({ status: 'draft' });
  try {
    const { code, stdout } = await stage(dir, ['demo']);
    assert.equal(code, 0);
    const rows = stdout.split('\n').filter((line) => line.trim() !== '');
    for (const name of HEAVY_STAGES) {
      const row = rows.find((line) => line.startsWith(`${name} `));
      assert.ok(row, `the table carries ${name}`);
      assert.match(row, /not started/);
    }
    const positions = HEAVY_STAGES.map((name) => rows.findIndex((line) => line.startsWith(`${name} `)));
    assert.deepEqual(positions, [...positions].sort((a, b) => a - b), 'the stages are in order');
    assert.match(stdout, /next: speclevel stage demo intent/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a stage at human prints its approved date, an agent stage awaits the human, and the mode line names the default": async () => {
  const dir = heavyProject({
    status: 'draft',
    stages: { intent: 'human', requirements: 'agent', clarify: 'agent', design: 'agent', contracts: 'agent', tasks: 'agent' },
  });
  write(dir, 'specs/demo/review.md', [
    '## Round 1 \u2014 2026-12-14 \u2014 human',
    '',
    '- kind: human:intent',
    '- note: the goal is right',
    '',
    '**Verdict: APPROVED** \u00b7 0 blockers',
    '',
  ].join('\n'));
  try {
    const { stdout } = await stage(dir, ['demo']);
    assert.match(stdout, /^intent\s+human\s+the request, the goal, the non-goals\s+approved 2026-12-14$/m);
    assert.match(stdout, /^requirements\s+agent\s+every criterion names its proof\s+reviewed by the agent, awaiting the human$/m);
    assert.match(stdout, /human approval: requirements only \(default\)/);
    assert.match(stdout, /speclevel stage demo requirements --human --note/);
    assert.match(stdout, /speclevel stage demo requirements --reopen --note/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a specification with stages: walk asks the human on every stage": async () => {
  const dir = heavyProject({ status: 'draft', extra: 'stages: walk' });
  try {
    const { stdout } = await stage(dir, ['demo']);
    assert.match(stdout, /human approval: every stage/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

cases("--agent records on a clean stage check without a round, refuses out of order, and records with one (+3)", {
  "--agent records on a clean stage check without a round": async () => {
  const dir = heavyProject({ status: 'draft' });
  try {
    const { code, stdout } = await stage(dir, ['demo', 'intent', '--agent']);
    assert.equal(code, 0, stdout);
    assert.match(read(dir, 'specs/demo/intent.md'), /^stage-intent: agent$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--agent refuses when the stage check reports a critical finding": async () => {
  const dir = heavyProject({ status: 'draft' });
  try {
    const intentPath = path.join(dir, 'specs', 'demo', 'intent.md');
    writeFileSync(intentPath, `${readFileSync(intentPath, 'utf8')}\nNEEDS CLARIFICATION: name the caller.\n`);
    await rejectsStage(dir, ['demo', 'intent', '--agent'], 'E_STAGE_CHECK', /INTENT_PLACEHOLDER/);
    assert.equal(read(dir, 'specs/demo/intent.md').includes('stage-intent:'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--agent refuses out of order, naming the earlier stage": async () => {
  const dir = heavyProject({ status: 'draft' });
  write(dir, 'specs/demo/review.md', stageRound('clarify'));
  try {
    await rejectsStage(dir, ['demo', 'clarify', '--agent'], 'E_STAGE_ORDER', /intent/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--agent still accepts a stage round when present and refuses when already human": async () => {
  const dir = heavyProject({ status: 'draft' });
  write(dir, 'specs/demo/review.md', stageRound('intent'));
  try {
    const { code, stdout } = await stage(dir, ['demo', 'intent', '--agent']);
    assert.equal(code, 0);
    assert.match(read(dir, 'specs/demo/intent.md'), /^stage-intent: agent$/m);
    assert.match(stdout, /next: speclevel stage demo requirements --agent/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const done = heavyProject({ status: 'draft', stages: { intent: 'human' } });
  write(done, 'specs/demo/review.md', stageRound('intent'));
  try {
    await rejectsStage(done, ['demo', 'intent', '--agent'], 'E_STAGE_DONE');
  } finally {
    rmSync(done, { recursive: true, force: true });
  }
},
});

cases("--human refuses without --note, refuses when already human, and opens the next stage (+3)", {
  "--human refuses without --note": async () => {
  const dir = heavyProject({ status: 'draft', stages: { intent: 'agent' } });
  try {
    await rejectsStage(dir, ['demo', 'intent', '--human'], 'E_STAGE_NOTE', /--note/);
    assert.match(read(dir, 'specs/demo/intent.md'), /^stage-intent: agent$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--human refuses when the stage is only human already": async () => {
  const dir = heavyProject({ status: 'draft', stages: { intent: 'human' } });
  try {
    await rejectsStage(dir, ['demo', 'intent', '--human', '--note', 'again'], 'E_STAGE_DONE');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--human still refuses a heavy stage that is not started": async () => {
  const dir = heavyProject({ status: 'draft' });
  try {
    await rejectsStage(
      dir,
      ['demo', 'intent', '--human', '--note', 'approved too early'],
      'E_STAGE_NOT_REVIEWED',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--human approves, opens the next stage and prints its command": async () => {
  const dir = heavyProject({ status: 'draft', stages: { intent: 'agent' } });
  try {
    const { code, stdout } = await stage(dir, ['demo', 'intent', '--human', '--note', 'the goal is right']);
    assert.equal(code, 0);
    assert.match(read(dir, 'specs/demo/intent.md'), /^stage-intent: human$/m);
    assert.match(read(dir, 'specs/demo/review.md'), /- kind: human:intent/);
    assert.match(read(dir, 'specs/demo/review.md'), /- note: the goal is right/);
    assert.match(stdout, /next: speclevel stage demo requirements/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

cases("--reopen resets the stage and every later one, records the round and names what to re-author (+2)", {
  "--reopen resets the stage and every later one": async () => {
  const stages = Object.fromEntries(HEAVY_STAGES.map((name) => [name, 'human']));
  const dir = heavyProject({ status: 'draft', stages });
  try {
    const { code, stdout } = await stage(dir, ['demo', 'design', '--reopen', '--note', 'the model is wrong']);
    assert.equal(code, 0);
    const text = read(dir, 'specs/demo/intent.md');
    assert.match(text, /^stage-intent: human$/m);
    assert.match(text, /^stage-requirements: human$/m);
    assert.match(text, /^stage-clarify: human$/m);
    assert.equal(text.includes('stage-design:'), false);
    assert.equal(text.includes('stage-contracts:'), false);
    assert.equal(text.includes('stage-tasks:'), false);
    assert.match(stdout, /re-author: design, contracts, tasks/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "--reopen requires a note and records a round of kind reopen:<name>": async () => {
  const dir = heavyProject({ status: 'draft', stages: { intent: 'human' } });
  try {
    await rejectsStage(dir, ['demo', 'intent', '--reopen'], 'E_STAGE_NOTE');
    const { code } = await stage(dir, ['demo', 'intent', '--reopen', '--note', 'the request changed']);
    assert.equal(code, 0);
    const review = read(dir, 'specs/demo/review.md');
    assert.match(review, /- kind: reopen:intent/);
    assert.match(review, /- note: the request changed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

cases("start refuses with E_STAGES_INCOMPLETE naming the first missing stage, and proceeds when all are human (+2)", {
  "start refuses with E_STAGES_INCOMPLETE naming the first missing stage": async () => {
  const dir = heavyProject({ status: 'approved', stages: { intent: 'agent' } });
  try {
    await assert.rejects(
      () => transitionRun('start', ['demo', '--branch', 'feature/demo'], { dir, out: () => {} }),
      (error) => {
        assert.equal(error.code, 'E_STAGES_INCOMPLETE');
        assert.equal(error.exit, 1);
        assert.match(error.description, /requirements/);
        assert.match(error.description, /speclevel stage demo requirements/);
        return true;
      },
    );
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: approved$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "start proceeds when every stage is human": async () => {
  const stages = Object.fromEntries(HEAVY_STAGES.map((name) => [name, 'human']));
  const dir = heavyProject({ status: 'approved', stages });
  try {
    const sink = capture();
    const code = await transitionRun('start', ['demo', '--branch', 'feature/demo'], { dir, out: sink.out });
    assert.equal(code, 0, sink.lines.join(''));
    assert.match(read(dir, 'specs/demo/intent.md'), /^status: in-progress$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

test('check reports STAGES_INCOMPLETE on an approved specification below its stage level', async () => {
  const dir = heavyProject({ status: 'approved', stages: { intent: 'human' } });
  try {
    const sink = capture();
    const code = await checkRun('check', ['specs/demo'], { dir, json: true, out: sink.out });
    assert.equal(code, 1);
    const payload = JSON.parse(sink.lines[sink.lines.length - 1]);
    const finding = payload.report.checked[0].findings.find((entry) => entry.code === 'STAGES_INCOMPLETE');
    assert.ok(finding, 'the finding is reported');
    assert.equal(finding.severity, 'critical');
    assert.match(finding.message, /requirements/);
    assert.match(finding.message, /speclevel stage demo requirements/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('check --stage requirements reports only requirement findings, the same as --only=intent', async () => {
  const dir = heavyProject({ status: 'draft' });
  try {
    const staged = capture();
    await checkRun('check', ['--stage', 'requirements', 'specs/demo'], { dir, json: true, out: staged.out });
    const only = capture();
    await checkRun('check', ['--only=intent', 'specs/demo'], { dir, json: true, out: only.out });
    const stagedReport = JSON.parse(staged.lines[staged.lines.length - 1]).report;
    const onlyReport = JSON.parse(only.lines[only.lines.length - 1]).report;
    assert.deepEqual(
      stagedReport.checked[0].findings.map((entry) => entry.code),
      onlyReport.checked[0].findings.map((entry) => entry.code),
    );
    assert.equal(stagedReport.checked[0].findings.every((entry) => entry.file === 'intent.md'), true);
    assert.equal(stagedReport.subset, 'intent');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

cases("a light specification has its one stage and the same verbs work (+2)", {
  "a light specification has one stage in order": async () => {
  const dir = lightProject({ status: 'draft' });
  try {
    const { stdout } = await stage(dir, ['demo']);
    const rows = stdout.split('\n').filter((line) => line.trim() !== '');
    for (const name of LIGHT_STAGES) {
      assert.ok(rows.some((line) => line.startsWith(`${name} `)), `the light table carries ${name}`);
    }
    for (const name of ['intent', 'clarify', 'design', 'contracts', 'tasks']) {
      assert.equal(rows.some((line) => line.startsWith(`${name} `)), false, `the light table omits ${name}`);
    }
    assert.match(stdout, /next: speclevel stage demo requirements/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
  "a single --human call records requirements and --reopen works on the light brief": async () => {
  const dir = lightProject({ status: 'draft' });
  try {
    const human = await stage(dir, ['demo', 'requirements', '--human', '--note', 'the criteria are right']);
    assert.equal(human.code, 0);
    assert.match(read(dir, 'specs/demo/brief.md'), /^stage-requirements: human$/m);
    assert.match(read(dir, 'specs/demo/review.md'), /- kind: human:requirements/);
    const reopen = await stage(dir, ['demo', 'requirements', '--reopen', '--note', 'changed']);
    assert.equal(reopen.code, 0);
    assert.equal(read(dir, 'specs/demo/brief.md').includes('stage-requirements:'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
},
});

test('start prints the task list without the bundle and context prints source first', async () => {
  const stages = Object.fromEntries(HEAVY_STAGES.map((name) => [name, 'human']));
  const dir = heavyProject({ status: 'approved', stages });
  const intentPath = path.join(dir, 'specs', 'demo', 'intent.md');
  const source = 'keep the query string across the redirect';
  writeFileSync(
    intentPath,
    readFileSync(intentPath, 'utf8').replace(/^kind: heavy\r?$/m, `kind: heavy\nsource: ${source}`),
  );
  try {
    const started = capture();
    const startedCode = await transitionRun('start', ['demo', '--branch', 'feature/demo'], { dir, out: started.out });
    assert.equal(startedCode, 0, started.lines.join(''));
    const startText = started.lines.join('');
    assert.match(startText, /^wave \d+ \u00b7 \d+ open$/m);
    assert.match(startText, /^1\. /m);
    assert.match(startText, /^  claim: speclevel claim demo 1$/m);
    assert.equal(startText.includes('## Request -'), false, 'start prints no bundle');

    const outFile = path.join(dir, 'bundle.md');
    const ctxCaptured = capture();
    const ctxCode = await contextRun('context', ['demo', '1', '--out', outFile], { dir, out: ctxCaptured.out });
    assert.equal(ctxCode, 0);
    const bundle = readFileSync(outFile, 'utf8');
    assert.ok(bundle.includes(source));
    assert.ok(bundle.indexOf(source) < bundle.indexOf('## Requirements -'));
    assert.match(bundle, /^## Request - specs\/demo\/intent\.md$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('new --walk records stages: walk in the primary artifact and the table asks the human on every stage', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-stage-walk-'));
  try {
    await newRun('new', ['demo', '--walk'], { dir, out: () => {} });
    assert.match(read(dir, 'specs/demo/intent.md'), /^stages: walk$/m);
    const { stdout } = await stage(dir, ['demo']);
    assert.match(stdout, /human approval: every stage/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the project configuration stages: walk asks the human on every stage', async () => {
  const dir = heavyProject({ status: 'draft' });
  write(dir, '.speclevel/config.json', JSON.stringify({ version: 1, stages: 'walk' }));
  try {
    const { stdout } = await stage(dir, ['demo']);
    assert.match(stdout, /human approval: every stage/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a specification without source prints no Request section', async () => {
  const stages = Object.fromEntries(HEAVY_STAGES.map((name) => [name, 'human']));
  const dir = heavyProject({ status: 'draft', stages });
  try {
    const outFile = path.join(dir, 'bundle.md');
    const ctx = capture();
    const code = await contextRun('context', ['demo', '1', '--out', outFile], { dir, out: ctx.out });
    assert.equal(code, 0);
    assert.equal(readFileSync(outFile, 'utf8').includes('## Request'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function answerAddedQuestion(dir, id, answer, change) {
  const lines = read(dir, 'specs/demo/grill.md').split('\n');
  const start = lines.findIndex((line) => line.startsWith(`### Q${id}.`));
  assert.notEqual(start, -1, `grill.md carries Q${id}`);
  let end = lines.findIndex((line, index) => index > start && line.startsWith('### Q'));
  if (end === -1) {
    end = lines.length;
  }
  lines.splice(
    start,
    end - start,
    `### Q${id}. What does the command print?`,
    '',
    `**Answer.** ${answer}`,
    '',
    `**Change.** ${change}`,
    '',
  );
  write(dir, 'specs/demo/grill.md', lines.join('\n'));
}

async function addQuestion(dir) {
  const sink = capture();
  const code = await addRun('add', ['demo', 'question'], { dir, out: sink.out });
  assert.equal(code, 0);
}

cases("stage clarify refuses while CLARIFY_OPEN remains and stays open across two rounds (+3)", {
  "stage clarify --agent refuses with a question open and names the add command": async () => {
    const dir = heavyProject({ status: 'draft', stages: { intent: 'human', requirements: 'human' } });
    write(dir, 'specs/demo/review.md', stageRound('clarify'));
    try {
      await addQuestion(dir);
      await rejectsStage(
        dir,
        ['demo', 'clarify', '--agent'],
        'E_CLARIFY_OPEN',
        /speclevel add demo question/,
      );
      assert.equal(read(dir, 'specs/demo/intent.md').includes('stage-clarify:'), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "stage clarify --agent refuses while a NEEDS CLARIFICATION marker remains and names its line": async () => {
    const dir = heavyProject({ status: 'draft', stages: { intent: 'human', requirements: 'human' } });
    write(dir, 'specs/demo/review.md', stageRound('clarify'));
    write(
      dir,
      'specs/demo/architecture.md',
      `${read(dir, 'specs/demo/architecture.md')}\nNEEDS CLARIFICATION: name the data model.\n`,
    );
    try {
      await rejectsStage(dir, ['demo', 'clarify', '--agent'], 'E_CLARIFY_OPEN', /architecture\.md:\d+/);
      assert.equal(read(dir, 'specs/demo/intent.md').includes('stage-clarify:'), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "a second round of questions is legal and the stage stays open until both are answered": async () => {
    const dir = heavyProject({ status: 'draft', stages: { intent: 'human', requirements: 'human' } });
    write(dir, 'specs/demo/review.md', stageRound('clarify'));
    try {
      await addQuestion(dir);
      await addQuestion(dir);
      assert.match(read(dir, 'specs/demo/grill.md'), /^### Q4\. /m);
      assert.match(read(dir, 'specs/demo/grill.md'), /^### Q5\. /m);

      answerAddedQuestion(dir, 4, 'The answer line.', 'Requirement 1 names it.');
      await rejectsStage(dir, ['demo', 'clarify', '--agent'], 'E_CLARIFY_OPEN', /speclevel add demo question/);
      assert.equal(read(dir, 'specs/demo/intent.md').includes('stage-clarify:'), false);

      answerAddedQuestion(dir, 5, 'The empty-input code is printed.', 'The error table gained the code.');
      const { code, stdout } = await stage(dir, ['demo', 'clarify', '--agent']);
      assert.equal(code, 0, stdout);
      assert.match(read(dir, 'specs/demo/intent.md'), /^stage-clarify: agent$/m);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
});

// A fresh scaffold carries template markers in architecture.md, tasks.md and contracts/; the clarify
// gate judges only an open stage's artifact or one the author has touched, so the walk is not inverted.

function writeMinimalIntent(dir) {
  write(dir, 'specs/demo/intent.md', [
    '---',
    'kind: heavy',
    'status: draft',
    'updated: 2026-12-14',
    'revision: 1',
    'stage-intent: human',
    'stage-requirements: human',
    '---',
    '',
    '# Intent: demo',
    '',
    '## Requirements',
    '',
    '### Requirement 1: One line',
    '',
    '#### Acceptance Criteria',
    '',
    '1. WHEN the command runs THE CLI SHALL print one line (check: `test/one.test.js`).',
    '',
  ].join('\n'));
  write(dir, 'specs/demo/grill.md', [
    '# Grill: demo',
    '',
    '### Q1. What is printed?',
    '',
    '**Answer.** One line.',
    '',
    '**Change.** The command prints it.',
    '',
    '### Q2. What happens on empty input?',
    '',
    '**Answer.** One error code.',
    '',
    '**Change.** The error table gained it.',
    '',
    '### Q3. Where does the contract live?',
    '',
    '**Answer.** Under the contracts directory.',
    '',
    '**Change.** The architecture names it.',
    '',
  ].join('\n'));
}

async function freshScaffold() {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-stage-fresh-'));
  const sink = capture();
  assert.equal(await newRun('new', ['demo'], { dir, out: sink.out }), 0);
  writeMinimalIntent(dir);
  return dir;
}

cases("the clarify gate ignores template markers in stages nobody has opened (+2)", {
  "a fresh scaffold records clarify while design, contracts and tasks are still template": async () => {
    const dir = await freshScaffold();
    try {
      const sink = capture();
      const checked = await checkRun('check', ['--stage', 'clarify', 'specs/demo'], { dir, json: true, out: sink.out });
      assert.equal(checked, 0, sink.lines.join(''));
      const report = JSON.parse(sink.lines[sink.lines.length - 1]).report;
      assert.equal(
        report.checked.flatMap((entry) => entry.findings).some((finding) => finding.code === 'CLARIFY_OPEN'),
        false,
        'a template marker in a closed stage is silent to the per-stage check too',
      );
      assert.match(read(dir, 'specs/demo/intent.md'), /^stage-clarify: agent$/m);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  "a marker the author writes into a stage not yet open is still CLARIFY_OPEN": async () => {
    const dir = await freshScaffold();
    try {
      write(
        dir,
        'specs/demo/architecture.md',
        `${read(dir, 'specs/demo/architecture.md')}\nNEEDS CLARIFICATION: name the data model.\n`,
      );
      await rejectsStage(dir, ['demo', 'clarify', '--agent'], 'E_CLARIFY_OPEN', /architecture\.md:\d+/);
      assert.equal(read(dir, 'specs/demo/intent.md').includes('stage-clarify:'), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
});

// The stage table reads the lifecycle: a specification whose walk is over names the next lifecycle
// step, never "ready to start" again.

cases("the stage table reads the lifecycle after the last stage (+2)", {
  "a closed or released specification names close, ship or archive instead of start": async () => {
    const stages = Object.fromEntries(HEAVY_STAGES.map((name) => [name, 'human']));
    const expected = [
      ['in-progress', 'in-progress: speclevel close demo'],
      ['done', 'done: speclevel ship demo --commit <sha>'],
      ['shipped', 'shipped: speclevel archive demo'],
      ['archived', 'archived: nothing further'],
    ];
    for (const [status, line] of expected) {
      const dir = heavyProject({ status, stages });
      try {
        const { stdout } = await stage(dir, ['demo']);
        assert.ok(stdout.includes(line), `${status} prints '${line}'\n${stdout}`);
        assert.doesNotMatch(stdout, /ready: speclevel start/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  },
});
