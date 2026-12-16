// The light lane's template set: one brief template and six section skeletons, each stating what it
// must hold and carrying a placeholder marker where the author decides, so a fresh brief is red by
// the two findings its contract names and green only once the author fills it in. Text-only proof:
// the files are read, and the one code input is the brief checker, whose own tests own its grammar.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkBrief } from '../src/checker/brief.js';
import { checkContracts } from '../src/checker/contracts.js';
import { checkGrill } from '../src/checker/grill.js';
import { checkRegister, parseRegister } from '../src/checker/register.js';
import { checkRetro, parseRetro } from '../src/checker/retro.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TEMPLATES = path.join(ROOT, 'assets', 'templates');
const BLOCKS = path.join(ROOT, 'assets', 'blocks');
const BRIEF_CONTRACT = path.join(ROOT, 'specs', 'light-lane', 'contracts', 'brief.md');
const PRINCIPLES = path.join(ROOT, 'specs', 'speclevel-mvp', 'contracts', 'principles.md');

// The specification is a planning artefact, not source: a checkout cut from master has no specs/,
// so a test that reads a living contract skips with the missing path instead of failing the suite.
function liveSpec(file) {
  try {
    return { text: read(file), missing: null };
  } catch {
    return {
      text: null,
      missing: `the live specification is absent: ${path.relative(ROOT, file).split(path.sep).join('/')}`,
    };
  }
}

const LIVE_BRIEF = liveSpec(BRIEF_CONTRACT);
const LIVE_PRINCIPLES = liveSpec(PRINCIPLES);

// The five markers every template and every block skeleton shares.
const MARKERS = Object.freeze(['NEEDS CLARIFICATION', 'TBD', 'TODO', 'FIXME', '???']);

// The six section skeletons of the brief contract's "The blocks" table, in contract order, with the
// row each one is named after. The frontmatter and the title row belong to the template itself.
const SKELETONS = Object.freeze([
  { file: 'behaviour.md', row: '## Behaviour' },
  { file: 'acceptance.md', row: '## Acceptance' },
  { file: 'out-of-scope.md', row: '## Out of Scope' },
  { file: 'verification.md', row: '## Verification' },
  { file: 'diagnosis.md', row: '## Diagnosis' },
  { file: 'brief-state.md', row: 'State:' },
]);

// The two rows of that table no skeleton owns: the template carries them as a whole.
const TEMPLATE_ROWS = Object.freeze(['frontmatter', '# Brief: <title>']);

// The elements each skeleton's naming comment must name, so a comment says what to fill and not only
// that something is missing. A `## ` heading is structure, so a comment after it still opens the block.
const NAMED = Object.freeze({
  'brief-state.md': ['open', 'claimed', 'done', 'owner'],
  'behaviour.md': ['observes'],
  'acceptance.md': ['criterion'],
  'out-of-scope.md': ['boundary'],
  'verification.md': ['commands'],
  'diagnosis.md': ['command'],
});

// Every light-lane file the lane declares, relative to the repository root.
const DECLARED = Object.freeze([
  'assets/templates/brief.md',
  'assets/templates/intent.md',
  ...SKELETONS.map((skeleton) => `assets/blocks/${skeleton.file}`),
]);

// The five body sections, in the order the contract lists them.
const SECTIONS = Object.freeze(['Behaviour', 'Acceptance', 'Out of Scope', 'Verification', 'Diagnosis']);

function read(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function at(relative) {
  return path.join(ROOT, ...relative.split('/'));
}

function hasMarker(text) {
  return MARKERS.some((marker) => text.includes(marker));
}

// The naming comment a skeleton opens with: one contiguous `<!-- … -->` line, ahead of the block's
// first line of content, saying what the block holds. The first heading is structure, not content,
// so the comment may sit under it, which is how the five section skeletons lay it out.
function namingComment(text) {
  const lines = text.split('\n');
  const at = lines.findIndex((line) => line.trim().startsWith('<!--'));
  assert.notEqual(at, -1, 'the skeleton carries a naming comment');
  assert.match(lines[at], /^<!-- .+ -->$/, 'the naming comment is a single contiguous line');
  const content = lines.findIndex(
    (line, index) =>
      index !== at && line.trim() !== '' && !line.trim().startsWith('<!--') && !line.startsWith('#'),
  );
  assert.ok(content > at, 'the naming comment precedes the first line of content');
  return lines[at];
}

function forbiddenNames() {
  const contract = LIVE_PRINCIPLES.text;
  const block = contract
    .slice(contract.indexOf('### Forbidden names, as data'))
    .match(/```[a-z]*\n([\s\S]*?)```/);
  assert.ok(block, 'the principles contract must carry the closed list in a fenced block');
  return block[1]
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function wholeWord(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu');
}

// The rows of the first table under `### The blocks`, first cell only, backticks stripped.
function blockRows() {
  const lines = LIVE_BRIEF.text.split('\n');
  const start = lines.findIndex((line) => line.trim() === '### The blocks');
  assert.notEqual(start, -1, 'the brief contract carries the "### The blocks" section');
  const rows = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith('|')) {
      if (rows.length > 0) break;
      continue;
    }
    rows.push(line);
  }
  return rows
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    )
    .filter((cells) => !cells.every((cell) => /^-+$/.test(cell)))
    .slice(1)
    .map((cells) => cells[0].replaceAll('`', '').trim());
}

// Replace every marker with the answer its line asks for, so a filled brief is the one an author
// submits: a state, a numbered criterion with its check, and a failing command in the diagnosis.
function filledBrief(text) {
  const answers = [
    ['# Brief: TODO', '# Brief: keep the query string across a redirect'],
    ['Questions: TODO', 'Questions: none \u2014 the change is two lines of a command and the owner\u2019s table settled both.'],
    [
      '## Behaviour\n\nTODO',
      '## Behaviour\n\nA request to a moved page keeps its query string, so a filtered list stays filtered after the redirect.',
    ],
    [
      '1. TODO',
      '1. WHEN a request carrying a query string reaches a redirected page THE REDIRECT SHALL carry the same query string (check: test/example.test.js).',
    ],
    [
      '2. TODO',
      '2. WHEN the target page already carries the same parameter THEN THE REDIRECT SHALL keep the request value once (check: test/example.test.js).',
    ],
    ['- TODO', '- Redirects between hosts.'],
    [
      '```bash\nTODO\n```',
      '```bash\nnpm test\nnode bin/speclevel.js check specs --fail-on=critical\n```',
    ],
    ['- Command: TODO', '- Command: `npm test -- test/example.test.js`'],
    ['- Exit: TODO', '- Exit: 1'],
    ['- Observed: TODO', '- Observed: `not ok 1 - a redirect keeps the query string`'],
  ];
  let filled = text;
  for (const [marker, answer] of answers) {
    assert.ok(filled.includes(marker), `the template carries ${JSON.stringify(marker)}`);
    filled = filled.replace(marker, answer);
  }
  return filled;
}

cases("the light lane declares a template and a skeleton for every new kind (+2)", {
  "the light lane declares a template and a skeleton for every new kind": () => {
  for (const relative of DECLARED) {
    assert.ok(existsSync(at(relative)), `${relative} exists`);
    assert.ok(statSync(at(relative)).isFile(), `${relative} is a file`);
  }
},
  "the brief template is a deliberately red skeleton of the light lane": () => {
  const text = read(path.join(TEMPLATES, 'brief.md'));

  assert.match(text, /^kind: light$/m, 'the brief declares the light lane');
  assert.match(text, /^type: change$/m, 'a brief is a change until it says otherwise');
  for (const field of ['status', 'branch', 'started', 'shipped', 'updated', 'verdict', 'reviewed', 'blockers']) {
    assert.match(text, new RegExp(`^${field}:`, 'm'), `the frontmatter carries ${field}`);
  }

  assert.match(text, /^# Brief: TODO$/m, 'the title is a placeholder');
  assert.match(
    text,
    /^State: open$/m,
    'the state line is tool-owned and starts open, never a placeholder',
  );
  assert.match(
    text,
    /^State: open\nQuestions: TODO$/m,
    'the marked no-questions line sits immediately after the state line',
  );

  const positions = [];
  for (const section of SECTIONS) {
    assert.match(text, new RegExp(`^## ${section}$`, 'm'), `the template carries the ${section} section`);
    positions.push(text.indexOf(`## ${section}`));
  }
  assert.deepEqual(
    positions,
    [...positions].sort((left, right) => left - right),
    'the five sections follow the contract order',
  );

  const acceptance = text.slice(text.indexOf('## Acceptance'), text.indexOf('## Out of Scope'));
  assert.match(acceptance, /^1\. /m, 'the acceptance item is numbered');
  assert.match(acceptance, /^2\. /m, 'a second item keeps the plan template resolvable');
  assert.doesNotMatch(acceptance, /\(check:/, 'the acceptance item names no check until the author writes one');

  assert.match(text, /^- Command: /m, 'the diagnosis block names its command');
  assert.match(text, /^- Exit: /m, 'the diagnosis block names its exit');
  assert.match(text, /^- Observed: /m, 'the diagnosis block names its output');
  assert.doesNotMatch(text, /^- Exit: 0$/m, 'the diagnosis exit is never a zero');

  const findings = checkBrief({ text, status: null, grill: false });
  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.severity]),
    [
      ['BRIEF_AC_UNTESTABLE', 'critical'],
      ['BRIEF_AC_UNTESTABLE', 'critical'],
      ['GRILL_MISSING', 'critical'],
    ],
    'a fresh brief is red on the acceptance placeholders and the open question, never on its state line',
  );
},
  "the brief template carries the Boundaries section with the empty skeleton": () => {
    const text = read(path.join(TEMPLATES, 'brief.md'));
    assert.match(text, /^## Boundaries$/m, 'the template carries the Boundaries heading');
    assert.ok(
      text.includes([
        '| input | normalize | refusals (in order) | after |',
        '| --- | --- | --- | --- |',
      ].join('\n')),
      'the template carries the empty boundary table skeleton',
    );
  },
  "the architecture template carries the seam section between the command surface and the data impact": () => {
  const text = read(path.join(TEMPLATES, 'architecture.md'));

  const start = text.indexOf('## Seams');
  assert.notEqual(start, -1, 'the template carries the Seams section');
  assert.ok(text.indexOf('## CLI Surface') < start, 'the seam section follows the command surface');

  const section = text.slice(start, text.indexOf('## Data Impact'));
  assert.ok(section.length > 0, 'the seam section precedes the data impact');
  for (const field of ['Interface', 'Catches', 'Misses', 'Status']) {
    assert.match(section, new RegExp(`^- \\*\\*${field}\\.\\*\\* `, 'm'), `the example block carries ${field}`);
  }
  assert.match(section, /none \u2014 <reason>/, 'the template states the none form with its reason');
},
});



// Item 5 of the flow/reliability unit: the test command has its own section, and the command surface
// is optional, so neither has to stand in for the other.
cases("the architecture template carries a Verification table and an optional command surface (+2)", {
  "the architecture template carries a Verification table and an optional command surface": () => {
  const text = read(path.join(TEMPLATES, 'architecture.md'));

  const verification = text.slice(text.indexOf('## Verification'), text.indexOf('## Seams'));
  assert.match(verification, /^\| Command \| Proves \| When \|$/m, 'the table names its three columns');
  assert.match(verification, /^\| `npm test` \| /m, 'the test command has its row');

  const cli = text.indexOf('## CLI Surface');
  const open = text.lastIndexOf('<!--', cli);
  const close = text.indexOf('-->', cli);
  assert.ok(open !== -1 && close > cli, 'the command surface sits inside an HTML comment');
  assert.match(text.slice(open, cli), /Optional/, 'the comment says the section is optional');
},
  "the intent template names the heavy lane from birth": () => {
  const text = read(path.join(TEMPLATES, 'intent.md'));
  assert.match(text, /^kind: heavy$/m, 'the intent template declares the heavy lane');
  assert.match(text, /a light specification has no intent/, 'the template says which lane keeps no intent');
},
  "the intent template pins the additive API rule, the UI control scope and the default parameter edge": () => {
  const text = read(path.join(TEMPLATES, 'intent.md'));
  assert.match(text, /New behaviour is additive/i, 'new behaviour is additive');
  assert.match(text, /keeps its\s+semantics, order and return shape unless the source sentence explicitly asks to change it/, 'existing exports keep their semantics, order and shape');
  assert.match(text, /`orderedItems`/, 'a new computed field is preferred over redefining a collection');
  assert.match(text, /carry one preservation criterion: existing callers keep working unchanged — cite the existing test\s+that already guards it; add one regression assertion only where none exists; never a duplicate copy\s+test/, 'existing callers keep their contract via the existing test');
  assert.doesNotMatch(text, /universal word/i, 'the universal-word rule is gone');
  assert.doesNotMatch(text, /names\s+its values in backticks/, 'the backtick rule is gone');
  assert.match(text, /\| control \| label \| states \| placement \| default \|/, 'the UI control table header is spelled');
  assert.match(text, /Only a requirement whose source names a user-visible control carries that table/, 'the table is required only when the source names a control');
  assert.match(text, /no table is required for a UI line or cosmetic detail that\s+names no control/, 'cosmetic details need no control table');
  assert.match(text, /`omitted` and an explicit `undefined` as two inputs/, 'omitted and undefined are separate inputs');
},
  "the retro template carries one mechanical and one judgement finding and passes the retro check": () => {
  const text = read(path.join(TEMPLATES, 'retro.md'));

  const parsed = parseRetro(text, 'retro.md');
  assert.deepEqual(
    parsed.findings.map((finding) => finding.kind),
    ['mechanical', 'judgement'],
    'the template carries one finding of each kind',
  );
  assert.deepEqual(
    parsed.findings.map((finding) => finding.proposal.kind),
    ['rule', 'standard'],
    'the mechanical proposal is a rule id and the judgement one a standard',
  );
  for (const field of ['Kind', 'Evidence', 'Proposal', 'Applied']) {
    assert.equal(
      (text.match(new RegExp(`^- \\*\\*${field}\\.\\*\\* `, 'gm')) ?? []).length,
      2,
      `each finding carries the ${field} line`,
    );
  }

  assert.deepEqual(checkRetro({ text, file: 'retro.md' }), [], 'the template is a valid retro');
  const unstamped = text.replace(/^- \*\*Applied\.\*\* .*$\n?/gm, '');
  assert.deepEqual(
    checkRetro({ text: unstamped, file: 'retro.md' }),
    [],
    'the applied line is optional',
  );
},
});



cases("the rejected template carries one record with its reopen line and passes the register check (+2)", {
  "the rejected template carries one record with its reopen line and passes the register check": () => {
  const text = read(path.join(TEMPLATES, 'rejected.md'));

  assert.match(text, /^# Rejected: \S.*$/m, 'the record carries its heading');
  for (const field of ['Requested', 'Refused', 'Reason', 'Reopen when']) {
    assert.match(text, new RegExp(`^- \\*\\*${field}\\.\\*\\* \\S`, 'm'), `the record carries ${field}`);
  }
  const record = parseRegister(text, 'rejected.md');
  for (const field of ['requested', 'date', 'by', 'reason', 'reopen']) {
    assert.ok(record[field], `the record's ${field} is read`);
  }

  assert.deepEqual(
    checkRegister({ files: [{ file: 'amendments/rejected/rejected.md', text }] }),
    [],
    'the template is a valid record',
  );
},
  "every block skeleton names what to fill in a comment before its content": () => {
  for (const { file } of SKELETONS) {
    const comment = namingComment(read(path.join(BLOCKS, file)));
    for (const element of NAMED[file]) {
      assert.match(comment, new RegExp(`\\b${element}\\b`, 'i'), `${file} names the ${element} element`);
    }
  }
},
  "a filled brief template passes the brief check with zero findings": () => {
  const filled = filledBrief(read(path.join(TEMPLATES, 'brief.md')));
  assert.ok(!hasMarker(filled), 'no placeholder marker survives the fill');
  assert.deepEqual(checkBrief({ text: filled, file: 'brief.md', status: 'grilled', grill: false }), []);
},
});

test(
  'every light-lane template and skeleton carries a marker, no Cyrillic and no forbidden name',
  { skip: LIVE_PRINCIPLES.missing || false },
  () => {
    const names = forbiddenNames();
    for (const relative of DECLARED) {
      const text = read(at(relative));
      assert.ok(hasMarker(text), `${relative} carries a placeholder marker`);
      assert.doesNotMatch(text, /[\u0400-\u04FF]/u, `${relative} holds no Cyrillic`);
      for (const name of names) {
        assert.doesNotMatch(text, wholeWord(name), `${relative} names "${name}"`);
      }
    }
  },
);



cases("the shipped templates avoid the first-draft fix-round pitfalls (+5)", {
  "the tasks template answers the shipped register as pass with one guide line": () => {
    const text = read(path.join(TEMPLATES, 'tasks.md'));
    const section = text.slice(text.indexOf('## Constitution Check'));
    const answers = section.split('\n').filter((line) => /^- \d+\./.test(line));
    assert.deepEqual(
      answers,
      [
        '- 1. pass: TODO evidence or N/A with reason',
        '- 2. pass: TODO evidence or N/A with reason',
        '- 3. pass: TODO evidence or N/A with reason',
        '- 4. pass: TODO evidence or N/A with reason',
        '- 5. pass: TODO evidence or N/A with reason',
        '- 6. pass: TODO evidence or N/A with reason',
      ],
      'the shipped six rules start as evidence placeholders, never bare pass',
    );
    assert.match(section, /answer every rule in `principles\.md` with `pass` or `waived: <reason>`/i);
    assert.match(section, /custom register still requires its own ids/i);
  },
  "the contract example names the single none row for a contract with no error condition and stays valid": () => {
    const text = read(path.join(TEMPLATES, 'contracts', 'example.md'));
    assert.match(text, /\| none \| no error condition; always succeeds \| 0 \|/);
    assert.match(text, /no error condition keeps `## Errors` with one `none` row/);
    assert.deepEqual(
      checkContracts({ files: [{ file: 'contracts/example.md', text }] }),
      [],
      'the example contract still passes the contract check',
    );
  },
  "the intent template carries the command proof, bound and check carriers, edge-cell citation and escaped pipe": () => {
    const text = read(path.join(TEMPLATES, 'intent.md'));
    const flat = text.replace(/\s+/g, ' ');
    assert.ok(text.includes('(check: cmd: <command>)'), 'the command proof form is named');
    assert.match(text, /names the values in\s+backticks or carries `\(bound: <path>\)` or `\(check: <proof>\)`/);
    assert.match(text, /edge-matrix cell cites\s+`?\(check: <criterion id>\)`? whose criterion test actually exercises that cell/);
    assert.match(text, /source clause that\s+contains a pipe writes `\\\|` inside its table cell/);
    assert.ok(
      flat.includes('criterion id (`1.1`, `2.1`, `2.2`), never a bare requirement number (`1`, `2`); an out of scope quote and a grill answer keep their forms'),
      'the source-clause guidance names criterion ids, not bare requirement numbers',
    );
    assert.ok(
      flat.includes('Every requirement whose acceptance criteria contain a mutating verb (`add`, `remove`, `delete`, `update`, `change`, `set`, `toggle`, `undo`, `redo`, `restore`, `move`, `reset`, `clear`, `filter`, `sort`, `create`, `write`, `save`, `select`, or a form of one) carries its edge matrix, including a requirement about preserved existing behaviour; check every requirement before running `author`.'),
      'the intent guide names the mutating verb list and preserved-behaviour requirement',
    );
    assert.ok(
      flat.includes('A bound path is relative to the repository root (for a contract, `specs/<slug>/contracts/<file>.md`), not relative to the spec directory.'),
      'the bound path is relative to the repository root',
    );
    assert.ok(
      flat.includes('Every `E_` code a criterion names must appear in a contract\'s `## Errors` table with its order and exit, including an existing code named by a preservation criterion.'),
      'every E_ code named by a criterion appears in a contract Errors table',
    );
    assert.ok(
      flat.includes('A criterion that names any `E_` code - including an existing code named by a preservation requirement - requires a boundaries table on that requirement (`| input | normalize | refusals (in order) | after |`), or `BOUNDARY_UNSTATED` is reported.'),
      'any criterion naming an E_ code, preservation included, requires a boundaries table',
    );
    assert.ok(
      flat.includes('UI and control requirements and preserved-behaviour requirements are not exempt.'),
      'UI and control requirements are not exempt from the edge matrix',
    );
    assert.ok(
      flat.includes('Under `#### Acceptance Criteria`, each criterion is a markdown numbered list item (`1. WHEN ...`, `2. ...`): the checker derives its id (`1.1`, `1.2`) from the requirement number and list position, so never prefix a criterion line with its id (`1.1`); `## Source Clauses` answers use those derived ids.'),
      'the acceptance criteria guidance requires numbered list items and forbids id-prefixed criteria',
    );
  },
  "the architecture template names the bound or check carrier beside a data-model enumeration": () => {
    const text = read(path.join(TEMPLATES, 'architecture.md'));
    const section = text.slice(text.indexOf('## Data Model'), text.indexOf('## Error Model'));
    assert.match(section, /enumeration of fields or values carries \(bound: <path>\) or \(check: <proof>\)/);
  },
  "the architecture template names the Contracts path relative to the specification directory": () => {
    const text = read(path.join(TEMPLATES, 'architecture.md'));
    const flat = text.slice(text.indexOf('## Contracts')).replace(/\s+/g, ' ');
    assert.ok(
      flat.includes('A name here is relative to this specification directory: contracts/<domain>.md, never specs/<slug>/contracts/<domain>.md.'),
      'a Contracts name is spec-relative',
    );
    assert.ok(
      flat.includes('A (bound: <path>) elsewhere is a repository-root path: `specs/<slug>/contracts/<domain>.md`.'),
      'a bound path elsewhere is repository-root',
    );
  },
  "the grill template Change lines link a requirement, criterion or contract": () => {
    const text = read(path.join(TEMPLATES, 'grill.md'));
    const changes = text.split('\n').filter((line) => line.startsWith('**Change.**'));
    assert.equal(changes.length, 3, 'the template carries three Change lines');
    assert.ok(changes.some((line) => line.includes('Requirement 1 criterion 1.1')));
    assert.ok(changes.some((line) => line.includes('Requirement 2 criterion 2.1')));
    assert.ok(changes.some((line) => line.includes('contracts/tasks.md error table')));
    const codes = checkGrill({ text, file: 'grill.md' }).map((finding) => finding.code);
    assert.equal(
      codes.includes('GRILL_CHANGE_UNLINKED'),
      false,
      'the shipped Change lines carry a link, so no GRILL_CHANGE_UNLINKED is reported',
    );
  },
});

test(
  'the six block names are the rows of the brief contract table',
  { skip: LIVE_BRIEF.missing || false },
  () => {
    const rows = blockRows();
    const declared = SKELETONS.map((skeleton) => skeleton.row);
    for (const row of declared) {
      assert.ok(rows.includes(row), `the contract names the "${row}" row`);
    }
    assert.deepEqual(
      [...declared, ...TEMPLATE_ROWS].sort(),
      [...rows].sort(),
      'the six skeletons and the two template-owned rows are exactly the table',
    );
  },
);
