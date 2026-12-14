// The specification order in the task graph (specs/blocked-frontier/contracts/frontier.md,
// "The specification order"). Every specification is an in-memory tree, so the checker never
// touches the disk.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { checkSpecDeps } from '../../src/checker/deps.js';
import { createMemoryTree } from '../../src/tree.js';

function tasksFile(graph) {
  const body = graph === null ? '' : `\n## Task Dependency Graph\n\n\`\`\`json\n${JSON.stringify(graph)}\n\`\`\`\n`;
  return `# Tasks: demo\n\n- [ ] 1. Do the work\n  - Files: \`src/demo.js\`\n${body}`;
}

function check(tree, spec, text) {
  return checkSpecDeps({ text, file: 'tasks.md', spec, tree });
}

cases("a name that resolves to no specification is critical at the key line (+2)", {
  "a name that resolves to no specification is critical at the key line": () => {
  const tree = createMemoryTree({
    'specs/a': null,
    'specs/a/tasks.md': tasksFile({ dependsOn: ['ghost'], waves: [{ id: 0, tasks: ['1'] }] }),
  });
  const text = tree.read('specs/a/tasks.md');
  const findings = check(tree, 'specs/a', text);
  const keyLine = text.split('\n').findIndex((line) => line.includes('"dependsOn"')) + 1;

  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'SPEC_DEP_UNKNOWN');
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findings[0].file, 'tasks.md');
  assert.equal(findings[0].line, keyLine);
  assert.match(findings[0].message, /ghost/);
},
  "a cycle is reported once for each specification sitting on it": () => {
  const tree = createMemoryTree({
    'specs/a': null,
    'specs/a/tasks.md': tasksFile({ dependsOn: ['b'], waves: [{ id: 0, tasks: ['1'] }] }),
    'specs/b': null,
    'specs/b/tasks.md': tasksFile({ dependsOn: ['a'], waves: [{ id: 0, tasks: ['1'] }] }),
  });

  for (const spec of ['specs/a', 'specs/b']) {
    const findings = check(tree, spec, tree.read(`${spec}/tasks.md`));
    const cycles = findings.filter((finding) => finding.code === 'SPEC_DEP_CYCLE');

    assert.equal(cycles.length, 1, `${spec} reports its own row`);
    assert.match(cycles[0].message, /a -> b -> a|b -> a -> b/);
  }

  // A specification that merely depends on the cycle is not on it.
  const upstream = createMemoryTree({
    'specs/c': null,
    'specs/c/tasks.md': tasksFile({ dependsOn: ['a'], waves: [{ id: 0, tasks: ['1'] }] }),
    'specs/a': null,
    'specs/a/tasks.md': tasksFile({ dependsOn: ['b'], waves: [{ id: 0, tasks: ['1'] }] }),
    'specs/b': null,
    'specs/b/tasks.md': tasksFile({ dependsOn: ['a'], waves: [{ id: 0, tasks: ['1'] }] }),
  });
  assert.deepEqual(check(upstream, 'specs/c', upstream.read('specs/c/tasks.md')), []);
},
  "a valid pair and a specification naming itself are told apart": () => {
  const valid = createMemoryTree({
    'specs/a': null,
    'specs/a/tasks.md': tasksFile({ dependsOn: ['b'], waves: [{ id: 0, tasks: ['1'] }] }),
    'specs/b': null,
    'specs/b/tasks.md': tasksFile({ waves: [{ id: 0, tasks: ['1'] }] }),
  });
  assert.deepEqual(check(valid, 'specs/a', valid.read('specs/a/tasks.md')), []);

  const self = createMemoryTree({
    'specs/a': null,
    'specs/a/tasks.md': tasksFile({ dependsOn: ['a'], waves: [{ id: 0, tasks: ['1'] }] }),
  });
  const findings = check(self, 'specs/a', self.read('specs/a/tasks.md'));
  assert.deepEqual(findings.map((finding) => finding.code), ['SPEC_DEP_CYCLE']);
},
});



test('a graph without the key produces nothing', () => {
  const tree = createMemoryTree({
    'specs/a': null,
    'specs/a/tasks.md': tasksFile({ waves: [{ id: 0, tasks: ['1'] }] }),
  });
  assert.deepEqual(check(tree, 'specs/a', tree.read('specs/a/tasks.md')), []);

  const noGraph = createMemoryTree({ 'specs/a': null, 'specs/a/tasks.md': tasksFile(null) });
  assert.deepEqual(check(noGraph, 'specs/a', noGraph.read('specs/a/tasks.md')), []);
});
