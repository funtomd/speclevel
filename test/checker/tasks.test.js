import test from 'node:test';
import { cases } from '../../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { severityOf } from '../../src/findings.js';
import { parseRequirements } from '../../src/checker/intent.js';
import { TASK_PATHS_CRITICAL, TASK_PATHS_WARN, checkTasks } from '../../src/checker/tasks.js';
import { parseTasks, rewriteLine } from '../../src/markers.js';

const TASKS = new URL('../../specs/speclevel-mvp/tasks.md', import.meta.url);
const INTENT = new URL('../../specs/speclevel-mvp/intent.md', import.meta.url);

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so the two tests that read the living plan skip with the missing path instead of failing the suite.
function liveSpec(url, label) {
  try {
    return { text: readFileSync(url, 'utf8'), missing: null };
  } catch {
    return { text: null, missing: `the live specification is absent: ${label}` };
  }
}

const LIVE_TASKS = liveSpec(TASKS, 'specs/speclevel-mvp/tasks.md');
const LIVE_INTENT = liveSpec(INTENT, 'specs/speclevel-mvp/intent.md');
const LIVE_MISSING = LIVE_TASKS.missing || LIVE_INTENT.missing || false;

const HEAD = ['# Plan', '', 'Mode: stabilize', '', '## Tasks', ''].join('\n');
const GRAPH = ['', '## Task Dependency Graph', '', '```json', '{ "waves": [] }', '```', ''].join('\n');

function paths(list) {
  if (list.length === 1 && list[0].toLowerCase() === 'none') {
    return 'none';
  }
  return list.map((path) => `\`${path}\``).join(', ');
}

// One complete task block. `omit` removes a field line; `outputs`, `files` and
// `refs` replace the defaults. A targeted defect is built by omitting exactly
// the line the case is about, so no other finding interferes.
function block(number, options = {}) {
  const marker = options.marker ?? ' ';
  const owner = options.owner ?? null;
  const title = options.title ?? `Task ${number}`;
  const omit = new Set(options.omit ?? []);
  const lines = [
    `- [${marker}] ${number}. ${title}${owner === null ? '' : ` <!-- owner: ${owner} -->`}`,
  ];
  if (!omit.has('files')) {
    lines.push(`  - Files: ${paths(options.files ?? [`src/task-${number}.js`])}`);
  }
  if (!omit.has('outputs')) {
    lines.push(`  - Outputs: ${paths(options.outputs ?? [`out-${number}.js`])}`);
  }
  if (options.modifies !== undefined) {
    lines.push(`  - Modifies: ${paths(options.modifies)}`);
  }
  if (!omit.has('inputs')) {
    lines.push(`  - Inputs: ${paths(options.inputs ?? ['src/findings.js'])}`);
  }
  if (!omit.has('type')) {
    lines.push(`  - _Type: ${options.type ?? 'backend'}_`);
  }
  if (!omit.has('refs')) {
    lines.push(`  - _Requirements: ${(options.refs ?? [`${number}.1`]).join(', ')}_`);
  }
  if (!omit.has('tests')) {
    lines.push(`  - _Tests: ${options.tests ?? 'yes'}_`);
  }
  return lines.join('\n');
}

function doc(...blocks) {
  return `${HEAD}\n${blocks.join('\n\n')}\n${GRAPH}`;
}

function outline(findings) {
  return findings.map((finding) => [finding.code, finding.line]);
}

function codes(findings) {
  return findings.map((finding) => finding.code);
}

// `speclevel-mvp` closed before the width count shipped, and the count has no grandfather field:
// a repository-wide run still lists that plan's historical wide blocks (specs/task-width/
// architecture.md, "The historical blocks stay visible"). The two live-plan tests below judge
// everything the count does not claim.
const WIDTH_CODES = new Set(['TASK_TOO_WIDE', 'TASK_IS_A_WAVE']);

function withoutWidth(findings) {
  return findings.filter((finding) => !WIDTH_CODES.has(finding.code));
}

// Every task line in the fixture, in document order.
function taskLines(text) {
  const found = [];
  text.split('\n').forEach((line, index) => {
    if (/^- \[[ ~x]\](?:\*)? [0-9]+\./.test(line)) {
      found.push(index + 1);
    }
  });
  return found;
}

function realRequirements() {
  return parseRequirements(LIVE_INTENT.text).requirements.map(
    (requirement) => requirement.number,
  );
}

cases("an empty plan reports TASK_NO_TASKS and the zero counters (+2)", {
  "an empty plan reports TASK_NO_TASKS and the zero counters": () => {
  const findings = checkTasks({ text: '# Plan\n\n## Tasks\n\nNothing yet.\n' });
  assert.deepEqual(outline(findings), [
    ['TASK_NO_TASKS', null],
    ['TASK_STATUS', null],
  ]);
  assert.equal(findings[1].message, 'open 0, claimed 0, done 0');
},
  "the unknown-reference message names the file the lane actually carries": () => {
  const findings = checkTasks({
    text: doc(block(1, { refs: ['9.1'] })),
    requirementNumbers: ['1'],
    requirementsFile: 'brief.md',
  });

  const unknown = findings.find((finding) => finding.code === 'TASK_UNKNOWN_REQUIREMENT');
  assert.ok(unknown, JSON.stringify(findings));
  assert.match(unknown.message, /brief\.md does not define/);
},
  "a clean plan reports only its status counters": () => {
  const findings = checkTasks({ text: doc(block(1), block(2)) });
  assert.deepEqual(outline(findings), [['TASK_STATUS', null]]);
  assert.equal(findings[0].severity, 'info');
},
});



cases("TASK_DUP_NUMBER is reported at the later task line (+2)", {
  "TASK_DUP_NUMBER is reported at the later task line": () => {
  const text = doc(block(1, { outputs: ['one.js'] }), block(1, { files: ['two.js'], outputs: ['two.js'] }));
  const lines = taskLines(text);
  const findings = checkTasks({ text });

  assert.deepEqual(outline(findings), [
    ['TASK_STATUS', null],
    ['TASK_DUP_NUMBER', lines[1]],
  ]);
  assert.equal(findings[1].severity, 'critical');
},
  "TASK_NUMBER_GAP names the missing number and sits at no line": () => {
  const findings = checkTasks({ text: doc(block(1), block(3)) });
  const gaps = findings.filter((finding) => finding.code === 'TASK_NUMBER_GAP');

  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].line, null);
  assert.match(gaps[0].message, /2/);
  assert.deepEqual(codes(findings), ['TASK_NUMBER_GAP', 'TASK_STATUS']);
},
  "TASK_NO_FILES is reported at the task line": () => {
  const text = doc(block(1, { omit: ['files'] }));
  const findings = checkTasks({ text });

  assert.deepEqual(outline(findings), [
    ['TASK_STATUS', null],
    ['TASK_NO_FILES', 7],
  ]);
  assert.equal(findings[1].severity, 'critical');
},
});



cases("TASK_NO_IO names the missing Outputs or Inputs line (+2)", {
  "TASK_NO_IO names the missing Outputs or Inputs line": () => {
  const text = doc(block(1, { omit: ['outputs'] }), block(2, { omit: ['inputs'] }));
  const findings = checkTasks({ text });
  const io = findings.filter((finding) => finding.code === 'TASK_NO_IO');

  assert.equal(io.length, 2);
  assert.equal(io[0].line, 7);
  assert.equal(io[1].line, 14);
  assert.equal(io[0].severity, 'critical');
},
  "Outputs: none and Inputs: none are declared lists, not missing ones": () => {
  const findings = checkTasks({ text: doc(block(1, { outputs: ['none'], inputs: ['none'] })) });
  assert.equal(codes(findings).includes('TASK_NO_IO'), false);
},
  "TASK_DUPLICATE_OUTPUT is reported at the later task line": () => {
  const text = doc(block(1, { outputs: ['src/shared.js'] }), block(2, { outputs: ['src/shared.js'] }));
  const lines = taskLines(text);
  const findings = checkTasks({ text });
  const duplicate = findings.filter((finding) => finding.code === 'TASK_DUPLICATE_OUTPUT');

  assert.deepEqual(outline(duplicate), [['TASK_DUPLICATE_OUTPUT', lines[1]]]);
  assert.equal(duplicate[0].severity, 'critical');
},
});



cases("five counted paths are silent and six or eight report TASK_TOO_WIDE (+2)", {
  "five counted paths are silent and six or eight report TASK_TOO_WIDE": () => {
  const silent = checkTasks({ text: doc(block(1, { files: ['a', 'b', 'c'], outputs: ['d', 'e'] })) });
  assert.equal(codes(silent).includes('TASK_TOO_WIDE'), false);
  assert.equal(codes(silent).includes('TASK_IS_A_WAVE'), false);

  for (const outputs of [['d', 'e', 'f'], ['d', 'e', 'f', 'g', 'h']]) {
    const findings = checkTasks({ text: doc(block(1, { files: ['a', 'b', 'c'], outputs })) });
    const wide = findings.filter((finding) => finding.code === 'TASK_TOO_WIDE');

    assert.deepEqual(outline(wide), [['TASK_TOO_WIDE', 7]]);
    assert.equal(wide[0].severity, 'warn');
    assert.equal(codes(findings).includes('TASK_IS_A_WAVE'), false);
  }
},
  "nine counted paths report TASK_IS_A_WAVE and never TASK_TOO_WIDE beside it": () => {
  const findings = checkTasks({
    text: doc(block(1, { files: ['a', 'b', 'c', 'd', 'e'], outputs: ['f', 'g', 'h', 'i'] })),
  });

  assert.deepEqual(outline(findings), [
    ['TASK_STATUS', null],
    ['TASK_IS_A_WAVE', 7],
  ]);
  assert.equal(findings[1].severity, 'critical');
  assert.equal(codes(findings).includes('TASK_TOO_WIDE'), false);
},
  "a block with no file line is TASK_NO_FILES only, never a width finding": () => {
  const text = doc(
    block(1, { omit: ['files'], outputs: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] }),
  );
  const findings = checkTasks({ text });

  assert.deepEqual(outline(findings), [
    ['TASK_STATUS', null],
    ['TASK_NO_FILES', 7],
  ]);
},
});



cases("a path on both lines counts once, and the output and input literals count nothing (+2)", {
  "a path on both lines counts once, and the output and input literals count nothing": () => {
  const shared = ['a', 'b', 'c', 'd', 'e'];
  const both = checkTasks({ text: doc(block(1, { files: shared, outputs: shared })) });
  assert.equal(codes(both).includes('TASK_TOO_WIDE'), false);
  assert.equal(codes(both).includes('TASK_IS_A_WAVE'), false);

  const none = checkTasks({ text: doc(block(1, { files: shared, outputs: ['none'] })) });
  assert.equal(codes(none).includes('TASK_TOO_WIDE'), false);

  const inputs = checkTasks({
    text: doc(
      block(1, {
        files: ['a', 'b'],
        outputs: ['c'],
        inputs: ['i1', 'i2', 'i3', 'i4', 'i5', 'i6'],
      }),
    ),
  });
  assert.equal(codes(inputs).includes('TASK_TOO_WIDE'), false);
},
  "the width constants hold the last value of each band": () => {
  assert.equal(TASK_PATHS_WARN, 5);
  assert.equal(TASK_PATHS_CRITICAL, 8);
},
  "each width message names its count, its ceiling and the remedy": () => {
  const warn = checkTasks({
    text: doc(block(1, { files: ['a', 'b', 'c'], outputs: ['d', 'e', 'f'] })),
  });
  assert.equal(
    warn.find((finding) => finding.code === 'TASK_TOO_WIDE').message,
    'task 1 names 6 paths across Files and Outputs, more than five: split the block into a wave of tasks',
  );

  const critical = checkTasks({
    text: doc(block(1, { files: ['a', 'b', 'c', 'd', 'e'], outputs: ['f', 'g', 'h', 'i'] })),
  });
  assert.equal(
    critical.find((finding) => finding.code === 'TASK_IS_A_WAVE').message,
    'task 1 names 9 paths across Files and Outputs, more than eight: split it into a wave of tasks, because at that width it already is one',
  );
},
});



cases("TASK_NO_REQUIREMENTS_REF covers both an absent and an empty line (+2)", {
  "TASK_NO_REQUIREMENTS_REF covers both an absent and an empty line": () => {
  for (const options of [{ omit: ['refs'] }, { refs: [] }]) {
    const findings = checkTasks({ text: doc(block(1, options)) });
    const missing = findings.filter((finding) => finding.code === 'TASK_NO_REQUIREMENTS_REF');
    assert.equal(missing.length, 1);
    assert.equal(missing[0].line, 7);
    assert.equal(missing[0].severity, 'warn');
  }
},
  "TASK_UNKNOWN_REQUIREMENT is reported per unknown reference": () => {
  const text = doc(block(1, { refs: ['9.1'] }));
  const findings = checkTasks({ text, requirementNumbers: ['1'] });
  const unknown = findings.filter((finding) => finding.code === 'TASK_UNKNOWN_REQUIREMENT');

  assert.equal(unknown.length, 1);
  assert.equal(unknown[0].line, 7);
  assert.match(unknown[0].message, /9/);
  assert.equal(unknown[0].severity, 'critical');
},
  "COVERAGE_UNCOVERED_REQUIREMENT names a requirement no task references": () => {
  const findings = checkTasks({ text: doc(block(1, { refs: ['1.1'] })), requirementNumbers: ['1', '2'] });
  const uncovered = findings.filter((finding) => finding.code === 'COVERAGE_UNCOVERED_REQUIREMENT');

  assert.equal(uncovered.length, 1);
  assert.equal(uncovered[0].line, null);
  assert.match(uncovered[0].message, /requirement 2/);
  assert.equal(uncovered[0].severity, 'critical');
},
});



cases("both requirement codes are skipped when no intent text is supplied (+2)", {
  "both requirement codes are skipped when no intent text is supplied": () => {
  const findings = checkTasks({ text: doc(block(1, { refs: ['9.1'] })) });
  assert.equal(codes(findings).includes('TASK_UNKNOWN_REQUIREMENT'), false);
  assert.equal(codes(findings).includes('COVERAGE_UNCOVERED_REQUIREMENT'), false);
},
  "TASK_MALFORMED_CHECKBOX is reported on the broken checkbox line": () => {
  const text = doc(block(1), '- [?] 2. Broken');
  const broken = text.split('\n').findIndex((line) => line.startsWith('- [?]')) + 1;
  const findings = checkTasks({ text });

  assert.deepEqual(outline(findings), [
    ['TASK_STATUS', null],
    ['TASK_MALFORMED_CHECKBOX', broken],
  ]);
  assert.equal(findings[1].severity, 'warn');
},
  "TASK_STATUS counts open, claimed and done, and TASK_IN_PROGRESS repeats claimed": () => {
  const text = doc(
    block(1),
    block(2, { marker: '~', owner: 'agent-2' }),
    block(3, { marker: 'x' }),
  );
  const findings = checkTasks({ text });

  assert.deepEqual(outline(findings), [
    ['TASK_IN_PROGRESS', null],
    ['TASK_STATUS', null],
  ]);
  assert.equal(findings[0].message, 'claimed 1');
  assert.equal(findings[1].message, 'open 1, claimed 1, done 1');
},
});



cases("no claimed task means no TASK_IN_PROGRESS (+2)", {
  "no claimed task means no TASK_IN_PROGRESS": () => {
  const findings = checkTasks({ text: doc(block(1), block(2, { marker: 'x' })) });
  assert.deepEqual(outline(findings), [['TASK_STATUS', null]]);
},
  "TASK_NO_OWNER is critical for a claimed task without an owner": () => {
  const findings = checkTasks({ text: doc(block(1, { marker: '~' })) });
  const missing = findings.filter((finding) => finding.code === 'TASK_NO_OWNER');

  assert.equal(missing.length, 1);
  assert.equal(missing[0].line, 7);
  assert.equal(missing[0].severity, 'critical');
},
  "TASK_STALE_OWNER is a warn for an open or done task that still records an owner": () => {
  const text = doc(
    block(1, { marker: ' ', owner: 'a' }),
    block(2, { marker: 'x', owner: 'b' }),
  );
  const findings = checkTasks({ text });
  const stale = findings.filter((finding) => finding.code === 'TASK_STALE_OWNER');

  assert.equal(stale.length, 2);
  assert.deepEqual(stale.map((finding) => finding.line), [7, 15]);
  assert.equal(stale[0].severity, 'warn');

  const claimed = checkTasks({ text: doc(block(1, { marker: '~', owner: 'a' })) });
  assert.equal(codes(claimed).includes('TASK_STALE_OWNER'), false);
},
});



cases("TASK_NO_TYPE and TASK_NO_TESTS are reported at the task line (+2)", {
  "TASK_NO_TYPE and TASK_NO_TESTS are reported at the task line": () => {
  const text = doc(block(1, { omit: ['type', 'tests'] }));
  const findings = checkTasks({ text });

  assert.deepEqual(outline(findings), [
    ['TASK_STATUS', null],
    ['TASK_NO_TESTS', 7],
    ['TASK_NO_TYPE', 7],
  ]);
},
  "TASK_NO_TESTS is exempt for an optional task and a documentation task": () => {
  const optionalStar = doc(block(1, { omit: ['tests'] }).replace('- [ ] 1.', '- [ ]* 1.'));
  assert.equal(codes(checkTasks({ text: optionalStar })).includes('TASK_NO_TESTS'), false);

  const optionalWord = doc(block(1, { omit: ['tests'], title: 'Note the rule (optional)' }));
  assert.equal(codes(checkTasks({ text: optionalWord })).includes('TASK_NO_TESTS'), false);

  const docs = doc(block(1, { omit: ['tests'], type: 'docs' }));
  assert.equal(codes(checkTasks({ text: docs })).includes('TASK_NO_TESTS'), false);

  const untypedDoc = doc(
    block(1, { omit: ['tests', 'type'], files: ['docs/guide.md'], outputs: ['README.md'] }),
  );
  assert.equal(codes(checkTasks({ text: untypedDoc })).includes('TASK_NO_TESTS'), false);
},
  "an optional task still covers its requirement, so COVERAGE is not reported": () => {
  const text = doc(
    block(1, { refs: ['1.1'], title: 'Deferred (optional)' }).replace('- [ ] 1.', '- [ ]* 1.'),
  );
  const findings = checkTasks({ text, requirementNumbers: ['1'] });
  assert.equal(codes(findings).includes('COVERAGE_UNCOVERED_REQUIREMENT'), false);
},
});



cases("a bare acceptance unit reference covers its requirement (+2)", {
  "a bare acceptance unit reference covers its requirement": () => {
  const text = doc(block(1, { refs: ['1'] }));
  const findings = checkTasks({ text, requirementNumbers: ['1'], requirementsFile: 'brief.md' });
  assert.equal(codes(findings).includes('COVERAGE_UNCOVERED_REQUIREMENT'), false);
},
  "requirement identifiers compare as strings, not as numbers": () => {
  const ten = checkTasks({ text: doc(block(10, { refs: ['10.1'] })), requirementNumbers: ['10'] });
  assert.equal(codes(ten).includes('TASK_UNKNOWN_REQUIREMENT'), false);

  const one = checkTasks({ text: doc(block(1, { refs: ['1.1'] })), requirementNumbers: ['10'] });
  assert.equal(
    one.filter((finding) => finding.code === 'TASK_UNKNOWN_REQUIREMENT').length,
    1,
    '1.1 must not resolve to requirement 10',
  );

  const sub = checkTasks({ text: doc(block(1, { refs: ['1.10'] })), requirementNumbers: ['1'] });
  assert.equal(
    codes(sub).includes('TASK_UNKNOWN_REQUIREMENT'),
    false,
    '1.10 resolves to requirement 1, not to a numeric 1.1',
  );
},
  "findings are ordered by file, then line with null first, then code": () => {
  const text = doc(block(1, { omit: ['files', 'type'] }), '- [?] broken');
  const findings = checkTasks({ text });
  const keys = findings.map((finding) => [finding.line === null ? -1 : finding.line, finding.code]);
  const sorted = [...keys].sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));

  assert.deepEqual(keys, sorted);
  assert.deepEqual(keys[0], [-1, 'TASK_STATUS']);
},
});



cases("every finding carries the catalogue severity (+2)", {
  "every finding carries the catalogue severity": () => {
  const text = doc(block(1, { omit: ['files', 'type', 'inputs'] }), '- [?] broken');
  for (const finding of checkTasks({ text, requirementNumbers: ['1', '2'] })) {
    assert.equal(finding.severity, severityOf(finding.code));
  }
},
  "a pre-parsed value is used instead of parsing the text again": () => {
  const text = doc(block(1));
  assert.deepEqual(checkTasks({ text, tasks: parseTasks(text) }), checkTasks({ text }));
},
  "the checker imports no filesystem, child spawn or global object": () => {
  const source = readFileSync(new URL('../../src/checker/tasks.js', import.meta.url), 'utf8');
  assert.equal(/from\s+['"]node:(?:fs(?:\/promises)?|child_process|process)['"]/.test(source), false);
  assert.equal(/\bprocess\b/.test(source), false);
  assert.equal(/\brequire\s*\(/.test(source), false);
},
});


test("the repository tasks.md is structurally clean and reports its own counters (+1)", { skip: LIVE_MISSING }, async () => {
  // the repository tasks.md is structurally clean and reports its own counters
  await (() => {
  const text = LIVE_TASKS.text;
  const findings = checkTasks({
    text,
    file: 'specs/speclevel-mvp/tasks.md',
    requirementNumbers: realRequirements(),
  });

  const structural = withoutWidth(findings).filter(
    (finding) => finding.code !== 'TASK_STATUS' && finding.code !== 'TASK_IN_PROGRESS',
  );
  assert.deepEqual(structural, [], 'the repository plan carries no structural finding outside the width count');

  const status = findings.filter((finding) => finding.code === 'TASK_STATUS');
  assert.equal(status.length, 1);

  const markers = Array.from(text.matchAll(/^- \[([ ~x])\]/gm)).map((match) => match[1]);
  const open = markers.filter((marker) => marker === ' ').length;
  const claimed = markers.filter((marker) => marker === '~').length;
  const done = markers.filter((marker) => marker === 'x').length;
  assert.equal(status[0].message, `open ${open}, claimed ${claimed}, done ${done}`);

  // `claim` does not exist yet (task 30), so no task carries [~] on this
  // branch; the two-finding state is asserted by the next test.
  const inProgress = findings.filter((finding) => finding.code === 'TASK_IN_PROGRESS');
  assert.equal(inProgress.length, claimed > 0 ? 1 : 0);
})();
  // claiming a task on the repository tasks.md reports exactly the two counters
  await (() => {
  const source = LIVE_TASKS.text;
  const lines = source.split('\n');
  const index = lines.findIndex((line) => /^- \[[ x]\](?:\*)? [0-9]+\. /.test(line));
  assert.notEqual(index, -1, 'the plan carries a task line');
  lines[index] = rewriteLine(lines[index], { marker: '~', owner: 'agent-10' });
  const text = lines.join('\n');

  const counts = { open: 0, claimed: 0, done: 0 };
  for (const line of lines) {
    const match = /^- \[([ ~x])\]/.exec(line);
    if (match !== null) {
      if (match[1] === ' ') counts.open += 1;
      else if (match[1] === '~') counts.claimed += 1;
      else counts.done += 1;
    }
  }

  const findings = checkTasks({
    text,
    file: 'specs/speclevel-mvp/tasks.md',
    requirementNumbers: realRequirements(),
  });
  assert.deepEqual(
    withoutWidth(findings).map((finding) => [finding.code, finding.message]),
    [
      ['TASK_IN_PROGRESS', `claimed ${counts.claimed}`],
      ['TASK_STATUS', `open ${counts.open}, claimed ${counts.claimed}, done ${counts.done}`],
    ],
  );
})();
});



// The size guard: twelve requirements and twenty tasks are legal, and one more of either is the
// SPEC_TOO_LARGE warning that names the count and the ceiling.
cases("twelve requirements stay quiet and a thirteenth is SPEC_TOO_LARGE (+2)", {
  "twelve requirements stay quiet and a thirteenth is SPEC_TOO_LARGE": () => {
  const twelve = Array.from({ length: 12 }, (_, index) => String(index + 1));

  const quiet = checkTasks({ text: doc(block(1)), requirementNumbers: twelve });
  assert.equal(codes(quiet).includes('SPEC_TOO_LARGE'), false, 'twelve requirements are legal');

  const loud = checkTasks({ text: doc(block(1)), requirementNumbers: [...twelve, '13'] })
    .filter((finding) => finding.code === 'SPEC_TOO_LARGE');
  assert.equal(loud.length, 1);
  assert.equal(loud[0].file, 'intent.md', 'the finding is filed on the requirements it counted');
  assert.equal(loud[0].line, null);
  assert.equal(loud[0].severity, 'warn');
  assert.match(loud[0].message, /intent\.md declares 13 requirements, more than 12/);
},
  "twenty tasks stay quiet and a twenty-first is SPEC_TOO_LARGE": () => {
  const twenty = Array.from({ length: 20 }, (_, index) => block(index + 1));
  assert.equal(
    codes(checkTasks({ text: doc(...twenty) })).includes('SPEC_TOO_LARGE'),
    false,
    'twenty tasks are legal',
  );

  const loud = checkTasks({ text: doc(...twenty, block(21)) })
    .filter((finding) => finding.code === 'SPEC_TOO_LARGE');
  assert.equal(loud.length, 1);
  assert.equal(loud[0].file, 'tasks.md');
  assert.equal(loud[0].line, null);
  assert.match(loud[0].message, /tasks\.md declares 21 tasks, more than 20/);
},
  "TASK_MODIFIES_UNKNOWN warns once on a task that changes a path its Outputs line does not name": () => {
  const text = doc(block(1, { outputs: ['src/a.js'], modifies: ['src/b.js', 'src/c.js'] }));
  const findings = checkTasks({ text });
  const found = findings.filter((finding) => finding.code === 'TASK_MODIFIES_UNKNOWN');

  assert.equal(found.length, 1, JSON.stringify(findings));
  assert.equal(found[0].severity, 'warn');
  assert.equal(found[0].file, 'tasks.md');
  assert.equal(found[0].line, taskLines(text)[0]);
  assert.equal(found[0].message, 'task 1 changes paths its Outputs line does not name: src/b.js, src/c.js');
},
});


// `Modifies:` names the outputs a task changes rather than creates, so a path there that its
// `Outputs:` line does not carry is a change nobody declared. One warning per task, however many
// such paths it names.

test('a Modifies: path the Outputs line names produces nothing, and neither does a task without the line', () => {
  for (const text of [
    doc(block(1, { outputs: ['src/a.js'], modifies: ['src/a.js'] })),
    doc(block(1, { outputs: ['src/a.js'] })),
    doc(block(1, { outputs: ['src/a.js'], modifies: [] })),
  ]) {
    assert.deepEqual(outline(checkTasks({ text })), [['TASK_STATUS', null]]);
  }
});
