// Amendment 002 against the text it moves: a `before` block that is not found verbatim in the file its
// heading names is an amendment no reader can apply, so the suite says so with the fragment's number
// instead of leaving the defect for the day someone applies it.
//
// The specification is a planning artefact, not source: a checkout cut from master carries no specs/,
// so the record is read defensively and this suite skips while it is absent (test/findings.test.js
// reads its contract tables the same way).

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseFrontmatter } from '../src/frontmatter.js';

const SPEC_DIR = fileURLToPath(new URL('../specs/speclevel-mvp/', import.meta.url));
const AMENDMENT_PATH = path.join(SPEC_DIR, 'amendments', '002-apply-commit.md');

// A line ending is not text: both sides are compared with one ending, so "verbatim" means the words
// and the wrapping and holds in a checkout on either platform.
const normalise = (text) => text.replace(/\r\n/g, '\n');

function trimBlank(lines) {
  const first = lines.findIndex((line) => line.trim() !== '');
  if (first === -1) return [];
  let last = lines.length - 1;
  while (last > first && lines[last].trim() === '') last -= 1;
  return lines.slice(first, last + 1);
}

/**
 * Splits the record into its fragments: one per `### \`<file>\`` heading under `## Fragments`, each
 * carrying the text between its `before:` and `after:` lines and the text below `after:`.
 */
function splitFragments(text) {
  const lines = normalise(text).split('\n');
  const start = lines.indexOf('## Fragments');
  assert.notEqual(start, -1, 'the amendment carries a `## Fragments` section');

  const fragments = [];
  let current = null;
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break;
    const heading = /^### `([^`]+)`/.exec(line);
    if (heading) {
      current = { file: heading[1], heading: line.slice(4), lines: [] };
      fragments.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }

  return fragments.map((fragment) => {
    const beforeAt = fragment.lines.indexOf('before:');
    const afterAt = fragment.lines.indexOf('after:');
    assert.notEqual(beforeAt, -1, `fragment "${fragment.heading}" has a \`before:\` line`);
    assert.ok(afterAt > beforeAt, `fragment "${fragment.heading}" has an \`after:\` line after it`);
    return {
      file: fragment.file,
      heading: fragment.heading,
      before: trimBlank(fragment.lines.slice(beforeAt + 1, afterAt)).join('\n'),
      after: trimBlank(fragment.lines.slice(afterAt + 1)).join('\n'),
    };
  });
}

const present = existsSync(AMENDMENT_PATH);
const text = present ? readFileSync(AMENDMENT_PATH, 'utf8') : '';
const { fields, bodyStart } = present ? parseFrontmatter(text) : { fields: {}, bodyStart: 0 };
const fragments = present ? splitFragments(text) : [];

describe('amendment 002 - the frozen text it moves', {
  skip: present ? false : 'specs/ is not in this checkout',
}, () => {
  it('moves four fragments', () => {
    assert.equal(fragments.length, 4);
  });

  it('quotes every frozen text verbatim in the file its heading names', () => {
    fragments.forEach((fragment, index) => {
      const label = `fragment ${index + 1} (${fragment.file})`;
      const target = path.join(SPEC_DIR, fragment.file);
      assert.ok(existsSync(target), `${label} names a file that does not exist: ${target}`);
      assert.notEqual(fragment.before, '', `${label} has a non-empty \`before\` block`);
      assert.notEqual(fragment.after, '', `${label} has a non-empty \`after\` block`);
      const frozen = normalise(readFileSync(target, 'utf8'));
      assert.ok(frozen.includes(fragment.before), `${label}: its \`before\` block is not found verbatim in ${fragment.file}`);
    });
  });

  it('carries the record the lane accepts', () => {
    assert.equal(fields.status, 'approved');
    assert.match(String(fields.revision), /^\d+$/, 'the revision is an integer');
    assert.deepEqual(
      String(fields.affects).split(',').map((id) => id.trim()),
      ['contracts/cli.md', 'contracts/findings.md'],
      'affects carries exactly the two contract ids and no task number',
    );
  });

  it('names the line of each defect as file:line in its evidence', () => {
    const cited = [...String(fields.evidence).matchAll(/([A-Za-z0-9_./-]+\.md):(\d+)/g)]
      .map((match) => match[1]);
    for (const file of ['specs/speclevel-mvp/intent.md', 'specs/speclevel-mvp/contracts/cli.md', 'specs/speclevel-mvp/contracts/findings.md']) {
      assert.ok(cited.includes(file), `the evidence cites ${file}`);
    }
  });

  it('names its author in its own paragraph', () => {
    assert.match(text.slice(bodyStart), /^Author: \S+/m, 'the record has no author field, so its prose names one');
  });
});
