// The shipped example is judged by the suite, not only by hand: an example that
// stops satisfying its own rule is how a red `check specs --dir examples/todo-cli`
// reached master four times in one day. One in-process call over the example as a
// project of its own closes that hole without a subprocess.

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkTree } from '../src/checker/index.js';
import { createTree } from '../src/tree.js';

const EXAMPLE = fileURLToPath(new URL('../examples/todo-cli', import.meta.url));

// Every finding the report carries, one line each, so a failure names the code
// and the place instead of a count.
function findingLines(report) {
  const findings = [...report.checked.flatMap((entry) => entry.findings), ...report.global];
  return findings
    .map((finding) => `${finding.file ?? '<project>'}:${finding.line ?? '-'} ${finding.code} ${finding.message}`)
    .join('\n');
}

test('the todo-cli example reports no critical finding', () => {
  const tree = createTree(EXAMPLE);
  const { report } = checkTree({
    rootDir: EXAMPLE,
    specsDir: 'specs',
    options: { tree, specPathOf: (dir) => path.resolve(EXAMPLE, dir) },
  });

  assert.equal(
    report.summary.critical,
    0,
    `the example reports critical findings:\n${findingLines(report)}`,
  );
});
