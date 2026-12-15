import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { parseFrontmatter, setFields } from '../../src/frontmatter.js';
import { runAuthoringEngine } from '../../src/orchestration/flow-authoring.js';

const ROLES = {
  author: { runner: 'command', command: ['author'], resumeCommand: ['author', '--resume', '{session}'], readOnly: false },
  reviewer: { runner: 'command', command: ['reviewer'], readOnly: true },
  worker: { runner: 'command', command: ['worker'], readOnly: false },
};

function baseConfig(overrides = {}) {
  return {
    version: 1,
    isolation: 'workspace',
    concurrency: 1,
    shared: { parallelWrite: false },
    roles: ROLES,
    humanGate: { required: 'required' },
    flow: { maxAttempts: 3, warnings: 'record' },
    ...overrides,
  };
}

function harness(t, options = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'speclevel-flow-authoring-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const specsDir = path.join(root, 'specs');
  const specDir = path.join(specsDir, 'demo');
  mkdirSync(specDir, { recursive: true });
  const lane = options.lane ?? 'heavy';
  const primaryName = options.primaryName ?? (lane === 'light' ? 'brief.md' : 'intent.md');
  const primaryPath = path.join(specDir, primaryName);
  writeFileSync(primaryPath, setFields(options.body ?? '# Demo\n', { status: 'draft', ...(options.frontmatter ?? {}) }));
  if (options.reviewText !== undefined) {
    writeFileSync(path.join(specDir, 'review.md'), options.reviewText);
  }
  const state = { head: 'abc1234', statusPaths: [], ...(options.state ?? {}) };
  const cliCalls = [];
  const roleCalls = [];

  function updatePrimary(patch) {
    writeFileSync(primaryPath, setFields(readFileSync(primaryPath, 'utf8'), patch));
  }

  function nextRoundNumber() {
    const file = path.join(specDir, 'review.md');
    const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
    const numbers = [...text.matchAll(/^##\s+Round\s+(\d+)/gm)].map((match) => Number(match[1]));
    return (numbers.length > 0 ? Math.max(...numbers) : 0) + 1;
  }

  function appendRound({
    number = nextRoundNumber(),
    agent = 'rev-1',
    reviewer = 'rev-1',
    verdict = 'APPROVED',
    blockers = 0,
    date = '2026-12-16',
    kind = 'text',
  } = {}) {
    const block = `## Round ${number} — ${date} — ${agent}\n\n- kind: ${kind}\n- reviewer: ${reviewer}\n\n**Verdict: ${verdict}** · ${blockers} blockers · mode heavy\n`;
    const file = path.join(specDir, 'review.md');
    const previous = existsSync(file) ? readFileSync(file, 'utf8') : '';
    writeFileSync(file, previous === '' ? block : `${previous.replace(/\n*$/, '\n\n')}${block}`);
    return { number, agent, reviewer, verdict, blockers };
  }

  function authorResult(args) {
    if (args.resume && !args.session) {
      return {
        ok: false,
        checks: [
          { id: 'session-continuity', ok: false, reason: 'resume without session' },
          { id: 'turn-exit', ok: false, reason: 'turn was not spawned' },
        ],
        exit: null,
        timedOut: false,
        durationMs: 0,
        session: null,
        result: null,
        stdout: '',
        stderr: '',
      };
    }
    const session = typeof args.session === 'string' && args.session !== '' ? args.session : 'ses_author';
    return {
      ok: true,
      checks: [
        { id: 'session-continuity', ok: true, reason: null },
        { id: 'turn-exit', ok: true, reason: null },
      ],
      exit: 0,
      timedOut: false,
      durationMs: 7,
      session,
      result: { session, summary: 'wrote' },
      stdout: '',
      stderr: '',
    };
  }

  function reviewerResult({ reviewer = 'rev-1', verdict = 'APPROVED', blockers = 0, summary = 'judged' } = {}) {
    const session = `ses_${reviewer}`;
    return {
      ok: true,
      checks: [
        { id: 'session-continuity', ok: true, reason: null },
        { id: 'turn-exit', ok: true, reason: null },
      ],
      exit: 0,
      timedOut: false,
      durationMs: 11,
      session,
      result: { verdict, blockers, reviewer, session, summary },
      stdout: '',
      stderr: '',
    };
  }

  async function defaultCli(args) {
    if (args[0] === 'check' && args.includes('--stage')) {
      const stageName = args[args.indexOf('--stage') + 1];
      const fields = parseFrontmatter(readFileSync(primaryPath, 'utf8')).fields;
      if (fields[`stage-${stageName}`] !== 'human') {
        updatePrimary({ [`stage-${stageName}`]: 'agent' });
      }
      return {
        exitCode: 0,
        json: { report: { summary: { critical: 0, warn: 0, info: 0 }, checked: [], global: [] } },
        stdout: '',
        stderr: '',
      };
    }
    if (args[0] === 'check') {
      return { exitCode: 0, stdout: '1 specs, 0 critical, 0 warn, 0 info\n', stderr: '' };
    }
    if (args[0] === 'stage') {
      updatePrimary({ [`stage-${args[2]}`]: 'human' });
      return { exitCode: 0, stdout: '', stderr: '' };
    }
    if (args[0] === 'review' && args.includes('--scope')) {
      const reviewer = args[args.indexOf('--agreed-by') + 1];
      updatePrimary({ status: 'approved', verdict: 'APPROVED', blockers: '0', reviewer, agreed_by: reviewer });
      return { exitCode: 0, stdout: '', stderr: '' };
    }
    if (args[0] === 'review') {
      updatePrimary({ status: 'grilled' });
      return { exitCode: 0, stdout: '', stderr: '' };
    }
    return { exitCode: 1, stdout: '', stderr: `unhandled cli ${args.join(' ')}` };
  }

  async function defaultRole(args) {
    if (args.roleName === 'reviewer') {
      const number = nextRoundNumber();
      const reviewer = options.reviewerId ?? 'rev-1';
      appendRound({ number, agent: reviewer, reviewer, verdict: 'APPROVED', blockers: 0 });
      return reviewerResult({ reviewer, verdict: 'APPROVED', blockers: 0 });
    }
    return authorResult(args);
  }

  const fx = {
    root,
    specsDir,
    specDir,
    primaryPath,
    state,
    cliCalls,
    roleCalls,
    updatePrimary,
    nextRoundNumber,
    appendRound,
    reviewerResult,
    primaryFields() {
      return parseFrontmatter(readFileSync(primaryPath, 'utf8')).fields;
    },
    events(runId = 'run-test') {
      const file = path.join(root, '.speclevel', 'runs', `${runId}.jsonl`);
      if (!existsSync(file)) {
        return [];
      }
      return readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
    },
    async run(overrides = {}) {
      const merged = { ...options, ...overrides };
      return runAuthoringEngine({
        root,
        slug: 'demo',
        specsDir,
        specDir,
        lane,
        config: merged.config ?? baseConfig(),
        runId: merged.runId ?? 'run-test',
        cli: async (args) => {
          cliCalls.push([...args]);
          if (merged.cli) {
            const custom = await merged.cli(args, fx);
            if (custom !== undefined) {
              return custom;
            }
          }
          return defaultCli(args);
        },
        runRole: async (args) => {
          roleCalls.push(args);
          if (args.roleName === 'author' && merged.author) {
            const custom = await merged.author(args, fx);
            if (custom !== undefined) {
              return custom;
            }
          }
          if (args.roleName === 'reviewer' && merged.reviewer) {
            const custom = await merged.reviewer(args, fx);
            if (custom !== undefined) {
              return custom;
            }
          }
          return defaultRole(args);
        },
        git: { head: () => state.head, status: () => state.statusPaths },
      });
    },
  };
  return fx;
}

test('stage walk: heavy lane walks every stage in order and later turns resume the same author session', async (t) => {
  const fx = harness(t, { lane: 'heavy', config: baseConfig({ humanGate: { required: 'auto', reason: 'owner ok' } }) });
  const result = await fx.run();
  assert.equal(result.outcome, 'continue');
  assert.equal(result.reviewer, 'rev-1');
  const authors = fx.roleCalls.filter((call) => call.roleName === 'author');
  assert.deepEqual(
    authors.map((call) => /^# Author stage prompt: (.+)$/m.exec(call.promptText)[1]),
    ['intent', 'requirements', 'clarify', 'design', 'contracts', 'tasks'],
  );
  for (let index = 0; index < authors.length; index += 1) {
    assert.equal(authors[index].resume, index > 0);
    assert.equal(authors[index].session, index > 0 ? 'ses_author' : undefined);
  }
  const stageChecks = fx.cliCalls.filter((args) => args.includes('--stage')).map((args) => args[args.indexOf('--stage') + 1]);
  assert.deepEqual(stageChecks, ['intent', 'requirements', 'clarify', 'design', 'contracts', 'tasks']);
  const events = fx.events();
  const transitions = events.filter((entry) => entry.event === 'stage_checked');
  assert.equal(transitions.length, 6);
  for (const transition of transitions) {
    const previous = events[events.indexOf(transition) - 1];
    assert.equal(previous.event, 'guard');
    assert.equal(previous.step, 'stage-check');
    assert.equal(previous.ok, true);
  }
  assert.equal(fx.primaryFields()['stage-tasks'], 'agent');
  assert.equal(fx.primaryFields().status, 'approved');
});

test('stage walk: light lane walks only requirements and pauses at the human gate, then resumes when marked human', async (t) => {
  const fx = harness(t, { lane: 'light' });
  const first = await fx.run();
  assert.equal(first.outcome, 'paused');
  assert.equal(first.next.stage, 'requirements');
  assert.equal(first.next.command, 'speclevel stage demo requirements --human --note "<why>"');
  assert.equal(fx.primaryFields()['stage-requirements'], 'agent');
  const authorPrompts = fx.roleCalls.filter((call) => call.roleName === 'author').map((call) => call.promptText);
  assert.equal(authorPrompts.length, 1);
  assert.match(authorPrompts[0], /^# Author stage prompt: requirements$/m);
  const events = fx.events();
  const human = events.find((entry) => entry.event === 'human_gate');
  assert.equal(human.mode, 'required');
  assert.equal(human.stage, 'requirements');
  assert.equal(human.command, first.next.command);
  assert.equal(events.find((entry) => entry.event === 'flow_paused').command, first.next.command);
  const guard = events[events.indexOf(human) - 1];
  assert.equal(guard.event, 'guard');
  assert.equal(guard.step, 'human-gate');
  assert.equal(guard.checks[0].id, 'human-gate-required');
  assert.equal(guard.ok, true);
  fx.updatePrimary({ 'stage-requirements': 'human' });
  const second = await fx.run({ runId: 'run-2' });
  assert.equal(second.outcome, 'continue');
  assert.equal(fx.roleCalls.filter((call) => call.roleName === 'author').length, 1);
});

test('stage walk: a failed stage check retries the same author session with the printed findings', async (t) => {
  let failures = 1;
  const fx = harness(t, {
    lane: 'light',
    cli: (args) => {
      if (args[0] === 'check' && args.includes('--stage') && failures > 0) {
        failures -= 1;
        return {
          exitCode: 1,
          json: {
            report: {
              summary: { critical: 1, warn: 0, info: 0 },
              checked: [{
                spec: 'specs/demo',
                findings: [{ severity: 'critical', code: 'FIND-1', file: 'brief.md', line: 4, message: 'missing criterion proof' }],
              }],
              global: [],
            },
          },
          stdout: '',
          stderr: '',
        };
      }
      return undefined;
    },
  });
  const result = await fx.run();
  assert.equal(result.outcome, 'paused');
  const authors = fx.roleCalls.filter((call) => call.roleName === 'author');
  assert.equal(authors.length, 2);
  assert.equal(authors[0].resume, false);
  assert.equal(authors[1].resume, true);
  assert.equal(authors[1].session, 'ses_author');
  assert.match(authors[1].promptText, /missing criterion proof/);
  const stageGuards = fx.events().filter((entry) => entry.event === 'guard' && entry.step === 'stage-check');
  assert.equal(stageGuards.length, 2);
  assert.equal(stageGuards[0].ok, false);
  assert.equal(stageGuards[1].ok, true);
});

test('stage walk: the stage check cap blocks with the stage and failed check ids', async (t) => {
  const fx = harness(t, {
    lane: 'light',
    config: baseConfig({ flow: { maxAttempts: 2, warnings: 'record' } }),
    cli: (args) => {
      if (args[0] === 'check' && args.includes('--stage')) {
        return {
          exitCode: 1,
          json: { report: { summary: { critical: 1, warn: 0, info: 0 }, checked: [], global: [] } },
          stdout: '',
          stderr: '',
        };
      }
      return undefined;
    },
  });
  const result = await fx.run();
  assert.equal(result.outcome, 'blocked');
  assert.match(result.reason, /^stage-check:requirements:/);
  assert.match(result.reason, /critical-zero/);
  assert.match(result.reason, /stage-recorded/);
  assert.equal(fx.roleCalls.filter((call) => call.roleName === 'author').length, 2);
  assert.equal(fx.roleCalls.filter((call) => call.roleName === 'reviewer').length, 0);
});

test('stage walk: author-scope fails on a change outside the ignored paths and blocks after the cap', async (t) => {
  const fx = harness(t, {
    lane: 'light',
    config: baseConfig({ flow: { maxAttempts: 1, warnings: 'record' } }),
    state: { statusPaths: ['src/other.js'] },
  });
  const result = await fx.run();
  assert.equal(result.outcome, 'blocked');
  assert.equal(result.reason, 'author:requirements:author-scope');
  const guard = fx.events().find((entry) => entry.event === 'guard' && entry.step === 'author');
  assert.equal(guard.ok, false);
  assert.equal(guard.checks.find((check) => check.id === 'author-scope').ok, false);
});

test('stage walk: warnings-policy records a warning under record and blocks it under block', async (t) => {
  for (const [warnings, expectedOutcome] of [['record', 'paused'], ['block', 'blocked']]) {
    const fx = harness(t, {
      lane: 'light',
      config: baseConfig({ flow: { maxAttempts: 1, warnings } }),
      cli: (args, fixture) => {
        if (args[0] === 'check' && args.includes('--stage')) {
          fixture.updatePrimary({ 'stage-requirements': 'agent' });
          return {
            exitCode: 0,
            json: { report: { summary: { critical: 0, warn: 1, info: 0 }, checked: [], global: [] } },
            stdout: '',
            stderr: '',
          };
        }
        return undefined;
      },
    });
    const result = await fx.run();
    assert.equal(result.outcome, expectedOutcome, warnings);
    if (warnings === 'block') {
      assert.match(result.reason, /warnings-policy/);
    }
  }
});

test('stage walk: the full check failure loops the author session and blocks after the cap', async (t) => {
  const fx = harness(t, {
    lane: 'light',
    frontmatter: { 'stage-requirements': 'human' },
    config: baseConfig({ flow: { maxAttempts: 2, warnings: 'record' } }),
    cli: (args) => {
      if (args[0] === 'check' && !args.includes('--stage')) {
        return { exitCode: 1, stdout: 'critical FULL-CHECK-FINDING\n1 specs, 1 critical, 0 warn, 0 info\n', stderr: '' };
      }
      return undefined;
    },
  });
  const result = await fx.run();
  assert.equal(result.outcome, 'blocked');
  assert.match(result.reason, /^check-all:/);
  assert.match(result.reason, /critical-zero/);
  const authors = fx.roleCalls.filter((call) => call.roleName === 'author');
  assert.equal(authors.length, 1);
  assert.match(authors[0].promptText, /FULL-CHECK-FINDING/);
  const checkGuards = fx.events().filter((entry) => entry.event === 'guard' && entry.step === 'check-all');
  assert.equal(checkGuards.length, 2);
  assert.equal(checkGuards.every((entry) => entry.ok === false), true);
});

test('human gate: auto mode runs the stage command with the configured reason and records it', async (t) => {
  const fx = harness(t, { lane: 'light', config: baseConfig({ humanGate: { required: 'auto', reason: 'owner preapproved' } }) });
  const result = await fx.run();
  assert.equal(result.outcome, 'continue');
  const stageCall = fx.cliCalls.find((args) => args[0] === 'stage');
  assert.deepEqual(stageCall, ['stage', 'demo', 'requirements', '--human', '--note', 'owner preapproved']);
  assert.equal(fx.primaryFields()['stage-requirements'], 'human');
  const events = fx.events();
  const human = events.find((entry) => entry.event === 'human_gate');
  assert.equal(human.mode, 'auto');
  assert.equal(human.reason, 'owner preapproved');
  assert.equal(human.stage, 'requirements');
  const guard = events[events.indexOf(human) - 1];
  assert.equal(guard.step, 'human-gate');
  assert.equal(guard.ok, true);
  assert.ok(guard.checks.some((check) => check.id === 'human-gate-reason' && check.ok));
  assert.ok(guard.checks.some((check) => check.id === 'turn-exit' && check.ok));
  assert.ok(guard.checks.some((check) => check.id === 'human-gate-recorded' && check.ok));
});

test('human gate: auto mode with an empty reason fails config-valid without calling the stage command', async (t) => {
  const fx = harness(t, { lane: 'light', config: baseConfig({ humanGate: { required: 'auto', reason: '' } }) });
  const result = await fx.run();
  assert.equal(result.outcome, 'blocked');
  assert.equal(result.reason, 'human-gate:config-valid');
  assert.equal(fx.cliCalls.filter((args) => args[0] === 'stage').length, 0);
  const guard = fx.events().find((entry) => entry.event === 'guard' && entry.step === 'human-gate');
  assert.equal(guard.ok, false);
  assert.deepEqual(guard.checks.map((check) => [check.id, check.ok]), [['config-valid', false]]);
});

test('stage walk: a draft is opened to grilled by the door command and gate_opened is logged', async (t) => {
  const fx = harness(t, { lane: 'light', frontmatter: { 'stage-requirements': 'human', status: 'draft' } });
  const result = await fx.run();
  assert.equal(result.outcome, 'continue');
  assert.ok(fx.cliCalls.some((args) => JSON.stringify(args) === JSON.stringify(['review', 'demo'])));
  const events = fx.events();
  const opened = events.find((entry) => entry.event === 'gate_opened');
  assert.ok(opened);
  const guard = events[events.indexOf(opened) - 1];
  assert.equal(guard.event, 'guard');
  assert.equal(guard.step, 'open-gate');
  assert.equal(guard.ok, true);
  assert.equal(guard.checks[0].id, 'grilled-recorded');
});

test('text review: door refusal blocks open-gate:grilled-recorded with no automatic waiver', async (t) => {
  const fx = harness(t, {
    lane: 'light',
    frontmatter: { 'stage-requirements': 'human', status: 'draft' },
    cli: (args) => {
      if (args[0] === 'review' && !args.includes('--scope')) {
        return { exitCode: 1, stdout: '', stderr: 'open grill question awaits the human: Q1' };
      }
      return undefined;
    },
  });
  const result = await fx.run();
  assert.equal(result.outcome, 'blocked');
  assert.equal(result.reason, 'open-gate:grilled-recorded');
  assert.equal(fx.roleCalls.filter((call) => call.roleName === 'reviewer').length, 0);
  assert.equal(fx.cliCalls.filter((args) => args[0] === 'review').length, 1);
  const events = fx.events();
  assert.equal(events.filter((entry) => entry.event === 'gate_opened').length, 0);
  const guard = events.filter((entry) => entry.event === 'guard' && entry.step === 'open-gate').at(-1);
  assert.equal(guard.ok, false);
  assert.deepEqual(guard.checks, [{ id: 'grilled-recorded', ok: false }]);
});

test('text review: an approved reviewer round is recorded by review --scope and returns continue', async (t) => {
  const fx = harness(t, { lane: 'light', frontmatter: { 'stage-requirements': 'human', status: 'grilled' } });
  const result = await fx.run();
  assert.deepEqual(result, { outcome: 'continue', reviewer: 'rev-1' });
  const approvalCall = fx.cliCalls.find((args) => args[0] === 'review' && args.includes('--scope'));
  assert.deepEqual(approvalCall, ['review', 'demo', '--scope', '--agreed-by', 'rev-1']);
  assert.equal(fx.primaryFields().status, 'approved');
  assert.equal(fx.primaryFields().agreed_by, 'rev-1');
  const events = fx.events();
  const recorded = events.find((entry) => entry.event === 'approval_recorded');
  assert.equal(recorded.reviewer, 'rev-1');
  const guard = events[events.indexOf(recorded) - 1];
  assert.equal(guard.step, 'approval');
  assert.equal(guard.ok, true);
  assert.equal(guard.checks.find((check) => check.id === 'approval-recorded').ok, true);
});

test('text review: a rejected round sends the round text to the same author session, reruns check-all and starts a fresh second reviewer', async (t) => {
  let reviewerCalls = 0;
  const fx = harness(t, {
    lane: 'light',
    config: baseConfig({ humanGate: { required: 'auto', reason: 'owner ok' }, flow: { maxAttempts: 2, warnings: 'record' } }),
    reviewer: (args, fixture) => {
      reviewerCalls += 1;
      if (reviewerCalls === 1) {
        fixture.appendRound({ number: fixture.nextRoundNumber(), agent: 'rev-1', reviewer: 'rev-1', verdict: 'CHANGES REQUESTED', blockers: 1 });
        return fixture.reviewerResult({ reviewer: 'rev-1', verdict: 'CHANGES REQUESTED', blockers: 1 });
      }
      fixture.appendRound({ number: fixture.nextRoundNumber(), agent: 'rev-2', reviewer: 'rev-2', verdict: 'APPROVED', blockers: 0 });
      return fixture.reviewerResult({ reviewer: 'rev-2', verdict: 'APPROVED', blockers: 0 });
    },
  });
  const result = await fx.run();
  assert.deepEqual(result, { outcome: 'continue', reviewer: 'rev-2' });
  const authors = fx.roleCalls.filter((call) => call.roleName === 'author');
  assert.equal(authors.length, 2);
  assert.equal(authors[0].resume, false);
  assert.equal(authors[1].resume, true);
  assert.equal(authors[1].session, 'ses_author');
  assert.match(authors[1].promptText, /CHANGES REQUESTED/);
  assert.match(authors[1].promptText, /rev-1/);
  const reviewers = fx.roleCalls.filter((call) => call.roleName === 'reviewer');
  assert.equal(reviewers.length, 2);
  assert.equal(reviewers[0].resume, false);
  assert.equal(reviewers[1].resume, false);
  const fullChecks = fx.cliCalls.filter((args) => args[0] === 'check' && !args.includes('--stage'));
  assert.equal(fullChecks.length >= 2, true);
  assert.deepEqual(fx.cliCalls.find((args) => args.includes('--scope')), ['review', 'demo', '--scope', '--agreed-by', 'rev-2']);
});

test('text review: a missing round fails review-round-appended and blocks after the cap', async (t) => {
  const fx = harness(t, {
    lane: 'light',
    frontmatter: { 'stage-requirements': 'human', status: 'grilled' },
    config: baseConfig({ flow: { maxAttempts: 1, warnings: 'record' } }),
    reviewer: (args, fixture) => fixture.reviewerResult({ reviewer: 'rev-1' }),
  });
  const result = await fx.run();
  assert.equal(result.outcome, 'blocked');
  assert.match(result.reason, /^text-review:/);
  assert.match(result.reason, /review-round-appended/);
  const guard = fx.events().find((entry) => entry.event === 'guard' && entry.step === 'text-review');
  assert.equal(guard.ok, false);
  assert.equal(guard.checks.find((check) => check.id === 'review-round-appended').ok, false);
});

test('text review: a self-approved round fails reviewer-distinct', async (t) => {
  const fx = harness(t, {
    lane: 'light',
    frontmatter: { status: 'grilled' },
    config: baseConfig({ humanGate: { required: 'auto', reason: 'owner ok' }, flow: { maxAttempts: 1, warnings: 'record' } }),
    reviewer: (args, fixture) => {
      fixture.appendRound({ number: 1, agent: 'ses_author', reviewer: 'ses_author', verdict: 'APPROVED', blockers: 0 });
      return fixture.reviewerResult({ reviewer: 'ses_author' });
    },
  });
  const result = await fx.run();
  assert.equal(result.outcome, 'blocked');
  assert.equal(result.reason, 'text-review:reviewer-distinct');
  assert.equal(fx.roleCalls.find((call) => call.roleName === 'author').resume, false);
});

test('text review: a heading agent disagreeing with the reviewer field fails review-result-match', async (t) => {
  const fx = harness(t, {
    lane: 'light',
    frontmatter: { 'stage-requirements': 'human', status: 'grilled' },
    config: baseConfig({ flow: { maxAttempts: 1, warnings: 'record' } }),
    reviewer: (args, fixture) => {
      fixture.appendRound({ number: 1, agent: 'rev-head', reviewer: 'rev-field', verdict: 'APPROVED', blockers: 0 });
      return fixture.reviewerResult({ reviewer: 'rev-field' });
    },
  });
  const result = await fx.run();
  assert.equal(result.outcome, 'blocked');
  assert.equal(result.reason, 'text-review:review-result-match');
});

test('text review: a change inside the specification directory other than review.md fails reviewer-readonly', async (t) => {
  const fx = harness(t, {
    lane: 'light',
    frontmatter: { 'stage-requirements': 'human', status: 'grilled' },
    config: baseConfig({ flow: { maxAttempts: 1, warnings: 'record' } }),
    reviewer: (args, fixture) => {
      writeFileSync(path.join(fixture.specDir, 'extra.md'), 'sneaky change\n');
      fixture.appendRound({ number: 1 });
      return fixture.reviewerResult({ reviewer: 'rev-1' });
    },
  });
  const result = await fx.run();
  assert.equal(result.outcome, 'blocked');
  assert.equal(result.reason, 'text-review:reviewer-readonly');
});

test('text review: a reviewer result mismatch fails review-result-match', async (t) => {
  const fx = harness(t, {
    lane: 'light',
    frontmatter: { 'stage-requirements': 'human', status: 'grilled' },
    config: baseConfig({ flow: { maxAttempts: 1, warnings: 'record' } }),
    reviewer: (args, fixture) => {
      fixture.appendRound({ number: 1, agent: 'rev-1', reviewer: 'rev-1', verdict: 'APPROVED', blockers: 0 });
      return fixture.reviewerResult({ reviewer: 'rev-1', verdict: 'CHANGES REQUESTED', blockers: 1 });
    },
  });
  const result = await fx.run();
  assert.equal(result.outcome, 'blocked');
  assert.equal(result.reason, 'text-review:review-result-match');
});

test('text review: a human:requirements round is ignored by parseFlowRounds while its number counts for the next round', async (t) => {
  const reviewText = '## Round 1 — 2026-12-15 — human\n\n- kind: human:requirements\n\n**Verdict: APPROVED** · 0 blockers · mode heavy\n';
  const fx = harness(t, {
    lane: 'light',
    frontmatter: { 'stage-requirements': 'human', status: 'grilled' },
    config: baseConfig({ flow: { maxAttempts: 1, warnings: 'record' } }),
    reviewText,
    reviewer: (args, fixture) => {
      const number = fixture.nextRoundNumber();
      fixture.appendRound({ number, agent: 'rev-1', reviewer: 'rev-1', verdict: 'APPROVED', blockers: 0 });
      return fixture.reviewerResult({ reviewer: 'rev-1' });
    },
  });
  const result = await fx.run();
  assert.deepEqual(result, { outcome: 'continue', reviewer: 'rev-1' });
  const prompt = fx.roleCalls.find((call) => call.roleName === 'reviewer').promptText;
  assert.match(prompt, /Rounds so far in review\.md: 1/);
  const review = readFileSync(path.join(fx.specDir, 'review.md'), 'utf8');
  assert.match(review, /## Round 2 — /);
});
