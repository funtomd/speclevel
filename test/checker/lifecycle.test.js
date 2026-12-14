import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { severityOf } from '../../src/findings.js';
import { parseTasks } from '../../src/markers.js';
import { createMemoryTree } from '../../src/tree.js';
import { discoverSpecs, readSpecFiles, specStatus } from '../../src/checker/discover.js';
import {
  LIFECYCLE_STATES,
  VERDICTS,
  SHA_PATTERN,
  DATE_PATTERN,
  stateOrdinal,
  isForward,
  checkLifecycle,
  checkAttestation,
} from '../../src/checker/lifecycle.js';

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so the real-intent lifecycle test skips with the missing path instead of failing the suite.
const LIVE_INTENT = (() => {
  try {
    return {
      text: readFileSync(new URL('../../specs/speclevel-mvp/intent.md', import.meta.url), 'utf8'),
      missing: null,
    };
  } catch {
    return { text: null, missing: 'the live specification is absent: specs/speclevel-mvp/intent.md' };
  }
})();

// `---` on line 1, one field per line from line 2, the closing `---` at the end
// of the block, then a body. A field's line is its position in `block` + 2.
function doc(...block) {
  return ['---', ...block, '---', '', '# Intent', ''].join('\n');
}

function codes(findings) {
  return findings.map((finding) => finding.code);
}

function lines(findings) {
  return findings.map((finding) => finding.line);
}

cases("stateOrdinal is the index of each state and null for anything else (+2)", {
  "stateOrdinal is the index of each state and null for anything else": () => {
  assert.deepEqual([...LIFECYCLE_STATES], [
    'draft',
    'grilled',
    'approved',
    'in-progress',
    'done',
    'shipped',
    'archived',
    'superseded',
  ]);
  assert.deepEqual(LIFECYCLE_STATES.map((state) => stateOrdinal(state)), [0, 1, 2, 3, 4, 5, 6, 7]);
  for (const value of ['Draft', 'draft ', 'finished', '', null, undefined, 3, {}]) {
    assert.equal(stateOrdinal(value), null, String(value));
  }
},
  "isForward is true only from a lower ordinal to a higher one": () => {
  for (let from = 0; from < LIFECYCLE_STATES.length; from += 1) {
    for (let to = 0; to < LIFECYCLE_STATES.length; to += 1) {
      const pair = `${LIFECYCLE_STATES[from]} -> ${LIFECYCLE_STATES[to]}`;
      assert.equal(isForward(LIFECYCLE_STATES[from], LIFECYCLE_STATES[to]), to > from, pair);
    }
  }
  assert.equal(isForward('draft', 'unknown'), false);
  assert.equal(isForward('unknown', 'shipped'), false);
  assert.equal(isForward(undefined, 'archived'), false);
},
  "the sha and date patterns are those of the contract": () => {
  assert.equal(SHA_PATTERN.test('0a1b2c3'), true);
  assert.equal(SHA_PATTERN.test('a'.repeat(40)), true);
  assert.equal(SHA_PATTERN.test('abc123'), false);
  assert.equal(SHA_PATTERN.test('A0B1C2D'), false);
  assert.equal(SHA_PATTERN.test('a'.repeat(41)), false);
  assert.equal(DATE_PATTERN.test('2026-12-06'), true);
  assert.equal(DATE_PATTERN.test('2026-1-6'), false);
  assert.equal(DATE_PATTERN.test('06.12.2026'), false);
},
});



// The source field is context, not a gate: present but empty is a placeholder at its own line, and
// absent - every specification written before the field existed - reports nothing.
cases("SOURCE_MISSING: an empty source field warns at its line, an absent one produces nothing (+2)", {
  "SOURCE_MISSING: an empty source field warns at its line, an absent one produces nothing": () => {
  const empty = doc('status: approved', 'source:', 'updated: 2026-12-06');
  assert.deepEqual(codes(checkLifecycle({ text: empty })), ['SOURCE_MISSING']);
  assert.equal(checkLifecycle({ text: empty })[0].line, 3);
  assert.equal(severityOf('SOURCE_MISSING'), 'warn');

  const filled = doc('status: approved', 'source: the list shows an empty state naming the filter', 'updated: 2026-12-06');
  assert.deepEqual(checkLifecycle({ text: filled }), []);

  const absent = doc('status: approved', 'updated: 2026-12-06');
  assert.deepEqual(checkLifecycle({ text: absent }), []);
},
  "a legal block has no findings": () => {
  const text = doc(
    'status: approved',
    'branch:',
    'started:',
    'shipped:',
    'updated: 2026-12-06',
    'verdict: APPROVED',
    'reviewed: 2026-12-06',
    'blockers: 0',
  );
  assert.deepEqual(checkLifecycle({ text, file: 'specs/x/intent.md' }), []);
},
  "a text without a closed block yields only LIFECYCLE_NO_FRONTMATTER at line 1": () => {
  for (const text of ['# Intent\n\nstatus: draft\n', '---\nstatus: draft\n', '', undefined, 42]) {
    const findings = checkLifecycle({ text });
    assert.deepEqual(codes(findings), ['LIFECYCLE_NO_FRONTMATTER'], String(text));
    assert.deepEqual(lines(findings), [1], String(text));
    assert.equal(findings[0].severity, 'critical');
    assert.equal(findings[0].file, 'intent.md');
  }
},
});



cases("an absent status is LIFECYCLE_UNKNOWN_STATUS at line null (+2)", {
  "an absent status is LIFECYCLE_UNKNOWN_STATUS at line null": () => {
  const findings = checkLifecycle({ text: doc('updated: 2026-12-06') });
  assert.deepEqual(codes(findings), ['LIFECYCLE_UNKNOWN_STATUS']);
  assert.equal(findings[0].line, null);
},
  "a status outside the eight states is LIFECYCLE_UNKNOWN_STATUS at its own line": () => {
  const findings = checkLifecycle({ text: doc('updated: 2026-12-06', 'status: finished') });
  assert.deepEqual(codes(findings), ['LIFECYCLE_UNKNOWN_STATUS']);
  assert.equal(findings[0].line, 3);
  assert.equal(findings[0].severity, 'critical');
},
  "in-progress without a branch is LIFECYCLE_NO_BRANCH at the branch line": () => {
  const empty = checkLifecycle({ text: doc('status: in-progress', 'branch:', 'updated: 2026-12-06') });
  assert.deepEqual(codes(empty), ['LIFECYCLE_NO_BRANCH']);
  assert.equal(empty[0].line, 3);

  const absent = checkLifecycle({ text: doc('status: in-progress', 'updated: 2026-12-06') });
  assert.deepEqual(codes(absent), ['LIFECYCLE_NO_BRANCH']);
  assert.equal(absent[0].line, null);
},
});



cases("a named branch satisfies in-progress and shipped (+2)", {
  "a named branch satisfies in-progress and shipped": () => {
  assert.deepEqual(
    checkLifecycle({ text: doc('status: in-progress', 'branch: work/x', 'updated: 2026-12-06') }),
    [],
  );
},
  "shipped without a commit sha is LIFECYCLE_NO_COMMIT": () => {
  const absent = checkLifecycle({
    text: doc('status: shipped', 'branch: main', 'updated: 2026-12-06'),
  });
  assert.deepEqual(codes(absent), ['LIFECYCLE_NO_COMMIT']);
  assert.equal(absent[0].line, null);

  const malformed = checkLifecycle({
    text: doc('status: shipped', 'branch: main', 'shipped: not-a-sha', 'updated: 2026-12-06'),
  });
  assert.deepEqual(codes(malformed), ['LIFECYCLE_NO_COMMIT']);
  assert.equal(malformed[0].line, 4);
  assert.equal(malformed[0].severity, 'critical');
},
  "shipped with a valid sha has no findings": () => {
  const text = doc('status: shipped', 'branch: main', 'shipped: 0a1b2c3', 'updated: 2026-12-06');
  assert.deepEqual(checkLifecycle({ text }), []);
},
});



cases("a done specification is a known state: no branch and no commit are demanded (+2)", {
  "a done specification is a known state: no branch and no commit are demanded": () => {
  const text = doc('status: done', 'updated: 2026-12-06', 'agreed_by: alex', 'agreed_at: 2026-12-06');
  assert.deepEqual(checkLifecycle({ text }), []);
},
  "a done specification carrying its attestation has no attestation finding": () => {
  const text = doc('status: done', 'updated: 2026-12-06', 'agreed_by: alex', 'agreed_at: 2026-12-06');
  assert.deepEqual(checkAttestation({ text }), []);
},
  "a done specification without the attestation is LIFECYCLE_NO_ATTESTATION at critical": () => {
  const findings = checkAttestation({ text: doc('status: done', 'updated: 2026-12-06') });
  assert.deepEqual(codes(findings), ['LIFECYCLE_NO_ATTESTATION']);
  assert.equal(findings[0].severity, 'critical');
},
});



cases("one LIFECYCLE_BAD_DATE per offending date field, each at its own line (+2)", {
  "one LIFECYCLE_BAD_DATE per offending date field, each at its own line": () => {
  const findings = checkLifecycle({
    text: doc('status: draft', 'started: 06-12-2026', 'updated: 06.12.2026', 'archived: yesterday'),
  });
  assert.deepEqual(codes(findings), [
    'LIFECYCLE_BAD_DATE',
    'LIFECYCLE_BAD_DATE',
    'LIFECYCLE_BAD_DATE',
  ]);
  assert.deepEqual(lines(findings), [3, 4, 5]);
  assert.match(findings[0].message, /started/);
  assert.match(findings[1].message, /updated/);
  assert.match(findings[2].message, /archived/);
  assert.equal(findings[0].severity, 'warn');
},
  "an absent updated is LIFECYCLE_BAD_DATE at line null": () => {
  const findings = checkLifecycle({ text: doc('status: draft') });
  assert.deepEqual(codes(findings), ['LIFECYCLE_BAD_DATE']);
  assert.equal(findings[0].line, null);
},
  "an empty optional date is unset, not malformed": () => {
  const text = doc('status: draft', 'started:', 'updated: 2026-12-06', 'archived:');
  assert.deepEqual(checkLifecycle({ text }), []);
},
});



cases("a verdict outside the closed vocabulary is LIFECYCLE_UNKNOWN_VERDICT at its line (+2)", {
  "a verdict outside the closed vocabulary is LIFECYCLE_UNKNOWN_VERDICT at its line": () => {
  const findings = checkLifecycle({
    text: doc('status: approved', 'updated: 2026-12-06', 'verdict: MAYBE'),
  });
  assert.deepEqual(codes(findings), ['LIFECYCLE_UNKNOWN_VERDICT']);
  assert.equal(findings[0].line, 4);
  assert.equal(findings[0].severity, 'critical');
  for (const verdict of VERDICTS) {
    const text = doc('status: approved', 'updated: 2026-12-06', `verdict: ${verdict}`);
    assert.deepEqual(checkLifecycle({ text }), [], verdict);
  }
},
  "a value that is not a non-negative integer is LIFECYCLE_BAD_BLOCKERS": () => {
  for (const value of ['-1', '1.5', 'three']) {
    const text = doc('status: approved', 'updated: 2026-12-06', `blockers: ${value}`);
    const findings = checkLifecycle({ text });
    assert.deepEqual(codes(findings), ['LIFECYCLE_BAD_BLOCKERS'], value);
    assert.equal(findings[0].line, 4);
  }
  for (const value of ['0', '14', '007']) {
    const text = doc('status: approved', 'updated: 2026-12-06', `blockers: ${value}`);
    assert.deepEqual(checkLifecycle({ text }), [], value);
  }
},
  "archived needs nothing beyond status, but a written sha is still checked": () => {
  const plain = doc('status: archived', 'updated: 2026-12-06', 'archived: 2026-12-06');
  assert.deepEqual(checkLifecycle({ text: plain }), []);

  const bad = checkLifecycle({
    text: doc('status: archived', 'updated: 2026-12-06', 'shipped: abc'),
  });
  assert.deepEqual(codes(bad), ['LIFECYCLE_NO_COMMIT']);
  assert.equal(bad[0].line, 4);

  const good = doc('status: archived', 'shipped: 0a1b2c3', 'updated: 2026-12-06');
  assert.deepEqual(checkLifecycle({ text: good }), []);
},
});



cases("superseded is the eighth state, after archived (+2)", {
  "superseded is the eighth state, after archived": () => {
  assert.equal(stateOrdinal('superseded'), 7);
  assert.equal(isForward('archived', 'superseded'), true);
  assert.equal(isForward('superseded', 'draft'), false);
},
  "superseded without superseded_by is LIFECYCLE_NO_SUPERSEDED_BY at the field line": () => {
  const file = 'specs/x/intent.md';
  const absent = checkLifecycle({ text: doc('status: superseded', 'updated: 2026-12-06'), file });
  assert.deepEqual(codes(absent), ['LIFECYCLE_NO_SUPERSEDED_BY']);
  assert.equal(absent[0].file, file);
  assert.equal(absent[0].line, null);
  assert.equal(absent[0].severity, 'critical');
  assert.match(absent[0].message, /superseded_by/);

  const empty = checkLifecycle({
    text: doc('status: superseded', 'updated: 2026-12-06', 'superseded_by:'),
    file,
  });
  assert.deepEqual(codes(empty), ['LIFECYCLE_NO_SUPERSEDED_BY']);
  assert.equal(empty[0].line, 4);
  assert.equal(empty[0].severity, 'critical');
},
  "superseded_by is resolved against specNames when they are provided": () => {
  const text = doc('status: superseded', 'updated: 2026-12-06', 'superseded_by: other');

  assert.deepEqual(checkLifecycle({ text, specNames: ['other'] }), []);
  // Without the list only presence can be checked.
  assert.deepEqual(checkLifecycle({ text }), []);

  const named = checkLifecycle({ text, specNames: ['different'] });
  assert.deepEqual(codes(named), ['LIFECYCLE_NO_SUPERSEDED_BY']);
  assert.equal(named[0].line, 4);
  assert.equal(named[0].severity, 'critical');
  assert.match(named[0].message, /other/);
},
});



cases("a superseded specification still has its dates checked (+2)", {
  "a superseded specification still has its dates checked": () => {
  const findings = checkLifecycle({
    text: doc('status: superseded', 'updated: 06.12.2026', 'superseded_by: other'),
    specNames: ['other'],
  });
  assert.deepEqual(codes(findings), ['LIFECYCLE_BAD_DATE']);
  assert.equal(findings[0].line, 3);
  assert.equal(findings[0].severity, 'warn');
},
  "a finding is reported at the 1-based line of its key inside the block": () => {
  const text = doc('updated: 2026-12-06', 'status: nope', 'reviewed: 2026-12-06', 'verdict: MAYBE');
  const findings = checkLifecycle({ text });
  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.line]),
    [
      ['LIFECYCLE_UNKNOWN_STATUS', 3],
      ['LIFECYCLE_UNKNOWN_VERDICT', 5],
    ],
  );
},
  "findings sort by line with the null line first, then by code": () => {
  const text = doc('status: nope', 'verdict: MAYBE');
  const findings = checkLifecycle({ text });
  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.line]),
    [
      ['LIFECYCLE_BAD_DATE', null],
      ['LIFECYCLE_UNKNOWN_STATUS', 2],
      ['LIFECYCLE_UNKNOWN_VERDICT', 3],
    ],
  );
},
});



cases("every finding takes its severity from the catalogue (+2)", {
  "every finding takes its severity from the catalogue": () => {
  const text = doc('status: nope', 'started: x', 'updated:', 'verdict: MAYBE', 'blockers: -1');
  const findings = checkLifecycle({ text });
  assert.equal(findings.length, 5);
  for (const finding of findings) {
    assert.equal(finding.severity, severityOf(finding.code));
  }
},
  "every task done while the status is still in-progress is LIFECYCLE_STATUS_DRIFT at warn, line null": () => {
  const text = doc('status: in-progress', 'branch: work/x', 'updated: 2026-12-06');
  const tasks = parseTasks(tasksText('x', 'x', 'x'));
  const findings = checkLifecycle({ text, file: 'specs/x/intent.md', tasks });

  assert.deepEqual(codes(findings), ['LIFECYCLE_STATUS_DRIFT']);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].file, 'specs/x/intent.md');
  assert.equal(findings[0].line, null);
  assert.equal(findings[0].message, 'every one of the 3 tasks is done while the status is in-progress');
},
  "a closed or not-yet-started status never drifts, even when every task is done": () => {
  const states = [
    ['draft', []],
    ['grilled', []],
    ['approved', []],
    ['done', ['agreed_by: alex', 'agreed_at: 2026-12-06']],
    ['shipped', ['branch: main', 'shipped: 0a1b2c3']],
  ];
  for (const [status, extra] of states) {
    const findings = checkLifecycle({
      text: doc(`status: ${status}`, ...extra, 'updated: 2026-12-06'),
      tasks: parseTasks(tasksText('x')),
    });
    assert.deepEqual(codes(findings), [], `${status} must not drift when every task is done`);
  }
},
});

// A `tasks.md` text with one task line per marker given, in order.
function tasksText(...markers) {
  return [
    '# Tasks: demo',
    '',
    ...markers.map((marker, index) => `- [${marker}] ${index + 1}. Task ${index + 1}`),
    '',
  ].join('\n');
}



cases("one open task suppresses the drift: ~ and a space both mean not done (+2)", {
  "one open task suppresses the drift: ~ and a space both mean not done": () => {
  const text = doc('status: in-progress', 'branch: work/x', 'updated: 2026-12-06');
  for (const markers of [['~'], [' '], ['x', '~'], ['x', ' '], ['x', ' ', 'x']]) {
    assert.deepEqual(checkLifecycle({ text, tasks: parseTasks(tasksText(...markers)) }), [], markers.join('|'));
  }
},
  "a manual task counts by its marker: open suppresses the drift, done does not": () => {
  const text = doc('status: in-progress', 'branch: work/x', 'updated: 2026-12-06');
  const open = parseTasks('# Tasks: demo\n\n- [ ] 1. [M] Update the changelog\n');
  assert.deepEqual(checkLifecycle({ text, tasks: open }), []);

  const done = parseTasks('# Tasks: demo\n\n- [x] 1. [M] Update the changelog\n');
  assert.deepEqual(codes(checkLifecycle({ text, tasks: done })), ['LIFECYCLE_STATUS_DRIFT']);
},
  "shipped, archived and superseded never drift, whatever the tasks say": () => {
  const tasks = parseTasks(tasksText('x', 'x'));
  const shipped = doc('status: shipped', 'branch: main', 'shipped: 0a1b2c3', 'updated: 2026-12-06');
  const archived = doc('status: archived', 'updated: 2026-12-06');
  const superseded = doc('status: superseded', 'superseded_by: other', 'updated: 2026-12-06');

  assert.deepEqual(checkLifecycle({ text: shipped, tasks }), []);
  assert.deepEqual(checkLifecycle({ text: archived, tasks }), []);
  assert.deepEqual(checkLifecycle({ text: superseded, tasks, specNames: ['other'] }), []);
},
});



cases("an empty or absent task set never drifts: vacuous truth is not drift (+2)", {
  "an empty or absent task set never drifts: vacuous truth is not drift": () => {
  const text = doc('status: grilled', 'updated: 2026-12-06');
  assert.deepEqual(checkLifecycle({ text }), []);
  assert.deepEqual(checkLifecycle({ text, tasks: null }), []);
  assert.deepEqual(checkLifecycle({ text, tasks: parseTasks('') }), []);
  assert.deepEqual(checkLifecycle({ text, tasks: parseTasks('# Tasks: demo\n\nNo tasks yet.\n') }), []);
},
  "an unknown status never drifts: the state itself is already a critical finding": () => {
  const findings = checkLifecycle({
    text: doc('status: finished', 'updated: 2026-12-06'),
    tasks: parseTasks(tasksText('x')),
  });
  assert.deepEqual(codes(findings), ['LIFECYCLE_UNKNOWN_STATUS']);
},
  "the drift sits beside the existing findings, it does not replace them": () => {
  const text = doc(
    'status: in-progress',
    'branch: work/x',
    'updated: 06.12.2026',
    'verdict: MAYBE',
    'blockers: -1',
  );
  const findings = checkLifecycle({ text, tasks: parseTasks(tasksText('x', 'x')) });
  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.line]),
    [
      ['LIFECYCLE_STATUS_DRIFT', null],
      ['LIFECYCLE_BAD_DATE', 4],
      ['LIFECYCLE_UNKNOWN_VERDICT', 5],
      ['LIFECYCLE_BAD_BLOCKERS', 6],
    ],
  );
},
});



test('the repository intent.md has no lifecycle finding', { skip: LIVE_INTENT.missing || false }, () => {
  const source = LIVE_INTENT.text;
  assert.deepEqual(checkLifecycle({ text: source, file: 'specs/speclevel-mvp/intent.md' }), []);
});

cases("the primary artifact of the lane carries the status it reports (+1)", {
  "the primary artifact of the lane carries the status it reports": () => {
  const tree = createMemoryTree({
    'specs/heavy/intent.md': '---\nstatus: approved\nupdated: 2026-12-06\n---\n\n# Intent\n',
    'specs/light/brief.md': '---\nstatus: in-progress\nbranch: work/light\nupdated: 2026-12-06\n---\n\n# Brief: demo\n',
  });

  const heavy = readSpecFiles(tree, 'specs/heavy');
  const light = readSpecFiles(tree, 'specs/light');
  assert.equal(specStatus(heavy), 'approved', 'a heavy specification reads the intent');
  assert.equal(specStatus(light), 'in-progress', 'a light specification reads the brief');

  const discovered = discoverSpecs(tree, 'specs');
  assert.equal(discovered.specs.find((spec) => spec.name === 'heavy').status, 'approved');
  assert.equal(discovered.specs.find((spec) => spec.name === 'light').status, 'in-progress');
},
  "a light brief reports its own name when the frontmatter block is missing": () => {
  const findings = checkLifecycle({ text: '# Brief: demo\n', file: 'brief.md' });
  assert.deepEqual(codes(findings), ['LIFECYCLE_NO_FRONTMATTER']);
  assert.equal(findings[0].file, 'brief.md');
  assert.equal(findings[0].message.startsWith('brief.md'), true);
},
});
