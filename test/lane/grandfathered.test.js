// The grandfather data of the light lane's plan rule (contracts/lanes.md, "The grandfather row").
//
// Two units were written before "a light specification carries tasks.md" and cannot gain a plan
// retroactively, so a shipped data file excuses them. The file is only trustworthy while its own
// rows are true: each names a directory that exists, a `started` date not later than the cut-off,
// and a unit that carries no plan. A row that fails any of these is a dead row, and this test
// refuses it rather than letting the exemption outlive its unit.

import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkTree } from '../../src/checker/index.js';
import { grandfatherTable, isGrandfathered } from '../../src/lane/grandfathered.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SPECS = path.join(ROOT, 'specs');

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so the rows are checked against the directory only where it exists.
const SPECS_LIVE = existsSync(SPECS) && statSync(SPECS).isDirectory();

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function frontmatterValue(file, key) {
  const text = readFileSync(file, 'utf8');
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (match === null) {
    return null;
  }
  for (const line of match[1].split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon !== -1 && line.slice(0, colon).trim() === key) {
      return line.slice(colon + 1).trim();
    }
  }
  return null;
}

cases("the grandfather table states one cut-off and one row per unit, with exactly three keys (+2)", {
  "the grandfather table states one cut-off and one row per unit, with exactly three keys": () => {
  const table = grandfatherTable();
  assert.match(table.since, ISO, 'the table states an ISO cut-off date');
  assert.ok(Array.isArray(table.units) && table.units.length > 0, 'the table holds rows');

  const units = table.units.map((row) => row.unit);
  assert.equal(new Set(units).size, units.length, 'the rows name unique units');
  for (const row of table.units) {
    assert.deepEqual(Object.keys(row).sort(), ['reason', 'started', 'unit']);
    assert.match(row.started, ISO, `${row.unit} has an ISO started date`);
    assert.ok(row.reason.trim() !== '', `${row.unit} names its reason`);
    assert.ok(row.started <= table.since, `${row.unit} started no later than the cut-off`);
  }
},
  "a unit named in the table is exempt from TASKS_MISSING while its own start is in time": () => {
  const [row] = grandfatherTable().units;
  assert.equal(isGrandfathered({ unit: row.unit, started: row.started }), true);
},
  "a unit whose own start is absent is not exempt": () => {
  const [row] = grandfatherTable().units;
  assert.equal(isGrandfathered({ unit: row.unit, started: null }), false);
  assert.equal(isGrandfathered({ unit: row.unit }), false);
},
});

test("every row is live: the directory exists, the unit has no plan, and its own start agrees (+1)", {
  skip: SPECS_LIVE ? false : 'the live specification tree is absent',
}, async () => {
  // every row is live: the directory exists, the unit has no plan, and its own start agrees
  await (() => {
  const table = grandfatherTable();
  for (const row of table.units) {
    const dir = path.join(SPECS, row.unit);
    assert.ok(existsSync(dir), `${row.unit} exists under specs/`);
    assert.equal(
      existsSync(path.join(dir, 'tasks.md')),
      false,
      `${row.unit} carries no plan, so the row still earns its place`,
    );
    const started = frontmatterValue(path.join(dir, 'brief.md'), 'started');
    assert.equal(typeof started, 'string', `${row.unit} carries a readable started value`);
    assert.match(started, ISO, `${row.unit} has an ISO started value`);
    assert.ok(started <= table.since, `${row.unit} is not later than the cut-off`);
  }
})();
  // both grandfathered units report no finding at all
  await (() => {
  for (const row of grandfatherTable().units) {
    const { report } = checkTree({
      rootDir: ROOT,
      specsDir: 'specs',
      options: { target: `specs/${row.unit}` },
    });
    const entry = report.checked.find((candidate) => candidate.spec === `specs/${row.unit}`);
    assert.ok(entry, `${row.unit} appears in checked[]`);
    assert.deepEqual(entry.findings, [], `${row.unit} reports no finding: ${JSON.stringify(entry.findings)}`);
  }
})();
});



cases("a unit whose own start cannot be parsed is not exempt (+2)", {
  "a unit whose own start cannot be parsed is not exempt": () => {
  const [row] = grandfatherTable().units;
  for (const started of ['not-a-date', '2026-13-01', '08.12.2026', '']) {
    assert.equal(isGrandfathered({ unit: row.unit, started }), false, `"${started}" is not a date`);
  }
},
  "a unit whose own start is later than the cut-off is not exempt": () => {
  const [row] = grandfatherTable().units;
  assert.equal(isGrandfathered({ unit: row.unit, started: '2026-12-09' }), false);
},
  "a row stops excusing a unit that gains a plan, and an unnamed unit is never exempt": () => {
  const [row] = grandfatherTable().units;
  assert.equal(isGrandfathered({ unit: row.unit, started: row.started, hasTasks: true }), false);
  assert.equal(isGrandfathered({ unit: 'a-unit-written-today', started: '2026-12-08' }), false);
},
});
