import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { CliError } from '../src/exit.js';
import { severityOf } from '../src/findings.js';
import { PLACEHOLDER_MARKERS } from '../src/checker/intent.js';
import {
  AMENDMENT_DIR,
  AMENDMENT_STATUSES,
  DEVIATIONS_FILE,
  LANES,
  amendmentPath,
  parseAmendment,
  parseDeviations,
  scaffold,
  validateShape,
} from '../src/amend.js';

const PLACEHOLDER = PLACEHOLDER_MARKERS[0];

const AMENDMENT = [
  '---',
  'status: approved',
  'revision: 3',
  'affects: 12, 14, contracts/cli.md#check-errors',
  'evidence: src/cli.js:88 - the table cannot express the refusal',
  '---',
  '',
  '# Amendment 001: the exit table needs a refusal code',
  '',
  '## Fragments',
  '',
  '### `contracts/cli.md` - check errors',
  '',
  '```markdown',
  '- E_ROW: the refusal is not expressible',
  '```',
  '',
  '```markdown',
  '- E_ROW: the refusal is expressible',
  '```',
  '',
  '## New tasks',
  '',
  '- [ ] 41. Emit the new refusal',
  '  - Files: `src/cli.js`',
  '  - Outputs: `src/cli.js`',
  '  - Inputs: none',
  '  - _Type: backend_',
  '  - _Requirements: 37.1_',
  '  - _Tests: yes_',
].join('\n');

const DEVIATIONS = [
  `## D1 \u2014 2026-12-07`,
  '',
  '- task: 12',
  '- status: open',
  '- evidence: src/checker/tasks.js:41 - the upstream field is absent',
  '- change: read the field defensively',
  '- why: the contract already allows an absent field',
  '',
  `## D2 \u2014 2026-12-07`,
  '',
  '- task: 13',
  '- status: accepted',
  '- evidence: contracts/cli.md#check-errors',
  '- change: n/a',
  '- why: n/a',
  '',
  `## D3 \u2014 2026-12-07`,
  '',
  '- task: 14',
  '- status: open',
  '- evidence: src/x.js:1',
  '- change: n/a',
  '- why: Requirement 37 forbids a second lane',
].join('\n');

function withSpecDir(body) {
  const specDir = mkdtempSync(path.join(tmpdir(), 'speclevel-amend-'));
  try {
    body(specDir);
  } finally {
    rmSync(specDir, { recursive: true, force: true });
  }
}

function codesOf(parsed) {
  return parsed.errors.map((error) => error.code);
}

function isCliError(code, exit) {
  return (error) => {
    assert.ok(error instanceof CliError, 'the fault is a CliError');
    assert.equal(error.code, code);
    assert.equal(error.exit, exit);
    return true;
  };
}

cases("the module names its two artifacts and the three contract lanes (+2)", {
  "the module names its two artifacts and the three contract lanes": () => {
  assert.equal(AMENDMENT_DIR, 'amendments');
  assert.equal(DEVIATIONS_FILE, 'deviations.md');
  assert.deepEqual([...LANES], ['deviation', 'amendment', 'scope-change']);
  assert.deepEqual([...AMENDMENT_STATUSES], ['draft', 'approved', 'applied', 'rejected']);
  assert.ok(Object.isFrozen(LANES));
  assert.equal(amendmentPath('specs/x', '001-slug'), path.join('specs/x', 'amendments', '001-slug.md'));
},
  "a well-formed amendment parses its id, fields, fragments and new tasks": () => {
  const parsed = parseAmendment(AMENDMENT, 'amendments/001-exit-table.md', {
    revision: 3,
    tasks: ['12', '14'],
  });

  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.id, '001-exit-table');
  assert.equal(parsed.slug, 'exit-table');
  assert.equal(parsed.status, 'approved');
  assert.equal(parsed.revision, 3);
  assert.deepEqual(parsed.affects, ['12', '14', 'contracts/cli.md#check-errors']);
  assert.equal(parsed.evidence, 'src/cli.js:88 - the table cannot express the refusal');
  assert.deepEqual(parsed.fragments, [
    { before: '- E_ROW: the refusal is not expressible', after: '- E_ROW: the refusal is expressible' },
  ]);
  assert.deepEqual(parsed.newTasks, ['41']);
},
  "a file whose stem is not NNN-<slug> is AMENDMENT_BAD_ID": () => {
  const parsed = parseAmendment(AMENDMENT, 'amendments/12-x.md');
  assert.deepEqual(codesOf(parsed), ['AMENDMENT_BAD_ID']);
  assert.equal(parsed.errors[0].line, 1);
  assert.equal(parsed.ok, false);
},
});



cases("a status outside the four is AMENDMENT_BAD_STATUS at its line (+2)", {
  "a status outside the four is AMENDMENT_BAD_STATUS at its line": () => {
  const text = AMENDMENT.replace('status: approved', 'status: done');
  const parsed = parseAmendment(text, 'amendments/001-exit-table.md');
  assert.deepEqual(codesOf(parsed), ['AMENDMENT_BAD_STATUS']);
  assert.equal(parsed.errors[0].line, 2);
},
  "a revision other than the given current one is AMENDMENT_UNKNOWN_REVISION": () => {
  const mismatched = parseAmendment(AMENDMENT, 'amendments/001-exit-table.md', { revision: 4 });
  assert.deepEqual(codesOf(mismatched), ['AMENDMENT_UNKNOWN_REVISION']);
  assert.equal(mismatched.errors[0].line, 3);
  assert.match(mismatched.errors[0].message, /current revision 4/);

  const matching = parseAmendment(AMENDMENT, 'amendments/001-exit-table.md', { revision: 3 });
  assert.deepEqual(matching.errors, []);
},
  "an applied or rejected amendment is exempt from the revision equality": () => {
  for (const status of ['applied', 'rejected']) {
    const text = AMENDMENT.replace('status: approved', `status: ${status}`);
    const parsed = parseAmendment(text, 'amendments/001-exit-table.md', { revision: 4 });
    assert.deepEqual(parsed.errors, [], status);
    assert.equal(parsed.revision, 3, status);
  }
},
});



cases("draft and approved still name the specification's current revision (+2)", {
  "draft and approved still name the specification's current revision": () => {
  for (const status of ['draft', 'approved']) {
    const text = AMENDMENT.replace('status: approved', `status: ${status}`);
    const parsed = parseAmendment(text, 'amendments/001-exit-table.md', { revision: 4 });
    assert.deepEqual(codesOf(parsed), ['AMENDMENT_UNKNOWN_REVISION'], status);
    assert.equal(parsed.errors[0].line, 3, status);
  }
},
  "a revision that is not an integer is AMENDMENT_UNKNOWN_REVISION under every status": () => {
  for (const status of AMENDMENT_STATUSES) {
    const text = AMENDMENT
      .replace('status: approved', `status: ${status}`)
      .replace('revision: 3', 'revision: next');
    const parsed = parseAmendment(text, 'amendments/001-exit-table.md', { revision: 4 });
    assert.deepEqual(codesOf(parsed), ['AMENDMENT_UNKNOWN_REVISION'], status);
    assert.equal(parsed.errors[0].line, 3, status);
    assert.match(parsed.errors[0].message, /not an integer/, status);
  }
},
  "a status outside the four keeps the revision finding beside its own": () => {
  const text = AMENDMENT
    .replace('status: approved', 'status: done')
    .replace('revision: 3', 'revision: 2');
  const parsed = parseAmendment(text, 'amendments/001-exit-table.md', { revision: 4 });
  assert.deepEqual(codesOf(parsed), ['AMENDMENT_BAD_STATUS', 'AMENDMENT_UNKNOWN_REVISION']);
},
});



cases("an empty affects is AMENDMENT_NO_AFFECTS and an unknown task is AMENDMENT_UNKNOWN_TASK (+2)", {
  "an empty affects is AMENDMENT_NO_AFFECTS and an unknown task is AMENDMENT_UNKNOWN_TASK": () => {
  const empty = AMENDMENT.replace('affects: 12, 14, contracts/cli.md#check-errors', 'affects:');
  assert.deepEqual(codesOf(parseAmendment(empty, 'amendments/001-exit-table.md')), ['AMENDMENT_NO_AFFECTS']);

  const unknown = AMENDMENT.replace(
    'affects: 12, 14, contracts/cli.md#check-errors',
    'affects: 12, 99',
  );
  const parsed = parseAmendment(unknown, 'amendments/001-exit-table.md', { tasks: ['12'] });
  assert.deepEqual(codesOf(parsed), ['AMENDMENT_UNKNOWN_TASK']);
  assert.equal(parsed.errors[0].line, 4);
  assert.match(parsed.errors[0].message, /99/);
},
  "a contract id in affects is accepted as written": () => {
  const text = AMENDMENT.replace('affects: 12, 14, contracts/cli.md#check-errors', 'affects: contracts/cli.md');
  const parsed = parseAmendment(text, 'amendments/001-exit-table.md', { tasks: [] });
  assert.deepEqual(parsed.errors, []);
},
  "an affects entry that is neither a task nor a contract id is AMENDMENT_NO_AFFECTS": () => {
  const text = AMENDMENT.replace('affects: 12, 14, contracts/cli.md#check-errors', 'affects: banana');
  const parsed = parseAmendment(text, 'amendments/001-exit-table.md');
  assert.deepEqual(codesOf(parsed), ['AMENDMENT_NO_AFFECTS']);
  assert.equal(parsed.errors[0].line, 4);
  assert.match(parsed.errors[0].message, /banana/);
},
});



cases("an amendment without evidence is AMENDMENT_NO_EVIDENCE at its line (+2)", {
  "an amendment without evidence is AMENDMENT_NO_EVIDENCE at its line": () => {
  const text = AMENDMENT.replace(
    'evidence: src/cli.js:88 - the table cannot express the refusal',
    'evidence:',
  );
  const parsed = parseAmendment(text, 'amendments/001-exit-table.md');
  assert.deepEqual(codesOf(parsed), ['AMENDMENT_NO_EVIDENCE']);
  assert.equal(parsed.errors[0].line, 5);
},
  "a placeholder in any field or body is BLOCK_MALFORMED at that line": () => {
  const text = AMENDMENT
    .replace('revision: 3', `revision: ${PLACEHOLDER}`)
    .replace('affects: 12, 14, contracts/cli.md#check-errors', `affects: ${PLACEHOLDER}`)
    .replace('evidence: src/cli.js:88 - the table cannot express the refusal', `evidence: ${PLACEHOLDER}`)
    .replace('### `contracts/cli.md` - check errors', `### \`${PLACEHOLDER}\``)
    .replace('- E_ROW: the refusal is not expressible', PLACEHOLDER);

  const parsed = parseAmendment(text, 'amendments/001-exit-table.md');
  const malformed = parsed.errors.filter((error) => error.code === 'BLOCK_MALFORMED');

  assert.deepEqual(malformed.map((error) => error.line), [3, 4, 5, 12, 14]);
  assert.deepEqual(
    malformed.map((error) => /^the "([^"]+)"/.exec(error.message)[1]),
    ['revision', 'affects', 'evidence', 'fragment heading', 'fragment body'],
  );
  assert.equal(parsed.ok, false);
},
  "an unfilled new-tasks body is BLOCK_MALFORMED too": () => {
  const text = AMENDMENT.replace('- [ ] 41. Emit the new refusal', `- [ ] ${PLACEHOLDER}`);
  const parsed = parseAmendment(text, 'amendments/001-exit-table.md');
  const malformed = parsed.errors.filter((error) => error.code === 'BLOCK_MALFORMED');
  assert.deepEqual(malformed.map((error) => error.line), [24]);
  assert.match(malformed[0].message, /new tasks body/);
},
});



cases("validateShape restates the parsed errors as catalogue findings (+2)", {
  "validateShape restates the parsed errors as catalogue findings": () => {
  const parsed = parseAmendment(AMENDMENT, 'amendments/001-exit-table.md', { revision: 4 });
  const findings = validateShape(parsed);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'AMENDMENT_UNKNOWN_REVISION');
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findings[0].file, 'amendments/001-exit-table.md');
  assert.equal(findings[0].line, 3);
  assert.deepEqual(validateShape(null), []);
},
  "validateShape reports a placeholder as a critical BLOCK_MALFORMED at its line": () => {
  const text = AMENDMENT.replace(
    'evidence: src/cli.js:88 - the table cannot express the refusal',
    `evidence: ${PLACEHOLDER}`,
  );
  const findings = validateShape(parseAmendment(text, 'amendments/001-exit-table.md'));
  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.severity, finding.line]),
    [['BLOCK_MALFORMED', 'critical', 5]],
  );
},
  "a deviation that names a contract path is out of its lane": () => {
  const [first, second, third] = parseDeviations(DEVIATIONS, 'deviations.md');

  assert.deepEqual(first, {
    id: '1',
    contract: null,
    requirement: null,
    reason: 'the contract already allows an absent field',
    line: 1,
    errors: [],
  });

  assert.equal(second.id, '2');
  assert.equal(second.line, 9);
  assert.equal(second.contract, 'contracts/cli.md#check-errors');
  assert.equal(second.errors.length, 1);
  assert.equal(second.errors[0].code, 'DEVIATION_OUT_OF_LANE');
  assert.equal(second.errors[0].line, 13);
  assert.equal(severityOf(second.errors[0].code), 'warn');

  assert.equal(third.requirement, 'Requirement 37');
  assert.equal(third.errors[0].code, 'DEVIATION_OUT_OF_LANE');
  assert.equal(third.errors[0].line, 23);
},
});



cases("a deviation that cites only a reason stays clean (+2)", {
  "a deviation that cites only a reason stays clean": () => {
  const entries = parseDeviations(DEVIATIONS.split(`\n\n## D2`)[0], 'deviations.md');
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0].errors, []);
},
  "scaffold amendment writes a placeholder file that is red in every field": () => {
  withSpecDir((specDir) => {
    const written = scaffold(specDir, { lane: 'amendment', id: '001', slug: 'exit-refusal' });
    const expected = path.join(specDir, AMENDMENT_DIR, '001-exit-refusal.md');

    assert.equal(written.path, expected);
    assert.deepEqual(written.files, [expected]);
    assert.ok(existsSync(expected));

    const text = readFileSync(expected, 'utf8');
    assert.match(text, /^status: draft$/m);
    assert.match(text, /^revision: NEEDS CLARIFICATION$/m);
    assert.match(text, /^affects: NEEDS CLARIFICATION$/m);
    assert.match(text, /^evidence: NEEDS CLARIFICATION$/m);
    assert.ok(!text.includes('## New tasks'), 'an amendment without work declares none');

    const parsed = parseAmendment(text, expected);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.status, 'draft');
    assert.equal(parsed.revision, null);
    assert.ok(codesOf(parsed).includes('AMENDMENT_UNKNOWN_REVISION'));

    const malformed = parsed.errors.filter((error) => error.code === 'BLOCK_MALFORMED');
    assert.deepEqual(malformed.map((error) => error.line), [3, 4, 5, 12, 14, 18]);
    assert.deepEqual(
      malformed.map((error) => /^the "([^"]+)"/.exec(error.message)[1]),
      ['revision', 'affects', 'evidence', 'fragment heading', 'fragment body', 'fragment body'],
    );
  });
},
  "scaffold amendment with tasks marks the new-tasks body as well": () => {
  withSpecDir((specDir) => {
    const { path: target } = scaffold(specDir, {
      lane: 'amendment',
      id: '002',
      slug: 'more-work',
      withTasks: true,
    });
    const text = readFileSync(target, 'utf8');
    assert.match(text, /## New tasks/);

    const parsed = parseAmendment(text, target);
    assert.deepEqual(
      parsed.errors.filter((error) => error.code === 'BLOCK_MALFORMED').map((error) => error.line),
      [3, 4, 5, 12, 14, 18, 24],
    );
  });
},
});



cases("scaffold deviation appends an entry and keeps what was there (+2)", {
  "scaffold deviation appends an entry and keeps what was there": () => {
  withSpecDir((specDir) => {
    const target = path.join(specDir, DEVIATIONS_FILE);
    const first = scaffold(specDir, { lane: 'deviation', id: '1' });
    assert.equal(first.path, target);
    const once = readFileSync(target, 'utf8');
    assert.match(once, /^## D1 \u2014 \d{4}-\d\d-\d\d$/m);
    assert.ok(once.includes(PLACEHOLDER));

    scaffold(specDir, { lane: 'deviation', id: 'D2' });
    const twice = readFileSync(target, 'utf8');
    assert.ok(twice.startsWith(once.trimEnd()), 'the earlier entry survives the append');
    assert.match(twice, /^## D2 \u2014 \d{4}-\d\d-\d\d$/m);
  });
},
  "scaffold deviation writes the given fields verbatim": () => {
  withSpecDir((specDir) => {
    scaffold(specDir, {
      lane: 'deviation',
      id: '3',
      fields: {
        task: '12',
        evidence: 'src/x.js:1',
        change: 'read it defensively',
        why: 'the contract allows it',
      },
    });
    const text = readFileSync(path.join(specDir, DEVIATIONS_FILE), 'utf8');
    assert.match(text, /^- task: 12$/m);
    assert.match(text, /^- status: open$/m);
    assert.match(text, /^- evidence: src\/x\.js:1$/m);
    assert.match(text, /^- change: read it defensively$/m);
    assert.match(text, /^- why: the contract allows it$/m);
    assert.ok(!text.includes(PLACEHOLDER), 'a given field carries no marker');
  });
},
  "scaffold writes the given fields verbatim and is green when every field is given": () => {
  withSpecDir((specDir) => {
    const { path: target } = scaffold(specDir, {
      lane: 'amendment',
      id: '005',
      slug: 'given',
      fields: { status: 'draft', revision: '3', affects: ['12'], evidence: 'docs/x.md' },
    });
    const text = readFileSync(target, 'utf8');
    assert.match(text, /^status: draft$/m);
    assert.match(text, /^revision: 3$/m);
    assert.match(text, /^affects: 12$/m);
    assert.match(text, /^evidence: docs\/x\.md$/m);
    assert.ok(!text.includes(PLACEHOLDER), 'a given field carries no marker');

    const parsed = parseAmendment(text, target, { revision: 3, tasks: ['12'] });
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.status, 'draft');
    assert.equal(parsed.revision, 3);
    assert.deepEqual(parsed.affects, ['12']);
  });
},
});



cases("scaffold marks only the fields it was not given (+2)", {
  "scaffold marks only the fields it was not given": () => {
  withSpecDir((specDir) => {
    const { path: target } = scaffold(specDir, {
      lane: 'amendment',
      id: '006',
      slug: 'partial',
      fields: { status: 'approved', evidence: 'docs/y.md' },
    });
    const text = readFileSync(target, 'utf8');
    assert.match(text, /^status: approved$/m);
    assert.match(text, /^revision: NEEDS CLARIFICATION$/m);
    assert.match(text, /^affects: NEEDS CLARIFICATION$/m);
    assert.match(text, /^evidence: docs\/y\.md$/m);

    const parsed = parseAmendment(text, target);
    assert.deepEqual(
      parsed.errors.filter((error) => error.code === 'BLOCK_MALFORMED').map((error) => error.line),
      [3, 4],
    );
  });
},
  "scaffold never overwrites an existing amendment": () => {
  withSpecDir((specDir) => {
    const { path: target } = scaffold(specDir, { lane: 'amendment', id: '003', slug: 'kept' });
    const before = readFileSync(target);

    assert.throws(
      () => scaffold(specDir, { lane: 'amendment', id: '003', slug: 'kept' }),
      isCliError('E_SPEC_EXISTS', 1),
    );
    assert.deepEqual(readFileSync(target), before);
  });
},
  "scaffold refuses a lane it does not know": () => {
  withSpecDir((specDir) => {
    assert.throws(
      () => scaffold(specDir, { lane: 'hotfix', id: '001', slug: 'x' }),
      isCliError('E_USAGE', 2),
    );
  });
},
});



cases("the scope-change lane is named but belongs to the raise command (+1)", {
  "the scope-change lane is named but belongs to the raise command": () => {
  withSpecDir((specDir) => {
    assert.throws(
      () => scaffold(specDir, { lane: 'scope-change', id: '001', slug: 'x' }),
      (error) => {
        assert.ok(error instanceof CliError, 'the fault is a CliError');
        assert.equal(error.code, 'E_USAGE');
        assert.equal(error.exit, 2);
        assert.match(error.message, /scope-change/);
        return true;
      },
    );
  });
},
  "a scaffold turns green one filled field at a time": () => {
  withSpecDir((specDir) => {
    const { path: target } = scaffold(specDir, { lane: 'amendment', id: '004', slug: 'filled' });
    let text = readFileSync(target, 'utf8');

    const step = (fragment, next) => {
      text = text.replace(fragment, next);
      const parsed = parseAmendment(text, target, { tasks: ['12'] });
      return parsed;
    };

    assert.equal(parseAmendment(text, target).ok, false);

    assert.equal(step(/^revision: .*$/m, 'revision: 3').ok, false);
    assert.equal(step(/^affects: .*$/m, 'affects: 12').ok, false);
    assert.equal(
      step(/^evidence: .*$/m, 'evidence: src/cli.js:88 - the refusal has no code').ok,
      false,
    );
    assert.equal(step(`### \`${PLACEHOLDER}\``, '### `contracts/cli.md`').ok, false);

    const remaining = text.split(PLACEHOLDER).join('E_ROW: the refusal');
    const parsed = parseAmendment(remaining, target, { tasks: ['12'] });
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.ok, true);
  });
},
});
