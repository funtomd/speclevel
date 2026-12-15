import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  BRIEF_STATES,
  MARKERS,
  TASK_TYPES,
  parseBlockedBy,
  parseStateLine,
  parseTaskBlock,
  parseTaskLine,
  parseTasks,
  rewriteLine,
  rewriteState,
} from '../src/markers.js';

cases("MARKERS is the fixed three-marker list (+2)", {
  "MARKERS is the fixed three-marker list": () => {
  assert.deepEqual(MARKERS, [' ', '~', 'x']);
  assert.equal(Object.isFrozen(MARKERS), true);
  assert.deepEqual(TASK_TYPES, ['backend', 'ui', 'docs']);
},
  "a plain task parses every default field": () => {
  assert.deepEqual(parseTaskLine('- [ ] 7. Imperative title', 12), {
    number: '7',
    marker: ' ',
    owner: null,
    manual: false,
    files: [],
    outputs: [],
    inputs: [],
    modifies: [],
    blockedBy: { ids: [], malformed: [] },
    type: null,
    tests: null,
    refs: [],
    verify: '',
    title: 'Imperative title',
    line: 12,
  });
},
  "a task block reads `Modifies:` as the paths it changes rather than creates": () => {
  const ticked = parseTaskLine(
    '- [ ] 8. Rework the reader\n  - Outputs: `src/a.js`, `src/b.js`\n  - Modifies: `src/a.js`',
    1,
  );
  assert.deepEqual(ticked.modifies, ['src/a.js']);
  assert.deepEqual(ticked.outputs, ['src/a.js', 'src/b.js']);

  // The plain comma-separated form reads the same way, so a list without backticks is not lost.
  const plain = parseTaskLine('- [ ] 9. Rework\n  - Modifies: src/a.js, src/b.js', 1);
  assert.deepEqual(plain.modifies, ['src/a.js', 'src/b.js']);

  // The word `none`, and the absent line, both declare that the task only creates.
  assert.deepEqual(parseTaskLine('- [ ] 10. Create\n  - Modifies: none', 1).modifies, []);
  assert.deepEqual(parseTaskLine('- [ ] 11. Create', 1).modifies, []);
},
  "a bare comma list parses on `Files:`, `Outputs:` and `Inputs:` too": () => {
  const task = parseTaskLine(
    [
      '- [ ] 12. Bare paths',
      '  - Files: src/a.js, src/b.js',
      '  - Outputs: src/a.js, src/b.js',
      '  - Inputs: src/c.js, src/d.js',
      '  - Modifies: src/a.js',
    ].join('\n'),
    1,
  );
  assert.deepEqual(task.files, ['src/a.js', 'src/b.js']);
  assert.deepEqual(task.outputs, ['src/a.js', 'src/b.js']);
  assert.deepEqual(task.inputs, ['src/c.js', 'src/d.js']);
  assert.deepEqual(task.modifies, ['src/a.js']);
},
  "a mixed list keeps only the backticked paths": () => {
  const task = parseTaskLine(
    [
      '- [ ] 13. Mixed',
      '  - Files: `src/a.js`, bare.js, `src/b.js`',
      '  - Outputs: `src/a.js`, bare.js',
      '  - Inputs: `src/c.js`, bare.js',
      '  - Modifies: `src/a.js`, bare.js',
    ].join('\n'),
    1,
  );
  assert.deepEqual(task.files, ['src/a.js', 'src/b.js']);
  assert.deepEqual(task.outputs, ['src/a.js']);
  assert.deepEqual(task.inputs, ['src/c.js']);
  assert.deepEqual(task.modifies, ['src/a.js']);
},
  "`none` stays empty and bare lists dedupe": () => {
  const none = parseTaskLine(
    '- [ ] 14. Nothing\n  - Files: NONE\n  - Outputs: None\n  - Inputs: none\n  - Modifies: none',
    1,
  );
  assert.deepEqual(none.files, []);
  assert.deepEqual(none.outputs, []);
  assert.deepEqual(none.inputs, []);
  assert.deepEqual(none.modifies, []);

  const dupes = parseTaskLine(
    '- [ ] 15. Dupes\n  - Files: src/a.js, src/a.js, , src/b.js, src/a.js\n  - Outputs: `src/a.js`, `src/a.js`',
    1,
  );
  assert.deepEqual(dupes.files, ['src/a.js', 'src/b.js']);
  assert.deepEqual(dupes.outputs, ['src/a.js']);
},
});



cases("the number stays a string of digits (+2)", {
  "the number stays a string of digits": () => {
  assert.equal(parseTaskLine('- [ ] 10. Tenth', 1).number, '10');
  assert.equal(typeof parseTaskLine('- [ ] 10. Tenth', 1).number, 'string');
},
  "an optional task keeps its marker and number": () => {
  const marker = parseTaskLine('- [x]* 4. Optional step', 9);
  assert.equal(marker.marker, 'x');
  assert.equal(marker.number, '4');
  assert.equal(marker.title, 'Optional step');
},
  "a manual task strips `[M] ` from the title": () => {
  const marker = parseTaskLine('- [ ] 5. [M] Sign the contract', 3);
  assert.equal(marker.manual, true);
  assert.equal(marker.title, 'Sign the contract');
  assert.equal(parseTaskLine('- [ ] 5. Plain', 3).manual, false);
},
});



cases("a claimed line carries its owner and keeps the comment out of the title (+2)", {
  "a claimed line carries its owner and keeps the comment out of the title": () => {
  const marker = parseTaskLine('- [~] 6. Do it <!-- owner: agent-3 -->', 1);
  assert.equal(marker.marker, '~');
  assert.equal(marker.owner, 'agent-3');
  assert.equal(marker.title, 'Do it');

  const spaced = parseTaskLine('- [~] 6. Do it  <!-- owner: a-1 -->   ', 1);
  assert.equal(spaced.owner, 'a-1');
  assert.equal(spaced.title, 'Do it');
},
  "a malformed checkbox and a non-task line are both null": () => {
  for (const line of [
    '- [?] 3. Unknown marker',
    '- [] 3. No marker',
    ' - [ ] 3. Indented',
    '- [ ] 3. ',
    '- [ ] three. A word is not a number',
    '- [ ] 3.No space after the dot',
    '## Tasks',
    'plain prose',
    '',
  ]) {
    assert.equal(parseTaskLine(line, 1), null, JSON.stringify(line));
  }
},
  "a block parses its Files, Outputs, Inputs, type, tests and references": () => {
  const block = [
    '- [~] 7. Build the parser <!-- owner: agent-3 -->',
    '  - Files: `src/markers.js`, `src/checker/tasks.js`',
    '  - Outputs: `src/markers.js`',
    '  - Inputs: `src/findings.js`',
    '  - _Type: backend_',
    '  - _Tests: yes_',
    '  - _Requirements: 7.1, 7.10, 22.8_',
  ].join('\n');

  const marker = parseTaskLine(block, 7);
  assert.deepEqual(marker.files, ['src/markers.js', 'src/checker/tasks.js']);
  assert.deepEqual(marker.outputs, ['src/markers.js']);
  assert.deepEqual(marker.inputs, ['src/findings.js']);
  assert.equal(marker.type, 'backend');
  assert.equal(marker.tests, 'yes');
  assert.deepEqual(marker.refs, ['7.1', '7.10', '22.8']);
},
});



cases("the marker parser reads `_Verify:` commands (+4)", {
  "a `_Verify:` line with backticks parses to the command": () => {
    const line = '- [ ] 1. Ticked verify\n  - _Verify: `node --test test/a.test.js`_';
    assert.equal(parseTaskLine(line, 1).verify, 'node --test test/a.test.js');
    assert.equal(parseTasks(line).items.get('1').verify, 'node --test test/a.test.js');
  },
  "a `_Verify:` line with a plain command parses as written": () => {
    const task = parseTaskLine('- [ ] 2. Plain verify\n  - _Verify: node --test test/b.test.js_', 1);
    assert.equal(task.verify, 'node --test test/b.test.js');
  },
  "an absent `_Verify:` line leaves verify empty": () => {
    const task = parseTaskLine('- [ ] 3. No verify\n  - Files: `src/a.js`', 1);
    assert.equal(task.verify, '');
    assert.equal(parseTasks('- [ ] 4. No verify\n  - Files: `src/a.js`').items.get('4').verify, '');
  },
  "an empty `_Verify:` line stays empty": () => {
    assert.equal(parseTaskLine('- [ ] 5. Empty verify\n  - _Verify: _', 1).verify, '');
    assert.equal(parseTaskLine('- [ ] 6. Bare verify\n  - _Verify:', 1).verify, '');
  },
});

cases("`none` is an empty list for Outputs and Inputs (+2)", {
  "`none` is an empty list for Outputs and Inputs": () => {
  const block = [
    '- [ ] 2. One',
    '  - Files: `src/a.js`',
    '  - Outputs: none',
    '  - Inputs: none',
  ].join('\n');
  const marker = parseTaskLine(block, 1);
  assert.deepEqual(marker.outputs, []);
  assert.deepEqual(marker.inputs, []);
},
  "a task block reads `_BlockedBy:` sorted numerically, as task numbers": () => {
  const block = [
    '- [ ] 4. Fourth',
    '  - _BlockedBy: 10, 2, 1_',
  ].join('\n');
  const marker = parseTaskLine(block, 1);
  assert.deepEqual(marker.blockedBy, { ids: ['1', '2', '10'], malformed: [] });

  const none = parseTaskLine('- [ ] 5. Fifth\n  - _BlockedBy: none_', 1);
  assert.deepEqual(none.blockedBy, { ids: [], malformed: [] });
  assert.deepEqual(parseBlockedBy('7').ids, ['7']);
},
  "a brief reads `_BlockedBy:` in written order, with its `<spec>#<task>` ids intact": () => {
  const value = 'light-lane#10, store-admin#4';
  assert.deepEqual(parseBlockedBy(value, 'brief').ids, ['light-lane#10', 'store-admin#4']);
  assert.deepEqual(parseBlockedBy('none', 'brief'), { ids: [], malformed: [] });
},
});



cases("a malformed declared blocker is reported, never thrown (+2)", {
  "a malformed declared blocker is reported, never thrown": () => {
  assert.deepEqual(parseBlockedBy('1, two_'), { ids: ['1'], malformed: ['two'] });
  assert.deepEqual(parseBlockedBy('store-admin, #4', 'brief'), { ids: [], malformed: ['store-admin', '#4'] });
  assert.deepEqual(parseBlockedBy('store-admin#4#5', 'brief').malformed, ['store-admin#4#5']);
},
  "an unknown _Type or _Tests value reads as null": () => {
  const block = [
    '- [ ] 2. One',
    '  - Files: `src/a.js`',
    '  - _Type: frontend_',
    '  - _Tests: maybe_',
  ].join('\n');
  const marker = parseTaskLine(block, 1);
  assert.equal(marker.type, null);
  assert.equal(marker.tests, null);
},
  "parseTaskBlock runs to the line before the next task or heading": () => {
  const lines = TEXT.split('\n');

  const first = parseTaskBlock(lines, 4);
  assert.equal(first.start, 5);
  assert.equal(first.end, 7);
  assert.deepEqual(first.lines, ['- [ ] 1. First', '  - Files: `src/a.js`', '']);

  const second = parseTaskBlock(lines, 7);
  assert.equal(second.start, 8);
  assert.equal(second.end, 10);
},
});


const TEXT = [
  '# Plan',
  '',
  '## Tasks',
  '',
  '- [ ] 1. First',
  '  - Files: `src/a.js`',
  '',
  '- [x] 2. Second',
  '  - Files: `src/b.js`',
  '',
  '## Task Dependency Graph',
  '',
  '```json',
  '{ "waves": [] }',
  '```',
].join('\n');


cases("parseTasks returns order, item blocks and the line index (+2)", {
  "parseTasks returns order, item blocks and the line index": () => {
  const parsed = parseTasks(TEXT);

  assert.deepEqual(parsed.order, ['1', '2']);
  assert.deepEqual(Array.from(parsed.byLine.entries()), [
    [5, '1'],
    [8, '2'],
  ]);
  assert.deepEqual(parsed.items.get('1').block, { start: 5, end: 7 });
  assert.deepEqual(parsed.items.get('2').block, { start: 8, end: 10 });
  assert.deepEqual(parsed.items.get('1').files, ['src/a.js']);
},
  "a fence hides task-shaped lines and never ends a block": () => {
  const text = [
    '## Tasks',
    '',
    '- [ ] 1. First',
    '  - Files: `src/a.js`',
    '',
    '  ```md',
    '  - [ ] 99. Not a task',
    '  ## Not a heading',
    '  ```',
    '',
    '- [ ] 2. Second',
    '  - Files: `src/b.js`',
    '',
    '## Task Dependency Graph',
    '```json',
    '{ "waves": [] }',
    '```',
  ].join('\n');
  const parsed = parseTasks(text);

  assert.deepEqual(parsed.order, ['1', '2']);
  assert.equal(parsed.items.has('99'), false);
  assert.deepEqual(parsed.items.get('1').block, { start: 3, end: 10 });
  assert.deepEqual(Array.from(parsed.byLine.keys()), [3, 11]);
},
  "a repeated number stays visible in byLine": () => {
  const parsed = parseTasks('- [ ] 1. First\n\n- [ ] 1. Again');
  assert.deepEqual(parsed.order, ['1']);
  assert.deepEqual(Array.from(parsed.byLine.keys()), [1, 3]);
},
});



cases("rewriteLine changes only the marker (+2)", {
  "rewriteLine changes only the marker": () => {
  assert.equal(rewriteLine('- [ ] 7. Keep  this   ', { marker: 'x' }), '- [x] 7. Keep  this   ');
  assert.equal(rewriteLine('- [ ]* 7. Optional', { marker: '~' }), '- [~]* 7. Optional');
},
  "rewriteLine changes the marker and appends the owner": () => {
  assert.equal(
    rewriteLine('- [ ] 7. Do it', { marker: '~', owner: 'agent-1' }),
    '- [~] 7. Do it <!-- owner: agent-1 -->',
  );
},
  "rewriteLine changes the owner alone and replaces an existing id": () => {
  assert.equal(
    rewriteLine('- [~] 7. Do it', { owner: 'agent-1' }),
    '- [~] 7. Do it <!-- owner: agent-1 -->',
  );
  assert.equal(
    rewriteLine('- [~] 7. Do it <!-- owner: old -->', { owner: 'new' }),
    '- [~] 7. Do it <!-- owner: new -->',
  );
},
});



cases("rewriteLine removes the owner when it is null (+2)", {
  "rewriteLine removes the owner when it is null": () => {
  assert.equal(rewriteLine('- [~] 7. Do it <!-- owner: old -->', { owner: null }), '- [~] 7. Do it');
  assert.equal(
    rewriteLine('- [x] 7. Do it <!-- owner: old -->', { marker: '~', owner: 'new' }),
    '- [~] 7. Do it <!-- owner: new -->',
  );
},
  "rewriteLine keeps trailing spaces outside the owner suffix": () => {
  assert.equal(
    rewriteLine('- [ ] 7. Do it   ', { owner: 'a' }),
    '- [ ] 7. Do it <!-- owner: a -->   ',
  );
  assert.equal(
    rewriteLine('- [~] 7. Do it <!-- owner: a -->   ', { marker: 'x', owner: null }),
    '- [x] 7. Do it   ',
  );
},
  "rewriteLine leaves a non-task line untouched": () => {
  assert.equal(rewriteLine('plain prose  ', { marker: 'x', owner: 'a' }), 'plain prose  ');
},
});



cases("the parser imports no filesystem, child spawn or global object (+2)", {
  "the parser imports no filesystem, child spawn or global object": () => {
  const source = readFileSync(new URL('../src/markers.js', import.meta.url), 'utf8');
  assert.equal(/from\s+['"]node:(?:fs(?:\/promises)?|child_process|process)['"]/.test(source), false);
  assert.equal(/\bprocess\b/.test(source), false);
  assert.equal(/\brequire\s*\(/.test(source), false);
},
  "BRIEF_STATES is the closed three-state list": () => {
  assert.deepEqual(BRIEF_STATES, ['open', 'claimed', 'done']);
  assert.equal(Object.isFrozen(BRIEF_STATES), true);
},
  "a state line parses each value and its 1-based line": () => {
  for (const state of ['open', 'claimed', 'done']) {
    assert.deepEqual(parseStateLine(`State: ${state}`, 4), { state, owner: null, line: 4 });
    assert.deepEqual(parseStateLine(`State:   ${state}   `, 1), { state, owner: null, line: 1 });
  }
  assert.equal(parseStateLine('State: open').line, null);
},
});

const BRIEF_TEXT = [
  '# Brief: keep the query string across a redirect',
  '',
  'State: open',
  '',
  '## Behaviour',
  '',
  'A request to a moved page keeps its query string.',
  '',
].join('\n');

const CLAIMED_TEXT = BRIEF_TEXT.replace('State: open', 'State: claimed');



cases("a claimed state line carries its owner and keeps it out of the value (+2)", {
  "a claimed state line carries its owner and keeps it out of the value": () => {
  assert.deepEqual(parseStateLine('State: claimed <!-- owner: agent-3 -->', 1), {
    state: 'claimed',
    owner: 'agent-3',
    line: 1,
  });
  assert.deepEqual(parseStateLine('State: claimed  <!-- owner: a-1 -->   ', 2), {
    state: 'claimed',
    owner: 'a-1',
    line: 2,
  });
},
  "a value outside the vocabulary is returned, never thrown": () => {
  assert.deepEqual(parseStateLine('State: weird', 9), { state: 'weird', owner: null, line: 9 });
  assert.equal(parseStateLine('State: opne', 1).state, 'opne');
},
  "a line that only mentions the state word is not a state line": () => {
  for (const line of [
    '- State: open',
    '  State: open',
    '> State: open',
    'State: open with trailing prose',
    'State:open',
    'state: open',
    'Status: open',
    'State',
    '',
  ]) {
    assert.equal(parseStateLine(line, 1), null, JSON.stringify(line));
  }
},
});



cases("rewriteState rewrites the one state line and leaves the rest untouched (+2)", {
  "rewriteState rewrites the one state line and leaves the rest untouched": () => {
  const result = rewriteState(BRIEF_TEXT, { state: 'claimed' });
  assert.equal(result.line, 3);
  assert.equal(result.text, CLAIMED_TEXT);
  assert.equal(result.text.replace('State: claimed', 'State: open'), BRIEF_TEXT);
},
  "rewriteState keeps CRLF on every line": () => {
  const crlf = BRIEF_TEXT.split('\n').join('\r\n');
  const expected = CLAIMED_TEXT.replace('State: claimed', 'State: claimed <!-- owner: agent-3 -->');
  const result = rewriteState(crlf, { state: 'claimed', owner: 'agent-3' });

  assert.equal(result.line, 3);
  assert.equal(result.text, expected.split('\n').join('\r\n'));
  assert.equal(/(^|[^\r])\n/.test(result.text), false);
},
  "rewriteState sets, replaces and drops the owner suffix": () => {
  assert.equal(
    rewriteState('State: open\n', { state: 'claimed', owner: 'agent-3' }).text,
    'State: claimed <!-- owner: agent-3 -->\n',
  );
  assert.equal(
    rewriteState('State: claimed <!-- owner: old -->\n', { state: 'done', owner: 'new' }).text,
    'State: done <!-- owner: new -->\n',
  );
  assert.equal(
    rewriteState('State: claimed <!-- owner: old -->\n', { state: 'done', owner: null }).text,
    'State: done\n',
  );
  assert.equal(
    rewriteState('State: claimed <!-- owner: old -->\n', { state: 'done' }).text,
    'State: done <!-- owner: old -->\n',
  );
},
});



cases("rewriteState returns the text byte-identical when there is no state line (+2)", {
  "rewriteState returns the text byte-identical when there is no state line": () => {
  const text = '# Brief: one page\n\nNo state here.\n';
  const result = rewriteState(text, { state: 'done' });
  assert.deepEqual(result, { text, line: null });
  assert.equal(rewriteState('', { state: 'open' }).line, null);

  const prose = '# Brief: one page\n\nState: open because it is.\n';
  assert.deepEqual(rewriteState(prose, { state: 'claimed' }), { text: prose, line: null });
},
  "rewriteState rewrites only the first of two state lines": () => {
  const result = rewriteState('State: open\n\nState: done\n', { state: 'claimed' });
  assert.equal(result.line, 1);
  assert.equal(result.text, 'State: claimed\n\nState: done\n');
},
  "a State: line inside a fence is not the state line": () => {
  const fencedOnly = ['# Brief: one page', '', '```md', 'State: open', '```', ''].join('\n');
  assert.deepEqual(rewriteState(fencedOnly, { state: 'claimed' }), {
    text: fencedOnly,
    line: null,
  });

  const both = ['```', 'State: open is an example', '```', '', 'State: open', ''].join('\n');
  const result = rewriteState(both, { state: 'claimed' });
  assert.equal(result.line, 5);
  assert.equal(result.text, ['```', 'State: open is an example', '```', '', 'State: claimed', ''].join('\n'));
},
});



test('rewriteState throws on a state outside the vocabulary', () => {
  assert.throws(() => rewriteState('State: open\n', { state: 'closed' }), TypeError);
  assert.throws(() => rewriteState('State: open\n', { state: null }), TypeError);
});
