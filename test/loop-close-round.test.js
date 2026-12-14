// The shipped loop ends with the closing round, not with `close`: `close` reads a closing review
// whose author is not the last task's owner, so an agent that followed the loop to `close` without
// writing that round got `E_CLOSE_NO_REVIEW` for a step nobody had told it about. The texts a
// session reads are checked together, the way `test/skill-*.test.js` reads shipped text: the review
// that opens the round is named before the `close` that reads it, in all three skills, the README and
// the business overview.

import test from 'node:test';
import { cases } from '../test-support/table.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const TEXTS = [
  ['the authoring skill', ['assets', 'skills', 'internal', 'speclevel-author', 'SKILL.md']],
  ['the grill skill', ['assets', 'skills', 'internal', 'speclevel-grill', 'SKILL.md']],
  ['the execution skill', ['assets', 'skills', 'internal', 'speclevel-execute', 'SKILL.md']],
  ['the README', ['README.md']],
  ['the business overview', ['docs', 'business', '05-execution.md']],
];

function read(parts) {
  return readFileSync(path.join(ROOT, ...parts), 'utf8').replace(/\r\n/g, '\n');
}

cases("the closing round is named before close in the skill, the README and the business overview (+1)", {
  "the closing round is named before close in the skill, the README and the business overview": () => {
  for (const [label, parts] of TEXTS) {
    const source = read(parts);
    assert.match(
      source,
      /review <(slug|spec)> --close/,
      `${label} must name the closing round as review <spec> --close`,
    );
    const round = source.indexOf('--close');
    const close = source.indexOf('close <');
    assert.ok(round !== -1 && close !== -1, `${label} names both steps`);
    assert.ok(
      round < close,
      `${label} must name the closing round before the close that reads it (${round} < ${close})`,
    );
  }
},
  "the solo close keeps its one-call form beside the closing round": () => {
  const skill = read(['assets', 'skills', 'internal', 'speclevel-execute', 'SKILL.md']);
  assert.match(skill, /`close <spec> --self-review --reason "<why>"` closes the specification and records the reason/);
},
});
