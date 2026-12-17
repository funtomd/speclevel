import { test } from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { laneTable, laneFacts, laneVerdict, planPathsOf } from '../src/lanes.js';

const CONTRACT = new URL('../specs/light-lane/contracts/lanes.md', import.meta.url);

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so the contract-table test skips with the missing path instead of failing the suite.
const CONTRACT_LIVE = (() => {
  try {
    return { text: readFileSync(CONTRACT, 'utf8'), missing: null };
  } catch {
    return {
      text: null,
      missing: 'the live specification is absent: specs/light-lane/contracts/lanes.md',
    };
  }
})();

// The first backticked column of the trigger table, in file order. The table is
// read inside its own section so the checker table's first column never leaks in.
function contractTriggerIds() {
  const text = CONTRACT_LIVE.text;
  const heading = '### The trigger table, as data';
  const start = text.indexOf(heading);
  assert.notEqual(start, -1, 'the contract holds the trigger-table section');
  const rest = text.slice(start + heading.length);
  const end = rest.indexOf('\n### ');
  const section = end === -1 ? rest : rest.slice(0, end);

  const ids = [];
  for (const line of section.split(/\r?\n/)) {
    const match = /^\|\s*`([a-z]+)`\s*\|/.exec(line);
    if (match) ids.push(match[1]);
  }
  return ids;
}

test('the trigger table matches the contract table, row for row', { skip: CONTRACT_LIVE.missing || false }, () => {
  const ids = contractTriggerIds();
  assert.ok(ids.length > 0, 'the contract trigger table was parsed');
  assert.equal(new Set(ids).size, ids.length, 'contract trigger ids are unique');

  const table = laneTable();
  assert.deepEqual(table.triggers.map((row) => row.id), ids);

  const declared = table.triggers.map((row) => row.id);
  assert.equal(new Set(declared).size, declared.length, 'shipped trigger ids are unique');
});

cases("the table carries the breadth limit and one pattern list per matching row (+2)", {
  "the table carries the breadth limit and one pattern list per matching row": () => {
  const table = laneTable();
  assert.equal(table.breadthLimit, 5);

  const byId = new Map(table.triggers.map((row) => [row.id, row]));
  for (const id of ['money', 'auth', 'migration', 'deletion']) {
    const row = byId.get(id);
    assert.ok(row, `${id} is in the table`);
    assert.ok(Array.isArray(row.patterns), `${id} carries a pattern list`);
    assert.ok(row.patterns.length > 0, `${id} carries a non-empty pattern list`);
    assert.ok(row.patterns.every((pattern) => typeof pattern === 'string'), `${id} patterns are strings`);
  }

  for (const id of ['contract', 'breadth']) {
    const row = byId.get(id);
    assert.ok(row, `${id} is in the table`);
    assert.equal(row.patterns, undefined, `${id} carries no pattern list`);
  }
},
  "heavy with no fact says nothing about its lane": () => {
  const result = laneVerdict('heavy', laneFacts());
  assert.equal(result.declared, 'heavy');
  assert.equal(result.verdict, 'heavy');
  assert.equal(result.understated, false);
  assert.deepEqual(result.triggers, []);
},
  "light with no fact is light": () => {
  const result = laneVerdict('light', laneFacts());
  assert.equal(result.verdict, 'light');
  assert.equal(result.understated, false);
  assert.deepEqual(result.triggers, []);
},
});



cases("light beside one contract file is heavy and understated (+2)", {
  "light beside one contract file is heavy and understated": () => {
  const result = laneVerdict('light', laneFacts({ contracts: 1 }));
  assert.equal(result.verdict, 'heavy');
  assert.equal(result.understated, true);
  assert.deepEqual(result.triggers, [
    { id: 'contract', fact: 'contracts/ (1 file)', source: 'spec' },
  ]);
},
  "heavy beside the same fired trigger is never understated": () => {
  const result = laneVerdict('heavy', laneFacts({ contracts: 2 }));
  assert.equal(result.verdict, 'heavy');
  assert.equal(result.understated, false);
  assert.deepEqual(result.triggers, [
    { id: 'contract', fact: 'contracts/ (2 files)', source: 'spec' },
  ]);
},
  "an unknown declaration behaves as heavy and never throws": () => {
  for (const declared of [null, undefined, 'lite', '', 'Light']) {
    const result = laneVerdict(declared, laneFacts());
    assert.equal(result.verdict, 'heavy');
    assert.equal(result.understated, false);
    assert.deepEqual(result.triggers, []);
  }
},
});



cases("six paths fire breadth and five do not (+2)", {
  "six paths fire breadth and five do not": () => {
  const five = laneFacts({ evidence: { paths: ['a', 'b', 'c', 'd', 'e'] } });
  const calm = laneVerdict('light', five);
  assert.equal(calm.verdict, 'light');
  assert.deepEqual(calm.triggers, []);

  const six = laneFacts({ evidence: { paths: ['a', 'b', 'c', 'd', 'e', 'f'] } });
  const raised = laneVerdict('light', six);
  assert.equal(raised.verdict, 'heavy');
  assert.equal(raised.understated, true);
  assert.deepEqual(raised.triggers, [{ id: 'breadth', fact: '6 paths', source: 'evidence' }]);
},
  "the same declaration after the trigger is gone is light again": () => {
  const raised = laneVerdict('light', laneFacts({ evidence: { paths: ['src/billing/total.js'] } }));
  assert.equal(raised.verdict, 'heavy');
  assert.deepEqual(raised.triggers.map((trigger) => trigger.id), ['money']);

  const calm = laneVerdict('light', laneFacts({ evidence: { paths: ['src/link.js'] } }));
  assert.equal(calm.verdict, 'light');
  assert.equal(calm.understated, false);
  assert.deepEqual(calm.triggers, []);
},
  "a money path from evidence reports its evidence source": () => {
  const result = laneVerdict('light', laneFacts({ evidence: { paths: ['src/billing/total.js'] } }));
  assert.deepEqual(result.triggers, [
    { id: 'money', fact: 'src/billing/total.js', source: 'evidence' },
  ]);
},
});



cases("the same path measured by the diff is attributed to the diff (+2)", {
  "the same path measured by the diff is attributed to the diff": () => {
  const facts = laneFacts({
    evidence: { paths: ['src/billing/total.js'] },
    diff: { paths: ['src/billing/total.js'] },
  });
  assert.deepEqual(facts.paths, ['src/billing/total.js']);
  assert.equal(facts.sources.paths['src/billing/total.js'], 'diff');

  const result = laneVerdict('light', facts);
  assert.deepEqual(result.triggers, [
    { id: 'money', fact: 'src/billing/total.js', source: 'diff' },
  ]);
},
  "a word match reports the specification source and matches a prefix": () => {
  const money = laneVerdict('light', laneFacts({ words: ['payment'] }));
  assert.deepEqual(money.triggers, [{ id: 'money', fact: 'payment', source: 'spec' }]);

  const auth = laneVerdict('light', laneFacts({ words: ['permissions'] }));
  assert.deepEqual(auth.triggers, [{ id: 'auth', fact: 'permissions', source: 'spec' }]);
},
  "a deletion from the diff reports the diff source": () => {
  const result = laneVerdict('light', laneFacts({ diff: { deletions: ['src/old.js'] } }));
  assert.equal(result.verdict, 'heavy');
  assert.deepEqual(result.triggers, [
    { id: 'deletion', fact: 'src/old.js', source: 'diff' },
  ]);
},
});



cases("the deletion path rule reads a remove-action path as a name while a strong verb fires (+2)", {
  "a remove-action path stays light and a delete path fires": () => {
    const refactor = laneVerdict('light', laneFacts({ evidence: { paths: ['src/remove-action.js'] } }));
    assert.equal(refactor.verdict, 'light');
    assert.deepEqual(refactor.triggers, []);

    const deletion = laneVerdict('light', laneFacts({ evidence: { paths: ['src/delete-account.js'] } }));
    assert.equal(deletion.verdict, 'heavy');
    assert.deepEqual(deletion.triggers, [
      { id: 'deletion', fact: 'src/delete-account.js', source: 'evidence' },
    ]);
  },
  "a delete-action path stays light while a delete-item path fires": () => {
    const refactor = laneVerdict('light', laneFacts({ evidence: { paths: ['src/delete-action.js'] } }));
    assert.equal(refactor.verdict, 'light');
    assert.deepEqual(refactor.triggers, []);

    const deletion = laneVerdict('light', laneFacts({ evidence: { paths: ['src/delete-item.js'] } }));
    assert.equal(deletion.verdict, 'heavy');
    assert.deepEqual(deletion.triggers, [
      { id: 'deletion', fact: 'src/delete-item.js', source: 'evidence' },
    ]);
  },
  "a bare remove word fires only when a data object is measured beside it": () => {
    const bare = laneVerdict('light', laneFacts({ words: ['remove', 'action'] }));
    assert.equal(bare.verdict, 'light');
    assert.deepEqual(bare.triggers, []);

    const data = laneVerdict('light', laneFacts({ words: ['remove', 'tasks'] }));
    assert.equal(data.verdict, 'heavy');
    assert.deepEqual(data.triggers, [{ id: 'deletion', fact: 'remove', source: 'spec' }]);
  },
  "a diff deletion fires beside refactor words": () => {
    const result = laneVerdict('light', laneFacts({
      diff: { deletions: ['src/old.js'] },
    }));
    assert.equal(result.verdict, 'heavy');
    assert.deepEqual(result.triggers, [
      { id: 'deletion', fact: 'src/old.js', source: 'diff' },
    ]);
  },
});

cases("the declared write set is a plan fact: six paths fire breadth before any evidence exists (+2)", {
  "the declared write set is a plan fact: six paths fire breadth before any evidence exists": () => {
  const plan = laneFacts({ plan: { paths: ['src/a.js', 'src/b.js', 'src/c.js', 'src/d.js', 'src/e.js', 'src/f.js'] } });
  assert.deepEqual(plan.measured, ['plan']);
  const verdict = laneVerdict('light', plan);
  assert.equal(verdict.understated, true);
  assert.deepEqual(verdict.triggers, [{ id: 'breadth', fact: '6 paths', source: 'plan' }]);

  const five = laneVerdict('light', laneFacts({ plan: { paths: ['a', 'b', 'c', 'd', 'e'] } }));
  assert.equal(five.understated, false);
},
  "evidence and diff override the plan as the path source": () => {
  const facts = laneFacts({
    plan: { paths: ['src/a.js', 'src/b.js'] },
    evidence: { paths: ['src/a.js'] },
    diff: { paths: ['src/b.js'] },
  });
  assert.equal(facts.sources.paths['src/a.js'], 'evidence');
  assert.equal(facts.sources.paths['src/b.js'], 'diff');
  assert.deepEqual(facts.measured, ['diff', 'evidence', 'plan']);
},
  "planPathsOf reads Files, Outputs and Modifies, deduplicates and skips Inputs": () => {
  const text = [
    '- [ ] 1. One task',
    '  - Files: `src/a.js`',
    '  - Outputs: `src/a.js`, `src/b.js`',
    '  - Inputs: `test/fixture.js`',
    '  - Modifies: `src/c.js`',
    '',
  ].join('\n');
  assert.deepEqual(planPathsOf(text), ['src/a.js', 'src/b.js', 'src/c.js']);
  assert.equal(planPathsOf(''), null);
  assert.equal(planPathsOf(undefined), null);
},
});

cases("an unmeasured source is null, absent from measured, and fires nothing (+2)", {
  "an unmeasured source is null, absent from measured, and fires nothing": () => {
  const facts = laneFacts();
  assert.equal(facts.contracts, null);
  assert.equal(facts.words, null);
  assert.equal(facts.paths, null);
  assert.equal(facts.deletions, null);
  assert.deepEqual(facts.measured, []);
  assert.deepEqual(facts.sources.paths, {});
  assert.deepEqual(facts.sources.deletions, {});

  assert.deepEqual(laneVerdict('light', facts).triggers, []);
  assert.deepEqual(laneVerdict('heavy', facts).triggers, []);
},
  "a measured zero is a fact but the contract row does not fire": () => {
  const facts = laneFacts({ contracts: 0 });
  assert.equal(facts.contracts, 0);
  assert.deepEqual(facts.measured, ['spec']);
  assert.deepEqual(laneVerdict('light', facts).triggers, []);
},
  "laneFacts collapses duplicates, sorts and normalises backslashes": () => {
  const facts = laneFacts({
    evidence: { paths: ['src\\b.js', 'src/a.js', 'src/b.js'] },
    diff: { paths: ['src/a.js'] },
  });

  assert.deepEqual(facts.paths, ['src/a.js', 'src/b.js']);
  assert.deepEqual(facts.sources.paths, { 'src/a.js': 'diff', 'src/b.js': 'evidence' });
  assert.deepEqual(facts.measured, ['diff', 'evidence']);
  assert.deepEqual(facts.deletions, []);

  const deleted = laneFacts({ diff: { deletions: ['b\\old.js', 'a/old.js', 'a/old.js'] } });
  assert.deepEqual(deleted.deletions, ['a/old.js', 'b/old.js']);
  assert.deepEqual(deleted.sources.deletions, { 'a/old.js': 'diff', 'b/old.js': 'diff' });
},
});
