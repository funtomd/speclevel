// The ownership relation of specs/spec-normal-form/contracts/normal-form.md,
// "Shape 4", proved against memory trees.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { createMemoryTree } from '../../src/tree.js';
import { checkOwnership } from '../../src/checker/ownership.js';

function tick(path) {
  return `\`${path}\``;
}

function task(number, { marker = ' ', files = [], outputs = [], inputs = [] } = {}) {
  const lines = [`- [${marker}] ${number}. work`];
  if (files.length > 0) {
    lines.push(`  - Files: ${files.map(tick).join(', ')}`);
  }
  if (outputs.length > 0) {
    lines.push(`  - Outputs: ${outputs.map(tick).join(', ')}`);
  }
  if (inputs.length > 0) {
    lines.push(`  - Inputs: ${inputs.map(tick).join(', ')}`);
  }
  return lines.join('\n');
}

function spec(name, { tasks = '', tail = '', started = '2026-12-12', status = 'approved' } = {}) {
  const frontmatter = started === null
    ? `---\nstatus: ${status}\n---\n`
    : `---\nstatus: ${status}\nstarted: ${started}\n---\n`;
  return {
    [`specs/${name}`]: null,
    [`specs/${name}/intent.md`]: `${frontmatter}\n# Intent\n`,
    [`specs/${name}/tasks.md`]: `${tasks}${tail}\n`,
  };
}

function graph(names) {
  return `\n## Task Dependency Graph\n\n${JSON.stringify({ waves: [], dependsOn: names })}\n`;
}

function check(files, options = {}) {
  return checkOwnership({ tree: createMemoryTree(files), specsDir: 'specs', ...options });
}

cases("two plans outputting one path are one pair with the shared-output evidence (+2)", {
  "two plans outputting one path are one pair with the shared-output evidence": () => {
  const files = {
    ...spec('one', { tasks: task(1, { files: ['src/shared.js'], outputs: ['src/shared.js'] }) }),
    ...spec('two', { tasks: task(1, { outputs: ['src/shared.js'] }) }),
  };

  // Each plan outputs the path, so each owes the declaration: one relation, two obligations.
  const findings = check(files);
  assert.deepEqual(
    findings.map((finding) => finding.file),
    ['specs/one/tasks.md', 'specs/two/tasks.md'],
  );
  assert.match(findings[0].message, /shared output/);
  assert.match(findings[0].message, /1 path\b/);

  // The declaration is the consumer's own, so one side declaring silences that side alone.
  const declared = {
    ...files,
    ...spec('two', { tasks: task(1, { outputs: ['src/shared.js'] }), tail: 'Spec dependsOn: one' }),
  };
  assert.deepEqual(
    check(declared).map((finding) => finding.file),
    ['specs/one/tasks.md'],
  );
  assert.deepEqual(check(declared, { target: 'specs/two' }), []);
},
  "a plan listing a path another outputs is a pair with the consumed-path evidence": () => {
  const files = {
    ...spec('one', { tasks: task(1, { files: ['./src/api/service.js'] }) }),
    ...spec('two', { tasks: task(1, { outputs: ['src/api/service.js'] }) }),
  };

  const findings = check(files);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'OWNERSHIP_UNDECLARED');
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findings[0].file, 'specs/one/tasks.md');
  assert.equal(findings[0].line, null);
  assert.match(findings[0].message, /consumed path/);
  // The producer lists nothing another plan outputs, so a targeted run on it reports nothing.
  assert.deepEqual(check(files, { target: 'specs/two' }), []);
},
  "a declared pair is silent in either carrier, and both carriers declare the union": () => {
  const files = {
    ...spec('two', { tasks: task(1, { outputs: ['src/api/service.js'] }) }),
    ...spec('three', { tasks: task(1, { outputs: ['src/other.js'] }) }),
  };
  const collision = task(1, { files: ['src/api/service.js', 'src/other.js'] });

  assert.deepEqual(
    check({ ...files, ...spec('one', { tasks: collision, tail: 'Spec dependsOn: two, three' }) }),
    [],
  );
  assert.deepEqual(
    check({ ...files, ...spec('one', { tasks: collision, tail: graph(['two', 'three']) }) }),
    [],
  );
  // Two in the graph, three in the Notes: the union is what a plan writing both declares.
  assert.deepEqual(
    check({ ...files, ...spec('one', { tasks: collision, tail: `${graph(['two'])}Spec dependsOn: three` }) }),
    [],
  );
},
});



cases("a declaration written as a code span is read the same as a bare line (+2)", {
  "a declaration written as a code span is read the same as a bare line": () => {
  const files = {
    ...spec('one', {
      tasks: task(1, { files: ['src/api/service.js'] }),
      tail: '`Spec dependsOn: two`',
    }),
    ...spec('two', { tasks: task(1, { outputs: ['src/api/service.js'] }) }),
  };
  assert.deepEqual(check(files), []);
},
  "a done producer, an archived producer and a repository path are each silent": () => {
  const consumer = task(1, { files: ['src/api/service.js', 'README.md'] });

  assert.deepEqual(
    check({
      'README.md': '# Readme\n',
      ...spec('one', { tasks: consumer }),
      ...spec('two', { tasks: task(1, { marker: 'x', outputs: ['src/api/service.js'] }) }),
    }),
    [],
  );
  assert.deepEqual(
    check({
      'README.md': '# Readme\n',
      ...spec('one', { tasks: consumer }),
      ...spec('two', { tasks: task(1, { outputs: ['src/api/service.js'] }), status: 'archived' }),
    }),
    [],
  );
},
  "a consumer whose tasks are all done yields no pair": () => {
  const files = {
    ...spec('one', { tasks: task(1, { marker: 'x', files: ['src/api/service.js'] }) }),
    ...spec('two', { tasks: task(1, { outputs: ['src/api/service.js'] }) }),
  };
  assert.deepEqual(check(files), []);
},
});



cases("a targeted run compares the named consumer alone (+2)", {
  "a targeted run compares the named consumer alone": () => {
  const files = {
    ...spec('one', { tasks: task(1, { files: ['src/api/service.js'] }) }),
    ...spec('three', { tasks: task(1, { files: ['src/api/service.js'] }) }),
    ...spec('two', { tasks: task(1, { outputs: ['src/api/service.js'] }) }),
  };

  assert.equal(check(files).length, 2);
  assert.deepEqual(
    check(files, { target: 'specs/three' }).map((finding) => finding.file),
    ['specs/three/tasks.md'],
  );
  assert.deepEqual(check(files, { target: 'two' }), []);
},
  "two tasks of one plan sharing an output are not a pair here": () => {
  const tasks = [
    task(1, { files: ['src/x.js'], outputs: ['src/x.js'] }),
    task(2, { outputs: ['src/x.js'] }),
  ].join('\n');
  assert.deepEqual(check(spec('one', { tasks })), []);
},
  "a pair reports once over three paths and the message carries the count": () => {
  const paths = ['src/a.js', 'src/b.js', 'src/c.js'];
  const files = {
    ...spec('one', { tasks: task(1, { files: paths }) }),
    ...spec('two', { tasks: task(1, { outputs: paths }) }),
  };

  const findings = check(files);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /3 paths/);
},
});



cases("identity is the forward checker's: a dot segment resolves and a directory covers its files (+1)", {
  "identity is the forward checker's: a dot segment resolves and a directory covers its files": () => {
  assert.equal(
    check({
      ...spec('one', { tasks: task(1, { inputs: ['src/api/'] }) }),
      ...spec('two', { tasks: task(1, { outputs: ['src/api/service.js'] }) }),
    }).length,
    1,
  );
},
  "the cut-off admits the day it carries and excuses a row of EXEMPT": () => {
  const tasks = task(1, { files: ['src/api/service.js'] });
  const files = (started, name = 'one') => ({
    ...spec(name, { tasks, started }),
    ...spec('two', { tasks: task(1, { outputs: ['src/api/service.js'] }) }),
  });

  assert.deepEqual(check(files('2026-12-10')), []);
  assert.equal(check(files('2026-12-11')).length, 1);
  assert.deepEqual(check(files(null, 'seams')), []);
},
});
