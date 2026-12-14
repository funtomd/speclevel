import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';

import { parseDocument } from '../src/yaml.js';

function ok(text) {
  const parsed = parseDocument(text);
  assert.equal(parsed.ok, true, parsed.ok ? '' : parsed.error.message);
  return parsed.value;
}

function failureOf(text) {
  const parsed = parseDocument(text);
  assert.equal(parsed.ok, false);
  return parsed.error;
}

cases("reads a nested map (+2)", {
  "reads a nested map": () => {
  const value = ok('version: 1\nlane:\n  name: heavy\n  order:\n    - intent\n    - tasks\n');
  assert.deepEqual(value, { version: '1', lane: { name: 'heavy', order: ['intent', 'tasks'] } });
},
  "reads a list of scalars": () => {
  const value = ok('artifacts:\n  - intent\n  - design\n  - tasks\n');
  assert.deepEqual(value, { artifacts: ['intent', 'design', 'tasks'] });
},
  "reads the - id: intent idiom and the lines that belong to the same item": () => {
  const text = 'artifacts:\n  - id: intent\n    required: true\n    requires: []\n  - id: tasks\n    required: false\n';
  assert.deepEqual(ok(text), {
    artifacts: [
      { id: 'intent', required: 'true', requires: [] },
      { id: 'tasks', required: 'false' },
    ],
  });
},
});



cases("skips a comment line and keeps a # that follows a value (+2)", {
  "skips a comment line and keeps a # that follows a value": () => {
  const text = '# the heavy lane\npath: x # y\n# the end\n';
  assert.deepEqual(ok(text), { path: 'x # y' });
},
  "reads [] as the empty list and an empty value as the empty string": () => {
  assert.deepEqual(ok('requires: []\nnote:\n'), { requires: [], note: '' });
},
  "a document with no entries is an empty map": () => {
  assert.deepEqual(ok(''), {});
  assert.deepEqual(ok('# only a comment\n\n'), {});
},
});



cases("a scalar keeps every colon after the first (+2)", {
  "a scalar keeps every colon after the first": () => {
  assert.deepEqual(ok('url: http://x:80/a:b\n'), { url: 'http://x:80/a:b' });
},
  "a duplicate key on one level is an error on its own line": () => {
  const error = failureOf('lane: heavy\nversion: 1\nlane: light\n');
  assert.equal(error.line, 3);
  assert.match(error.message, /duplicate/);
},
  "an indent that skips a level is an error on the skipped line": () => {
  assert.equal(failureOf('lane:\n    name: heavy\n').line, 2);
  assert.equal(failureOf('lane:\n   name: heavy\n').line, 2);
},
});



cases("a tab anywhere is an error on its line (+2)", {
  "a tab anywhere is an error on its line": () => {
  const error = failureOf('lane: heavy\nversion:\t1\n');
  assert.equal(error.line, 2);
  assert.match(error.message, /tab/);
},
  "a list item with no parent key is an error": () => {
  assert.equal(failureOf('lane: heavy\n- intent\n').line, 2);
},
  "a stray colon in a key is an error": () => {
  const error = failureOf('lane: heavy\n: light\n');
  assert.equal(error.line, 2);
  assert.match(error.message, /colon/);
},
});



test('parseDocument never throws and every failure names a line', () => {
  const cases = ['a:\n\tb: c\n', ':\n', '- x\n', 'a: b\n  c: d\n', 'a b\n', 'a:\n      b: c\n', null, 42];
  for (const text of cases) {
    const parsed = parseDocument(text);
    assert.equal(parsed.ok, false);
    assert.ok(parsed.error.line >= 1);
    assert.equal(typeof parsed.error.message, 'string');
  }
});
