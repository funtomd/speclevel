// Closing-check correctness: authoring-time Fact Register citations invalidated by implementation
// edits (the spec's tasks touched the cited file) do not block close, while an untouched file's
// unsupported citation still reports.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { checkFacts } from '../../src/checker/closure.js';
import { createMemoryTree } from '../../src/tree.js';
import { runCli } from '../../test-support/cli.js';

const FACT_HEADER = `# Intent: demo

## Fact Register

| fact | source |
| --- | --- |
`;

function write(root, rel, text) {
  const full = path.join(root, ...rel.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text, 'utf8');
}

test('checkFacts: tokens and line shifts in files modified by the spec tasks do not report; untouched files still do', () => {
  const intent = `${FACT_HEADER}| renames items to orderedItems in app.html via \`service.items()\` | \`src/app.html:1\` |
| shifted citation past the file end after the edit | \`src/app.html:999\` |
| untouched file names \`OtherThing\` | \`src/other.js:1\` |
`;
  const tree = createMemoryTree({
    'src/app.html': 'export function orderedItems() { return []; }\n',
    'src/other.js': 'export const unrelated = 1;\n',
  });
  const findings = checkFacts({ text: intent, tree, modifiedPaths: ['src/app.html'] });
  const unsupported = findings.filter((finding) => finding.code === 'FACT_CITATION_UNSUPPORTED');
  assert.equal(unsupported.length, 1, JSON.stringify(findings));
  assert.match(unsupported[0].message, /OtherThing/);
  assert.equal(findings.some((finding) => finding.code === 'FACT_CITATION_UNRESOLVED'), false);

  // Without a modifiedFiles declaration both app.html rows report, proving the guard stays strict.
  const strict = checkFacts({ text: intent, tree });
  assert.equal(strict.filter((finding) => finding.code === 'FACT_CITATION_UNSUPPORTED').length, 2);
  assert.equal(strict.filter((finding) => finding.code === 'FACT_CITATION_UNRESOLVED').length, 1);

  const untouchedPastEnd = checkFacts({
    text: FACT_HEADER + '| moved line | `src/other.js:99` |\n',
    tree,
  });
  assert.deepEqual(untouchedPastEnd.map((finding) => finding.code), ['FACT_CITATION_UNRESOLVED']);
});

test('closing check via the CLI: FACT_CITATION_UNSUPPORTED on a file a task edited does not block, untouched file still reports', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'speclevel-closing-check-'));
  try {
    write(root, 'specs/demo/intent.md', `---
status: in-progress
kind: heavy
---

# Intent: demo

## Fact Register

| fact | source |
| --- | --- |
| the app rendered \`service.items()\` into app.html | \`src/app.html:1\` |
| after the edit the citation line moved | \`src/app.html:999\` |
| other module exposes \`OtherThing\` | \`src/other.js:1\` |

## Scope

- demo scope

## Non-Goals

- none

### Requirement 1: Demo

#### Acceptance Criteria

1. WHEN asked THEN the list appears (check: \`test/a.test.js\`).
`);
    write(root, 'specs/demo/architecture.md', '# Architecture\n\nApp module.\n');
    write(root, 'specs/demo/tasks.md', `## Tasks

- [x] 1. Replace items with orderedItems
  - Files: \`src/app.html\`
  - _Verify: \`node --test test/a.test.js\`
  - _Requirements: 1.1
`);
    write(root, 'src/app.html', 'export function orderedItems() { return []; }\n');
    write(root, 'src/other.js', 'export const unrelated = 1;\n');

    const result = runCli(['check', 'specs/demo', '--json'], { cwd: root });
    const payload = JSON.parse(result.stdout.trim().split('\n').pop());
    const findings = payload.report.checked.flatMap((entry) => entry.findings);
    const unsupported = findings.filter((finding) => finding.code === 'FACT_CITATION_UNSUPPORTED');
    assert.equal(unsupported.length, 1, `expected only the untouched file finding, got: ${JSON.stringify(unsupported)}`);
    assert.match(unsupported[0].message, /OtherThing/);
    assert.equal(findings.some((finding) => finding.file === 'intent.md'
      && finding.code === 'FACT_CITATION_UNRESOLVED'), false,
    'the shifted citation in the modified app.html must not be critical');
    assert.match(readFileSync(path.join(root, 'specs/demo/intent.md'), 'utf8'), /service\.items\(\)/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
