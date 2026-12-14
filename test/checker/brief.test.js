import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';

import { briefWords, checkBrief, parseBrief, wordsOf } from '../../src/checker/brief.js';
import { checkKind } from '../../src/checker/kind.js';
import { laneFacts, laneVerdict } from '../../src/lanes.js';

const CLEAN = `---
kind: light
type: change
status: grilled
branch:
started:
shipped:
updated: 2026-12-07
verdict:
reviewed:
blockers:
---

# Brief: keep the query string across a redirect

State: open

## Behaviour

A request to a moved page keeps its query string.

## Acceptance

1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry the
   same query string (check: \`test/link.test.js\`).
2. WHEN the target page already carries the parameter THEN THE REDIRECT SHALL keep the request
   value once (check: \`test/link.test.js\`).

| operation | empty | exhausted | position | repeat | interleave | failure |
| --- | --- | --- | --- | --- | --- | --- |
| move() | n/a | n/a | n/a | n/a | n/a | n/a |

## Out of Scope

- Redirects between hosts.
- The status code of the redirect.

## Verification

\`\`\`bash
npm test
node bin/speclevel.js check specs --fail-on=critical
\`\`\`
`;

const BUG = `${CLEAN.replace('type: change', 'type: bug')}## Diagnosis

- Command: \`npm test -- test/link.test.js\`
- Exit: 1
- Observed: \`not ok 1 - a redirect keeps the query string\`
`;

const NO_AC = CLEAN.replace(
  /1\. WHEN[\s\S]*?value once \(check: `test\/link\.test\.js`\)\.\n/,
  'Nothing is numbered here.\n',
);

function outline(findings) {
  return findings.map((finding) => [finding.code, finding.line]);
}

function lineOf(text, needle) {
  const index = text.split('\n').findIndex((line) => line.includes(needle));
  assert.notEqual(index, -1, `fixture line "${needle}" is absent`);
  return index + 1;
}

function mutate(text, from, to) {
  const next = text.replace(from, to);
  assert.notEqual(next, text, `fixture replacement "${String(from)}" did not apply`);
  return next;
}

cases("a clean brief yields no finding and a fully populated model (+2)", {
  "a clean brief yields no finding and a fully populated model": () => {
  const { model, findings } = parseBrief(CLEAN);

  assert.deepEqual(findings, []);
  assert.deepEqual(model, {
    file: 'brief.md',
    kind: 'light',
    type: 'change',
    lifecycle: {
      status: 'grilled',
      branch: null,
      started: null,
      shipped: null,
      updated: '2026-12-07',
      verdict: null,
      reviewed: null,
      blockers: null,
    },
    state: 'open',
    owner: null,
    title: 'keep the query string across a redirect',
    acceptance: [
      {
        id: '1',
        text: 'WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry the same query string.',
        check: 'test/link.test.js',
      },
      {
        id: '2',
        text: 'WHEN the target page already carries the parameter THEN THE REDIRECT SHALL keep the request value once.',
        check: 'test/link.test.js',
      },
    ],
    sections: {
      behaviour: 'A request to a moved page keeps its query string.',
      outOfScope: ['Redirects between hosts.', 'The status code of the redirect.'],
      verification: ['npm test', 'node bin/speclevel.js check specs --fail-on=critical'],
    },
    diagnosis: null,
  });
  assert.deepEqual(checkBrief({ text: CLEAN }), []);
},
  "BRIEF_MISSING: null, empty and whitespace-only text, at no line": () => {
  for (const text of [undefined, null, '', '  \n\n']) {
    const { model, findings } = parseBrief(text);
    assert.deepEqual(outline(findings), [['BRIEF_MISSING', null]]);
    assert.equal(findings[0].severity, 'critical');
    assert.equal(model.title, null);
    assert.deepEqual(model.acceptance, []);
    assert.equal(model.type, 'change');
  }
},
  "BRIEF_NO_TITLE: the body does not open with \"# Brief:\"": () => {
  const text = mutate(
    CLEAN,
    '# Brief: keep the query string across a redirect',
    '# Keep the query string across a redirect',
  );
  const { model, findings } = parseBrief(text);

  assert.deepEqual(outline(findings), [['BRIEF_NO_TITLE', null]]);
  assert.equal(findings[0].severity, 'critical');
  assert.equal(model.title, null);
},
});



cases("BRIEF_NO_STATE: an absent line, or a value outside the closed vocabulary (+2)", {
  "BRIEF_NO_STATE: an absent line, or a value outside the closed vocabulary": () => {
  const absent = CLEAN.replace('State: open\n', '');
  assert.deepEqual(outline(checkBrief({ text: absent })), [['BRIEF_NO_STATE', null]]);

  const unknown = mutate(CLEAN, 'State: open', 'State: pending');
  const findings = checkBrief({ text: unknown });
  assert.deepEqual(outline(findings), [['BRIEF_NO_STATE', lineOf(unknown, 'State: pending')]]);
  assert.match(findings[0].message, /pending/);
  assert.equal(parseBrief(unknown).model.state, 'pending');
},
  "BRIEF_MISSING_SECTION: an absent heading at no line, an empty one at its heading": () => {
  const absent = mutate(CLEAN, '## Out of Scope', '## Boundaries');
  const missing = checkBrief({ text: absent });
  assert.deepEqual(outline(missing), [['BRIEF_MISSING_SECTION', null]]);
  assert.match(missing[0].message, /Out of Scope/);

  const empty = CLEAN.replace('A request to a moved page keeps its query string.\n', '');
  const findings = checkBrief({ text: empty });
  assert.deepEqual(outline(findings), [['BRIEF_MISSING_SECTION', lineOf(CLEAN, '## Behaviour')]]);
  assert.match(findings[0].message, /Behaviour/);
},
  "BRIEF_NO_AC: the acceptance section holds no numbered item": () => {
  const findings = checkBrief({ text: NO_AC });

  assert.deepEqual(outline(findings), [['BRIEF_NO_AC', lineOf(CLEAN, '## Acceptance')]]);
  assert.equal(findings[0].severity, 'critical');
  assert.deepEqual(parseBrief(NO_AC).model.acceptance, []);
},
});



cases("BRIEF_AC_UNTESTABLE: an item with no \"(check: ...)\" reference, at its line (+2)", {
  "BRIEF_AC_UNTESTABLE: an item with no \"(check: ...)\" reference, at its line": () => {
  const text = mutate(CLEAN, 'same query string (check: `test/link.test.js`).', 'same query string.');
  const findings = checkBrief({ text });
  const { model } = parseBrief(text);

  assert.deepEqual(outline(findings), [['BRIEF_AC_UNTESTABLE', lineOf(CLEAN, '1. WHEN a request')]]);
  assert.equal(findings[0].severity, 'critical');
  assert.equal(model.acceptance[0].check, null);
  assert.equal(model.acceptance[1].check, 'test/link.test.js');
},
  "BRIEF_TYPE_UNKNOWN: a type outside change and bug, at its frontmatter line": () => {
  const text = mutate(CLEAN, 'type: change', 'type: chore');
  const findings = checkBrief({ text });

  assert.deepEqual(outline(findings), [['BRIEF_TYPE_UNKNOWN', lineOf(CLEAN, 'type: change')]]);
  assert.equal(parseBrief(text).model.type, 'chore');

  const absent = CLEAN.replace('type: change\n', '');
  assert.deepEqual(checkBrief({ text: absent }), []);
  assert.equal(parseBrief(absent).model.type, 'change');
},
  "BRIEF_STATE_MISMATCH: each resting state pairs with its lifecycle statuses": () => {
  const claimed = mutate(CLEAN, 'State: open', 'State: claimed <!-- owner: agent-3 -->');
  const done = mutate(CLEAN, 'State: open', 'State: done');
  const stateLine = lineOf(CLEAN, 'State: open');

  const warn = checkBrief({ text: claimed, status: 'grilled' });
  assert.deepEqual(outline(warn), [['BRIEF_STATE_MISMATCH', stateLine]]);
  assert.equal(warn[0].severity, 'warn');
  assert.equal(warn[0].message, 'state "claimed" but the specification is "grilled", not in-progress');
  assert.equal(parseBrief(claimed).model.owner, 'agent-3');

  // The pairs a correct lifecycle rests in: open through draft, grilled, approved and in-progress;
  // claimed while in-progress; done once the status reached done or shipped.
  assert.deepEqual(checkBrief({ text: CLEAN, status: 'draft' }), []);
  assert.deepEqual(checkBrief({ text: CLEAN, status: 'grilled' }), []);
  assert.deepEqual(checkBrief({ text: CLEAN, status: 'approved' }), []);
  assert.deepEqual(checkBrief({ text: CLEAN, status: 'in-progress' }), [], 'open before the first claim');
  assert.deepEqual(checkBrief({ text: claimed, status: 'in-progress' }), []);
  assert.deepEqual(checkBrief({ text: done, status: 'done' }), []);
  assert.deepEqual(checkBrief({ text: done, status: 'shipped' }), []);

  // A state that truly disagrees still reports the mismatch.
  assert.equal(
    checkBrief({ text: done, status: 'in-progress' })[0].message,
    'state "done" but the specification is "in-progress", not done or shipped',
  );
  assert.deepEqual(
    outline(checkBrief({ text: claimed, status: 'done' })),
    [['BRIEF_STATE_MISMATCH', stateLine]],
  );
  assert.deepEqual(
    outline(checkBrief({ text: CLEAN, status: 'done' })),
    [['BRIEF_STATE_MISMATCH', stateLine]],
  );
  assert.deepEqual(
    outline(checkBrief({ text: CLEAN, status: 'shipped' })),
    [['BRIEF_STATE_MISMATCH', stateLine]],
  );
  assert.deepEqual(checkBrief({ text: claimed, status: null }), []);
  // A terminal status keeps whatever state the brief carried.
  assert.deepEqual(checkBrief({ text: done, status: 'archived' }), []);
  assert.deepEqual(checkBrief({ text: CLEAN, status: 'archived' }), []);
},
});



cases("a bug brief with a failing command, its exit and its output is clean (+2)", {
  "a bug brief with a failing command, its exit and its output is clean": () => {
  const { model, findings } = parseBrief(BUG);

  assert.deepEqual(findings, []);
  assert.deepEqual(model.diagnosis, {
    command: 'npm test -- test/link.test.js',
    exit: 1,
    observed: 'not ok 1 - a redirect keeps the query string',
  });
},
  "BRIEF_DIAGNOSIS_MISSING: a bug with no block, or a block with no command": () => {
  const noBlock = mutate(CLEAN, 'type: change', 'type: bug');
  assert.deepEqual(outline(checkBrief({ text: noBlock })), [['BRIEF_DIAGNOSIS_MISSING', null]]);

  const noCommand = BUG.replace('- Command: `npm test -- test/link.test.js`\n', '');
  const findings = checkBrief({ text: noCommand });
  assert.deepEqual(outline(findings), [['BRIEF_DIAGNOSIS_MISSING', lineOf(noCommand, '## Diagnosis')]]);
  assert.equal(findings[0].severity, 'critical');
},
  "BRIEF_DIAGNOSIS_PASSES: a recorded exit of 0, at the Exit line": () => {
  const text = mutate(BUG, '- Exit: 1', '- Exit: 0');
  const findings = checkBrief({ text });

  assert.deepEqual(outline(findings), [['BRIEF_DIAGNOSIS_PASSES', lineOf(text, '- Exit: 0')]]);
  assert.equal(findings[0].severity, 'critical');
  assert.equal(parseBrief(text).model.diagnosis.exit, 0);
},
});



cases("BRIEF_DIAGNOSIS_NO_OUTPUT: no Observed line, a warning at the heading (+2)", {
  "BRIEF_DIAGNOSIS_NO_OUTPUT: no Observed line, a warning at the heading": () => {
  const text = BUG.replace('- Observed: `not ok 1 - a redirect keeps the query string`\n', '');
  const findings = checkBrief({ text });

  assert.deepEqual(outline(findings), [['BRIEF_DIAGNOSIS_NO_OUTPUT', lineOf(text, '## Diagnosis')]]);
  assert.equal(findings[0].severity, 'warn');
},
  "a malformed file reports every defect in one parse and keeps a partial model": () => {
  const text = `---
kind: light
type: change
status: grilled
---

# Brief: broken

## Behaviour

Something happens.

## Acceptance

Nothing is numbered here.
`;
  const { model, findings } = parseBrief(text);

  assert.deepEqual(outline(findings), [
    ['BRIEF_NO_STATE', null],
    ['BRIEF_MISSING_SECTION', null],
    ['BRIEF_MISSING_SECTION', null],
    ['BRIEF_NO_AC', lineOf(text, '## Acceptance')],
  ]);
  assert.match(findings[1].message, /Out of Scope/);
  assert.match(findings[2].message, /Verification/);
  assert.equal(model.title, 'broken');
  assert.equal(model.sections.behaviour, 'Something happens.');
  assert.deepEqual(model.acceptance, []);
  assert.deepEqual(model.sections.outOfScope, []);
  assert.deepEqual(model.sections.verification, []);
},
  "the file option names the file in the model and in every finding": () => {
  const text = mutate(CLEAN, 'State: open', 'State: pending');
  const { model, findings } = parseBrief(text, { file: 'specs/demo/brief.md' });

  assert.equal(model.file, 'specs/demo/brief.md');
  assert.equal(findings[0].file, 'specs/demo/brief.md');
},
});



// The no-questions line and the plan-derived state: the light lane's second way to record its
// grilling, and the state line as the summary of the plan rather than the lifecycle.

const NO_QUESTIONS = 'Questions: none \u2014 the change is two lines of a command and the owner\u2019s table settled both.';

function withQuestions(text, line = NO_QUESTIONS) {
  const next = text.replace('State: open\n', `State: open\n${line}\n`);
  assert.notEqual(next, text, 'the fixture carries the state line');
  return next;
}

cases("GRILL_MISSING: neither grill.md nor the no-questions line, at the state line (+2)", {
  "GRILL_MISSING: neither grill.md nor the no-questions line, at the state line": () => {
  const findings = checkBrief({ text: CLEAN, grill: false });

  assert.deepEqual(outline(findings), [['GRILL_MISSING', lineOf(CLEAN, 'State: open')]]);
  assert.equal(findings[0].severity, 'critical');
  assert.match(findings[0].message, /grill\.md/);
  assert.match(findings[0].message, /Questions: none/);
},
  "the no-questions line satisfies the rule even without grill.md": () => {
  assert.deepEqual(checkBrief({ text: withQuestions(CLEAN), grill: false }), []);
},
  "grill.md alone satisfies the rule, with or without the line": () => {
  assert.deepEqual(checkBrief({ text: CLEAN, grill: true }), []);
  assert.deepEqual(checkBrief({ text: withQuestions(CLEAN), grill: true }), []);
},
});



cases("the no-questions line is positional, case-sensitive, em-dashed and stopped (+1)", {
  "the no-questions line is positional, case-sensitive, em-dashed and stopped": () => {
  const at = lineOf(CLEAN, 'State: open');
  const spellings = [
    'Questions: none - one command, one branch, nothing to ask.',
    'Questions: None \u2014 one command, one branch, nothing to ask.',
    'Questions: none \u2014',
    'Questions: none \u2014 a reason with no full stop',
  ];

  for (const line of spellings) {
    const findings = checkBrief({ text: withQuestions(CLEAN, line), grill: false });
    assert.deepEqual(outline(findings), [['GRILL_MISSING', at]], line);
  }

  // A blank line between the state line and a correct line is not the form either.
  const detached = CLEAN.replace('State: open\n', `State: open\n\n${NO_QUESTIONS}\n`);
  assert.deepEqual(outline(checkBrief({ text: detached, grill: false })), [['GRILL_MISSING', at]]);
},
  "a written state that disagrees with the plan is BRIEF_STATE_MISMATCH at warn": () => {
  const stateLine = lineOf(CLEAN, 'State: open');

  const findings = checkBrief({ text: CLEAN, planState: 'claimed' });
  assert.deepEqual(outline(findings), [['BRIEF_STATE_MISMATCH', stateLine]]);
  assert.equal(findings[0].severity, 'warn');

  assert.deepEqual(checkBrief({ text: CLEAN, planState: 'open' }), []);
  assert.deepEqual(checkBrief({ text: CLEAN }), [], 'no measured plan judges nothing');
},
});

cases("word facts strip code and require a data object beside a deletion word (+2)", {
  "word facts strip code and require a data object beside a deletion word": () => {
  const refactor = wordsOf('Remove the `remove()` method, same API unchanged.');
  assert.equal(refactor.includes('remove'), false, 'the refactor does not produce a deletion word');
  assert.equal(refactor.includes('unchanged'), true, 'ordinary words stay');

  assert.equal(wordsOf('Remove the remove() method.').includes('remove'), false);
  assert.equal(wordsOf('Rename clearCompleted to completeItem.').includes('clearcompleted'), false);
  assert.equal(wordsOf('Remove the method.').includes('remove'), false, 'no data object in the clause');

  assert.equal(wordsOf('Delete the item record.').includes('delete'), true);
  assert.equal(wordsOf('Wipe the entries before import.').includes('wipe'), true, 'plural -ies form');
  assert.equal(wordsOf('Purge the data files.').includes('purge'), true);
},
  "the brief words are the tokenizer over behaviour and acceptance, without code spans": () => {
  const refactor = CLEAN.replace(
    'A request to a moved page keeps its query string.',
    'Remove the `remove()` method, same API unchanged.',
  );
  assert.equal(briefWords(refactor).includes('remove'), false);

  const risky = CLEAN.replace(
    'A request to a moved page keeps its query string.',
    'The clearCompleted action deletes the completed tasks from stored data.',
  );
  const words = briefWords(risky);
  assert.equal(words.includes('deletes'), true);
  assert.equal(words.includes('tasks'), true);
  assert.equal(words.includes('clearcompleted'), false, 'the identifier is stripped');
},
});

// The light-lane deletion trigger: a remove that names an action or a method is refactoring wording,
// while a remove whose direct object is data is a deletion; the strong verbs fire on their own.
cases("the deletion trigger reads remove-action wording as a refactor and data removal as deletion (+2)", {
  "the full refactor brief with remove-action wording stays light with no KIND_UNDERSTATED": () => {
    const refactor = CLEAN
      .replace(
        'A request to a moved page keeps its query string.',
        [
          'TasksService keeps the add, toggle and remove methods.',
          'WHEN a remove action names an existing id THEN reducer returns items without that item.',
          'WHEN toggle or remove action names an unknown id returns items unchanged.',
        ].join('\n'),
      )
      .replace(
        /1\. WHEN[\s\S]*?2\. WHEN[\s\S]*?value once \(check: `test\/link\.test\.js`\)\./,
        [
          '1. WHEN a remove action names an existing id THEN reducer returns items without that item',
          '   (check: `test/tasks.test.js`).',
          '2. WHEN toggle or remove action names an unknown id returns items unchanged',
          '   (check: `test/tasks.test.js`).',
        ].join('\n'),
      );
    const words = briefWords(refactor);
    for (const word of ['remove', 'removes', 'removed']) {
      assert.equal(words.includes(word), false, `refactor wording keeps no ${word}`);
    }
    const facts = laneFacts({ contracts: 0, words });
    const verdict = laneVerdict('light', facts);
    assert.equal(verdict.verdict, 'light');
    assert.deepEqual(verdict.triggers, []);
    assert.deepEqual(
      checkKind({ declared: 'light', present: { brief: true, tasks: true }, facts }),
      [],
      'the light declaration is not understated',
    );
  },
  "the risky clearCompleted task still fires deletion and KIND_UNDERSTATED": () => {
    const risky = CLEAN.replace(
      'A request to a moved page keeps its query string.',
      'The clearCompleted action deletes the completed tasks from stored data.',
    );
    const facts = laneFacts({ contracts: 0, words: briefWords(risky) });
    const verdict = laneVerdict('light', facts);
    assert.equal(verdict.verdict, 'heavy');
    assert.deepEqual(verdict.triggers.map((trigger) => trigger.id), ['deletion']);
    const findings = checkKind({ declared: 'light', present: { brief: true, tasks: true }, facts });
    assert.deepEqual(findings.map((finding) => finding.code), ['KIND_UNDERSTATED']);
  },
  "delete the item record still fires and remove-action forms stay silent": () => {
    assert.equal(wordsOf('Delete the item record.').includes('delete'), true);
    assert.equal(wordsOf('Removes the completed tasks from the store.').includes('removes'), true);
    assert.equal(wordsOf('Removes a row from the table.').includes('removes'), true);
    assert.equal(wordsOf('Removes the tasks variable.').includes('removes'), true);
    assert.equal(wordsOf('Removes tasklist from memory.').includes('removes'), true, 'a variable holding tasks');

    const silent = [
      'WHEN a remove action names an existing id THEN reducer returns items without that item.',
      'TasksService keeps the add, toggle and remove methods.',
      'The remove method returns a copy.',
      'The remove of a row is out of scope.',
      'A remove handler runs before the change.',
    ];
    for (const text of silent) {
      const words = wordsOf(text);
      assert.equal(
        words.some((word) => word.startsWith('remov')),
        false,
        `no removal trigger word for: ${text}`,
      );
    }
  },
  "every deletion word is skipped as a noun or name while verbs still fire": () => {
    const deletionWords = ['delete', 'purge', 'truncate', 'destroy', 'unlink', 'wipe', 'remove'];
    const names = ['action', 'method', 'function', 'handler', 'case', 'operation', 'of'];
    for (const word of deletionWords) {
      assert.equal(wordsOf(`A ${word} names an unknown id.`).includes(word), false, `a ${word}`);
      assert.equal(wordsOf(`The ${word} leaves items unchanged.`).includes(word), false, `the ${word}`);
      for (const name of names) {
        assert.equal(wordsOf(`The ${word} ${name} is unchanged.`).includes(word), false, `${word} ${name}`);
      }
    }
    assert.equal(wordsOf('A refactor of the delete action keeps items unchanged.').includes('delete'), false);
    assert.equal(wordsOf('Delete the item record.').includes('delete'), true);
    assert.equal(wordsOf('Delete completed tasks.').includes('delete'), true);
    assert.equal(wordsOf('Purge all records.').includes('purge'), true);
    assert.equal(wordsOf('Wipe the data.').includes('wipe'), true);
    assert.equal(wordsOf('Truncate the log file.').includes('truncate'), true);
  },
  "a diff that deletes a file still fires deletion beside clean words": () => {
    const facts = laneFacts({
      contracts: 0,
      words: wordsOf('TasksService keeps the add, toggle and remove methods.'),
      diff: { deletions: ['src/old.js'] },
    });
    const verdict = laneVerdict('light', facts);
    assert.equal(verdict.verdict, 'heavy');
    assert.deepEqual(verdict.triggers, [{ id: 'deletion', fact: 'src/old.js', source: 'diff' }]);
  },
});

// The boundary table placement: anywhere in the brief body clears BOUNDARY_UNSTATED, and the older
// placement under `## Acceptance` still does.
cases("the boundaries table is read anywhere in the brief body (+2)", {
  "a table under ## Boundaries and a table under ## Acceptance both pass": () => {
    const coded = CLEAN.replace(
      '1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry the\n   same query string (check: `test/link.test.js`).',
      '1. WHEN the value is empty THEN THE TOOL SHALL print E_EMPTY (check: `test/link.test.js`).',
    );
    const table = [
      '| input | normalize | refusals (in order) | after |',
      '| --- | --- | --- | --- |',
      '| value | trim | E_EMPTY | unchanged |',
    ].join('\n');
    const underBoundaries = coded.replace(
      '## Out of Scope',
      `## Boundaries\n\n${table}\n\n## Out of Scope`,
    );
    const underAcceptance = coded.replace(
      '\n## Out of Scope',
      `\n${table}\n\n## Out of Scope`,
    );
    for (const text of [underBoundaries, underAcceptance]) {
      const findings = checkBrief({ text }).filter((finding) => finding.code === 'BOUNDARY_UNSTATED');
      assert.deepEqual(findings, []);
    }
  },
  "a criterion naming an E_ code with no table still reports BOUNDARY_UNSTATED": () => {
    const missing = CLEAN.replace(
      '1. WHEN a request carrying a query string reaches a moved page THE REDIRECT SHALL carry the\n   same query string (check: `test/link.test.js`).',
      '1. WHEN the value is empty THEN THE TOOL SHALL print E_EMPTY (check: `test/link.test.js`).',
    );
    const findings = checkBrief({ text: missing }).filter((finding) => finding.code === 'BOUNDARY_UNSTATED');
    assert.equal(findings.length, 1);
    assert.match(findings[0].message, /carries no boundaries table/);
  },
});
