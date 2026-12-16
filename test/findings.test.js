import { test } from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  CATALOGUE,
  SEVERITIES,
  severityOf,
  makeFinding,
  createReport,
  addSpecResult,
  addGlobalFindings,
  sortReport,
  summarize,
} from '../src/findings.js';

// The catalogue is the union of the contract tables this repository's specifications declare, in
// the order the contracts state them: the base findings table, then the light lane's rows.
const TABLES = [
  {
    label: 'specs/speclevel-mvp/contracts/findings.md',
    url: new URL('../specs/speclevel-mvp/contracts/findings.md', import.meta.url),
  },
  {
    label: 'specs/light-lane/contracts/lanes.md',
    url: new URL('../specs/light-lane/contracts/lanes.md', import.meta.url),
  },
  {
    label: 'specs/light-lane/contracts/brief.md',
    url: new URL('../specs/light-lane/contracts/brief.md', import.meta.url),
  },
];

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so each table is read defensively and a missing one names its own path. The union test skips
// while any is absent, and the other tests in this file still run.
function readTable(table) {
  try {
    return { text: readFileSync(table.url, 'utf8'), missing: null };
  } catch {
    return { text: null, missing: `the live specification is absent: ${table.label}` };
  }
}

// The installed-asset findings of the verb-surface contract: four rows, appended to the catalogue
// after the base and lane tables. The contract's own `## Errors` table carries `LIFECYCLE_NO_ATTESTATION`
// a second time, so the rows are read from the section that owns the asset codes and nowhere else.
const ASSET_TABLE = {
  label: 'specs/verb-surface/contracts/cli.md',
  url: new URL('../specs/verb-surface/contracts/cli.md', import.meta.url),
};

function assetRows(text) {
  const section = /###\s+The installed-asset findings[^\n]*\n([\s\S]*)$/.exec(String(text ?? ''));
  return section === null ? [] : contractRows(section[1]);
}

// The schema-profiles-explore rows, appended after the asset rows in the order its two contracts
// state them: contracts/data-files.md "## Errors" (lane schema, then profile), contracts/exploration.md
// "## Errors" and contracts/record.md "## Findings". A row of that specification whose table has no
// severity cell - the lane's execution exits - or which is a refusal is not a finding, so it is not
// here. The retro-register contract closes the list: its own eight rows sit after these and before
// the set contract's one row, because that is where this unit's catalogue block lands.
const SPEC_TABLES = [
  {
    label: 'specs/schema-profiles-explore/contracts/data-files.md',
    url: new URL('../specs/schema-profiles-explore/contracts/data-files.md', import.meta.url),
  },
  {
    label: 'specs/schema-profiles-explore/contracts/exploration.md',
    url: new URL('../specs/schema-profiles-explore/contracts/exploration.md', import.meta.url),
  },
  {
    label: 'specs/schema-profiles-explore/contracts/record.md',
    url: new URL('../specs/schema-profiles-explore/contracts/record.md', import.meta.url),
  },
  {
    label: 'specs/retro-register/contracts/amendments.md',
    url: new URL('../specs/retro-register/contracts/amendments.md', import.meta.url),
  },
];
// The four prefixes that specification's codes carry.
const SPEC_CODE = /^(SCHEMA_|SECTION_|PROFILE_|EXPLORE_|RECORD_)/;

// The set-unvalued rows, appended last in the union: the counted-set scan is the newest unit to add a
// row to the catalogue, and the assertion below compares the code list in catalogue order, so a table
// inserted anywhere earlier breaks it while being correct in itself.
const SET_TABLE = {
  label: 'specs/set-unvalued/contracts/sets.md',
  url: new URL('../specs/set-unvalued/contracts/sets.md', import.meta.url),
};

// The blocked-frontier rows, appended last for the same reason: the frontier contract is the newest
// table the catalogue unions. Its table mixes findings with the lane's exits and the executor's
// refusal, which carry no severity and are therefore not findings.
const FRONTIER_TABLE = {
  label: 'specs/blocked-frontier/contracts/frontier.md',
  url: new URL('../specs/blocked-frontier/contracts/frontier.md', import.meta.url),
};

// The seam rows, appended last for the same reason: the seam contract is the newest table the
// catalogue unions. Its table restates the base `ARCH_MISSING_SECTION` row so a reader sees the
// condition the rule fires on, so only the codes the base table does not already carry are kept.
const SEAM_TABLE = {
  label: 'specs/seams/contracts/seams.md',
  url: new URL('../specs/seams/contracts/seams.md', import.meta.url),
};

// The normal-form rows, appended last for the same reason: the normal-form contract is the newest
// table the catalogue unions, and the ordered comparison below breaks if its block is placed
// anywhere before the seam row.
const NORMFORM_TABLE = {
  label: 'specs/spec-normal-form/contracts/normal-form.md',
  url: new URL('../specs/spec-normal-form/contracts/normal-form.md', import.meta.url),
};

// The task-width rows, appended last for the same reason: the width contract is the newest table the
// catalogue unions. Its one Errors table carries both bands of one rule at two severities.
const WIDTH_TABLE = {
  label: 'specs/task-width/contracts/width.md',
  url: new URL('../specs/task-width/contracts/width.md', import.meta.url),
};

// The closure rows, appended after the width table: the closure contract is the newest table the
// catalogue unions.
const CLOSURE_TABLE = {
  label: 'specs/authoring-closure/contracts/closure.md',
  url: new URL('../specs/authoring-closure/contracts/closure.md', import.meta.url),
};

// The second closure rows, appended after the first closure table: its contract is the newest
// table the catalogue unions.
const CLOSURE2_TABLE = {
  label: 'specs/authoring-closure-2/contracts/closure.md',
  url: new URL('../specs/authoring-closure-2/contracts/closure.md', import.meta.url),
};

const LIVE_TABLES = TABLES.map(readTable);
const LIVE_ASSETS = readTable(ASSET_TABLE);
const LIVE_SPEC = SPEC_TABLES.map(readTable);
const LIVE_SET = readTable(SET_TABLE);
const LIVE_FRONTIER = readTable(FRONTIER_TABLE);
const LIVE_SEAM = readTable(SEAM_TABLE);
const LIVE_NORMFORM = readTable(NORMFORM_TABLE);
const LIVE_WIDTH = readTable(WIDTH_TABLE);
const LIVE_CLOSURE = readTable(CLOSURE_TABLE);
const LIVE_CLOSURE2 = readTable(CLOSURE2_TABLE);
const LIVE_MISSING = [
  ...LIVE_TABLES.map((table) => table.missing),
  LIVE_ASSETS.missing,
  ...LIVE_SPEC.map((table) => table.missing),
  LIVE_SET.missing,
  LIVE_FRONTIER.missing,
  LIVE_SEAM.missing,
  LIVE_NORMFORM.missing,
  LIVE_WIDTH.missing,
  LIVE_CLOSURE.missing,
  LIVE_CLOSURE2.missing,
].filter(Boolean);

// The rows of the `## Errors` section that carry a severity, from either table shape -
// `| code | severity | ...` or `| code | kind | severity | ...`.
function severityRows(text) {
  const errors = /^##\s+Errors\s*$/m.exec(String(text ?? ''));
  const rows = [];
  for (const line of String(text ?? '').slice(errors === null ? 0 : errors.index).split(/\r?\n/)) {
    const cells = line.split('|').map((cell) => cell.trim());
    const code = /^`([A-Z][A-Z0-9_]*)`$/.exec(cells[1] ?? '');
    const severity = cells.slice(2).find((cell) => SEVERITIES.includes(cell));
    if (code !== null && severity !== undefined) {
      rows.push({ code: code[1], severity });
    }
  }
  return rows;
}

// The two `| `CODE` | severity |` columns of a contract's Errors table, in file
// order (the contract defines the catalogue order).
function contractRows(text) {
  const rows = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = /^\|\s*`([A-Z][A-Z0-9_]*)`\s*\|\s*(critical|warn|info)\s*\|/.exec(line);
    if (match) {
      rows.push({ code: match[1], severity: match[2] });
    }
  }
  return rows;
}

test('catalogue matches the union of the contract tables exactly, in order', {
  skip: LIVE_MISSING.length ? LIVE_MISSING.join('; ') : false,
}, () => {
  // The base contract alone is the first half of the union, kept untouched.
  const baseRows = contractRows(LIVE_TABLES[0].text);
  assert.ok(baseRows.length > 0, 'the base contract error table was parsed');
  assert.deepEqual(
    CATALOGUE.slice(0, baseRows.length).map((entry) => entry.code),
    baseRows.map((row) => row.code),
  );
  assert.deepEqual(
    CATALOGUE.slice(0, baseRows.length).map((entry) => entry.severity),
    baseRows.map((row) => row.severity),
  );

  // The expected rows are the concatenation of the three tables, then the four installed-asset
  // rows of the verb-surface contract, then this specification's own blocks (schema-profiles-explore,
  // then retro-register), then the set contract's one row, then the frontier contract's block, then
  // the seam contract's one new row, then the normal-form contract's six rows, then the width
  // contract's two.
  const assets = assetRows(LIVE_ASSETS.text);
  assert.equal(assets.length, 4, 'the installed-asset table carries the four codes this unit appends');
  const specRows = LIVE_SPEC.flatMap((table) => severityRows(table.text));
  const setRows = severityRows(LIVE_SET.text);
  assert.equal(setRows.length, 1, "the set contract's Errors table carries the scan's one code");
  const frontierRows = severityRows(LIVE_FRONTIER.text);
  assert.equal(frontierRows.length, 6, "the frontier contract's Errors table carries this unit's six codes");
  const seamRows = severityRows(LIVE_SEAM.text)
    .filter((row) => !baseRows.some((base) => base.code === row.code));
  assert.deepEqual(
    seamRows.map((row) => row.code),
    ['SEAM_INCOMPLETE'],
    'the seam contract adds one code and restates the base row without appending it twice',
  );
  const normRows = severityRows(LIVE_NORMFORM.text);
  assert.equal(
    normRows.length,
    6,
    "the normal-form contract's Errors table carries this unit's six codes",
  );
  const widthRows = severityRows(LIVE_WIDTH.text);
  assert.equal(widthRows.length, 2, "the width contract's Errors table carries the count's two codes");
  const closureRows = severityRows(LIVE_CLOSURE.text);
  assert.equal(closureRows.length, 6, "the closure contract's Errors table carries this unit's six codes");
  const closure2Rows = severityRows(LIVE_CLOSURE2.text);
  assert.equal(
    closure2Rows.length,
    6,
    "the second closure contract's Errors table carries this unit's six codes",
  );
  const rows = [
    ...LIVE_TABLES.flatMap((table) => contractRows(table.text)),
    ...assets,
    ...specRows,
    ...setRows,
    ...frontierRows,
    ...seamRows,
    ...normRows,
    ...widthRows,
    ...closureRows,
    ...closure2Rows,
  ];
  assert.ok(rows.length > baseRows.length, 'the lane and brief tables added rows');

  const codes = rows.map((row) => row.code);
  assert.equal(new Set(codes).size, codes.length, 'contract codes are unique');

  assert.deepEqual(CATALOGUE.map((entry) => entry.code), codes);
  assert.deepEqual(CATALOGUE.map((entry) => entry.severity), rows.map((row) => row.severity));

  for (const entry of CATALOGUE) {
    assert.deepEqual(Object.keys(entry).sort(), ['code', 'severity']);
  }
});

test('the normal-form rows sit before the width block, at the severities their contract states, once each', {
  skip: LIVE_NORMFORM.missing ?? false,
}, () => {
  const rows = severityRows(LIVE_NORMFORM.text);
  assert.deepEqual(rows, [
    { code: 'CLAIM_UNBOUND', severity: 'warn' },
    { code: 'BINDING_UNRESOLVED', severity: 'critical' },
    { code: 'CRITERION_ABSOLUTE', severity: 'warn' },
    { code: 'ALGORITHM_IN_PROSE', severity: 'warn' },
    { code: 'OWNERSHIP_UNDECLARED', severity: 'critical' },
    { code: 'TERM_REDEFINED', severity: 'warn' },
  ]);
  // The block sits behind the seam row and immediately before the two width rows, which follow it.
  const WIDTH_ROWS = 2;
  assert.deepEqual(CATALOGUE.slice(-(rows.length + WIDTH_ROWS), -WIDTH_ROWS), rows);
  const codes = rows.map((row) => row.code);
  assert.equal(new Set(CATALOGUE.map((entry) => entry.code)).size, CATALOGUE.length);
  assert.equal(new Set(codes).size, codes.length, 'no normal-form code appears twice');
  for (const row of rows) {
    assert.equal(severityOf(row.code), row.severity);
  }
});

test('the task-width rows sit last, at the severities their contract states, once each', {
  skip: LIVE_WIDTH.missing ?? false,
}, () => {
  const rows = severityRows(LIVE_WIDTH.text);
  assert.deepEqual(rows, [
    { code: 'TASK_TOO_WIDE', severity: 'warn' },
    { code: 'TASK_IS_A_WAVE', severity: 'critical' },
  ]);
  // Last block in the catalogue, and neither code is repeated anywhere above it.
  assert.deepEqual(CATALOGUE.slice(-rows.length), rows);
  const codes = rows.map((row) => row.code);
  assert.equal(new Set(CATALOGUE.map((entry) => entry.code)).size, CATALOGUE.length);
  assert.equal(new Set(codes).size, codes.length, 'no width code appears twice');
  for (const row of rows) {
    assert.equal(severityOf(row.code), row.severity);
  }
});

test('the authoring-closure-2 rows sit last, at the severities their contract states, once each', {
  skip: LIVE_CLOSURE2.missing ?? false,
}, () => {
  const rows = severityRows(LIVE_CLOSURE2.text);
  assert.deepEqual(rows, [
    { code: 'FACT_CITATION_UNSUPPORTED', severity: 'critical' },
    { code: 'JSON_KEY_SET_MISMATCH', severity: 'critical' },
    { code: 'INPUT_RESOLUTION_UNSTATED', severity: 'critical' },
    { code: 'VERB_ROW_UNDERSTATED', severity: 'critical' },
    { code: 'TASK_UNKNOWN_CRITERION', severity: 'critical' },
    { code: 'COVERAGE_UNCOVERED_CRITERION', severity: 'critical' },
  ]);
  assert.deepEqual(CATALOGUE.slice(-rows.length), rows);
  const codes = rows.map((row) => row.code);
  assert.equal(new Set(CATALOGUE.map((entry) => entry.code)).size, CATALOGUE.length);
  assert.equal(new Set(codes).size, codes.length, 'no second closure code appears twice');
  for (const row of rows) {
    assert.equal(severityOf(row.code), row.severity);
  }
});

test('the schema-profiles-explore catalogue is complete and free of duplicates', {
  skip: LIVE_SPEC.map((table) => table.missing).filter(Boolean).join('; ') || false,
}, () => {
  const rows = LIVE_SPEC.flatMap((table) => severityRows(table.text))
    .filter((row) => SPEC_CODE.test(row.code));
  assert.ok(rows.length > 0, 'both error tables were parsed');

  const byCode = (left, right) => (left.code < right.code ? -1 : left.code > right.code ? 1 : 0);
  const entries = CATALOGUE.filter((entry) => SPEC_CODE.test(entry.code));
  // Equality both ways: a row with no entry fails and an entry with no row fails, as does a
  // severity that differs from the one the contract states.
  assert.deepEqual([...entries].sort(byCode), [...rows].sort(byCode));

  const codes = CATALOGUE.map((entry) => entry.code).filter((code) => SPEC_CODE.test(code));
  assert.equal(new Set(codes).size, codes.length, 'no such code appears twice');
});

cases("SEVERITIES is the frozen severity ladder (+2)", {
  "SEVERITIES is the frozen severity ladder": () => {
  assert.deepEqual([...SEVERITIES], ['critical', 'warn', 'info']);
  assert.ok(Object.isFrozen(SEVERITIES));
},
  "severityOf resolves a code and throws on an unknown one": () => {
  assert.equal(severityOf('TASK_DUP_NUMBER'), 'critical');
  assert.equal(severityOf('TASK_NO_TESTS'), 'critical');
  assert.equal(severityOf('TASK_STATUS'), 'info');
  assert.throws(() => severityOf('NO_SUCH_CODE'), /unknown finding code/);
},
  "makeFinding takes the severity from the catalogue and ignores the caller": () => {
  const finding = makeFinding('TASK_DUP_NUMBER', 'tasks.md', 4, 'task number 3 repeats', 'info');
  assert.deepEqual(finding, {
    code: 'TASK_DUP_NUMBER',
    severity: 'critical',
    file: 'tasks.md',
    line: 4,
    message: 'task number 3 repeats',
  });

  const advice = makeFinding('TASK_STATUS', 'tasks.md', null, '3 open', 'critical');
  assert.equal(advice.severity, 'info');

  assert.throws(() => makeFinding('NO_SUCH_CODE', 'tasks.md', 1, 'x'), /unknown finding code/);
},
});



cases("createReport starts empty and keeps the declared key order (+2)", {
  "createReport starts empty and keeps the declared key order": () => {
  const report = createReport('0.1.0');
  assert.deepEqual(report, {
    tool: 'speclevel',
    version: '0.1.0',
    ok: true,
    checked: [],
    global: [],
    summary: { specs: 0, tasks: 0, critical: 0, warn: 0, info: 0 },
  });
  assert.deepEqual(Object.keys(report), ['tool', 'version', 'ok', 'checked', 'global', 'summary']);
  assert.deepEqual(
    Object.keys(report.summary),
    ['specs', 'tasks', 'critical', 'warn', 'info'],
  );
  assert.equal(createReport().version, null);
},
  "summary counts checked findings and global findings together": () => {
  const report = createReport('0.1.0');

  addSpecResult(report, 'specs/billing', [
    makeFinding('TASK_NO_TYPE', 'tasks.md', 9, 'no type line'),
  ], { status: 'grilled', tasks: 2 });

  addSpecResult(report, 'specs/store-admin', [
    makeFinding('SPEC_EMPTY', 'intent.md', null, 'no artifact'),
    makeFinding('SPEC_NAME_IGNORED', 'intent.md', 1, 'skipped'),
  ], { tasks: 1 });

  addGlobalFindings(report, [
    makeFinding('REF_UNKNOWN_SPEC', 'README.md', 5, 'unknown reference'),
  ]);

  assert.equal(report.summary.specs, 2);
  assert.equal(report.summary.tasks, 3);
  assert.equal(report.summary.critical, 1);
  assert.equal(report.summary.warn, 2);
  assert.equal(report.summary.info, 1);
  assert.equal(report.ok, false);
  assert.equal(report.ok, report.summary.critical === 0);
},
  "ok is true while no critical finding exists": () => {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/clean', [
    makeFinding('TASK_NO_TYPE', 'tasks.md', 1, 'no type line'),
  ], { tasks: 5 });
  addGlobalFindings(report, [makeFinding('REF_NONE_FOUND', 'README.md', null, 'none')]);

  assert.equal(report.summary.critical, 0);
  assert.equal(report.ok, true);
  assert.equal(report.summary.tasks, 5);
},
});



cases("sortReport orders checked by spec, findings by file, line (null first), code (+2)", {
  "sortReport orders checked by spec, findings by file, line (null first), code": () => {
  const report = createReport('0.1.0');

  addSpecResult(report, 'specs/two', [
    makeFinding('TASK_NO_TESTS', 'tasks.md', 12, 'b'),
    makeFinding('TASK_NO_TYPE', 'tasks.md', 12, 'a'),
    makeFinding('SPEC_EMPTY', 'intent.md', null, 'spec-level'),
    makeFinding('TASK_NO_FILES', 'tasks.md', 2, 'early'),
  ], { tasks: 1 });

  addSpecResult(report, 'specs/one', [
    makeFinding('GRILL_TOO_FEW', 'grill.md', 1, 'few'),
  ], { tasks: 1 });

  addGlobalFindings(report, [
    makeFinding('PRINCIPLES_MISSING', 'principles.md', null, 'missing'),
    makeFinding('REF_UNKNOWN_SPEC', 'README.md', 8, 'unknown'),
  ]);

  sortReport(report);

  assert.deepEqual(report.checked.map((entry) => entry.spec), ['specs/one', 'specs/two']);

  const two = report.checked[1].findings.map((f) => `${f.file}:${f.line}:${f.code}`);
  assert.deepEqual(two, [
    'intent.md:null:SPEC_EMPTY',
    'tasks.md:2:TASK_NO_FILES',
    'tasks.md:12:TASK_NO_TESTS',
    'tasks.md:12:TASK_NO_TYPE',
  ]);

  const global = report.global.map((f) => `${f.file}:${f.line}:${f.code}`);
  assert.deepEqual(global, [
    'README.md:8:REF_UNKNOWN_SPEC',
    'principles.md:null:PRINCIPLES_MISSING',
  ]);
},
  "a null line sorts before any numbered line in the same file": () => {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/x', [
    makeFinding('TASK_NO_TESTS', 'tasks.md', 1, 'first line'),
    makeFinding('TASK_NO_TYPE', 'tasks.md', null, 'whole file'),
  ], {});
  sortReport(report);
  assert.deepEqual(
    report.checked[0].findings.map((f) => f.code),
    ['TASK_NO_TYPE', 'TASK_NO_TESTS'],
  );
},
  "sortReport and summarize preserve the accumulated task count and subset": () => {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/a', [makeFinding('TASK_NO_TYPE', 'tasks.md', 1, 'x')], { tasks: 7 });
  report.subset = { files: ['tasks.md'] };

  sortReport(report);
  summarize(report);

  assert.equal(report.summary.tasks, 7);
  assert.deepEqual(report.subset, { files: ['tasks.md'] });
  assert.equal(report.ok, true);
},
});



cases("two runs over the same input produce byte-identical JSON (+2)", {
  "two runs over the same input produce byte-identical JSON": () => {
  const build = () => {
    const report = createReport('0.1.0');
    addSpecResult(report, 'specs/store-admin', [
      makeFinding('TASK_DUP_NUMBER', 'tasks.md', 23, 'task number 3 repeats'),
      makeFinding('SPEC_EMPTY', 'intent.md', null, 'no artifact'),
    ], { status: 'grilled', tasks: 38 });
    addGlobalFindings(report, [makeFinding('REF_UNKNOWN_SPEC', 'README.md', 5, 'unknown')]);
    return sortReport(report);
  };

  const first = JSON.stringify(build());
  const second = JSON.stringify(build());
  assert.equal(first, second);
},
  "the report carries no timestamp, host name or absolute path": () => {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/store-admin', [
    makeFinding('TASK_DUP_NUMBER', 'tasks.md', 23, 'task number 3 repeats'),
  ], { status: 'grilled', tasks: 4 });
  addGlobalFindings(report, [makeFinding('REF_UNKNOWN_SPEC', 'README.md', 5, 'unknown')]);

  const volatileKeys = new Set(['at', 'timestamp', 'time', 'host', 'hostname', 'user', 'cwd']);
  const stack = [JSON.parse(JSON.stringify(report))];
  while (stack.length > 0) {
    const value = stack.pop();
    if (Array.isArray(value)) {
      stack.push(...value);
      continue;
    }
    if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        assert.ok(!volatileKeys.has(key), `unexpected volatile key: ${key}`);
        stack.push(child);
      }
      continue;
    }
    if (typeof value === 'string') {
      assert.ok(!/^([A-Za-z]:[\\/]|\/)/.test(value), `absolute path leaked: ${value}`);
      assert.ok(!/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value), `timestamp leaked: ${value}`);
    }
  }
},
  "summary.specs counts only the validated specifications, without changing the JSON": () => {
  const report = createReport('0.1.0');
  addSpecResult(report, 'specs/live', [
    makeFinding('TASK_NO_TESTS', 'tasks.md', 1, 'no test line'),
  ], { status: 'grilled', tasks: 1, validated: true });
  addSpecResult(report, 'specs/draft', [], { status: 'draft', tasks: 2, validated: false });

  assert.equal(report.checked.length, 2);
  assert.equal(report.summary.specs, 1);
  assert.equal(report.checked[1].validated, false);
  assert.deepEqual(Object.keys(report.checked[1]), ['spec', 'status', 'findings']);
  assert.equal(JSON.stringify(report).includes('validated'), false);
},
});
