import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { CONFIG_DEFAULTS, CONFIG_VERSION, readConfig, resolveSpecsDir } from '../src/config.js';
import { CliError } from '../src/exit.js';

function tempRoot() {
  return mkdtempSync(path.join(tmpdir(), 'speclevel-config-'));
}

function writeConfig(root, content) {
  mkdirSync(path.join(root, '.speclevel'), { recursive: true });
  writeFileSync(path.join(root, '.speclevel', 'config.json'), content, 'utf8');
}

function assertConfigError(content) {
  const root = tempRoot();
  try {
    writeConfig(root, content);
    assert.throws(
      () => readConfig(root),
      (error) => {
        assert.ok(error instanceof CliError, 'a configuration fault is a CliError');
        assert.equal(error.code, 'E_CONFIG');
        assert.equal(error.exit, 2);
        assert.equal(typeof error.description, 'string');
        assert.ok(error.description.length > 0, 'the fault has a sentence');
        return true;
      },
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

cases("readConfig returns a fresh copy of the defaults when the file is absent (+2)", {
  "readConfig returns a fresh copy of the defaults when the file is absent": () => {
  const root = tempRoot();
  try {
    const first = readConfig(root);
    const second = readConfig(root);
    assert.equal(CONFIG_VERSION, 1);
    assert.deepEqual(first, { version: 1, specsDir: 'specs', agents: ['opencode'] });
    assert.deepEqual(second, first);
    assert.notEqual(first, second, 'each call returns its own object');
    assert.notEqual(first.agents, second.agents, 'the agents list is copied');
    assert.notEqual(first, CONFIG_DEFAULTS, 'the frozen defaults are never returned');

    first.agents.push('another');
    first.specsDir = 'changed';
    assert.deepEqual(readConfig(root).agents, ['opencode'], 'mutating a result does not affect defaults');
    assert.equal(readConfig(root).specsDir, 'specs');
    assert.equal(CONFIG_DEFAULTS.specsDir, 'specs');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
},
  "readConfig reads a valid file and copies its agents list": () => {
  const root = tempRoot();
  try {
    writeConfig(root, JSON.stringify({ version: 1, specsDir: 'docs/specs', agents: ['opencode', 'other'] }));
    const config = readConfig(root);
    assert.deepEqual(config, { version: 1, specsDir: 'docs/specs', agents: ['opencode', 'other'] });
    config.agents.push('mutated');
    assert.deepEqual(readConfig(root).agents, ['opencode', 'other']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
},
  "readConfig applies the document defaults for an omitted specsDir and agents": () => {
  const root = tempRoot();
  try {
    writeConfig(root, JSON.stringify({ version: 1 }));
    assert.deepEqual(readConfig(root), { version: 1, specsDir: 'specs', agents: ['opencode'] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
},
});



cases("readConfig rejects every invalid configuration with E_CONFIG (+2)", {
  "readConfig rejects every invalid configuration with E_CONFIG": () => {
  const cases = [
    '{ not json',
    JSON.stringify(null),
    JSON.stringify([1, 2]),
    JSON.stringify('text'),
    JSON.stringify({ version: 2, specsDir: 'specs' }),
    JSON.stringify({ specsDir: 'specs' }),
    JSON.stringify({ version: 1, specsDir: 42 }),
    JSON.stringify({ version: 1, specsDir: '../escape' }),
    JSON.stringify({ version: 1, specsDir: '/abs' }),
    JSON.stringify({ version: 1, specsDir: '\\abs' }),
    JSON.stringify({ version: 1, specsDir: 'specs', agents: 'opencode' }),
    JSON.stringify({ version: 1, specsDir: 'specs', agents: [1] }),
  ];
  for (const content of cases) {
    assertConfigError(content);
  }
},
  "readConfig reads the optional profile and defaultWorkflow names back": () => {
  const root = tempRoot();
  try {
    const longest = `a${'b'.repeat(31)}`; // a 32-char body is the accepted maximum
    writeConfig(root, JSON.stringify({ version: 1, profile: 'fast', defaultWorkflow: longest }));
    assert.deepEqual(readConfig(root), {
      version: 1,
      specsDir: 'specs',
      agents: ['opencode'],
      profile: 'fast',
      defaultWorkflow: longest,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
},
  "readConfig ignores an unknown key beside the optional names": () => {
  const root = tempRoot();
  try {
    writeConfig(root, JSON.stringify({ version: 1, profile: 'fast', defaultWorkflow: 'light', colour: 'blue' }));
    assert.deepEqual(readConfig(root), { version: 1, specsDir: 'specs', agents: ['opencode'], profile: 'fast', defaultWorkflow: 'light' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
},
});



cases("readConfig leaves the optional names out when they are absent (+2)", {
  "readConfig leaves the optional names out when they are absent": () => {
  const root = tempRoot();
  try {
    writeConfig(root, JSON.stringify({ version: 1 }));
    for (const config of [readConfig(root), readConfig(`${root}-missing`)]) {
      assert.deepEqual(config, { version: 1, specsDir: 'specs', agents: ['opencode'] });
      assert.equal(Object.hasOwn(config, 'profile'), false, 'an absent profile is not reported as configured');
      assert.equal(Object.hasOwn(config, 'defaultWorkflow'), false, 'an absent lane is not reported as configured');
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
},
  "readConfig rejects a malformed profile or defaultWorkflow with E_CONFIG": () => {
  const values = ['', 'Fast', 'fastLane', '1fast', '-fast', 'a_b', `a${'b'.repeat(32)}`, null, 42, ['fast']];
  for (const key of ['profile', 'defaultWorkflow']) {
    for (const value of values) {
      assertConfigError(JSON.stringify({ version: 1, [key]: value }));
    }
  }
},
  "resolveSpecsDir applies flag, then config, then specs": () => {
  assert.equal(resolveSpecsDir({ flag: 'from-flag', config: { specsDir: 'from-config' } }), 'from-flag');
  assert.equal(resolveSpecsDir({ config: { specsDir: 'from-config' } }), 'from-config');
  assert.equal(resolveSpecsDir({ flag: 'from-flag', config: {} }), 'from-flag');
  assert.equal(resolveSpecsDir({}), 'specs');
  assert.equal(resolveSpecsDir(), 'specs');
},
});



test('resolveSpecsDir treats an empty string as absent', () => {
  assert.equal(resolveSpecsDir({ flag: '', config: { specsDir: 'from-config' } }), 'from-config');
  assert.equal(resolveSpecsDir({ flag: '', config: { specsDir: '' } }), 'specs');
  assert.equal(resolveSpecsDir({ config: { specsDir: '' } }), 'specs');
});
