import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { severityOf } from '../../src/findings.js';
import { parseTasks } from '../../src/markers.js';
import { checkGraph, findGraphBlock, parseGraph } from '../../src/checker/graph.js';

const REAL_TASKS = new URL('../../specs/speclevel-mvp/tasks.md', import.meta.url);

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so the real-graph test skips with the missing path instead of failing the suite.
const LIVE_TASKS = (() => {
  try {
    return { text: readFileSync(REAL_TASKS, 'utf8'), missing: null };
  } catch {
    return { text: null, missing: 'the live specification is absent: specs/speclevel-mvp/tasks.md' };
  }
})();

const HEAD = ['# Plan', '', 'Mode: stabilize', '', '## Tasks', ''].join('\n');
const GRAPH_HEADING = '## Task Dependency Graph';

// One complete task block. The graph checker never reads these fields, but a
// real fixture keeps the file honest against the task checker.
function block(number) {
  return [
    `- [ ] ${number}. Task ${number}`,
    `  - Files: \`src/task-${number}.js\``,
    `  - Outputs: \`out-${number}.js\``,
    '  - Inputs: `src/findings.js`',
    '  - _Type: backend_',
    `  - _Requirements: ${number}.1_`,
    '  - _Tests: yes_',
  ].join('\n');
}

function fence(graph) {
  return [`${GRAPH_HEADING}\n`, '```json', graph, '```', ''].join('\n');
}

function doc(numbers, graph) {
  const body = numbers.map(block).join('\n\n');
  return `${HEAD}\n${body}\n\n${graph === undefined ? '' : fence(graph)}`;
}

function codes(findings) {
  return findings.map((finding) => finding.code);
}

function only(findings) {
  assert.equal(findings.length, 1, `expected one finding, got ${JSON.stringify(codes(findings))}`);
  return findings[0];
}

function lineOf(text, needle) {
  const at = text.indexOf(needle);
  assert.notEqual(at, -1, `fixture does not contain "${needle}"`);
  return text.slice(0, at).split('\n').length;
}

const CLEAN_GRAPH = [
  '{',
  '  "waves": [',
  '    { "id": 0, "tasks": ["1", "2"] },',
  '    { "id": 1, "tasks": ["3"], "dependsOn": [0] }',
  '  ]',
  '}',
].join('\n');

const TWO_WAVES = '{"waves": [{"id": 0, "tasks": ["1"]}, {"id": 1, "tasks": ["2"]}]}';
const SAME_WAVE = '{"waves": [{"id": 0, "tasks": ["1", "2"]}], "after": {"2": ["1"]}}';

cases("a graph that agrees with the file produces no finding (+2)", {
  "a graph that agrees with the file produces no finding": () => {
  const text = doc([1, 2, 3], CLEAN_GRAPH);
  assert.deepEqual(checkGraph({ text }), []);
},
  "every owned code keeps the severity of the contract table": () => {
  const expected = {
    GRAPH_NO_HEADING: 'warn',
    GRAPH_NO_JSON: 'critical',
    GRAPH_UNCLOSED_JSON: 'critical',
    GRAPH_INVALID_JSON: 'critical',
    GRAPH_UNKNOWN_TASK: 'critical',
    GRAPH_TASK_IN_MULTIPLE_WAVES: 'critical',
    GRAPH_TASK_UNASSIGNED: 'warn',
    GRAPH_BLOCK_ORDER: 'warn',
    GRAPH_AFTER_NOT_OBJECT: 'critical',
    GRAPH_AFTER_NOT_ARRAY: 'critical',
    GRAPH_AFTER_UNKNOWN_TASK: 'critical',
    GRAPH_AFTER_SELF: 'critical',
    GRAPH_AFTER_CONTRADICTS_WAVES: 'critical',
    GRAPH_AFTER_CYCLE: 'critical',
    GRAPH_AFTER_REDUNDANT: 'info',
    GRAPH_WAVE_UNKNOWN_DEPENDS_ON: 'warn',
    GRAPH_WAVE_CYCLE: 'critical',
  };
  for (const [code, severity] of Object.entries(expected)) {
    assert.equal(severityOf(code), severity, code);
  }
},
  "a missing heading is one warning and nothing else": () => {
  const text = doc([1, 2]);
  const [finding] = checkGraph({ text });
  assert.equal(finding.code, 'GRAPH_NO_HEADING');
  assert.equal(finding.severity, 'warn');
  assert.equal(finding.line, null);
  assert.equal(codes(checkGraph({ text })).length, 1);
  assert.deepEqual(findGraphBlock(text), { found: false });
},
});


test('the real specification graph produces no finding at all', { skip: LIVE_TASKS.missing || false }, () => {
  const text = LIVE_TASKS.text;
  assert.deepEqual(checkGraph({ text }), []);

  const graph = parseGraph(text);
  assert.equal(graph.found, true);
  assert.equal(graph.error, null);

  const waveIds = graph.waves.map((w) => w.id);
  assert.ok(graph.waves.length > 0, 'the real plan declares at least one wave');
  assert.equal(new Set(waveIds).size, waveIds.length, 'wave ids are unique');
  assert.deepEqual([...waveIds].sort((a, b) => a - b), waveIds, 'waves are listed in ascending id order');

  // The point of this line is the property the plan must hold, not a snapshot
  // of its numbers: the real plan parses into the edges it declares, and every
  // `after` key is a task number that same file defines. Renumbering moves the
  // keys; it can never leave one pointing at a task the plan does not carry.
  //
  // Caught, not pinned: a copy of `{ ...graph, after: { ...graph.after, '999': ['1'] } }`
  // held in memory fails the loop below naming 999, and `after: {}` fails the
  // non-empty assertion — so a wrong graph is separated from this one without
  // typing today's key set into the test.
  const defined = new Set(parseTasks(text).order);
  const afterKeys = Object.keys(graph.after);
  assert.ok(afterKeys.length > 0, 'the real plan declares at least one after edge');
  for (const key of afterKeys) {
    assert.ok(
      defined.has(String(key)),
      `the real plan declares after for task ${key}, which it does not define`,
    );
  }
});


cases("the section body runs to the next level-two heading (+2)", {
  "the section body runs to the next level-two heading": () => {
  const text = [`# Plan`, '', `${GRAPH_HEADING}`, '', 'body line', '', '## Notes', '', 'notes'].join('\n');
  const blockFound = findGraphBlock(text);
  assert.equal(blockFound.found, true);
  assert.equal(blockFound.startLine, 3);
  assert.equal(blockFound.text.trim(), 'body line');
},
  "a heading without an object reports GRAPH_NO_JSON at the heading line": () => {
  const text = [`# Plan`, '', `${GRAPH_HEADING}`, '', 'The graph is described in prose.'].join('\n');
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_NO_JSON');
  assert.equal(finding.severity, 'critical');
  assert.equal(finding.line, 3);

  const graph = parseGraph(text);
  assert.equal(graph.error, 'no-json');
  assert.equal(graph.line, 3);
  assert.equal(graph.json, null);
},
  "unbalanced braces report GRAPH_UNCLOSED_JSON, never GRAPH_INVALID_JSON": () => {
  const text = doc([1, 2], '{"waves": [{"id": 0, "tasks": ["1", "2"]}]');
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_UNCLOSED_JSON');
  assert.equal(finding.line, parseGraph(text).line);
  assert.equal(parseGraph(text).error, 'unclosed');
},
});



cases("balanced braces around bad JSON report GRAPH_INVALID_JSON, never GRAPH_UNCLOSED_JSON (+2)", {
  "balanced braces around bad JSON report GRAPH_INVALID_JSON, never GRAPH_UNCLOSED_JSON": () => {
  const text = doc([1, 2], '{"waves": [{"id": 0, "tasks": ["1", "2"],}]}');
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_INVALID_JSON');
  assert.equal(parseGraph(text).error, 'invalid');
},
  "a parsed object whose waves is not an array is GRAPH_INVALID_JSON at its line": () => {
  const text = doc([1, 2], '{"waves": {"0": ["1", "2"]}}');
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_INVALID_JSON');
  assert.equal(finding.line, parseGraph(text).line);
  assert.equal(parseGraph(text).error, 'shape');
},
  "a brace and a quote inside a JSON string do not unbalance the scan": () => {
  const graph = '{"waves": [{"id": 0, "tasks": ["1", "2"], "note": "one } and { brace"}]}';
  const text = doc([1, 2], graph);
  assert.deepEqual(checkGraph({ text }), []);
  assert.equal(parseGraph(text).error, null);
},
});



cases("a wave that names a task the file does not define is GRAPH_UNKNOWN_TASK (+2)", {
  "a wave that names a task the file does not define is GRAPH_UNKNOWN_TASK": () => {
  const text = doc([1, 2], '{"waves": [{"id": 0, "tasks": ["1", "2", "9"]}]}');
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_UNKNOWN_TASK');
  assert.equal(finding.line, parseGraph(text).line);
  assert.match(finding.message, /wave 0/);
  assert.match(finding.message, /task 9/);
},
  "a task in two waves is GRAPH_TASK_IN_MULTIPLE_WAVES naming both wave ids": () => {
  const text = doc([1, 2], '{"waves": [{"id": 0, "tasks": ["1", "2"]}, {"id": 1, "tasks": ["1"]}]}');
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_TASK_IN_MULTIPLE_WAVES');
  assert.equal(finding.line, lineOf(text, '- [ ] 1.'));
  assert.match(finding.message, /wave 0/);
  assert.match(finding.message, /wave 1/);
},
  "a task in no wave is GRAPH_TASK_UNASSIGNED at the task line": () => {
  const text = doc([1, 2, 3], '{"waves": [{"id": 0, "tasks": ["1", "2"]}]}');
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_TASK_UNASSIGNED');
  assert.equal(finding.line, lineOf(text, '- [ ] 3.'));
},
});



cases("blocks written against the wave order are GRAPH_BLOCK_ORDER at the late block (+2)", {
  "blocks written against the wave order are GRAPH_BLOCK_ORDER at the late block": () => {
  const text = doc([2, 1, 3], '{"waves": [{"id": 0, "tasks": ["1", "2", "3"]}]}');
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_BLOCK_ORDER');
  assert.equal(finding.line, lineOf(text, '- [ ] 1.'));
  assert.match(finding.message, /task 2/);
},
  "an after value that is not an object is GRAPH_AFTER_NOT_OBJECT": () => {
  const text = doc([1, 2], '{"waves": [{"id": 0, "tasks": ["1", "2"]}], "after": []}');
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_AFTER_NOT_OBJECT');
  assert.equal(finding.line, parseGraph(text).line);
},
  "an after value that is not an array is GRAPH_AFTER_NOT_ARRAY at its task": () => {
  const text = doc([1, 2], '{"waves": [{"id": 0, "tasks": ["1", "2"]}], "after": {"2": "1"}}');
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_AFTER_NOT_ARRAY');
  assert.equal(finding.line, lineOf(text, '- [ ] 2.'));
},
});



cases("an after edge that names an unknown task is GRAPH_AFTER_UNKNOWN_TASK (+2)", {
  "an after edge that names an unknown task is GRAPH_AFTER_UNKNOWN_TASK": () => {
  const value = doc([1, 2], '{"waves": [{"id": 0, "tasks": ["1", "2"]}], "after": {"2": ["9"]}}');
  const valueFinding = only(checkGraph({ text: value }));
  assert.equal(valueFinding.code, 'GRAPH_AFTER_UNKNOWN_TASK');
  assert.equal(valueFinding.line, lineOf(value, '- [ ] 2.'));

  const key = doc([1, 2], '{"waves": [{"id": 0, "tasks": ["1", "2"]}], "after": {"9": ["1"]}}');
  const keyFinding = only(checkGraph({ text: key }));
  assert.equal(keyFinding.code, 'GRAPH_AFTER_UNKNOWN_TASK');
  assert.equal(keyFinding.line, parseGraph(key).line);
},
  "a task declared after itself is GRAPH_AFTER_SELF and not a cycle": () => {
  const text = doc([1, 2], '{"waves": [{"id": 0, "tasks": ["1", "2"]}], "after": {"2": ["2"]}}');
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_AFTER_SELF');
  assert.equal(finding.line, lineOf(text, '- [ ] 2.'));
},
  "an after edge pointing at a later wave is GRAPH_AFTER_CONTRADICTS_WAVES": () => {
  const text = doc([1, 2], '{"waves": [{"id": 0, "tasks": ["1"]}, {"id": 1, "tasks": ["2"]}], "after": {"1": ["2"]}}');
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_AFTER_CONTRADICTS_WAVES');
  assert.equal(finding.line, lineOf(text, '- [ ] 1.'));
},
});



cases("two after edges that close a cycle are one GRAPH_AFTER_CYCLE naming both tasks (+2)", {
  "two after edges that close a cycle are one GRAPH_AFTER_CYCLE naming both tasks": () => {
  const text = doc(
    [1, 2],
    '{"waves": [{"id": 0, "tasks": ["1", "2"]}], "after": {"1": ["2"], "2": ["1"]}}',
  );
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_AFTER_CYCLE');
  assert.match(finding.message, /task[s]? 1, 2/);
},
  "an after edge the waves already require is GRAPH_AFTER_REDUNDANT": () => {
  const text = doc([1, 2], '{"waves": [{"id": 0, "tasks": ["1"]}, {"id": 1, "tasks": ["2"]}], "after": {"2": ["1"]}}');
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_AFTER_REDUNDANT');
  assert.equal(finding.severity, 'info');
  assert.equal(finding.line, lineOf(text, '- [ ] 2.'));
},
  "a same-wave after edge is legal and not redundant": () => {
  assert.deepEqual(checkGraph({ text: doc([1, 2], SAME_WAVE) }), []);
},
});



cases("a dependsOn naming a wave this file lacks is GRAPH_WAVE_UNKNOWN_DEPENDS_ON (+2)", {
  "a dependsOn naming a wave this file lacks is GRAPH_WAVE_UNKNOWN_DEPENDS_ON": () => {
  const text = doc([1, 2], '{"waves": [{"id": 0, "tasks": ["1"]}, {"id": 1, "tasks": ["2"], "dependsOn": [9]}]}');
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_WAVE_UNKNOWN_DEPENDS_ON');
  assert.equal(finding.severity, 'warn');
  assert.equal(finding.line, parseGraph(text).line);
},
  "waves that depend on each other are GRAPH_WAVE_CYCLE": () => {
  const text = doc(
    [1, 2],
    '{"waves": [{"id": 0, "tasks": ["1"], "dependsOn": [1]}, {"id": 1, "tasks": ["2"], "dependsOn": [0]}]}',
  );
  const finding = only(checkGraph({ text }));
  assert.equal(finding.code, 'GRAPH_WAVE_CYCLE');
  assert.match(finding.message, /waves 0, 1/);

  const self = doc([1], '{"waves": [{"id": 0, "tasks": ["1"], "dependsOn": [0]}]}');
  const loop = only(checkGraph({ text: self }));
  assert.equal(loop.code, 'GRAPH_WAVE_CYCLE');
  assert.match(loop.message, /waves 0/);
},
  "the two consumption codes belong to another task and are never produced": () => {
  const forward = doc([1, 2], TWO_WAVES).replace(
    '- [ ] 1. Task 1\n  - Files: `src/task-1.js`\n  - Outputs: `out-1.js`\n  - Inputs: `src/findings.js`',
    '- [ ] 1. Task 1\n  - Files: `src/task-1.js`\n  - Outputs: `out-1.js`\n  - Inputs: `out-2.js`',
  );
  assert.deepEqual(checkGraph({ text: forward }), []);

  const unowned = doc([1], '{"waves": [{"id": 0, "tasks": ["1"]}]}').replace(
    '- Inputs: `src/findings.js`',
    '- Inputs: `nothing-provides.js`',
  );
  assert.deepEqual(checkGraph({ text: unowned }), []);
},
});



test('tasks passed in are reused instead of a second parse', () => {
  // The text holds two tasks; the passed-in result holds a third, so the
  // unassigned finding proves the argument was used and its line came from it.
  const text = doc([1, 2], '{"waves": [{"id": 0, "tasks": ["1", "2"]}]}');
  const fake = {
    order: ['1', '2', '3'],
    items: new Map([
      ['1', { number: '1', line: 7 }],
      ['2', { number: '2', line: 16 }],
      ['3', { number: '3', line: 25 }],
    ]),
    byLine: new Map(),
  };
  const finding = only(checkGraph({ text, tasks: fake }));
  assert.equal(finding.code, 'GRAPH_TASK_UNASSIGNED');
  assert.equal(finding.line, 25);
});
