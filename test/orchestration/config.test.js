// The orchestration config: the default when the file is absent, strict validation of the closed
// shape, and the whole-item template rule that keeps argv shell-free.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  expandArgv, readOrchestrationConfig, splitCommandString, validateOrchestrationConfig,
} from '../../src/orchestration/config.js';

function withDir(body) {
  const dir = mkdtempSync(path.join(tmpdir(), 'speclevel-orch-config-'));
  try {
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function configError(body, pattern) {
  assert.throws(body, (error) => {
    assert.equal(error.code, 'E_CONFIG');
    assert.equal(error.exit, 2);
    assert.match(error.message, pattern);
    return true;
  });
}

test('the built-in opencode runner needs no command and refuses command paths', () => {
  const config = validateOrchestrationConfig({
    version: 1,
    roles: { worker: { runner: 'opencode', model: 'opencode-go/deepseek-v4.1-flash' } },
  });
  assert.equal(config.roles.worker.runner, 'opencode');
  assert.equal(config.roles.worker.model, 'opencode-go/deepseek-v4.1-flash');
  assert.equal(config.roles.worker.command, undefined);
  configError(() => validateOrchestrationConfig({
    version: 1,
    roles: { worker: { runner: 'opencode', command: ['node', 'C:/somewhere/opencode-exec.mjs'] } },
  }), /built-in opencode runner; remove command and resumeCommand/);
  configError(() => validateOrchestrationConfig({
    version: 1,
    roles: { worker: { runner: 'opencode', resumeCommand: ['node', 'x', '{session}'] } },
  }), /built-in opencode runner; remove command and resumeCommand/);
});

test('absent file returns the safe manual default', () => {
  withDir((dir) => {
    assert.deepEqual(readOrchestrationConfig(dir), {
      version: 1,
      isolation: 'workspace',
      concurrency: 1,
      roles: { worker: { runner: 'manual' } },
    });
  });
});

test('an explicit path that does not exist is a config fault', () => {
  withDir((dir) => {
    configError(() => readOrchestrationConfig(dir, 'missing.json'), /does not exist/);
  });
});

test('the override path is read and validated', () => {
  withDir((dir) => {
    writeFileSync(path.join(dir, 'alt.json'), JSON.stringify({
      version: 1,
      concurrency: 1,
      roles: { worker: { runner: 'manual' } },
    }));
    assert.equal(readOrchestrationConfig(dir, 'alt.json').roles.worker.runner, 'manual');
    writeFileSync(path.join(dir, 'bad.json'), JSON.stringify({ version: 2, roles: { worker: { runner: 'manual' } } }));
    configError(() => readOrchestrationConfig(dir, 'bad.json'), /version 1/);
  });
});

test('a full config normalises defaults', () => {
  const config = validateOrchestrationConfig({
    version: 1,
    isolation: 'task',
    concurrency: 1,
    shared: { parallelWrite: true },
    verify: 'node -e "process.exit(0)"',
    roles: {
      worker: {
        runner: 'command',
        command: ['npx', 'worker', '--model', '{model}'],
        model: 'some-model',
        agent: 'backend',
        effort: 'medium',
        env: { A: '1' },
        preflight: ['node', '-v'],
      },
      reviewer: { runner: 'command', command: ['review'], readOnly: true },
    },
    humanGate: { required: 'auto', reason: 'owner said so' },
  }, 'test.json');
  assert.equal(config.isolation, 'task');
  assert.equal(config.shared.parallelWrite, true);
  assert.deepEqual(config.verify, ['node', '-e', 'process.exit(0)']);
  assert.equal(config.roles.worker.timeoutSec, 1800);
  assert.equal(config.roles.worker.attempts, 1);
  assert.equal(config.roles.worker.readOnly, false);
  assert.deepEqual(config.roles.worker.command, ['npx', 'worker', '--model', '{model}']);
  assert.equal(config.roles.reviewer.readOnly, true);
  assert.deepEqual(config.humanGate, { required: 'auto', reason: 'owner said so' });
});

test('the closed shape refuses unknown keys, bad isolation and concurrency above one', () => {
  configError(() => validateOrchestrationConfig([], 'x.json'), /JSON object/);
  configError(() => validateOrchestrationConfig({ version: 1, extra: true, roles: { worker: { runner: 'manual' } } }), /unknown key 'extra'/);
  configError(() => validateOrchestrationConfig({ version: 1, isolation: 'vm', roles: { worker: { runner: 'manual' } } }), /isolation/);
  configError(() => validateOrchestrationConfig({ version: 1, concurrency: 0, roles: { worker: { runner: 'manual' } } }), /positive integer/);
  configError(() => validateOrchestrationConfig({ version: 1, concurrency: 2, roles: { worker: { runner: 'manual' } } }), /external orchestrator/);
  configError(() => validateOrchestrationConfig({ version: 1, shared: { nope: true }, roles: { worker: { runner: 'manual' } } }), /unknown key 'nope'/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'manual' }, tester: {} } }), /unknown role 'tester'/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: {} }), /roles\.worker is required/);
});

test('runner and command shape is strict and shell-free', () => {
  const base = { version: 1, roles: { worker: { runner: 'command', command: ['node', 'w.js'] } } };
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'magic', command: ['x'] } } }), /unknown runner/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'command' } } }), /needs a command argv array/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'command', command: 'node w.js' } } }), /shell string is refused/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'command', command: [] } } }), /non-empty array/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'command', command: ['node', ''] } } }), /non-empty strings/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'command', command: ['node', '--flag={model}'], model: 'm' } } }), /embeds template variable/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'command', command: ['node', '{prompt}'] } } }), /unknown template variable \{prompt\}/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'command', command: ['node', '{model}'] } } }), /sets no model/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'command', command: ['{model}'], model: 'm', readOnly: true } } }), /may not be readOnly/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'manual', env: { A: 1 } } } }), /not a string/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'manual', timeoutSec: 0 } } }), /positive number/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'manual', attempts: 0 } } }), /integer >= 1/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'manual', preflight: ['node', 'x={agent}'] } } }), /embeds template variable/);
  assert.equal(validateOrchestrationConfig(base, 'x.json').roles.worker.runner, 'command');
});

test('humanGate and verify shapes are validated', () => {
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'manual' } }, humanGate: { required: 'auto' } }), /non-empty reason/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'manual' } }, humanGate: 'auto' }), /non-empty reason/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'manual' } }, humanGate: { required: 'never' } }), /mode must be/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'manual' } }, verify: 42 }), /verify must be/);
  configError(() => validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'manual' } }, verify: [] }), /non-empty array/);
  const config = validateOrchestrationConfig({ version: 1, roles: { worker: { runner: 'manual' } }, humanGate: 'required' }, 'x.json');
  assert.deepEqual(config.humanGate, { required: 'required' });
});

test('splitCommandString honours quotes and never interprets a shell', () => {
  assert.deepEqual(splitCommandString('node -e "process.exit(0)"'), ['node', '-e', 'process.exit(0)']);
  assert.deepEqual(splitCommandString("node -e 'console.log(1)'"), ['node', '-e', 'console.log(1)']);
  assert.deepEqual(splitCommandString('a && b'), ['a', '&&', 'b']);
  assert.throws(() => splitCommandString('node -e "oops'), (error) => error.code === 'E_CONFIG');
  assert.throws(() => splitCommandString('   '), (error) => error.code === 'E_CONFIG');
});

test('expandArgv substitutes whole-item variables only', () => {
  assert.deepEqual(expandArgv(['npx', '--model', '{model}', '{effort}'], { model: 'm', effort: 'low' }), ['npx', '--model', 'm', 'low']);
  assert.throws(() => expandArgv(['npx', '--model={model}'], { model: 'm' }), (error) => error.code === 'E_CONFIG');
});
