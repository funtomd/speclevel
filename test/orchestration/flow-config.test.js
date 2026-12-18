// Flow orchestration config: the author role, the resumeCommand template rules, the flow block and
// the flow preflight helper consumed by the `flow` verb.

import assert from 'node:assert/strict';
import test from 'node:test';

import { flowConfigErrors, validateOrchestrationConfig } from '../../src/orchestration/config.js';

function configError(body, pattern) {
  assert.throws(body, (error) => {
    assert.equal(error.code, 'E_CONFIG');
    assert.equal(error.exit, 2);
    assert.match(error.message, pattern);
    return true;
  });
}

function flowBody(overrides = {}) {
  return {
    version: 1,
    roles: {
      author: {
        runner: 'command',
        command: ['adapter', 'author'],
        resumeCommand: ['adapter', 'author', '--session', '{session}'],
        model: 'm',
        agent: 'author',
        effort: 'medium',
        readOnly: false,
      },
      reviewer: { runner: 'command', command: ['adapter', 'review'], readOnly: true },
      worker: {
        runner: 'command',
        command: ['adapter', 'worker'],
        resumeCommand: ['adapter', 'worker', '--session', '{session}'],
        readOnly: false,
      },
    },
    flow: { maxAttempts: 3, warnings: 'record' },
    humanGate: { required: 'required' },
    ...overrides,
  };
}

test('a valid author, resumeCommand and flow block validate and pass flowConfigErrors', () => {
  const config = validateOrchestrationConfig(flowBody(), 'flow.json');
  assert.equal(config.roles.author.runner, 'command');
  assert.deepEqual(config.roles.author.command, ['adapter', 'author']);
  assert.deepEqual(config.roles.author.resumeCommand, ['adapter', 'author', '--session', '{session}']);
  assert.equal(config.roles.author.readOnly, false);
  assert.deepEqual(config.roles.worker.resumeCommand, ['adapter', 'worker', '--session', '{session}']);
  assert.equal(config.roles.reviewer.readOnly, true);
  assert.deepEqual(config.flow, { maxAttempts: 3, warnings: 'record' });
  assert.deepEqual(flowConfigErrors(config), []);
});

test('flow block defaults when absent', () => {
  const config = validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'manual' } } }, 'x.json');
  assert.deepEqual(config.flow, { maxAttempts: 3, warnings: 'record' });
  const partial = validateOrchestrationConfig({
    version: 1, roles: { worker: { runner: 'manual' } }, flow: { warnings: 'block' },
  }, 'x.json');
  assert.deepEqual(partial.flow, { maxAttempts: 3, warnings: 'block' });
});

test('resumeCommand refusals are E_CONFIG', () => {
  const noSession = flowBody();
  noSession.roles.author.resumeCommand = ['adapter', 'author'];
  configError(() => validateOrchestrationConfig(noSession), /resumeCommand must carry \{session\}/);

  const sessionInCommand = flowBody();
  delete sessionInCommand.roles.worker.resumeCommand;
  sessionInCommand.roles.worker.command = ['adapter', 'worker', '--session', '{session}'];
  configError(() => validateOrchestrationConfig(sessionInCommand), /unknown template variable \{session\}/);

  const embedded = flowBody();
  embedded.roles.author.resumeCommand = ['adapter', 'author', '--session={session}'];
  configError(() => validateOrchestrationConfig(embedded), /embeds template variable \{session\}/);

  const unknownVar = flowBody();
  unknownVar.roles.author.resumeCommand = ['adapter', '{prompt}', '{session}'];
  configError(() => validateOrchestrationConfig(unknownVar), /unknown template variable \{prompt\}/);

  const empty = flowBody();
  empty.roles.author.resumeCommand = [];
  configError(() => validateOrchestrationConfig(empty), /non-empty array/);

  const manual = flowBody();
  manual.roles.reviewer = { runner: 'manual', resumeCommand: ['adapter', 'review', '{session}'] };
  configError(() => validateOrchestrationConfig(manual), /resumeCommand without runner "command"/);

  const noModel = flowBody();
  delete noModel.roles.author.model;
  noModel.roles.author.resumeCommand = ['adapter', '{model}', '{session}'];
  configError(() => validateOrchestrationConfig(noModel), /sets no model/);
});

test('flow block refusals are E_CONFIG', () => {
  const withFlow = (flow) => flowBody({ flow });
  configError(() => validateOrchestrationConfig(withFlow({ maxAttempts: 0 })), /flow\.maxAttempts/);
  configError(() => validateOrchestrationConfig(withFlow({ maxAttempts: 1.5 })), /flow\.maxAttempts/);
  configError(() => validateOrchestrationConfig(withFlow({ maxAttempts: '3' })), /flow\.maxAttempts/);
  configError(() => validateOrchestrationConfig(withFlow({ warnings: 'warn' })), /flow\.warnings/);
  configError(() => validateOrchestrationConfig(withFlow({ extra: true })), /unknown key 'extra'/);
  configError(() => validateOrchestrationConfig(withFlow([])), /flow must be an object/);
  configError(
    () => validateOrchestrationConfig(flowBody({ humanGate: { required: 'auto' } })),
    /non-empty reason/,
  );
});

test('flowConfigErrors accepts the built-in opencode runner for every flow role', () => {
  const config = validateOrchestrationConfig({
    version: 1,
    roles: {
      author: { runner: 'opencode' },
      reviewer: { runner: 'opencode', readOnly: true },
      worker: { runner: 'opencode' },
    },
  });
  assert.deepEqual(flowConfigErrors(config), []);
});

test('flowConfigErrors reports flow role refusals that become E_CONFIG', () => {
  const missingAuthor = validateOrchestrationConfig(flowBody());
  delete missingAuthor.roles.author;
  assert.ok(flowConfigErrors(missingAuthor).some((p) => /roles\.author is required for flow/.test(p)));

  const manualRunner = validateOrchestrationConfig(flowBody());
  manualRunner.roles.worker = { runner: 'manual' };
  assert.ok(flowConfigErrors(manualRunner).some((p) => /roles\.worker must have runner "command"/.test(p)));

  const emptyCommand = validateOrchestrationConfig(flowBody());
  emptyCommand.roles.author.command = [];
  assert.ok(flowConfigErrors(emptyCommand).some((p) => /roles\.author must declare a non-empty command argv/.test(p)));

  const reviewerWritable = validateOrchestrationConfig(flowBody());
  reviewerWritable.roles.reviewer.readOnly = false;
  assert.ok(flowConfigErrors(reviewerWritable).some((p) => /roles\.reviewer\.readOnly must be true/.test(p)));

  const authorReadOnly = validateOrchestrationConfig(flowBody());
  authorReadOnly.roles.author.readOnly = true;
  assert.ok(flowConfigErrors(authorReadOnly).some((p) => /roles\.author\.readOnly must be false/.test(p)));

  const workerReadOnly = validateOrchestrationConfig(flowBody());
  workerReadOnly.roles.worker.readOnly = true;
  assert.ok(flowConfigErrors(workerReadOnly).some((p) => /roles\.worker\.readOnly must be false/.test(p)));
});

test('flowConfigErrors reports auto gate without reason and a bad flow block', () => {
  const raw = {
    roles: {
      author: { runner: 'command', command: ['adapter', 'author'] },
      reviewer: { runner: 'command', command: ['adapter', 'review'] },
      worker: { runner: 'command', command: ['adapter', 'worker'] },
    },
    humanGate: { required: 'auto' },
  };
  assert.deepEqual(flowConfigErrors(raw), ['humanGate auto requires a non-empty reason']);

  const badFlow = { ...raw, humanGate: { required: 'required' }, flow: { maxAttempts: 0 } };
  assert.ok(flowConfigErrors(badFlow).some((p) => /flow\.maxAttempts/.test(p)));

  const autoWithReason = { ...raw, humanGate: { required: 'auto', reason: 'CI bench' } };
  assert.deepEqual(flowConfigErrors(autoWithReason), []);
});

test('an old configuration without the new keys still validates for run', () => {
  const old = validateOrchestrationConfig({
    version: 1,
    isolation: 'task',
    roles: { worker: { runner: 'command', command: ['npx', 'worker'] } },
  }, 'x.json');
  assert.equal(old.version, 1);
  assert.equal(old.isolation, 'task');
  assert.equal(old.roles.worker.runner, 'command');
  assert.equal(old.roles.author, undefined);
  assert.equal(old.roles.worker.resumeCommand, undefined);
  assert.deepEqual(old.flow, { maxAttempts: 3, warnings: 'record' });
  assert.equal(validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'manual' } } }).roles.worker.runner, 'manual');
});
