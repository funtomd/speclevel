// The detection of agent conventions (Requirement 15.1, 15.2). Three readers arrive as ports, so
// every case is a machine made of functions: no temporary directory, no real home, no spawned
// process. The answer is the conventions in the order of the one table, each with the sources that
// named it.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';

import { directoriesOf, detectAgents } from '../src/agents/detect.js';
import { byId } from '../src/agents/conventions.js';

const nothing = () => false;
const has = (...paths) => (value) => paths.includes(value);
const hasBinary = (...names) => (value) => names.includes(value);

function machine({ project = [], home = [], binaries = [] } = {}) {
  return {
    projectExists: has(...project),
    homeExists: has(...home),
    onPath: hasBinary(...binaries),
  };
}

cases("the directories of a convention are its kit directory and the three it writes into (+2)", {
  "the directories of a convention are its kit directory and the three it writes into": () => {
  assert.deepEqual(directoriesOf(byId('opencode')), [
    '.opencode',
    '.opencode/skills',
    '.opencode/agents',
    '.opencode/commands',
  ]);
  assert.deepEqual(directoriesOf(byId('codex')), ['.codex', '.codex/skills', '.codex/agents']);
},
  "a directory inside the project names its convention, whichever one of them it is": () => {
  for (const directory of ['.claude', '.claude/skills', '.claude/agents', '.claude/commands']) {
    assert.deepEqual(detectAgents(machine({ project: [directory] })), [
      { id: 'claude', sources: ['project'] },
    ]);
  }
},
  "the same directories under the home directory name the convention too": () => {
  assert.deepEqual(detectAgents(machine({ home: ['.codex/skills'] })), [
    { id: 'codex', sources: ['home'] },
  ]);
},
});



cases("a binary on the execution path names its convention with no directory anywhere (+2)", {
  "a binary on the execution path names its convention with no directory anywhere": () => {
  assert.deepEqual(detectAgents(machine({ binaries: ['opencode'] })), [
    { id: 'opencode', sources: ['path'] },
  ]);
},
  "a directory names its convention while its binary is absent": () => {
  const found = detectAgents(machine({ project: ['.opencode'], binaries: [] }));
  assert.deepEqual(found, [{ id: 'opencode', sources: ['project'] }]);
},
  "two sources naming one convention are reported once, with both": () => {
  assert.deepEqual(detectAgents(machine({ project: ['.claude'], home: ['.claude'], binaries: ['claude'] })), [
    { id: 'claude', sources: ['project', 'home', 'path'] },
  ]);
},
});



cases("the answer follows the order of the one table, not the order of the probes (+1)", {
  "the answer follows the order of the one table, not the order of the probes": () => {
  const found = detectAgents(
    machine({ project: ['.codex/commands', '.opencode'], home: ['.codex'], binaries: ['opencode'] }),
  );
  assert.deepEqual(
    found.map((entry) => entry.id),
    ['opencode', 'codex'],
  );
},
  "a machine that names nothing answers nothing": () => {
  assert.deepEqual(detectAgents(machine()), []);
  assert.deepEqual(detectAgents(), []);
  assert.deepEqual(detectAgents({ projectExists: nothing }), []);
},
});
