import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { FRAME, SCHEMAS, SCHEMA_NAMES, assertValid, parseLane, resolveLane, validate } from '../src/schema.js';
import { CliError } from '../src/exit.js';

const FIXTURES = fileURLToPath(new URL('./fixtures/schemas/', import.meta.url));

function fixture(file) {
  return JSON.parse(readFileSync(path.join(FIXTURES, file), 'utf8'));
}

// The seven base payloads the fixture corpus covers, in the contract's order. The `start` payload
// is this unit's row and is proved inline below, because its fixture would be a file outside this
// task's list and the row is small enough to state in one object.
const BASE_NAMES = Object.freeze([
  'report', 'plan', 'bundle', 'evidence', 'runstate', 'lifecycle', 'amendment',
]);

// The path and the reason fragment each invalid fixture must produce.
const INVALID = {
  report: { path: 'summary.critical', says: 'is declared integer' },
  plan: { path: 'tasks[1].state', says: 'is not one of' },
  bundle: { path: 'verification.checks', says: 'is required but missing' },
  evidence: { path: 'task', says: 'is not a decimal string' },
  runstate: { path: 'pid', says: 'is declared integer' },
  lifecycle: { path: 'updated', says: 'is not a YYYY-MM-DD date' },
  amendment: { path: 'affects', says: 'must hold at least 1 item' },
};

cases("SCHEMA_NAMES lists the ten payloads, the three verb-surface rows beside the plan (+2)", {
  "SCHEMA_NAMES lists the ten payloads, the three verb-surface rows beside the plan": () => {
  assert.deepEqual([...SCHEMA_NAMES], [
    'report', 'plan', 'start', 'list', 'show',
    'bundle', 'evidence', 'runstate', 'lifecycle', 'amendment',
  ]);
  assert.ok(Object.isFrozen(SCHEMA_NAMES), 'the name list cannot be edited');
  for (const name of SCHEMA_NAMES) {
    assert.equal(SCHEMAS[name].type, 'object', name);
    assert.ok(Array.isArray(SCHEMAS[name].required), `${name} declares its required keys`);
  }
},
  "every base schema has a valid and an invalid fixture, and both are valid JSON": () => {
  const files = new Set(readdirSync(FIXTURES));
  for (const name of BASE_NAMES) {
    for (const kind of ['valid', 'invalid']) {
      const file = `${name}.${kind}.json`;
      assert.ok(files.has(file), `${file} exists`);
      assert.equal(typeof fixture(file), 'object', `${file} parses`);
    }
  }
  assert.equal(files.size, BASE_NAMES.length * 2, 'no fixture outside the seven base payloads');
},
  "list: the object passes, and a tree with no specification is the empty array": () => {
  assert.deepEqual(validate('list', LIST), { ok: true });
  assert.deepEqual(validate('list', { ...LIST, specs: [] }), { ok: true });
  assert.deepEqual(validate('list', {
    ...LIST,
    specs: [{ ...LIST.specs[0], next: null, branch: null }],
  }), { ok: true });
  assert.deepEqual(validate('list', { ...LIST, specs: [{ ...LIST.specs[0], lane: 'light' }] }), { ok: true });
},
});


test('each base fixture: the valid one passes and the invalid one names its path', () => {
  for (const name of BASE_NAMES) {
    assert.deepEqual(validate(name, fixture(`${name}.valid.json`)), { ok: true });

    const result = validate(name, fixture(`${name}.invalid.json`));
    assert.equal(result.ok, false);
    assert.equal(result.path, INVALID[name].path);
    assert.equal(typeof result.reason, 'string', 'the reason is a sentence');
    assert.ok(result.reason.startsWith(INVALID[name].path), `the reason names the path: ${result.reason}`);
    assert.ok(result.reason.includes(INVALID[name].says), result.reason);
  }
});

// The `start` payload of contracts/schemas.md: one thing per key, the batch in key order, and an
// empty batch is the same object with a null wave and no rows.
const START_BUNDLE = {
  task: '2',
  requirements: ['1.1'],
  architecture: [],
  contracts: [],
  files: ['src/store/admin.js'],
  verification: { commands: ['npm test'], checks: ['the flag is stored'] },
};

const START_TASK = {
  number: '2',
  title: 'Store the admin flag',
  wave: 1,
  files: ['src/store/admin.js', 'test/store/admin.test.js'],
  outputs: ['src/store/admin.js', 'test/store/admin.test.js'],
  inputs: ['src/store/db.js'],
  blockedBy: [],
  bundle: START_BUNDLE,
};

const START = {
  event: 'result',
  command: 'start',
  spec: 'store-admin',
  status: 'in-progress',
  branch: 'feature/store-admin',
  wave: 1,
  tasks: [START_TASK],
  next: '2',
};

// The `list` and `show` objects of the same contract, proved inline beside the `start` row for the
// same reason: their fixtures would be files outside this task's list. The `next` field is the same
// `{ number, title }` in both, or null when the plan hands out nothing.
const LIST = {
  event: 'result',
  command: 'list',
  specs: [{
    spec: 'verb-surface',
    lane: 'heavy',
    status: 'in-progress',
    done: 3,
    tasks: 11,
    next: { number: '2', title: 'Store the admin flag' },
    branch: 'work/verb-surface',
  }],
};

const SHOW = {
  event: 'result',
  command: 'show',
  spec: 'verb-surface',
  artifact: 'specs/verb-surface/intent.md',
  text: '---\nstatus: in-progress\n---\n',
  contracts: ['contracts/cli.md', 'contracts/schemas.md'],
  tasks: { done: 3, claimed: 1, open: 7, total: 11 },
  next: { number: '2', title: 'Store the admin flag' },
};


cases("list: a lane, a status, a count and a next outside its declared type name their path (+2)", {
  "list: a lane, a status, a count and a next outside its declared type name their path": () => {
  assert.equal(validate('list', { ...LIST, specs: [{ ...LIST.specs[0], lane: 'medium' }] }).path, 'specs[0].lane');
  assert.equal(validate('list', { ...LIST, specs: [{ ...LIST.specs[0], status: 'reviewed' }] }).path, 'specs[0].status');
  assert.equal(validate('list', { ...LIST, specs: [{ ...LIST.specs[0], done: '3' }] }).path, 'specs[0].done');
  assert.equal(validate('list', { ...LIST, specs: [{ ...LIST.specs[0], branch: 7 }] }).path, 'specs[0].branch');
  const wrongNext = { ...LIST, specs: [{ ...LIST.specs[0], next: { number: '2a', title: 'Store' } }] };
  assert.equal(validate('list', wrongNext).path, 'specs[0].next.number');
  assert.match(validate('list', wrongNext).reason, /is not a decimal string/);
  const numberNext = { ...LIST, specs: [{ ...LIST.specs[0], next: { number: 2, title: 'Store' } }] };
  assert.equal(validate('list', numberNext).path, 'specs[0].next.number');
  assert.equal(validate('list', { ...LIST, command: 'show' }).path, 'command');
},
  "show: the object passes, its contract list may be empty and its next may be null": () => {
  assert.deepEqual(validate('show', SHOW), { ok: true });
  assert.deepEqual(validate('show', { ...SHOW, contracts: [], next: null }), { ok: true });
},
  "show: a missing count, a non-string text and an unmapped command name their path": () => {
  const { claimed, ...withoutClaimed } = SHOW.tasks;
  assert.equal(validate('show', { ...SHOW, tasks: withoutClaimed }).path, 'tasks.claimed');
  assert.equal(validate('show', { ...SHOW, text: 7 }).path, 'text');
  assert.equal(validate('show', { ...SHOW, contracts: ['contracts/cli.md', 7] }).path, 'contracts[1]');
  assert.equal(validate('show', { ...SHOW, event: 'progress' }).path, 'event');
  assert.equal(claimed, 1);
},
});



cases("start: the batch object and its empty form pass (+2)", {
  "start: the batch object and its empty form pass": () => {
  assert.deepEqual(validate('start', START), { ok: true });
  assert.deepEqual(validate('start', { ...START, wave: null, tasks: [], next: null }), { ok: true });
},
  "start: a key outside its declared type names the indexed path": () => {
  assert.equal(validate('start', { ...START, wave: 'one' }).path, 'wave');
  assert.equal(validate('start', { ...START, branch: 7 }).path, 'branch');
  assert.equal(validate('start', { ...START, next: 2 }).path, 'next');

  const wrongNumber = { ...START, tasks: [{ ...START_TASK, number: '2a' }] };
  const numberResult = validate('start', wrongNumber);
  assert.equal(numberResult.path, 'tasks[0].number');
  assert.match(numberResult.reason, /is not a decimal string/);

  const wrongBlocked = { ...START, tasks: [{ ...START_TASK, blockedBy: [2] }] };
  assert.equal(validate('start', wrongBlocked).path, 'tasks[0].blockedBy[0]');

  const wrongBundle = { ...START, tasks: [{ ...START_TASK, bundle: { ...START_BUNDLE, verification: {} } }] };
  assert.equal(validate('start', wrongBundle).path, 'tasks[0].bundle.verification.commands');
},
  "start: an out-of-vocabulary event, command or status is refused": () => {
  assert.equal(validate('start', { ...START, event: 'progress' }).path, 'event');
  assert.equal(validate('start', { ...START, command: 'plan' }).path, 'command');
  assert.equal(validate('start', { ...START, status: 'approved' }).path, 'status');
  assert.equal(validate('start', { ...START, event: 'progress' }).ok, false);
},
});



cases("start: a missing required key is a mismatch at that key (+2)", {
  "start: a missing required key is a mismatch at that key": () => {
  const { next, ...withoutNext } = START;
  const result = validate('start', withoutNext);
  assert.equal(result.ok, false);
  assert.equal(result.path, 'next');
  assert.match(result.reason, /is required but missing/);

  const { branch, ...withoutBranch } = START;
  assert.equal(validate('start', withoutBranch).path, 'branch');

  const { bundle, ...withoutBundle } = START_TASK;
  assert.equal(validate('start', { ...START, tasks: [withoutBundle] }).path, 'tasks[0].bundle');
  assert.equal(bundle.task, '2');
},
  "validate never coerces: a string is not a boolean, a number is not a string, \"1\" is not 1": () => {
  const report = fixture('report.valid.json');
  assert.equal(validate('report', { ...report, ok: 'false' }).ok, false);
  assert.equal(validate('report', { ...report, summary: { ...report.summary, warn: '3' } }).ok, false);

  const evidence = fixture('evidence.valid.json');
  assert.equal(validate('evidence', { ...evidence, owner: 7 }).ok, false);

  const plan = fixture('plan.valid.json');
  const [first, second] = plan.tasks;
  const coerced = { ...plan, tasks: [{ ...first, number: '15' }, second] };
  const result = validate('plan', coerced);
  assert.equal(result.ok, false);
  assert.equal(result.path, 'tasks[0].number');
  assert.match(result.reason, /is declared integer, found string/);

  const runstate = fixture('runstate.valid.json');
  assert.equal(validate('runstate', { ...runstate, args: [1] }).ok, false);
  assert.equal(validate('runstate', { ...runstate, pid: 12.5 }).ok, false);
},
  "a missing required key is a mismatch at that key, and an extra key is allowed": () => {
  const plan = fixture('plan.valid.json');
  const { drifted, ...missing } = plan;
  const result = validate('plan', missing);
  assert.equal(result.ok, false);
  assert.equal(result.path, 'drifted');
  assert.match(result.reason, /is required but missing/);
  assert.deepEqual(validate('plan', { ...plan, note: 'forward compatible' }), { ok: true });

  const bundle = fixture('bundle.valid.json');
  const { checks, ...withoutChecks } = bundle.verification;
  assert.equal(validate('bundle', { ...bundle, verification: withoutChecks }).path, 'verification.checks');
  assert.equal(validate('bundle', { ...bundle, verification: { ...bundle.verification, extra: true } }).ok, true);
},
});




cases("a value outside its closed set is a mismatch, and every declared value is accepted (+2)", {
  "a value outside its closed set is a mismatch, and every declared value is accepted": () => {
  const lifecycle = fixture('lifecycle.valid.json');
  const result = validate('lifecycle', { ...lifecycle, status: 'shipping' });
  assert.equal(result.ok, false);
  assert.equal(result.path, 'status');
  assert.match(result.reason, /is not one of draft, grilled, approved, in-progress, done, shipped, archived, superseded/);
  for (const status of ['draft', 'grilled', 'approved', 'in-progress', 'done', 'shipped', 'archived', 'superseded']) {
    assert.deepEqual(validate('lifecycle', { ...lifecycle, status }), { ok: true }, status);
  }

  const amendment = fixture('amendment.valid.json');
  for (const status of ['draft', 'approved', 'applied', 'rejected']) {
    assert.deepEqual(validate('amendment', { ...amendment, status }), { ok: true }, status);
  }

  const plan = fixture('plan.valid.json');
  for (const state of ['ready', 'blocked', 'already-implemented', 'open', 'claimed', 'done']) {
    const tasks = [{ ...plan.tasks[0], state }];
    assert.deepEqual(validate('plan', { ...plan, tasks }), { ok: true }, state);
  }
  const outside = validate('plan', { ...plan, tasks: [{ ...plan.tasks[0], state: 'shipping' }] });
  assert.equal(outside.ok, false);
  assert.equal(outside.path, 'tasks[0].state');
  assert.match(outside.reason, /is not one of ready, blocked, already-implemented, open, claimed, done/);
},
  "a closed set inside an array names the indexed path": () => {
  const report = fixture('report.valid.json');
  const broken = { ...report, checked: [{ ...report.checked[0], status: 'reviewed' }] };
  const result = validate('report', broken);
  assert.equal(result.ok, false);
  assert.equal(result.path, 'checked[0].status');
  assert.match(result.reason, /is not one of/);

  const runstate = fixture('runstate.valid.json');
  const badEvent = { ...runstate, events: [{ ...runstate.events[0], state: 'paused' }] };
  assert.equal(validate('runstate', badEvent).path, 'events[0].state');
},
  "the union with null accepts both members and nothing else": () => {
  const plan = fixture('plan.valid.json');
  assert.deepEqual(validate('plan', { ...plan, next: null }), { ok: true });
  assert.equal(validate('plan', { ...plan, next: 15 }).path, 'next');

  const evidence = fixture('evidence.valid.json');
  assert.equal(validate('evidence', { ...evidence, doneAt: '2026-12-07T10:40:00.000Z' }).ok, true);
  assert.equal(validate('evidence', { ...evidence, claimCommit: 0 }).path, 'claimCommit');
},
});



cases("a payload that is not an object is a mismatch at the root (+2)", {
  "a payload that is not an object is a mismatch at the root": () => {
  const result = validate('report', []);
  assert.equal(result.ok, false);
  assert.equal(result.path, '');
  assert.match(result.reason, /payload is declared object, found array/);
  assert.match(validate('report', null).reason, /payload is declared object, found null/);
},
  "an unknown schema name is a programmer error, not a refused payload": () => {
  assert.throws(() => validate('nope', {}), (error) => {
    assert.equal(error instanceof CliError, false, 'a programmer error is not a CliError');
    assert.match(error.message, /unknown payload schema: nope/);
    return true;
  });
  assert.throws(() => validate('constructor', {}), /unknown payload schema: constructor/);
},
  "assertValid returns the payload, or throws E_INTERNAL naming the reason and the path": () => {
  const lifecycle = fixture('lifecycle.valid.json');
  assert.equal(assertValid('lifecycle', lifecycle), lifecycle);

  assert.throws(() => assertValid('lifecycle', { ...lifecycle, revision: '1' }), (error) => {
    assert.ok(error instanceof CliError);
    assert.equal(error.code, 'E_INTERNAL');
    assert.equal(error.exit, 2, 'a malformed payload exits 2');
    assert.match(error.description, /^revision is declared integer, found string at revision$/);
    return true;
  });
},
});



// The lane section. A lane is text in, an object out: every case is a string built from these lines,
// so the line each failure reports is the line number the reader sees.
const LANE_LINES = [
  'version: 1', // 1
  'lane: heavy', // 2
  'artifacts:', // 3
  '  - id: intent', // 4
  '    path: intent.md', // 5
  '    kind: file', // 6
  '    required: true', // 7
  '    requires: []', // 8
  '    sections: []', // 9
  '  - id: contracts', // 10
  '    path: contracts', // 11
  '    kind: dir', // 12
  '    required: true', // 13
  '    requires:', // 14
  '      - intent', // 15
  '    sections: []', // 16
];

function laneText(lines = LANE_LINES) {
  return lines.join('\n');
}

// The same lane with one line replaced or dropped, so a case moves only the line it tests.
function laneReplaced(index, text) {
  return laneText(LANE_LINES.map((line, at) => (at === index ? text : line)));
}

function laneWithout(index) {
  return laneText(LANE_LINES.filter((line, at) => at !== index));
}

const LANE = {
  lane: 'heavy',
  file: 'heavy.yaml',
  artifacts: [
    { id: 'intent', path: 'intent.md', kind: 'file', required: true, requires: [], sections: [] },
    { id: 'contracts', path: 'contracts', kind: 'dir', required: true, requires: ['intent'], sections: [] },
  ],
};

cases("a valid lane parses to the documented shape: file, lane name and records in declared order (+2)", {
  "a valid lane parses to the documented shape: file, lane name and records in declared order": () => {
  assert.deepEqual(parseLane(laneText(), 'heavy.yaml'), { ok: true, lane: LANE });
  assert.equal(parseLane(laneText(), './schema/heavy.yaml').lane.file, './schema/heavy.yaml');

  // `sections` is the one optional field of the record: absent reads as the empty list.
  const withoutSections = parseLane(laneWithout(8), 'heavy.yaml');
  assert.equal(withoutSections.ok, true);
  assert.deepEqual(withoutSections.lane.artifacts[0].sections, []);
},
  "a document the parser refuses becomes the loader error at the parser line, never a throw": () => {
  assert.doesNotThrow(() => parseLane(null, 'heavy.yaml'));
  const tab = parseLane(['version: 1', 'lane: heavy', '\tartifacts: []'].join('\n'), 'heavy.yaml');
  assert.equal(tab.ok, false);
  assert.equal(tab.error.line, 3);
  assert.match(tab.error.message, /a tab character/);

  const notAString = parseLane(7, 'heavy.yaml');
  assert.deepEqual(notAString, { ok: false, error: { line: 1, message: 'expected a string', reason: null } });
},
  "version must be present and 1, and the finding names its line and the version reason": () => {
  const wrong = parseLane(laneReplaced(0, 'version: 2'), 'heavy.yaml');
  assert.equal(wrong.ok, false);
  assert.equal(wrong.error.line, 1);
  assert.equal(wrong.error.reason, 'version');

  const missing = parseLane(laneWithout(0), 'heavy.yaml');
  assert.equal(missing.ok, false);
  assert.equal(missing.error.line, 1);
  assert.equal(missing.error.reason, 'version');
},
});



cases("the lane name must be a lane id and equal the file base name, named on its line (+2)", {
  "the lane name must be a lane id and equal the file base name, named on its line": () => {
  const patterned = parseLane(laneReplaced(1, 'lane: Heavy'), 'heavy.yaml');
  assert.equal(patterned.error.line, 2);
  assert.equal(patterned.error.reason, 'name');

  const renamed = parseLane(laneText(), 'light.yaml');
  assert.equal(renamed.error.line, 2);
  assert.equal(renamed.error.reason, 'name');
  assert.match(renamed.error.message, /declares the lane heavy/);

  const badBase = parseLane(laneText(), 'Heavy.yaml');
  assert.equal(badBase.error.line, 2);
  assert.equal(badBase.error.reason, 'name');
  assert.match(badBase.error.message, /base name/);
},
  "the record set is closed: an unknown field and a missing one are refusals at their line": () => {
  const unknown = parseLane(laneReplaced(8, '    colour: red'), 'heavy.yaml');
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error.line, 9);
  assert.equal(unknown.error.reason, null);
  assert.match(unknown.error.message, /unknown field colour/);

  const missing = parseLane(laneWithout(11), 'heavy.yaml');
  assert.equal(missing.ok, false);
  assert.equal(missing.error.line, 10);
  assert.match(missing.error.message, /missing kind/);
},
  "an id must be a lane id, unique in the lane, and a repeat names the second line": () => {
  const patterned = parseLane(laneReplaced(3, '  - id: Intent'), 'heavy.yaml');
  assert.equal(patterned.error.line, 4);
  assert.equal(patterned.error.reason, null);

  const repeated = parseLane(laneReplaced(9, '  - id: intent'), 'heavy.yaml');
  assert.equal(repeated.error.line, 10);
  assert.equal(repeated.error.reason, 'duplicate');
  assert.match(repeated.error.message, /artifact intent twice/);
},
});



cases("a path must stay inside the specification directory and is unique in the lane (+2)", {
  "a path must stay inside the specification directory and is unique in the lane": () => {
  for (const [path, line] of [['/abs/x', 11], ['../x', 11], ['a\\b', 11]]) {
    const outside = parseLane(laneReplaced(10, `    path: ${path}`), 'heavy.yaml');
    assert.equal(outside.error.line, line, path);
    assert.equal(outside.error.reason, 'path-outside', path);
  }

  const repeated = parseLane(laneReplaced(10, '    path: intent.md'), 'heavy.yaml');
  assert.equal(repeated.error.line, 11);
  assert.equal(repeated.error.reason, 'duplicate');
  assert.match(repeated.error.message, /path intent\.md twice/);
},
  "kind is file or dir, required is a boolean, requires is a list of ids": () => {
  const kind = parseLane(laneReplaced(11, '    kind: tree'), 'heavy.yaml');
  assert.equal(kind.error.line, 12);
  assert.equal(kind.error.reason, 'kind');

  const required = parseLane(laneReplaced(12, '    required: yes'), 'heavy.yaml');
  assert.equal(required.error.line, 13);
  assert.equal(required.error.reason, null);
  assert.match(required.error.message, /not a boolean/);

  const requires = parseLane(laneReplaced(7, '    requires: intent'), 'heavy.yaml');
  assert.equal(requires.error.line, 8);
  assert.match(requires.error.message, /requires that is not a list of ids/);

  const sections = parseLane(laneReplaced(8, '    sections: 3'), 'heavy.yaml');
  assert.equal(sections.error.line, 9);
  assert.match(sections.error.message, /sections that is not a list of strings/);
},
  "a requires edge names a declared id, and a self-edge is reported once as requires-self": () => {
  const unknown = parseLane(laneReplaced(14, '      - missing'), 'heavy.yaml');
  assert.equal(unknown.error.line, 14);
  assert.equal(unknown.error.reason, 'requires-unknown');
  assert.match(unknown.error.message, /undeclared missing/);

  const self = parseLane(laneReplaced(14, '      - contracts'), 'heavy.yaml');
  assert.equal(self.error.line, 14);
  assert.equal(self.error.reason, 'requires-self');
  assert.doesNotMatch(self.error.message, /cycle/);
},
});



cases("a requires cycle is reported where the edge closes it, as requires-cycle (+2)", {
  "a requires cycle is reported where the edge closes it, as requires-cycle": () => {
  const cycle = [
    'version: 1',
    'lane: heavy',
    'artifacts:',
    '  - id: intent',
    '    path: intent.md',
    '    kind: file',
    '    required: true',
    '    requires:',
    '      - contracts',
    '    sections: []',
    '  - id: contracts',
    '    path: contracts',
    '    kind: dir',
    '    required: true',
    '    requires:',
    '      - intent',
    '    sections: []',
  ].join('\n');

  const result = parseLane(cycle, 'heavy.yaml');
  assert.equal(result.ok, false);
  assert.equal(result.error.reason, 'requires-cycle');
  assert.equal(result.error.line, 15, 'the contracts record closes the cycle');
},
  "FRAME is frozen, in declaration order, and never sourced from a data file": () => {
  assert.deepEqual([...FRAME], ['intent', 'architecture', 'contracts', 'tasks', 'grill', 'review']);
  assert.ok(Object.isFrozen(FRAME));
  assert.throws(() => FRAME.push('extra'), TypeError);

  // A lane may declare an id outside the frame; the constant does not move.
  const custom = parseLane([
    'version: 1',
    'lane: heavy',
    'artifacts:',
    '  - id: research',
    '    path: research.md',
    '    kind: file',
    '    required: true',
    '    requires: []',
  ].join('\n'), 'heavy.yaml');
  assert.equal(custom.ok, true);
  assert.deepEqual([...FRAME], ['intent', 'architecture', 'contracts', 'tasks', 'grill', 'review']);
},
  "resolveLane takes the frontmatter field, then the configuration, then heavy, and names the source": () => {
  const heavy = parseLane(laneText(), 'heavy.yaml').lane;
  const lightText = laneText(LANE_LINES.map((line) => (line === 'lane: heavy' ? 'lane: light' : line)));
  const light = parseLane(lightText, 'light.yaml').lane;
  const files = { heavy, light };

  assert.deepEqual(resolveLane({ files }), { name: 'heavy', source: 'default', lane: heavy });
  assert.deepEqual(resolveLane({ defaultWorkflow: 'light', files }), { name: 'light', source: 'config', lane: light });
  assert.deepEqual(resolveLane({ workflow: 'light', defaultWorkflow: 'heavy', files }), {
    name: 'light',
    source: 'frontmatter',
    lane: light,
  });
  assert.equal(resolveLane({ workflow: '', defaultWorkflow: '', files }).source, 'default');
},
});



test('plan writeSet, parallelSafe, conflictGroup and evidence commitPaths are typed', () => {
  const plan = fixture('plan.valid.json');
  assert.equal(validate('plan', { ...plan, tasks: [{ ...plan.tasks[0], writeSet: [1] }] }).path, 'tasks[0].writeSet[0]');
  assert.equal(validate('plan', { ...plan, tasks: [{ ...plan.tasks[0], parallelSafe: 'yes' }] }).path, 'tasks[0].parallelSafe');
  assert.equal(validate('plan', { ...plan, tasks: [{ ...plan.tasks[0], conflictGroup: 1 }] }).path, 'tasks[0].conflictGroup');
  const { writeSet, ...withoutWriteSet } = plan.tasks[0];
  assert.equal(validate('plan', { ...plan, tasks: [withoutWriteSet] }).path, 'tasks[0].writeSet');
  assert.equal(writeSet.length, 1);

  const evidence = fixture('evidence.valid.json');
  assert.deepEqual(validate('evidence', evidence), { ok: true });
  assert.equal(validate('evidence', { ...evidence, commitPaths: [1] }).path, 'commitPaths[0]');
});

test('a lane name that matches no parsed file is unresolved, never created', () => {
  const files = { heavy: parseLane(laneText(), 'heavy.yaml').lane };

  assert.deepEqual(resolveLane({ workflow: 'research-first', files }), {
    name: 'research-first',
    source: 'frontmatter',
    lane: null,
  });
  assert.deepEqual(resolveLane({}), { name: 'heavy', source: 'default', lane: null });
  assert.equal(resolveLane({ defaultWorkflow: 'light', files }).lane, null);
});
