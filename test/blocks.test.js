// Text-only proof of the block skeletons: the eight addable kinds, the seven light-lane section
// skeletons and the two record fragments each carry every element their contract declares, are
// deliberately red until an author fills them, and stay inside the repository boundaries. The structure
// checker from task 23 is not imported: this test reads text.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BLOCKS = path.join(ROOT, 'assets', 'blocks');
const FORMAT = path.join(ROOT, 'specs', 'speclevel-mvp', 'contracts', 'spec-format.md');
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

const LIVE_FORMAT = liveSpec(FORMAT);
const LIVE_PRINCIPLES = liveSpec(PRINCIPLES);

// The five markers every template and every block skeleton shares.
const MARKERS = Object.freeze(['NEEDS CLARIFICATION', 'TBD', 'TODO', 'FIXME', '???']);

// The angle-bracket slots are the tool-owned values `add` writes: a number, a date, an agent, a
// model, a domain, an error code, a verdict, a blocker count, an exit code and a changed file.
const SLOTS = Object.freeze({
  '<N>': '7',
  '<date>': '2026-12-07',
  '<agent>': 'reviewer',
  '<model>': 'a-model',
  '<domain>': 'example',
  '<CODE>': 'E_EXAMPLE',
  '<V>': 'APPROVED',
  '<b>': '2',
  '<file>': 'contracts/example.md',
  '<exit>': '2',
  '<view>': 'tasks',
});

// The block kind of the structure table each skeleton file belongs to. The file name is the `add`
// lane's kind; the table names the same block from the artifact's side.
const TABLE_KIND = Object.freeze({
  'requirement.md': 'requirement',
  'task.md': 'task',
  'contract.md': 'interface',
  'error-code.md': 'error row',
  'question.md': 'question',
  'round.md': 'round',
  'deviation.md': 'entry',
  'fragment.md': 'fragment',
});

function read(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

// Replace every marker and every slot with plausible text: the skeleton is fillable when nothing
// the shape reserves for an author or for the tool is left behind.
function fill(text) {
  let filled = text;
  for (const marker of MARKERS) {
    filled = filled.split(marker).join('an answer the author provides');
  }
  for (const [slot, value] of Object.entries(SLOTS)) {
    filled = filled.split(slot).join(value);
  }
  return filled;
}

function hasMarker(text) {
  return MARKERS.some((marker) => text.includes(marker));
}

function fencedBlocks(text) {
  return [...text.matchAll(/```[a-z]*\n[\s\S]*?```/g)];
}

// The fragment skeleton is a subsection, not a line of prose and a table: it carries the file
// heading, the placement note, and a before/after pair of fenced blocks in that order.
function checkFragment(text) {
  assert.ok(text.includes('## Fragments'), 'the skeleton names the section it lands in');
  const commentAt = text.indexOf('<!--');
  const firstFence = text.indexOf('```');
  assert.ok(commentAt !== -1 && firstFence > commentAt, 'the comment precedes the fences');
  const comment = text.slice(commentAt, firstFence);
  assert.match(comment, /\bbefore\b/, 'the comment says what the first block is');
  assert.match(comment, /\bafter\b/, 'the comment says what the second block is');
  const beforeAt = text.indexOf('before:');
  const afterAt = text.indexOf('after:');
  assert.ok(beforeAt !== -1 && afterAt > beforeAt, 'before is written before after');
  assert.ok(firstFence > beforeAt, 'the before block follows its label');
  assert.equal(fencedBlocks(text).length, 2, 'the skeleton carries a before block and an after block');
}

const KINDS = [
  {
    file: 'requirement.md',
    raw: [
      /^### Requirement <N>: .+$/m,
      /^As a .+, I want .+, so that .+\.$/m,
      /^#### Acceptance Criteria$/m,
      /^1\. WHEN .+ THEN THE SYSTEM SHALL .+ \(check: .+\)\.$/m,
    ],
    filled: [
      /^### Requirement \d+: .+$/m,
      /^As a .+, I want .+, so that .+\.$/m,
      /^#### Acceptance Criteria$/m,
      /^1\. WHEN .+ THEN THE SYSTEM SHALL .+ \(check: .+\)\.$/m,
    ],
  },
  {
    file: 'task.md',
    raw: [
      /^- \[ \] <N>\. .+$/m,
      /^  - Files: .+$/m,
      /^  - Outputs: .+$/m,
      /^  - Inputs: .+$/m,
      /^  - (?!Files:|Outputs:|Inputs:|Modifies:|_Type:|_Requirements:|_Tests:).+$/m,
      /^  - _Type: .+$/m,
      /^  - _Requirements: .+$/m,
      /^  - _Tests: .+$/m,
    ],
    filled: [
      /^- \[ \] \d+\. .+$/m,
      /^  - Files: .+$/m,
      /^  - Outputs: .+$/m,
      /^  - Inputs: .+$/m,
      /^  - (?!Files:|Outputs:|Inputs:|Modifies:|_Type:|_Requirements:|_Tests:).+$/m,
      /^  - _Type: .+$/m,
      /^  - _Requirements: .+$/m,
      /^  - _Tests: .+$/m,
    ],
  },
  {
    file: 'contract.md',
    raw: [
      /^# Contract: <domain>$/m,
      /^## Interface$/m,
      /^## Inputs$/m,
      /^## Outputs$/m,
      /^## Errors$/m,
      /^\| Code \| Condition \| Exit \|$/m,
      /^\| --- \| --- \| --- \|$/m,
    ],
    filled: [
      /^# Contract: \S+$/m,
      /^## Interface$/m,
      /^## Inputs$/m,
      /^## Outputs$/m,
      /^## Errors$/m,
      /^\| Code \| Condition \| Exit \|$/m,
      /^\| --- \| --- \| --- \|$/m,
    ],
  },
  {
    file: 'error-code.md',
    raw: [/^\| `[^`]+` \| .+ \| .+ \|$/m],
    filled: [/^\| `[^`]+` \| .+ \| \d+ \|$/m],
  },
  {
    file: 'question.md',
    raw: [/^### Q<N>\. .+$/m, /^\*\*Answer\.\*\* .+$/m, /^\*\*Change\.\*\* .+$/m],
    filled: [/^### Q\d+\. .+$/m, /^\*\*Answer\.\*\* .+$/m, /^\*\*Change\.\*\* .+$/m],
  },
  {
    file: 'round.md',
    raw: [/^## Round <N> — <date> — <agent> on <model>$/m, /^\*\*Verdict: <V>\*\* · .+ blockers$/m],
    filled: [
      /^## Round \d+ — \d{4}-\d{2}-\d{2} — .+ on .+$/m,
      /^\*\*Verdict: [^*]+\*\* · .+ blockers$/m,
    ],
  },
  {
    file: 'deviation.md',
    raw: [
      /^## D<N> — <date>$/m,
      /^- task: .+$/m,
      /^- status: .+$/m,
      /^- evidence: .+$/m,
      /^- change: .+$/m,
      /^- why: .+$/m,
    ],
    filled: [
      /^## D\d+ — \d{4}-\d{2}-\d{2}$/m,
      /^- task: .+$/m,
      /^- status: .+$/m,
      /^- evidence: .+$/m,
      /^- change: .+$/m,
      /^- why: .+$/m,
    ],
  },
  {
    file: 'fragment.md',
    raw: [/^### `[^`]+`/m],
    filled: [/^### `[^`]+`/m],
    extra: checkFragment,
  },
];

// The seven section skeletons the light lane adds. They are fragments of one artifact, not addable
// kinds, so they carry no structure-table row and no tool slot: only their own required element,
// the shared placeholder marker and the shared repository boundary. The first six are in the brief
// contract's block order; `seam.md` is the architecture template's section, which that contract does
// not order, so it is appended.
const LIGHT = [
  {
    file: 'behaviour.md',
    raw: [/^## Behaviour$/m, /^<!-- .+$/m],
    filled: [/^## Behaviour$/m, /^<!-- .+$/m],
  },
  {
    file: 'acceptance.md',
    raw: [/^## Acceptance$/m, /^1\. WHEN .+ THEN THE SYSTEM SHALL .+ \(check: .+\)\.$/m],
    filled: [/^## Acceptance$/m, /^1\. WHEN .+ THEN THE SYSTEM SHALL .+ \(check: .+\)\.$/m],
  },
  {
    file: 'out-of-scope.md',
    raw: [/^## Out of Scope$/m, /^- .+$/m],
    filled: [/^## Out of Scope$/m, /^- .+$/m],
  },
  {
    file: 'verification.md',
    raw: [/^## Verification$/m, /^```bash$/m, /^```$/m],
    filled: [/^## Verification$/m, /^```bash$/m, /^```$/m],
  },
  {
    file: 'diagnosis.md',
    raw: [/^## Diagnosis$/m, /^- Command: .+$/m, /^- Exit: .+$/m, /^- Observed: .+$/m],
    filled: [/^## Diagnosis$/m, /^- Command: .+$/m, /^- Exit: .+$/m, /^- Observed: .+$/m],
  },
  {
    file: 'brief-state.md',
    raw: [/^State: .+$/m],
    filled: [/^State: .+$/m],
  },
  {
    file: 'seam.md',
    raw: [
      /^## Seams$/m,
      /^<!-- .+$/m,
      /^### Seam <N>: .+$/m,
      /^- \*\*Interface\.\*\* .+$/m,
      /^- \*\*Catches\.\*\* .+$/m,
      /^- \*\*Misses\.\*\* .+$/m,
      /^- \*\*Status\.\*\* .+$/m,
    ],
    filled: [
      /^## Seams$/m,
      /^<!-- .+$/m,
      /^### Seam \d+: .+$/m,
      /^- \*\*Interface\.\*\* .+$/m,
      /^- \*\*Catches\.\*\* .+$/m,
      /^- \*\*Misses\.\*\* .+$/m,
      /^- \*\*Status\.\*\* .+$/m,
    ],
  },
];

// The two record skeletons the retro and the register add. They are fragments of one artifact each, not
// addable kinds: no structure-table row, no `add` kind and no tool slot - only their own required
// element, the shared placeholder marker and the shared repository boundary.
const RECORDS = [
  {
    file: 'retro-finding.md',
    raw: [/^## Finding <N>$/m],
    filled: [/^## Finding \d+$/m],
  },
  {
    file: 'rejected-record.md',
    raw: [/^# Rejected: .+$/m],
    filled: [/^# Rejected: .+$/m],
  },
];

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

// The rows of the first table under `heading`, cells trimmed and the separator row dropped.
function tableRows(heading) {
  const lines = LIVE_FORMAT.text.split('\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  assert.notEqual(start, -1, `the format contract carries the section "${heading}"`);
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
    .filter((cells) => !cells.every((cell) => /^-+$/.test(cell)));
}

// One skeleton, read as text: its required elements, its marker, the repository boundary, and the
// same shape once every marker and tool slot is filled.
function checkKind(kind) {
  const text = read(path.join(BLOCKS, kind.file));
  for (const pattern of kind.raw) {
    assert.match(text, pattern, `${kind.file} carries /${pattern.source}/`);
  }
  if (kind.extra) kind.extra(text);
  assert.ok(hasMarker(text), `${kind.file} carries a placeholder marker`);
  assert.doesNotMatch(text, /[\u0400-\u04FF]/u, `${kind.file} holds no Cyrillic`);
  for (const name of forbiddenNames()) {
    assert.doesNotMatch(text, wholeWord(name), `${kind.file} names "${name}"`);
  }

  const filled = fill(text);
  assert.ok(!hasMarker(filled), `${kind.file} holds no placeholder marker once filled`);
  assert.doesNotMatch(filled, /<[A-Za-z][^>]*>/, `${kind.file} holds no tool slot once filled`);
  for (const pattern of kind.filled) {
    assert.match(filled, pattern, `${kind.file} keeps /${pattern.source}/ once filled`);
  }
  if (kind.extra) kind.extra(filled);
}

test('every skeleton carries its required elements and is red until filled', { skip: LIVE_PRINCIPLES.missing || false }, () => {
  for (const kind of [...KINDS, ...LIGHT, ...RECORDS]) {
    checkKind(kind);
  }
});

test('assets/blocks holds exactly the eight addable block kinds, the seven light-lane skeletons and the two record skeletons', () => {
  const entries = readdirSync(BLOCKS).sort();
  assert.deepEqual(entries, [...KINDS, ...LIGHT, ...RECORDS].map((kind) => kind.file).sort());
  for (const name of entries) {
    assert.ok(statSync(path.join(BLOCKS, name)).isFile(), `${name} is a file`);
  }
});

test('every skeleton is a block kind the structure table and the add lane both declare', { skip: LIVE_FORMAT.missing || false }, () => {
  const declared = new Set(tableRows('### Block structure per artifact').map((cells) => cells[1]));
  const addable = new Set(
    tableRows('### Block skeletons').map((cells) => cells[0].replaceAll('`', '').trim()),
  );
  for (const kind of KINDS) {
    const stem = kind.file.replace(/^.*\//, '').replace(/\.md$/, '');
    assert.ok(addable.has(stem), `the add lane names the ${stem} kind`);
    const tableKind = TABLE_KIND[kind.file];
    assert.ok(declared.has(tableKind), `${kind.file} maps to the "${tableKind}" row`);
  }
  for (const kind of RECORDS) {
    const stem = kind.file.replace(/\.md$/, '');
    assert.ok(!addable.has(stem), `the add lane names no ${stem} kind`);
  }
});
